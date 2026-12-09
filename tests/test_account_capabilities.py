"""Phase 0/2: capabilities is the single source of truth for gated buttons.

Every ``true`` flag must have a real endpoint behind it; every ``false`` flag
means the UI hides the action. The portal must also stop leaking server-wide
backup facts into a per-user payload.
"""
from __future__ import annotations

from app.account import service
from app.storage.database import Database


EXPECTED_FLAGS = {
    "ledger",
    # Phase 0-4 (D-20): the keys section ships (create/revoke) before the
    # Bearer integration in phase 5 makes the tokens real.
    "api_keys",
    "checkout",
    "orders",
    "marketplace_purchase",
    "mfa",
    "notifications",
    "data_export",
    "account_delete",
    "per_user_backup",
}


def test_capabilities_shape_and_defaults():
    flags = service.capabilities()
    assert set(flags) == EXPECTED_FLAGS
    assert flags["ledger"] is True
    assert flags["api_keys"] is True
    # Nothing that needs a payment provider, MFA, notifications, a full data
    # export or per-user backup is on in this build.
    for name in ("checkout", "orders", "marketplace_purchase", "mfa",
                 "notifications", "data_export", "account_delete", "per_user_backup"):
        assert flags[name] is False, name


def test_portal_overview_has_no_server_backup_facts(monkeypatch, tmp_path):
    database = Database(tmp_path / "caps.db")
    monkeypatch.setattr(service, "db", database)
    overview = service.account_overview(1)
    assert "backup" not in overview
