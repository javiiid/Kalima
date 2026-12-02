"""Phase 2: the credit ledger reconciles to the balance and paginates.

Covers the invariants the execution plan makes non-negotiable:
``balance == opening + Σ credits``, the correct sign on each row, cursor
pagination, and no double debit when a job start is retried.
"""
from __future__ import annotations

from app.account import billing, service
from app.storage.database import Database


def _use_temp_database(monkeypatch, tmp_path) -> Database:
    database = Database(tmp_path / "ledger.db")
    monkeypatch.setattr(service, "db", database)
    monkeypatch.setattr(billing, "db", database)
    return database


def _sum_credits(database: Database, account_id: int) -> int:
    row = database.fetch_one(
        "SELECT COALESCE(SUM(credits),0) AS total FROM billing_transactions WHERE account_id=?",
        (account_id,),
    )
    return int(row["total"])


def test_opening_row_reconciles_balance(monkeypatch, tmp_path):
    database = _use_temp_database(monkeypatch, tmp_path)
    account = service.ensure_account(1)
    opening = database.fetch_one(
        "SELECT * FROM billing_transactions WHERE account_id=? AND kind='opening'",
        (account["id"],),
    )
    assert opening is not None
    assert int(opening["credits"]) == billing.balance(1)
    assert _sum_credits(database, int(account["id"])) == billing.balance(1)


def test_charge_and_grant_keep_the_invariant(monkeypatch, tmp_path):
    database = _use_temp_database(monkeypatch, tmp_path)
    aid = service.account_id(1)
    billing.charge(1, 5, "translation", "job-a")
    billing.grant(1, 20, reference_id="admin-grant")
    assert billing.balance(1) == 100 - 5 + 20
    assert _sum_credits(database, aid) == billing.balance(1)
    rows = database.fetch_all(
        "SELECT kind,credits FROM billing_transactions WHERE account_id=? ORDER BY id",
        (aid,),
    )
    assert rows[0]["kind"] == "opening"
    assert rows[-1]["credits"] == 20
    assert any(row["kind"] == "translation" and row["credits"] == -5 for row in rows)


def test_translation_retry_does_not_double_debit(monkeypatch, tmp_path):
    database = _use_temp_database(monkeypatch, tmp_path)
    aid = service.account_id(1)
    first = billing.charge(1, 3, "translation", "job-retry")
    second = billing.charge(1, 3, "translation", "job-retry")
    assert first.get("duplicate") is not True
    assert second.get("duplicate") is True
    assert billing.balance(1) == 97
    count = database.fetch_one(
        "SELECT COUNT(*) AS n FROM billing_transactions"
        " WHERE account_id=? AND kind='translation' AND reference_id='job-retry'",
        (aid,),
    )
    assert count["n"] == 1


def test_calibration_can_settle_several_times_per_session(monkeypatch, tmp_path):
    _use_temp_database(monkeypatch, tmp_path)
    billing.spend_usd(1, 0.01, "calibration", "session-1", minimum_credits=1, require_positive=False)
    billing.spend_usd(1, 0.01, "calibration", "session-1", minimum_credits=1, require_positive=False)
    rows = service.ledger(1, kind="calibration")
    assert len(rows["items"]) == 2


def test_ledger_paginates_with_cursor(monkeypatch, tmp_path):
    _use_temp_database(monkeypatch, tmp_path)
    for index in range(5):
        billing.grant(1, 1, reference_id=f"g{index}")
    page1 = service.ledger(1, limit=2)
    assert len(page1["items"]) == 2
    assert page1["next_cursor"] is not None
    page2 = service.ledger(1, limit=2, cursor=page1["next_cursor"])
    assert len(page2["items"]) == 2
    ids1 = {row["id"] for row in page1["items"]}
    ids2 = {row["id"] for row in page2["items"]}
    assert ids1.isdisjoint(ids2)


def test_ledger_date_range_filters(monkeypatch, tmp_path):
    database = _use_temp_database(monkeypatch, tmp_path)
    aid = service.account_id(1)
    database.execute(
        "INSERT INTO billing_transactions(account_id,kind,reference_id,amount_usd,credits,status,created_at)"
        " VALUES (?, 'grant', 'old', 0, 7, 'committed', '2020-01-01T00:00:00+00:00')",
        (aid,),
    )
    recent = service.ledger(1, date_from="2021-01-01")
    assert all(row["reference_id"] != "old" for row in recent["items"])
    old = service.ledger(1, date_to="2020-12-31")
    assert [row["reference_id"] for row in old["items"]] == ["old"]
