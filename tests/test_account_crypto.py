"""Phase 3 — crypto checkout: primitives, invoice lifecycle, settlement.

Contract: ``docs/ACCOUNT_PORTAL_EXECUTION_PLAN.md`` §G with D-23/24/25. The
chain watcher is the only payment authority and every settlement goes through
the existing ledger, so these tests drive the chain with a fake client — no
network anywhere, no private key ever exists in this module's world.
"""
from __future__ import annotations

import hashlib
import hmac
from datetime import datetime, timedelta, timezone

import pytest

from app.account import billing, crypto
from app.account.service import account_id, ensure_account
from app.storage.database import Database


# ---------------------------------------------------------------- helpers ---

def _test_xpub() -> str:
    """A real-format account xpub built from a fixed private key.

    Only the public point ever leaves this helper; the key exists so the
    CKDpub test can cross-check the public derivation against private math.
    """
    from app.account.crypto import _G, _compressed, _point_mul, base58check_encode
    key = 0x7A3C0F1E5D9B2A8C4F6E1D3B5A7C9E0F2D4B6A8C0E2F4A6C8E0B2D4F6A8C0E2F
    point = _point_mul(key, _G)
    payload = (
        bytes.fromhex("0488B21E")  # xpub version
        + b"\x00"                  # depth
        + b"\x00\x00\x00\x00"      # parent fingerprint
        + b"\x00\x00\x00\x00"      # child number
        + b"\x00" * 32             # chain code
        + _compressed(point)
    )
    return base58check_encode(payload)


def _crypto_settings(**overrides) -> dict:
    settings = {
        "enabled": True,
        "xpub": _test_xpub(),
        "trongrid_base": "https://api.trongrid.io",
        "usdt_contract": crypto.USDT_TRC20_CONTRACT,
        "api_key": "",
        "poll_seconds": 30,
        "confirmations": crypto.REQUIRED_CONFIRMATIONS,
    }
    settings.update(overrides)
    return settings


class FakeTronClient:
    """Stands in for TronGrid: queued transfers per address, txid -> confirmations."""

    def __init__(self):
        self.transfers: dict[str, list[dict]] = {}
        self.confirmations_by_txid: dict[str, int] = {}

    def add_transfer(self, address: str, txid: str, value_minor: int, *,
                     confirmations: int = 0,
                     block_timestamp: int | None = None) -> None:
        if block_timestamp is None:
            block_timestamp = int(datetime.now(timezone.utc).timestamp() * 1000)
        self.transfers.setdefault(address, []).append({
            "transaction_id": txid,
            "value": str(value_minor),  # TronGrid ships value as a string
            "block_timestamp": block_timestamp,
        })
        self.confirmations_by_txid[txid] = confirmations

    def trc20_transfers(self, address: str, *, limit: int = 50) -> list[dict]:
        return list(self.transfers.get(address, []))

    def confirmations(self, txid: str) -> int:
        return int(self.confirmations_by_txid.get(txid, 0))


@pytest.fixture
def chain(monkeypatch):
    """Checkout enabled against a fake chain, with two funded accounts."""
    settings = _crypto_settings()
    monkeypatch.setattr(crypto, "_settings", lambda: settings)
    ensure_account(1)
    ensure_account(2)
    return FakeTronClient()


def _invoice_row(invoice_id: int) -> dict:
    return billing.db.fetch_one("SELECT * FROM crypto_invoices WHERE id=?", (invoice_id,))


def _expire(invoice_id: int, *, minutes_ago: int = 5) -> None:
    past = (datetime.now(timezone.utc) - timedelta(minutes=minutes_ago)).isoformat()
    billing.db.execute("UPDATE crypto_invoices SET expires_at=? WHERE id=?", (past, invoice_id))


# ------------------------------------------------------------- primitives ---

def test_keccak256_matches_known_vectors():
    assert crypto.keccak256(b"").hex() == \
        "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470"
    assert crypto.keccak256(b"abc").hex() == \
        "4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45"
    assert crypto.keccak256(b"The quick brown fox jumps over the lazy dog").hex() == \
        "4d741b6f1eb29cb2a9b9911c82f56fa8d73b04959d3d9d222895df6c0b28aa15"


def test_base58check_roundtrip_and_burn_address():
    payload = bytes(range(1, 26))
    encoded = crypto.base58check_encode(payload)
    assert crypto.base58check_decode(encoded) == payload
    with pytest.raises(ValueError):
        crypto.base58check_decode(encoded[:-1] + ("1" if encoded[-1] != "1" else "2"))
    # 21 zero bytes is the Ethereum burn address; leading zeros encode as '1's.
    assert crypto.base58check_encode(b"\x00" * 21) == "1111111111111111111114oLvT2"


def test_ckdpub_matches_private_derivation():
    from app.account.crypto import (_N, _compressed, _point_add, _point_mul,
                                    _G, ckd_pub, parse_xpub)
    key = 0x1F2E3D4C5B6A7988079695847362514F3E2D1C0B9A8978695A4B3C2D1E0F9E8D
    point = _point_mul(key, _G)
    chain_code = bytes(range(32))
    child_pub, child_chain = ckd_pub(point, chain_code, 7)
    digest = hmac.new(chain_code, _compressed(point) + (7).to_bytes(4, "big"), hashlib.sha512).digest()
    tweak = int.from_bytes(digest[:32], "big")
    assert tweak < _N
    child_key = (key + tweak) % _N
    assert _point_add(_point_mul(child_key, _G), None) == child_pub
    assert child_chain == digest[32:]


def test_derived_addresses_are_tron_shaped_and_deterministic():
    xpub = _test_xpub()
    first = crypto.derive_tron_address(xpub, 0)
    second = crypto.derive_tron_address(xpub, 1)
    assert first.startswith("T") and len(first) == 34
    assert second.startswith("T") and len(second) == 34
    assert first != second
    assert crypto.derive_tron_address(xpub, 0) == first


def test_parse_xpub_rejects_garbage():
    from app.account.crypto import InvoiceError
    with pytest.raises(InvoiceError):
        crypto.parse_xpub("not-an-xpub")
    broken = list(_test_xpub())
    broken[-1] = "1" if broken[-1] != "1" else "2"
    with pytest.raises(ValueError):
        crypto.parse_xpub("".join(broken))


# --------------------------------------------------------------- catalog ---

def test_catalog_matches_the_approved_sale_catalog():
    catalog = crypto.catalog()
    assert catalog["chunks_per_usdt"] == 500
    assert catalog["min_topup_usdt"] == 5.0
    by_id = {plan["id"]: plan for plan in catalog["plans"]}
    assert by_id["base"]["price_usdt"] == 9.9 and by_id["base"]["chunks"] == 4500
    assert by_id["pro"]["price_usdt"] == 29.9 and by_id["pro"]["chunks"] == 14000
    assert by_id["premium"]["price_usdt"] == 79.9 and by_id["premium"]["chunks"] == 38000
    assert all(plan["days"] == 30 for plan in by_id.values())


# ------------------------------------------------------------- invoices ---

def test_create_invoice_fixes_amount_and_address_server_side(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    assert invoice["amount_minor"] == 10_000_000
    assert invoice["currency"] == "USDT"
    assert invoice["status"] == crypto.AWAITING
    assert invoice["address"].startswith("T")
    # Safe fields only: the derivation bookkeeping never leaves the server.
    assert "derivation_index" not in invoice
    assert "private" not in " ".join(invoice.keys()).lower()
    row = _invoice_row(invoice["invoice_id"])
    assert row["derivation_index"] == 0


def test_invoice_addresses_never_collide(chain):
    first = crypto.create_invoice(1, "topup", topup_usdt=5)
    billing.db.execute("UPDATE crypto_invoices SET status='expired' WHERE id=?",
                       (first["invoice_id"],))
    second = crypto.create_invoice(1, "topup", topup_usdt=5)
    assert second["address"] != first["address"]


def test_below_minimum_topup_is_refused(chain):
    with pytest.raises(crypto.InvoiceError):
        crypto.create_invoice(1, "topup", topup_usdt=1)


def test_unknown_plan_and_target_are_refused(chain):
    with pytest.raises(crypto.InvoiceError):
        crypto.create_invoice(1, "plan", "deluxe")
    with pytest.raises(crypto.InvoiceError):
        crypto.create_invoice(1, "srt")


def test_checkout_disabled_refuses_before_anything_else(monkeypatch):
    monkeypatch.setattr(crypto, "_settings", lambda: _crypto_settings(enabled=False))
    with pytest.raises(crypto.CheckoutDisabled):
        crypto.create_invoice(1, "topup", topup_usdt=5)
    assert crypto.checkout_enabled() is False


def test_idempotency_key_replays_the_same_invoice(chain):
    first = crypto.create_invoice(1, "topup", topup_usdt=5, idempotency_key="cli-123")
    replay = crypto.create_invoice(1, "topup", topup_usdt=5, idempotency_key="cli-123")
    assert replay["invoice_id"] == first["invoice_id"]


def test_second_active_invoice_for_same_target_conflicts(chain):
    crypto.create_invoice(1, "plan", "pro")
    with pytest.raises(crypto.InvoiceConflict) as excinfo:
        crypto.create_invoice(1, "plan", "pro")
    assert excinfo.value.invoice_id >= 1
    # A different target stays free to open its own invoice.
    invoice = crypto.create_invoice(1, "topup", topup_usdt=5)
    assert invoice["status"] == crypto.AWAITING


def test_invoices_are_scoped_to_their_account(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=5)
    with pytest.raises(LookupError):
        crypto.invoice_payload(invoice["invoice_id"], 2)
    assert crypto.invoice_payload(invoice["invoice_id"], 1)["invoice_id"] == invoice["invoice_id"]


def test_receipt_carries_the_settlement_facts(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=5)
    text = crypto.receipt_text(invoice["invoice_id"], 1)
    assert invoice["address"] in text
    assert "5.000000 USDT" in text


# -------------------------------------------------------------- watcher ---

def test_confirmed_payment_grants_through_the_ledger_once(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(invoice["address"], "tx-full", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    before = billing.balance(1)
    assert crypto.run_watch_cycle(billing.db, chain) == 1
    payload = crypto.invoice_payload(invoice["invoice_id"], 1)
    assert payload["status"] == crypto.CONFIRMED
    assert payload["txid"] == "tx-full"
    assert payload["manual_review"] is False
    assert billing.balance(1) == before + 10 * crypto.SALE_CHUNKS_PER_USDT
    row = _invoice_row(invoice["invoice_id"])
    assert row["granted_credits"] == 10 * crypto.SALE_CHUNKS_PER_USDT
    # Re-running the cycle on the confirmed invoice must not pay twice.
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.balance(1) == before + 10 * crypto.SALE_CHUNKS_PER_USDT


def test_under_threshold_stays_unconfirmed_without_grant(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(invoice["address"], "tx-early", 10_000_000, confirmations=3)
    before = billing.balance(1)
    result = crypto.apply_observations(_invoice_row(invoice["invoice_id"]),
                                       chain.trc20_transfers(invoice["address"]),
                                       chain.confirmations)
    assert result["status"] == crypto.UNCONFIRMED
    assert billing.balance(1) == before
    # Confirmations then cross the threshold and the next cycle settles.
    chain.confirmations_by_txid["tx-early"] = crypto.REQUIRED_CONFIRMATIONS
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.balance(1) == before + 10 * crypto.SALE_CHUNKS_PER_USDT


def test_payment_after_expiry_never_credits(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    address = invoice["address"]
    _expire(invoice["invoice_id"], minutes_ago=5)
    late_ts = int((datetime.now(timezone.utc) - timedelta(minutes=1)).timestamp() * 1000)
    chain.add_transfer(address, "tx-late", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS, block_timestamp=late_ts)
    before = billing.balance(1)
    status = crypto.run_watch_cycle(billing.db, chain)
    assert status == 1
    assert _invoice_row(invoice["invoice_id"])["status"] == crypto.EXPIRED
    assert billing.balance(1) == before
    # A late transfer observed after expiry does not resurrect the window.
    chain.add_transfer(address, "tx-later", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.balance(1) == before


def test_underpaid_invoice_grants_nothing(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    # The transfer's block is inside the invoice window (two minutes ago);
    # the window then closed with the amount still short (D-24).
    in_window = int((datetime.now(timezone.utc) - timedelta(minutes=2)).timestamp() * 1000)
    chain.add_transfer(invoice["address"], "tx-half", 4_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS,
                       block_timestamp=in_window)
    _expire(invoice["invoice_id"], minutes_ago=1)
    before = billing.balance(1)
    crypto.run_watch_cycle(billing.db, chain)
    row = _invoice_row(invoice["invoice_id"])
    assert row["status"] == crypto.UNDERPAID
    assert row["paid_minor"] == 4_000_000
    assert billing.balance(1) == before


def test_overpay_confirms_with_manual_review_and_invoice_amount_only(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(invoice["address"], "tx-big", 15_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    before = billing.balance(1)
    crypto.run_watch_cycle(billing.db, chain)
    row = _invoice_row(invoice["invoice_id"])
    assert row["status"] == crypto.CONFIRMED
    assert row["manual_review"] == 1
    assert row["paid_minor"] == 15_000_000
    # Credits follow the invoice amount (10 USDT), never the overpayment.
    assert billing.balance(1) == before + 10 * crypto.SALE_CHUNKS_PER_USDT


def test_one_txid_funds_at_most_one_invoice(chain):
    first = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(first["address"], "tx-reused", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)  # the txid settles invoice 1
    assert _invoice_row(first["invoice_id"])["status"] == crypto.CONFIRMED
    second = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(second["address"], "tx-reused", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    before = billing.balance(1)
    crypto.run_watch_cycle(billing.db, chain)
    assert _invoice_row(second["invoice_id"])["status"] == crypto.AWAITING
    assert billing.balance(1) == before  # the txid already belongs to invoice 1


def test_reorg_reverses_once_then_re_grants_under_a_fresh_reference(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    start = billing.balance(1)
    chain.add_transfer(invoice["address"], "tx-reorg", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)
    granted = 10 * crypto.SALE_CHUNKS_PER_USDT
    assert billing.balance(1) == start + granted
    # The confirmed txid falls out of the chain.
    chain.confirmations_by_txid["tx-reorg"] = 2
    crypto.run_watch_cycle(billing.db, chain)
    row = _invoice_row(invoice["invoice_id"])
    assert row["status"] == crypto.AWAITING
    assert row["settlement_seq"] == 1
    assert billing.balance(1) == start
    reversal = billing.db.fetch_one(
        "SELECT * FROM billing_transactions WHERE account_id=? AND kind='reversal'",
        (account_id(1),),
    )
    assert reversal is not None and int(reversal["credits"]) == -granted
    # The payment re-appears (re-placed tx) and settles under a new reference.
    chain.confirmations_by_txid["tx-reorg"] = crypto.REQUIRED_CONFIRMATIONS
    crypto.run_watch_cycle(billing.db, chain)
    row = _invoice_row(invoice["invoice_id"])
    assert row["status"] == crypto.CONFIRMED
    assert row["settlement_seq"] == 1
    assert billing.balance(1) == start + granted
    grants = billing.db.fetch_all(
        "SELECT reference_id FROM billing_transactions WHERE account_id=? AND kind='grant'"
        " AND status='committed' ORDER BY id",
        (account_id(1),),
    )
    references = [row["reference_id"] for row in grants]
    assert f"crypto:{invoice['invoice_id']}" in references
    assert f"crypto:{invoice['invoice_id']}:1" in references


def test_watch_cycle_self_heals_a_crash_between_flip_and_grant(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    invoice_id = invoice["invoice_id"]
    chain.add_transfer(invoice["address"], "tx-heal", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)
    # Simulate the crash: status flipped, ledger grant and granted_credits lost.
    billing.db.execute(
        "UPDATE crypto_invoices SET granted_credits=0, confirmed_at=NULL WHERE id=?",
        (invoice_id,),
    )
    billing.db.execute(
        "DELETE FROM billing_transactions WHERE account_id=? AND kind='grant'"
        " AND reference_id=?",
        (account_id(1), f"crypto:{invoice_id}"),
    )
    balance_after_loss = billing.balance(1) - 10 * crypto.SALE_CHUNKS_PER_USDT
    billing.db.execute("UPDATE accounts SET credit_balance=? WHERE user_id=?",
                       (balance_after_loss, 1))
    # The next cycle must repair the ledger, not pay a second grant on top.
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.balance(1) == balance_after_loss + 10 * crypto.SALE_CHUNKS_PER_USDT
    assert _invoice_row(invoice_id)["granted_credits"] == 10 * crypto.SALE_CHUNKS_PER_USDT


def test_unreachable_chain_never_undoes_confirmed_money(chain):
    invoice = crypto.create_invoice(1, "topup", topup_usdt=10)
    chain.add_transfer(invoice["address"], "tx-hold", 10_000_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)
    before = billing.balance(1)

    class DownChain(FakeTronClient):
        def confirmations(self, txid: str) -> int:
            raise ConnectionError("trongrid unreachable")

    crypto.run_watch_cycle(billing.db, DownChain())
    assert billing.balance(1) == before
    assert _invoice_row(invoice["invoice_id"])["status"] == crypto.CONFIRMED


# ---------------------------------------------------------------- plans ---

def test_plan_activation_and_honest_renewal(chain):
    crypto.activate_plan(1, "pro")
    account = billing.db.fetch_one("SELECT plan, plan_valid_until FROM accounts WHERE user_id=?", (1,))
    assert account["plan"] == "pro"
    first_end = datetime.fromisoformat(account["plan_valid_until"])
    crypto.activate_plan(1, "pro")  # renewal of the same active plan extends
    account = billing.db.fetch_one("SELECT plan, plan_valid_until FROM accounts WHERE user_id=?", (1,))
    second_end = datetime.fromisoformat(account["plan_valid_until"])
    assert (second_end - first_end).days >= 29


def test_plan_state_reports_an_expired_plan_honestly():
    past = (datetime.now(timezone.utc) - timedelta(days=2)).isoformat()
    assert crypto.plan_state({"plan": "pro", "plan_valid_until": past}) == {
        "plan": "pro", "plan_valid_until": past, "plan_expired": True,
    }
    assert crypto.plan_state({"plan": "free", "plan_valid_until": None})["plan_expired"] is False


def test_buying_a_plan_grants_its_catalog_chunks(chain):
    invoice = crypto.create_invoice(1, "plan", "premium")
    chain.add_transfer(invoice["address"], "tx-plan", 79_900_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    before = billing.balance(1)
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.balance(1) == before + 38000
    assert billing.db.fetch_one("SELECT plan FROM accounts WHERE user_id=?", (1,))["plan"] == "premium"


def test_reorg_deactivates_a_plan_purchase(chain):
    invoice = crypto.create_invoice(1, "plan", "base")
    chain.add_transfer(invoice["address"], "tx-planre", 9_900_000,
                       confirmations=crypto.REQUIRED_CONFIRMATIONS)
    crypto.run_watch_cycle(billing.db, chain)
    assert billing.db.fetch_one("SELECT plan FROM accounts WHERE user_id=?", (1,))["plan"] == "base"
    chain.confirmations_by_txid["tx-planre"] = 1
    crypto.run_watch_cycle(billing.db, chain)
    account = billing.db.fetch_one("SELECT plan, plan_valid_until FROM accounts WHERE user_id=?", (1,))
    assert account["plan"] == "free" and account["plan_valid_until"] is None


# ---------------------------------------------------------- schema guard ---

def test_crypto_tables_enforce_the_one_txid_rule(monkeypatch, tmp_path):
    database = Database(tmp_path / "crypto-schema.db")
    database.execute(
        "INSERT INTO crypto_invoices(account_id,target,reference_id,amount_minor,currency,address,"
        " derivation_index,status,granted_credits,manual_review,idempotency_key,expires_at,created_at,updated_at)"
        " VALUES (1,'topup','',1000000,'USDT','TQ',0,'awaiting_payment',0,0,'','2026-01-01','2026-01-01','2026-01-01')"
    )
    database.execute(
        "INSERT INTO crypto_payments(invoice_id,txid,output_index,value_minor,block_timestamp,seen_at)"
        " VALUES (1,'tx-x',0,1000000,0,'2026-01-01')"
    )
    with pytest.raises(Exception):
        database.execute(
            "INSERT INTO crypto_payments(invoice_id,txid,output_index,value_minor,block_timestamp,seen_at)"
            " VALUES (1,'tx-x',0,1000000,0,'2026-01-02')"
        )
