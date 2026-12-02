"""Two independent users never see each other's account data.

The plan's threat model makes IDOR on the ledger and API keys a release
blocker. Every read is scoped by ``account_id`` in the service, not by the
client, so user B's queries simply return B's rows.
"""
from __future__ import annotations

from app.account import billing, service
from app.storage.database import Database


def _use_temp_database(monkeypatch, tmp_path) -> Database:
    database = Database(tmp_path / "isolation.db")
    monkeypatch.setattr(service, "db", database)
    monkeypatch.setattr(billing, "db", database)
    return database


def test_ledger_is_scoped_per_account(monkeypatch, tmp_path):
    _use_temp_database(monkeypatch, tmp_path)
    billing.grant(1, 50, reference_id="user-one-grant")
    billing.grant(2, 7, reference_id="user-two-grant")

    user_one = service.ledger(1)
    user_two = service.ledger(2)
    assert any(row["reference_id"] == "user-one-grant" for row in user_one["items"])
    assert all(row["reference_id"] != "user-one-grant" for row in user_two["items"])
    assert any(row["reference_id"] == "user-two-grant" for row in user_two["items"])
    assert all(row["reference_id"] != "user-two-grant" for row in user_one["items"])


def test_api_keys_are_scoped_per_account(monkeypatch, tmp_path):
    _use_temp_database(monkeypatch, tmp_path)
    created = service.create_api_key("user-one-key", user_id=1)
    assert any(key["id"] == created["id"] for key in service.api_keys(1))
    assert all(key["id"] != created["id"] for key in service.api_keys(2))


def test_revoking_another_users_key_is_a_noop(monkeypatch, tmp_path):
    database = _use_temp_database(monkeypatch, tmp_path)
    created = service.create_api_key("user-one-key", user_id=1)
    service.revoke_api_key(created["id"], user_id=2)
    row = database.fetch_one("SELECT revoked_at FROM account_api_keys WHERE id=?", (created["id"],))
    assert row["revoked_at"] is None


def test_balances_are_independent(monkeypatch, tmp_path):
    _use_temp_database(monkeypatch, tmp_path)
    billing.charge(1, 40, "translation", "job-one")
    assert billing.balance(1) == 60
    assert billing.balance(2) == 100
