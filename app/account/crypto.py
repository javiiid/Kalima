"""Phase 3 — crypto checkout: USDT-TRC20 invoices, chain watcher, plan activation.

Contract sources (docs/ACCOUNT_PORTAL_EXECUTION_PLAN.md):

* ``D-23`` -- the web server only ever holds a *watch-only* account xpub. Each
  invoice gets its own address derived from it (BIP44 for TRON, coin 195). The
  private key stays offline; nothing in this module can sign.
* ``D-24`` -- a payment below the invoice amount is ``underpaid`` and grants
  nothing; an overpay records the invoice amount and flags manual review; a
  refund is a manual, ticket-driven ledger row. A reorged payment is reversed
  through its own negative ledger row.
* ``D-25`` -- first phase is USDT-TRC20 only (1:1 with the catalog dollar).
  The 30-minute invoice window still applies; a payment seen after expiry
  never credits.
* ``D-02`` -- the sale catalog is the single price source. Every price the
  product quotes comes from the ``SALE_*`` constants here, never from
  ``CREDIT_USD`` (internal accounting only).

Trust rules: the chain watcher is the only payment authority. No client POST
claims a payment, no browser redirect settles one, and a txid can fund at most
one invoice ever (``UNIQUE(txid, output_index)`` on ``crypto_payments``).
Credits and plans are granted exclusively through the existing ledger
(``billing.grant`` with a ``crypto:{invoice}`` reference) — there is no second
money path and ``sum(ledger) == balance`` survives every branch here.
"""
from __future__ import annotations

import hashlib
import hmac
import sqlite3
import threading
from datetime import datetime, timedelta, timezone

import requests

from app.account import billing
from app.account.service import account_id, now

# ---------------------------------------------------------------- catalog ---
# D-02 (closed 2.3): the approved sale catalog. Changing a number here means a
# new plan-document version, not a silent edit.
SALE_CHUNKS_PER_USDT = 500
SALE_MIN_TOPUP_USDT = 5.0
INVOICE_TTL_MINUTES = 30
PLAN_PERIOD_DAYS = 30

SALE_PLANS: dict[str, dict] = {
    "base": {"name_fa": "پایه", "name_en": "Base", "price_usdt": 9.9, "chunks": 4500},
    "pro": {"name_fa": "حرفه‌ای", "name_en": "Pro", "price_usdt": 29.9, "chunks": 14000},
    "premium": {"name_fa": "پریمیوم", "name_en": "Premium", "price_usdt": 79.9, "chunks": 38000},
}

# USDT-TRC20 mainnet contract (the one every auditor checks against); a
# testnet deployment overrides it in config.
USDT_TRC20_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"
USDT_DECIMALS = 6

# D-25/D-23: confirmations before the ledger may hear about money.
REQUIRED_CONFIRMATIONS = 19

# Status set is closed (contract section G). Nothing else may ever appear.
AWAITING = "awaiting_payment"
UNCONFIRMED = "unconfirmed"
CONFIRMED = "confirmed"
UNDERPAID = "underpaid"
EXPIRED = "expired"
STATUSES = (AWAITING, UNCONFIRMED, CONFIRMED, UNDERPAID, EXPIRED)


class CheckoutDisabled(RuntimeError):
    """Raised when the deployment has not enabled crypto checkout."""


class InvoiceError(ValueError):
    """Invalid checkout request (bad target, amount below minimum, ...)."""


class InvoiceConflict(Exception):
    """An active invoice for the same target already exists (HTTP 409)."""

    def __init__(self, invoice_id: int):
        super().__init__("فاکتور فعال دیگری برای همین خرید وجود دارد.")
        self.invoice_id = int(invoice_id)


# ===========================================================================
# Pure primitives: keccak-256, secp256k1, BIP32 public derivation, base58check
# ---------------------------------------------------------------------------
# The app deliberately has no crypto dependencies beyond ``cryptography`` (which
# is licensed for Apple OAuth only), so the address derivation is implemented
# here in plain Python. Every step is pinned by test vectors in
# ``tests/test_account_crypto.py``. Only public-key math exists here, so a bug
# can at worst produce a wrong (unfundable) address, never leak a key.
# ===========================================================================

_KECCAK_ROUND_CONSTANTS = (
    0x0000000000000001, 0x0000000000008082, 0x800000000000808A, 0x8000000080008000,
    0x000000000000808B, 0x0000000080000001, 0x8000000080008081, 0x8000000000008009,
    0x000000000000008A, 0x0000000000000088, 0x0000000080008009, 0x000000008000000A,
    0x000000008000808B, 0x800000000000008B, 0x8000000000008089, 0x8000000000008003,
    0x8000000000008002, 0x8000000000000080, 0x000000000000800A, 0x800000008000000A,
    0x8000000080008081, 0x8000000000008080, 0x0000000080000001, 0x8000000080008008,
)
# Rotation offsets r[x][y] from the Keccak reference, laid out row-major.
_KECCAK_ROTATION_OFFSETS = (
    (0, 36, 3, 41, 18), (1, 44, 10, 45, 2), (62, 6, 43, 15, 61),
    (28, 55, 25, 21, 56), (27, 20, 39, 8, 14),
)
_MASK64 = (1 << 64) - 1


def keccak256(data: bytes) -> bytes:
    """Keccak-256 (original padding, not NIST SHA3) — TRON/ETH address hash."""
    state = [0] * 25
    rate = 136  # bytes; capacity 512 for keccak-256
    padded = bytearray(data)
    padded.append(0x01)
    while len(padded) % rate != 0:
        padded.append(0x00)
    padded[-1] |= 0x80
    for offset in range(0, len(padded), rate):
        block = padded[offset:offset + rate]
        for i in range(rate // 8):
            state[i] ^= int.from_bytes(block[i * 8:(i + 1) * 8], "little")
        _keccak_f(state)
    return b"".join(state[i].to_bytes(8, "little") for i in range(4))


def _keccak_f(state: list[int]) -> None:
    for round_constant in _KECCAK_ROUND_CONSTANTS:
        # theta
        c = [state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20] for x in range(5)]
        d = [c[(x - 1) % 5] ^ _rotl(c[(x + 1) % 5], 1) for x in range(5)]
        for x in range(5):
            for y_offset in range(0, 25, 5):
                state[y_offset + x] ^= d[x]
        # rho + pi
        b = [0] * 25
        for x in range(5):
            for y in range(5):
                b[y + 5 * ((2 * x + 3 * y) % 5)] = _rotl(state[x + 5 * y], _KECCAK_ROTATION_OFFSETS[x][y])
        # chi
        for y_offset in range(0, 25, 5):
            for x in range(5):
                state[y_offset + x] = b[y_offset + x] ^ ((~b[y_offset + (x + 1) % 5]) & b[y_offset + (x + 2) % 5])
        # iota
        state[0] ^= round_constant


def _rotl(value: int, shift: int) -> int:
    return ((value << shift) | (value >> (64 - shift))) & _MASK64


# --- secp256k1 (public-key math only) ---------------------------------------
_P = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEFFFFFC2F
_N = 0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFEBAAEDCE6AF48A03BBFD25E8CD0364141
_G = (
    0x79BE667EF9DCBBAC55A06295CE870B07029BFCDB2DCE28D959F2815B16F81798,
    0x483ADA7726A3C4655DA4FBFC0E1108A8FD17B448A68554199C47D08FFB10D4B8,
)


def _point_add(p: tuple[int, int] | None, q: tuple[int, int] | None) -> tuple[int, int] | None:
    if p is None:
        return q
    if q is None:
        return p
    if p[0] == q[0] and (p[1] + q[1]) % _P == 0:
        return None
    if p == q:
        slope = (3 * p[0] * p[0]) * pow(2 * p[1], _P - 2, _P) % _P
    else:
        slope = (q[1] - p[1]) * pow(q[0] - p[0], _P - 2, _P) % _P
    x = (slope * slope - p[0] - q[0]) % _P
    y = (slope * (p[0] - x) - p[1]) % _P
    return (x, y)


def _point_mul(scalar: int, point: tuple[int, int]) -> tuple[int, int] | None:
    result = None
    addend = point
    while scalar:
        if scalar & 1:
            result = _point_add(result, addend)
        addend = _point_add(addend, addend)
        scalar >>= 1
    return result


def _compressed(point: tuple[int, int]) -> bytes:
    prefix = b"\x03" if point[1] & 1 else b"\x02"
    return prefix + point[0].to_bytes(32, "big")


# --- base58check -------------------------------------------------------------
_B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"


def base58check_encode(payload: bytes) -> str:
    checksum = hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4]
    number = int.from_bytes(payload + checksum, "big")
    encoded = ""
    while number:
        number, remainder = divmod(number, 58)
        encoded = _B58_ALPHABET[remainder] + encoded
    for byte in payload + checksum:
        if byte == 0:
            encoded = "1" + encoded
        else:
            break
    return encoded


def base58check_decode(encoded: str) -> bytes:
    number = 0
    for char in encoded:
        index = _B58_ALPHABET.find(char)
        if index < 0:
            raise ValueError("base58 character out of range.")
        number = number * 58 + index
    raw = number.to_bytes((number.bit_length() + 7) // 8 or 1, "big")
    payload, checksum = raw[:-4], raw[-4:]
    if hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4] != checksum:
        raise ValueError("base58check checksum mismatch.")
    return payload


# --- BIP32 public-child derivation -------------------------------------------
_XPUB_VERSION = 0x0488B21E


def parse_xpub(xpub: str) -> tuple[tuple[int, int], bytes]:
    """Return ``(point, chain_code)`` from a base58check xpub string."""
    try:
        payload = base58check_decode(xpub.strip())
    except ValueError as exc:
        raise InvoiceError("xpub نامعتبر است.") from exc
    if len(payload) != 78 or int.from_bytes(payload[:4], "big") != _XPUB_VERSION:
        raise InvoiceError("xpub نامعتبر است.")
    key = payload[45:78]
    chain_code = payload[13:45]
    if key[0] not in (2, 3):
        raise InvoiceError("xpub نامعتبر است.")
    x = int.from_bytes(key[1:33], "big")
    return (x, _decompress_point(key[0], x)), chain_code


def _decompress_point(prefix: int, x: int) -> int:
    y_squared = (pow(x, 3, _P) + 7) % _P
    y = pow(y_squared, (_P + 1) // 4, _P)
    if (y * y) % _P != y_squared:
        raise InvoiceError("xpub نامعتبر است.")
    if y & 1 != prefix & 1:
        y = _P - y
    return y


def ckd_pub(point: tuple[int, int], chain_code: bytes, index: int) -> tuple[tuple[int, int], bytes]:
    """BIP32 CKDpub: derive the public child at a non-hardened ``index``."""
    if index >= 0x80000000:
        raise InvoiceError("مشتق‌سازی سخت از کلید عمومی ممکن نیست.")
    digest = hmac.new(chain_code, _compressed(point) + index.to_bytes(4, "big"), hashlib.sha512).digest()
    tweak = int.from_bytes(digest[:32], "big")
    child = _point_add(_point_mul(tweak, _G), point)
    if child is None or tweak >= _N:
        # Probability ~2^-127; the caller treats it as a derivation failure and
        # stops rather than silently drifting to another index.
        raise InvoiceError("مشتق‌سازی آدرس ناموفق بود.")
    return child, digest[32:]


def derive_tron_address(xpub: str, index: int, *, chain_prefix: int = 0) -> str:
    """Derive the TRON address at ``chain_prefix/index`` under an account xpub.

    The configured xpub must be the account key ``m/44'/195'/0'`` (the hardened
    part is exported by the operator's wallet); this function only walks the
    non-hardened external chain ``0/i``.
    """
    point, chain_code = parse_xpub(xpub)
    for step in (chain_prefix, index):
        point, chain_code = ckd_pub(point, chain_code, step)
    public = point[0].to_bytes(32, "big") + point[1].to_bytes(32, "big")
    return base58check_encode(b"\x41" + keccak256(public)[-20:])


# ===========================================================================
# Chain client (injectable; the real one speaks TronGrid over HTTPS)
# ===========================================================================

class TronClient:
    """Thin TronGrid reader. Tests replace it with a fake; this is the only
    network path out of the crypto module."""

    def __init__(self, base_url: str, contract: str = USDT_TRC20_CONTRACT, api_key: str = ""):
        self.base_url = base_url.rstrip("/")
        self.contract = contract
        self.api_key = api_key

    def _headers(self) -> dict:
        return {"TRON-PRO-API-KEY": self.api_key} if self.api_key else {}

    def trc20_transfers(self, address: str, *, limit: int = 50) -> list[dict]:
        """TRC20 transfers TO ``address`` (newest first), TronGrid shape."""
        response = requests.get(
            f"{self.base_url}/v1/accounts/{address}/transactions/trc20",
            params={"only_to": "true", "limit": min(200, max(1, limit)),
                    "contract_address": self.contract},
            headers=self._headers(), timeout=15,
        )
        response.raise_for_status()
        return list((response.json() or {}).get("data") or [])

    def confirmations(self, txid: str) -> int:
        """Confirmations of ``txid`` measured against the latest solid block."""
        info = requests.post(
            f"{self.base_url}/walletsolidity/gettransactioninfobyid",
            json={"value": txid}, headers=self._headers(), timeout=15,
        )
        info.raise_for_status()
        block_number = int((info.json() or {}).get("blockNumber") or 0)
        if block_number <= 0:
            return 0
        head = requests.post(
            f"{self.base_url}/walletsolidity/getnowblock",
            json={}, headers=self._headers(), timeout=15,
        )
        head.raise_for_status()
        head_number = int((((head.json() or {}).get("block_header") or {}).get("raw_data") or {}).get("number") or 0)
        return max(0, head_number - block_number + 1)


def _client_from_settings(settings: dict) -> TronClient:
    return TronClient(settings["trongrid_base"], settings["usdt_contract"], settings["api_key"])


# ===========================================================================
# Config plumbing
# ===========================================================================

def _settings() -> dict:
    from app.core.config import get_crypto_config
    return get_crypto_config()


def checkout_enabled() -> bool:
    settings = _settings()
    return bool(settings["enabled"]) and bool(settings["xpub"])


def catalog() -> dict:
    """The sale catalog for the portal, exactly as section C approves it."""
    return {
        "chunks_per_usdt": SALE_CHUNKS_PER_USDT,
        "min_topup_usdt": SALE_MIN_TOPUP_USDT,
        "plans": [
            {"id": plan_id, **data, "days": PLAN_PERIOD_DAYS}
            for plan_id, data in SALE_PLANS.items()
        ],
    }


def _minor(usdt: float) -> int:
    """USDT to integer minor units (1e-6) — no float ever reaches money math."""
    return int(round(float(usdt) * (10 ** USDT_DECIMALS)))


def _display_usdt(amount_minor: int) -> float:
    return int(amount_minor) / (10 ** USDT_DECIMALS)


def _price_minor_for(target: str, reference_id: str, topup_usdt: float | None) -> int:
    if target == "topup":
        amount = float(topup_usdt or 0)
        if amount < SALE_MIN_TOPUP_USDT:
            raise InvoiceError(f"حداقل شارژ کیف پول {SALE_MIN_TOPUP_USDT:g} تتر است.")
        return _minor(amount)
    if target == "plan":
        plan = SALE_PLANS.get(str(reference_id))
        if not plan:
            raise InvoiceError("پلن مورد نظر در کاتالوگ نیست.")
        return _minor(plan["price_usdt"])
    if target == "package":
        item = _credit_package(reference_id)
        if item is None:
            raise InvoiceError("بستهٔ اعتبار پیدا نشد.")
        return _minor(float(item["price_usd"]))
    raise InvoiceError("نوع خرید پشتیبانی نمی‌شود.")


def _credit_package(reference_id: str) -> dict | None:
    from app.account.service import credit_packages
    return next((row for row in credit_packages() if str(row["id"]) == str(reference_id)), None)


def _credits_granted(invoice_row: dict) -> int:
    """Credits this invoice grants on confirmation (1 credit = 1 chunk)."""
    target = invoice_row["target"]
    if target == "topup":
        # Fractional USDT keeps its chunk share: 5.5 USDT -> 2750 chunks.
        return int(int(invoice_row["amount_minor"]) * SALE_CHUNKS_PER_USDT // (10 ** USDT_DECIMALS))
    if target == "plan":
        return int(SALE_PLANS[str(invoice_row["reference_id"])]["chunks"])
    if target == "package":
        item = _credit_package(str(invoice_row["reference_id"]))
        bonus = int((item or {}).get("bonus_percent") or 0)
        return int(int((item or {}).get("credits") or 0) * (100 + bonus) / 100)
    return 0


# ===========================================================================
# Invoice service
# ===========================================================================

def create_invoice(user_id: int, target: str, reference_id: str = "",
                   *, topup_usdt: float | None = None,
                   idempotency_key: str = "") -> dict:
    """Create (or replay) one crypto invoice for the session's account.

    Amount, currency and address are fixed here and never accepted back from
    the client. Replaying the same ``idempotency_key`` returns the original
    invoice; a second *active* invoice for the same target raises
    ``InvoiceConflict`` (the route maps it to 409 with the live invoice id).
    """
    if not checkout_enabled():
        raise CheckoutDisabled("پرداخت کریپتو هنوز برای این سرور فعال نشده است.")
    target = str(target or "").strip()
    if target not in {"topup", "package", "plan"}:
        raise InvoiceError("نوع خرید پشتیبانی نمی‌شود.")
    uid = int(user_id)
    aid = account_id(uid)
    amount_minor = _price_minor_for(target, str(reference_id or ""), topup_usdt)
    key = str(idempotency_key or "")[:120]

    if key:
        seen = billing.db.fetch_one(
            "SELECT id FROM crypto_invoices WHERE account_id=? AND idempotency_key=?",
            (aid, key),
        )
        if seen:
            return invoice_payload(int(seen["id"]), uid)

    active = billing.db.fetch_one(
        "SELECT id FROM crypto_invoices WHERE account_id=? AND target=? AND reference_id=?"
        " AND status IN (?, ?) AND expires_at > ?",
        (aid, target, str(reference_id or ""), AWAITING, UNCONFIRMED, now()),
    )
    if active:
        raise InvoiceConflict(int(active["id"]))

    settings = _settings()
    timestamp = now()
    expires = (datetime.now(timezone.utc) + timedelta(minutes=INVOICE_TTL_MINUTES)).isoformat()
    # The derivation-index allocation must be atomic or two concurrent
    # invoices could share one address.
    with billing.db._lock, billing.db.connect() as connection:
        index = int(connection.execute(
            "SELECT COALESCE(MAX(derivation_index), -1) + 1 FROM crypto_invoices"
        ).fetchone()[0])
        address = derive_tron_address(settings["xpub"], index)
        cursor = connection.execute(
            "INSERT INTO crypto_invoices(account_id,target,reference_id,amount_minor,currency,address,"
            " derivation_index,status,granted_credits,manual_review,idempotency_key,expires_at,created_at,updated_at)"
            " VALUES (?,?,?,?,?,?,?,'awaiting_payment',0,0,?,?,?,?)",
            (aid, target, str(reference_id or "")[:120], amount_minor, "USDT", address, index,
             key, expires, timestamp, timestamp),
        )
        invoice_id = int(cursor.lastrowid)
    return invoice_payload(invoice_id, uid)


def _fetch_invoice(invoice_id: int, user_id: int) -> dict:
    aid = account_id(int(user_id))
    row = billing.db.fetch_one(
        "SELECT * FROM crypto_invoices WHERE id=? AND account_id=?", (int(invoice_id), aid)
    )
    if row is None:
        raise LookupError("فاکتور پیدا نشد.")
    return row


def invoice_payload(invoice_id: int, user_id: int) -> dict:
    """The API shape for one invoice. Reads local state only — never the
    network; live confirmations arrive with the watcher's next cycle."""
    row = _fetch_invoice(invoice_id, user_id)
    return {
        "invoice_id": int(row["id"]),
        "target": row["target"],
        "reference_id": row["reference_id"],
        "address": row["address"],
        "amount_minor": int(row["amount_minor"]),
        "paid_minor": int(row["paid_minor"]),
        "currency": row["currency"],
        "status": row["status"],
        "confirmations": int(row["confirmations"] or 0),
        "required_confirmations": REQUIRED_CONFIRMATIONS,
        "txid": row["txid"] or None,
        "manual_review": bool(row["manual_review"]),
        "expires_at": row["expires_at"],
        "confirmed_at": row["confirmed_at"],
        "created_at": row["created_at"],
    }


def list_invoices(user_id: int, *, limit: int = 25) -> list[dict]:
    aid = account_id(int(user_id))
    rows = billing.db.fetch_all(
        "SELECT * FROM crypto_invoices WHERE account_id=? ORDER BY id DESC LIMIT ?",
        (aid, max(1, min(int(limit), 100))),
    )
    return [
        {
            "invoice_id": int(row["id"]),
            "target": row["target"],
            "reference_id": row["reference_id"],
            "amount_minor": int(row["amount_minor"]),
            "paid_minor": int(row["paid_minor"]),
            "currency": row["currency"],
            "status": row["status"],
            "txid": row["txid"] or None,
            "manual_review": bool(row["manual_review"]),
            "expires_at": row["expires_at"],
            "confirmed_at": row["confirmed_at"],
        }
        for row in rows
    ]


def receipt_text(invoice_id: int, user_id: int) -> str:
    """Downloadable receipt: txid + amount + address + confirmation time."""
    row = _fetch_invoice(invoice_id, user_id)
    lines = [
        "KALIMA — crypto payment receipt",
        f"invoice: {int(row['id'])}",
        f"target: {row['target']} {row['reference_id']}".strip(),
        f"address: {row['address']}",
        f"amount: {_display_usdt(row['amount_minor']):.6f} {row['currency']}",
        f"txid: {row['txid'] or '-'}",
        f"confirmed_at: {row['confirmed_at'] or '-'}",
        f"status: {row['status']}",
    ]
    return "\n".join(lines) + "\n"


# ===========================================================================
# Settlement — the only path money ever moves
# ===========================================================================

def _settlement_reference(invoice_id: int, seq: int) -> str:
    return f"crypto:{int(invoice_id)}" if int(seq) == 0 else f"crypto:{int(invoice_id)}:{int(seq)}"


def _settle_confirmed(invoice_row: dict) -> None:
    """Grant credits / activate the plan exactly once, through the ledger.

    Idempotent by construction, because the process can crash anywhere:

    * the ledger grant carries reference ``crypto:{id}[:seq]`` — the partial
      unique index on committed rows makes a retried grant a no-op;
    * plan activation runs only while ``accounts.plan`` differs;
    * the status flip guards on ``status != 'confirmed'``.

    ``run_watch_cycle`` also calls this for already-confirmed invoices, so a
    crash between flip and grant self-heals on the next pass.
    """
    invoice_id = int(invoice_row["id"])
    aid = int(invoice_row["account_id"])
    credits = max(0, _credits_granted(invoice_row))
    seq = int(invoice_row["settlement_seq"] or 0)
    reference = _settlement_reference(invoice_id, seq)
    already = billing.db.fetch_one(
        "SELECT id FROM billing_transactions WHERE account_id=? AND reference_id=?"
        " AND status='committed'",
        (aid, reference),
    )
    if already is None:
        try:
            billing.grant(_account_user(aid), credits, "grant", reference,
                          amount_usd=_display_usdt(invoice_row["amount_minor"]))
        except sqlite3.IntegrityError:
            pass  # a concurrent settlement won the unique index; nothing to do
    if invoice_row["target"] == "plan":
        account = billing.db.fetch_one("SELECT plan FROM accounts WHERE id=?", (aid,))
        if (account or {}).get("plan") != str(invoice_row["reference_id"]):
            activate_plan(_account_user(aid), str(invoice_row["reference_id"]))
    billing.db.execute(
        "UPDATE crypto_invoices SET granted_credits=?, status='confirmed',"
        " confirmed_at=COALESCE(confirmed_at, ?), updated_at=?"
        " WHERE id=? AND (status != 'confirmed' OR granted_credits != ?)",
        (credits, now(), now(), invoice_id, credits),
    )


def _account_user(account_id_value: int) -> int:
    row = billing.db.fetch_one("SELECT user_id FROM accounts WHERE id=?", (int(account_id_value),))
    if row is None:
        raise LookupError("حساب مالی پیدا نشد.")
    return int(row["user_id"])


def _paid_total(invoice_id: int) -> int:
    row = billing.db.fetch_one(
        "SELECT COALESCE(SUM(value_minor), 0) AS total FROM crypto_payments WHERE invoice_id=?",
        (int(invoice_id),),
    )
    return int(row["total"])


def apply_observations(invoice_row: dict, transfers: list[dict], confirmations_of) -> dict:
    """Fold observed chain transfers into one invoice and settle when final.

    ``confirmations_of`` maps txid -> confirmations so tests drive the
    threshold without a network. A transfer only counts when its block time is
    inside the invoice window (D-25); a txid already consumed by another
    invoice never counts here (one txid, one invoice, ever).
    """
    invoice_id = int(invoice_row["id"])
    status = invoice_row["status"]
    if status == CONFIRMED:
        return {"status": status}
    expires_at = invoice_row["expires_at"]
    amount = int(invoice_row["amount_minor"])
    best_txid = None
    best_confirmations = -1
    for transfer in transfers:
        txid = str(transfer.get("transaction_id") or "")
        value_minor = int(transfer.get("value") or 0)
        block_ts = int(transfer.get("block_timestamp") or 0)
        if not txid or value_minor <= 0:
            continue
        if block_ts:
            block_time = datetime.fromtimestamp(block_ts / 1000, timezone.utc)
            if block_time.isoformat() > expires_at:
                continue  # paid after the window closed: never credits
        seen = billing.db.fetch_one(
            "SELECT invoice_id FROM crypto_payments WHERE txid=? AND output_index=0", (txid,)
        )
        if seen is not None and int(seen["invoice_id"]) != invoice_id:
            continue
        # Confirmations are read even when the transfer is already booked: an
        # invoice sitting at ``unconfirmed`` must be able to cross the
        # threshold on a later cycle, when the transfer is no longer fresh.
        confirmations = int(confirmations_of(txid))
        if confirmations > best_confirmations:
            best_confirmations, best_txid = confirmations, txid
        try:
            billing.db.execute(
                "INSERT INTO crypto_payments(invoice_id,txid,output_index,value_minor,block_timestamp,seen_at)"
                " VALUES (?,?,0,?,?,?)",
                (invoice_id, txid, value_minor, block_ts, now()),
            )
        except sqlite3.IntegrityError:
            continue  # unique (txid, output_index): this payment is already booked

    paid = _paid_total(invoice_id)
    prior_txid = invoice_row["txid"]
    if paid >= amount and (prior_txid or best_txid):
        txid = prior_txid or best_txid
        confirmations = max(best_confirmations, int(invoice_row["confirmations"] or 0))
        if confirmations >= REQUIRED_CONFIRMATIONS:
            # Fold the final observation in one transaction, commit, and only
            # then settle: the ledger grant opens its own connection, and a
            # second connection can never write while this one holds the
            # uncommitted UPDATE.
            with billing.db._lock, billing.db.connect() as connection:
                connection.execute(
                    "UPDATE crypto_invoices SET paid_minor=?, txid=?, confirmations=?,"
                    " manual_review=CASE WHEN ? > ? THEN 1 ELSE manual_review END,"
                    " updated_at=? WHERE id=?",
                    (paid, txid, confirmations, paid, amount, now(), invoice_id),
                )
                settled_row = dict(connection.execute(
                    "SELECT * FROM crypto_invoices WHERE id=?", (invoice_id,)
                ).fetchone())
            _settle_confirmed(settled_row)
            return {"status": CONFIRMED}
        _mark(invoice_id, paid=paid, txid=txid, status=UNCONFIRMED, confirmations=confirmations)
        return {"status": UNCONFIRMED, "paid_minor": paid}
    _mark(invoice_id, paid=paid, txid=prior_txid, status=status, confirmations=int(invoice_row["confirmations"] or 0))
    return {"status": status, "paid_minor": paid}


def _mark(invoice_id: int, *, paid: int, txid: str | None, status: str, confirmations: int = 0) -> None:
    billing.db.execute(
        "UPDATE crypto_invoices SET paid_minor=?, txid=?, status=?, confirmations=?, updated_at=? WHERE id=?",
        (paid, txid, status, confirmations, now(), invoice_id),
    )


def apply_expiry(invoice_row: dict) -> str:
    """Close an invoice whose window ended: expired, or underpaid (D-24)."""
    if invoice_row["status"] in (CONFIRMED, EXPIRED, UNDERPAID):
        return invoice_row["status"]
    paid = _paid_total(int(invoice_row["id"]))
    status = UNDERPAID if 0 < paid < int(invoice_row["amount_minor"]) else EXPIRED
    _mark(int(invoice_row["id"]), paid=paid, txid=invoice_row["txid"], status=status,
          confirmations=int(invoice_row["confirmations"] or 0))
    return status


def apply_reorg(invoice_id: int) -> dict:
    """A confirmed transaction vanished from the chain: undo the credit.

    The ledger is append-only, so the reversal is its own negative row
    (``kind='reversal'``); the invoice returns to ``awaiting_payment`` and its
    settlement sequence advances so a re-confirmed payment grants under a fresh
    ledger reference instead of colliding with the reversed one.
    """
    row = billing.db.fetch_one("SELECT * FROM crypto_invoices WHERE id=?", (int(invoice_id),))
    if row is None:
        raise LookupError("فاکتور پیدا نشد.")
    if row["status"] != CONFIRMED:
        return {"status": row["status"]}
    aid = int(row["account_id"])
    uid = _account_user(aid)
    granted = int(row["granted_credits"] or 0)
    reversal_reference = f"{_settlement_reference(int(row['id']), int(row['settlement_seq'] or 0))}:reversal"
    already = billing.db.fetch_one(
        "SELECT id FROM billing_transactions WHERE account_id=? AND kind='reversal' AND reference_id=?",
        (aid, reversal_reference),
    )
    if already is None and granted > 0:
        with billing.db._lock, billing.db.connect() as connection:
            account = connection.execute(
                "SELECT credit_balance FROM accounts WHERE id=?", (aid,)
            ).fetchone()
            balance = int((account or {})["credit_balance"] or 0) - granted
            # The reversal may push the balance negative: the credits were
            # granted and are gone from the chain. That debt is the honest
            # state; nothing else in the ledger clamps it away.
            connection.execute(
                "UPDATE accounts SET credit_balance=?, updated_at=? WHERE id=?",
                (balance, now(), aid),
            )
            connection.execute(
                "INSERT INTO billing_transactions(account_id,kind,reference_id,amount_usd,credits,status,created_at)"
                " VALUES (?, 'reversal', ?, 0, ?, 'committed', ?)",
                (aid, reversal_reference, -granted, now()),
            )
    if row["target"] == "plan":
        deactivate_plan(uid, str(row["reference_id"]))
    billing.db.execute(
        "UPDATE crypto_invoices SET status='awaiting_payment', granted_credits=0,"
        " confirmed_at=NULL, settlement_seq=settlement_seq+1, updated_at=? WHERE id=?",
        (now(), int(row["id"])),
    )
    return {"status": AWAITING}


# --- plan lifecycle -----------------------------------------------------------

def activate_plan(user_id: int, plan_id: str) -> dict:
    """Set ``accounts.plan`` + ``plan_valid_until``; manual renewal only (D-07).

    Renewing the same active plan extends from the current expiry so a renewal
    never shortens a paid period; a different plan starts now.
    """
    plan_id = str(plan_id)
    if plan_id not in SALE_PLANS:
        raise InvoiceError("پلن مورد نظر در کاتالوگ نیست.")
    uid = int(user_id)
    account = billing.db.fetch_one("SELECT plan, plan_valid_until FROM accounts WHERE user_id=?", (uid,))
    current_until = (account or {}).get("plan_valid_until")
    base = datetime.now(timezone.utc)
    try:
        current_end = datetime.fromisoformat(str(current_until)) if current_until else None
    except ValueError:
        current_end = None
    if (account or {}).get("plan") == plan_id and current_end and current_end > base:
        new_end = current_end + timedelta(days=PLAN_PERIOD_DAYS)
    else:
        new_end = base + timedelta(days=PLAN_PERIOD_DAYS)
    billing.db.execute(
        "UPDATE accounts SET plan=?, plan_valid_until=?, updated_at=? WHERE user_id=?",
        (plan_id, new_end.isoformat(), now(), uid),
    )
    return {"plan": plan_id, "plan_valid_until": new_end.isoformat()}


def deactivate_plan(user_id: int, plan_id: str) -> None:
    """Reorg undo for a plan purchase: drop the entitlement it had granted."""
    billing.db.execute(
        "UPDATE accounts SET plan='free', plan_valid_until=NULL, updated_at=?"
        " WHERE user_id=? AND plan=?",
        (now(), int(user_id), str(plan_id)),
    )


def plan_state(account_row: dict) -> dict:
    """Honest plan display: an expired plan says so instead of pretending."""
    valid_until = account_row.get("plan_valid_until")
    expired = False
    if valid_until:
        try:
            expired = datetime.fromisoformat(str(valid_until)) < datetime.now(timezone.utc)
        except ValueError:
            expired = False
    return {"plan": account_row.get("plan", "free"),
            "plan_valid_until": valid_until, "plan_expired": expired}


# ===========================================================================
# Watcher — the only payment authority
# ===========================================================================

def run_watch_cycle(database, client, *, settings: dict | None = None) -> int:
    """One watcher pass over live invoices. Returns the invoices examined.

    Reads the chain, folds observations into invoices, settles at the
    confirmation threshold, detects reorgs for already-confirmed invoices and
    closes expired windows. A pure function of (database, client) so tests
    drive it without threads.
    """
    settings = settings or _settings()
    threshold = int(settings.get("confirmations") or REQUIRED_CONFIRMATIONS)
    examined = 0
    rows = database.fetch_all(
        "SELECT * FROM crypto_invoices WHERE status IN (?, ?, ?) ORDER BY id",
        (AWAITING, UNCONFIRMED, CONFIRMED),
    )
    for row in rows:
        examined += 1
        if row["status"] == CONFIRMED:
            # Self-heal a crash between the status flip and the ledger grant…
            _settle_confirmed(row)
            # …then watch for the confirmed txid falling out of the chain.
            try:
                confirmations = client.confirmations(str(row["txid"]))
            except Exception:  # noqa: BLE001 - an unreachable chain must not undo money
                continue
            if confirmations < threshold:
                apply_reorg(int(row["id"]))
            continue
        if row["expires_at"] <= now():
            # Close the window, but not blind: fold whatever the chain holds
            # for this address first, so a payment made inside the window
            # (watcher down, slow poll) still lands as underpaid — or settles,
            # if it was actually complete — instead of a dishonest "expired,
            # nothing seen". Transfers after the window never credit (D-25).
            try:
                transfers = client.trc20_transfers(row["address"])
            except Exception:  # noqa: BLE001 - closing the window must not hang
                transfers = []
            if transfers:
                apply_observations(row, transfers, lambda txid: _confirmations(client, txid))
                row = database.fetch_one(
                    "SELECT * FROM crypto_invoices WHERE id=?", (int(row["id"]),)
                ) or row
            apply_expiry(row)
            continue
        try:
            transfers = client.trc20_transfers(row["address"])
        except Exception:  # noqa: BLE001 - a chain hiccup must not kill the loop
            continue
        apply_observations(row, transfers, lambda txid: _confirmations(client, txid))
    return examined


def _confirmations(client, txid: str) -> int:
    try:
        return int(client.confirmations(txid))
    except Exception:  # noqa: BLE001 - the poll stays honest with 0, never a guess
        return 0


class ChainWatcher:
    """Background poller. One thread, deliberately: SQLite serialises writes
    anyway and every cycle is idempotent, so overlap buys nothing."""

    def __init__(self, database, client, *, settings: dict | None = None):
        self.database = database
        self.client = client
        self.settings = settings or _settings()
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        if self._thread and self._thread.is_alive():
            return
        self._stop.clear()
        self._thread = threading.Thread(target=self._loop, name="crypto-watcher", daemon=True)
        self._thread.start()

    def stop(self, timeout: float = 5.0) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=timeout)

    def _loop(self) -> None:
        interval = max(10, int(self.settings.get("poll_seconds") or 30))
        while not self._stop.wait(interval):
            try:
                run_watch_cycle(self.database, self.client, settings=self.settings)
            except Exception:  # noqa: BLE001 - never die; retry on the next cycle
                continue


def start_watcher() -> ChainWatcher | None:
    """Build and start the background watcher when this deployment enables
    checkout. Returns ``None`` (and starts no chain traffic at all) when the
    operator has not turned billing.crypto on."""
    if not checkout_enabled():
        return None
    settings = _settings()
    watcher = ChainWatcher(billing.db, _client_from_settings(settings), settings=settings)
    watcher.start()
    return watcher
