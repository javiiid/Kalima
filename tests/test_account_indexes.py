"""Phase 2: the portal's reads use indexes, not full scans.

``billing_transactions`` and friends only grow, so a portal read that scans
them gets slower every day. This asserts the indexes exist and that the
planner actually uses them.
"""
from __future__ import annotations

from app.storage.database import Database, SCHEMA_VERSION


def test_schema_version_is_eleven():
    # v11 added the crypto checkout tables (phase 3): crypto_invoices,
    # crypto_payments and the accounts.plan_valid_until column.
    assert SCHEMA_VERSION == 11


def test_required_indexes_exist(tmp_path):
    database = Database(tmp_path / "indexes.db")
    expected = {
        "billing_transactions": "idx_billing_transactions_account",
        "account_api_keys": "idx_account_api_keys_account",
        "translation_orders": "idx_translation_orders_account_status",
        "api_calls": "idx_api_calls_started_at",
        "files": "idx_files_job_id",
    }
    for table, index in expected.items():
        names = {row["name"] for row in database.fetch_all(f"PRAGMA index_list('{table}')")}
        assert index in names, f"{index} missing on {table}"


def test_portal_ledger_query_uses_index(tmp_path):
    database = Database(tmp_path / "indexes.db")
    plan = database.fetch_all(
        "EXPLAIN QUERY PLAN SELECT * FROM billing_transactions"
        " WHERE account_id=? ORDER BY id DESC LIMIT 8",
        (1,),
    )
    details = " ".join(str(row.get("detail", "")) for row in plan)
    assert "SCAN billing_transactions" not in details
    assert "idx_billing_transactions_account" in details


def test_api_key_count_query_uses_index(tmp_path):
    database = Database(tmp_path / "indexes.db")
    plan = database.fetch_all(
        "EXPLAIN QUERY PLAN SELECT COUNT(*) FROM account_api_keys"
        " WHERE account_id=? AND revoked_at IS NULL",
        (1,),
    )
    details = " ".join(str(row.get("detail", "")) for row in plan)
    assert "SCAN account_api_keys" not in details
