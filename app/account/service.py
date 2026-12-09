"""Per-user persistence services for the product account portal.

Every public function takes a ``user_id`` (default 1 keeps the old local
tests and the single-user fallback working). The account row is the billing
owner; domain tables are filtered by the same user id, never by "the first
row in the table".

Account ↔ user contract (Phase 0, decision D-03)
------------------------------------------------
``accounts.user_id`` is a strict one-to-one link to ``users.id`` and is
enforced by the partial unique index ``idx_accounts_user_id``. The financial
tables (``billing_transactions``, ``translation_orders``, ``business_requests``,
``account_api_keys``) therefore carry only ``account_id``: a user reaches their
rows by resolving ``account_id(user_id)`` first, and every query filters on that
resolved id. This is the documented product contract until a real team/workspace
model adds ``user_id`` to those tables. The client never supplies an
``account_id`` or ``user_id`` -- it is always derived from the server session.
"""
from __future__ import annotations

import hashlib
import secrets
from datetime import datetime, timezone

from app.storage.database import db, DEFAULT_FREE_CREDITS

UTC = timezone.utc
FREE_CREDITS = DEFAULT_FREE_CREDITS
PLANS = {
    "free": {"name_fa": "رایگان", "name_en": "Free", "monthly_price": 0, "features": ["translation", "library"]},
    "pro": {"name_fa": "حرفه‌ای", "name_en": "Pro", "monthly_price": 19, "features": ["translation", "library", "glossary", "memory", "marketplace"]},
    "publisher": {"name_fa": "ناشر", "name_en": "Publisher", "monthly_price": 79, "features": ["pro", "team", "publisher_dashboard", "priority"]},
    "enterprise": {"name_fa": "سازمانی", "name_en": "Enterprise", "monthly_price": None, "features": ["publisher", "on_premise", "sso", "audit", "sla"]},
}


def now() -> str:
    return datetime.now(UTC).isoformat()


def ensure_account(user_id: int = 1) -> dict:
    """Return the billing account for ``user_id``, creating it if needed.

    The legacy single account is adopted by the first user during migration.
    New users get a small free balance so the credit gate is meaningful
    without making a fresh hosted account unusable before checkout exists.
    """
    try:
        uid = int(user_id)
    except (TypeError, ValueError):
        uid = 1
    row = db.fetch_one("SELECT * FROM accounts WHERE user_id=?", (uid,))
    if row:
        return row
    user = db.fetch_one("SELECT * FROM users WHERE id=?", (uid,))
    timestamp = now()
    display = (user or {}).get("display_name") or "KALIMA User"
    email = (user or {}).get("email") or ""
    account_id = db.execute(
        "INSERT INTO accounts(user_id,display_name,email,locale,plan,credit_balance,created_at,updated_at)"
        " VALUES (?,?,?,'fa','free',?,?,?)",
        (uid, str(display)[:100], str(email)[:180], FREE_CREDITS, timestamp, timestamp),
    )
    # E-1: the starting balance must have a ledger row, or the portal's
    # "opening + Σ credits == balance" invariant is broken from day one.
    db.execute(
        "INSERT INTO billing_transactions(account_id,kind,reference_id,amount_usd,credits,status,created_at)"
        " VALUES (?, 'opening', '', 0, ?, 'committed', ?)",
        (account_id, FREE_CREDITS, timestamp),
    )
    return db.fetch_one("SELECT * FROM accounts WHERE id=?", (account_id,)) or {}


def account_id(user_id: int = 1) -> int:
    return int(ensure_account(user_id)["id"])


def account_overview(user_id: int = 1) -> dict:
    uid = int(user_id)
    account = ensure_account(uid)
    aid = int(account["id"])
    # Phase 0-2: the verification badge reads this. ``users`` owns the flag
    # (the accounts mirror never carries it), so it is joined here rather than
    # guessed from the mirror.
    identity = db.fetch_one("SELECT email_verified FROM users WHERE id=?", (uid,)) or {}
    account = {**account, "email_verified": bool(identity.get("email_verified"))}
    counts = {
        "books": (db.fetch_one("SELECT COUNT(*) AS count FROM library_books WHERE user_id=? AND archived=0", (uid,)) or {"count": 0})["count"],
        "jobs": (db.fetch_one("SELECT COUNT(*) AS count FROM jobs WHERE user_id=?", (uid,)) or {"count": 0})["count"],
        "completed_jobs": (db.fetch_one("SELECT COUNT(*) AS count FROM jobs WHERE user_id=? AND status='completed'", (uid,)) or {"count": 0})["count"],
        "glossaries": (db.fetch_one("SELECT COUNT(*) AS count FROM glossaries WHERE user_id=?", (uid,)) or {"count": 0})["count"],
        "memory_entries": (db.fetch_one("SELECT COUNT(*) AS count FROM translation_memory WHERE user_id=?", (uid,)) or {"count": 0})["count"],
        "api_keys": (db.fetch_one("SELECT COUNT(*) AS count FROM account_api_keys WHERE account_id=? AND revoked_at IS NULL", (aid,)) or {"count": 0})["count"],
        "open_orders": (db.fetch_one("SELECT COUNT(*) AS count FROM translation_orders WHERE account_id=? AND status NOT IN ('completed','cancelled')", (aid,)) or {"count": 0})["count"],
    }
    # D-01/E-5: no server-wide backup facts in a per-user portal. The admin
    # download route stays; the portal must not imply the user owns a backup.
    # The transaction list moved to the paginated `/api/account/ledger`; keeping
    # a second, unpaginated copy here would only bloat the portal payload.
    return {"account": account, "plan": PLANS.get(account.get("plan", "free"), PLANS["free"]), "counts": counts}


def capabilities() -> dict:
    """Server-owned flags for actions that genuinely work in this build.

    The UI builds a button only when its flag is ``true``; a ``false`` flag
    means the feature is hidden, never shown disabled. See section H of the
    execution plan. Only flags backed by a real, tested endpoint may be true.
    """
    return {
        "ledger": True,
        # Phase 0-4 (D-20): the keys section exists (create/revoke work) but
        # nothing it displays claims real authentication until Bearer lands in
        # phase 5. A deployment that wants the section gone entirely flips
        # this one flag.
        "api_keys": True,
        "checkout": False,
        "orders": False,
        "marketplace_purchase": False,
        "mfa": False,
        "notifications": False,
        # Full account-data export (Phase 4) is not built yet; only the
        # pre-existing translation-memory export exists, which is a different
        # feature. Keep this off until `/api/account/export` exists.
        "data_export": False,
        "account_delete": False,
        "per_user_backup": False,
    }


def ledger(user_id: int = 1, *, cursor: int | None = None, limit: int = 25,
           date_from: str = "", date_to: str = "", kind: str = "") -> dict:
    """One page of this account's credit ledger, newest first.

    Cursor pagination on the row id, never OFFSET: the table only grows, so an
    offset page would slow down over time. Every read is scoped to the caller's
    ``account_id`` -- the client never supplies it.
    """
    aid = account_id(user_id)
    try:
        size = max(1, min(100, int(limit)))
    except (TypeError, ValueError):
        size = 25
    clauses = ["account_id=?"]
    params: list = [aid]
    if cursor is not None:
        try:
            clauses.append("id < ?")
            params.append(int(cursor))
        except (TypeError, ValueError):
            pass
    if date_from:
        clauses.append("created_at >= ?")
        params.append(str(date_from))
    if date_to:
        clauses.append("created_at <= ?")
        params.append(str(date_to))
    if kind:
        clauses.append("kind = ?")
        params.append(str(kind)[:40])
    where = " AND ".join(clauses)
    rows = db.fetch_all(
        "SELECT id,kind,reference_id,amount_usd,credits,status,created_at"
        f" FROM billing_transactions WHERE {where} ORDER BY id DESC LIMIT ?",
        tuple(params) + (size + 1,),
    )
    has_more = len(rows) > size
    items = rows[:size]
    next_cursor = items[-1]["id"] if has_more and items else None
    return {"items": items, "next_cursor": next_cursor}


def usage_summary(user_id: int = 1, *, date_from: str = "", date_to: str = "",
                  group: str = "day") -> dict:
    """Aggregate provider usage for this user from ``api_calls``.

    Returns token/cost totals grouped by day, model or stage. No book text or
    request payload is ever included -- only counts and money. If the source
    table has no rows for this user, ``has_data`` is false and the UI shows an
    empty state instead of a misleading zero.
    """
    uid = int(user_id)
    group = group if group in {"day", "model", "stage"} else "day"
    column = {"day": "substr(started_at,1,10)", "model": "model", "stage": "stage"}[group]
    clauses = ["user_id=?"]
    params: list = [uid]
    if date_from:
        clauses.append("started_at >= ?")
        params.append(str(date_from))
    if date_to:
        clauses.append("started_at <= ?")
        params.append(str(date_to))
    where = " AND ".join(clauses)
    rows = db.fetch_all(
        f"SELECT {column} AS bucket, COUNT(*) AS calls,"
        " COALESCE(SUM(input_tokens),0) AS input_tokens,"
        " COALESCE(SUM(output_tokens),0) AS output_tokens,"
        " COALESCE(SUM(cost_usd),0) AS cost_usd,"
        " COALESCE(MIN(price_known),1) AS price_known"
        f" FROM api_calls WHERE {where} GROUP BY bucket ORDER BY bucket DESC LIMIT 366",
        tuple(params),
    )
    totals = db.fetch_one(
        "SELECT COUNT(*) AS calls,"
        " COALESCE(SUM(input_tokens),0) AS input_tokens,"
        " COALESCE(SUM(output_tokens),0) AS output_tokens,"
        " COALESCE(SUM(cost_usd),0) AS cost_usd,"
        " COALESCE(MIN(price_known),1) AS price_known"
        f" FROM api_calls WHERE {where}",
        tuple(params),
    ) or {"calls": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0, "price_known": 1}
    return {"group": group, "items": rows, "has_data": bool(totals["calls"]), "totals": totals}


def update_account(payload: dict, user_id: int = 1) -> dict:
    """Write the profile with one identity, one email rule, one language.

    Phase 0-2: the display name has exactly one source -- ``users`` -- and
    ``accounts`` mirrors it in the same pass, so the portal, the login flow
    and the menu can never disagree. The email on this route is read-only:
    identity changes go through ``POST /api/account/email/change`` where the
    address is proven by a code (D-17). Phase 0-3 (D-18): a locale change is
    mirrored into ``preferences.general.language``, the official source, so
    the two stores cannot drift.
    """
    from app.auth.service import normalize_email
    from app.preferences.service import get_preferences, save_preferences

    uid = int(user_id)
    display_name = str(payload.get("display_name", "")).strip()[:100]
    email = str(payload.get("email", "")).strip()[:180]
    organization = str(payload.get("organization", "")).strip()[:160]
    locale = str(payload.get("locale", "fa")).lower()
    if not display_name:
        raise ValueError("Display name is required.")
    if locale not in {"fa", "en"}:
        raise ValueError("Unsupported locale.")
    user = db.fetch_one("SELECT email FROM users WHERE id=?", (uid,))
    user_email = str((user or {}).get("email") or "")
    account_row = db.fetch_one("SELECT email FROM accounts WHERE user_id=?", (uid,))
    account_email = str((account_row or {}).get("email") or "")
    if email and email != user_email and email != account_email:
        # The form only edits name, organization and language; a different
        # address means someone tried to change the identity here.
        raise ValueError("برای تغییر ایمیل از مسیر تأیید استفاده کنید.")
    if normalize_email(email or user_email) != user_email and user_email:
        # The stored profile email must never disagree with the login email;
        # heal the mirror instead of writing a second identity.
        email = user_email
    timestamp = now()
    db.execute(
        "UPDATE users SET display_name=?, updated_at=? WHERE id=?",
        (display_name, timestamp, uid),
    )
    db.execute(
        "UPDATE accounts SET display_name=?,email=?,organization=?,locale=?,updated_at=? WHERE user_id=?",
        (display_name, email or user_email, organization, locale, timestamp, uid),
    )
    preference = get_preferences(uid)
    if str(preference.get("general", {}).get("language")) != locale:
        save_preferences(uid, {"general": {"language": locale}})
    return ensure_account(uid)


def plans_catalog() -> list[dict]:
    return [{"id": plan_id, **data} for plan_id, data in PLANS.items()]


def credit_packages() -> list[dict]:
    return db.fetch_all("SELECT * FROM credit_packages WHERE active=1 ORDER BY credits")


def start_checkout(kind: str, reference_id: str, user_id: int = 1) -> dict:
    if kind == "credits":
        item = db.fetch_one("SELECT * FROM credit_packages WHERE id=? AND active=1", (reference_id,))
        if not item:
            raise LookupError("Credit package not found.")
        amount, credits = float(item["price_usd"]), int(item["credits"] * (100 + item["bonus_percent"]) / 100)
    elif kind == "marketplace":
        item = db.fetch_one("SELECT * FROM marketplace_items WHERE id=? AND active=1", (reference_id,))
        if not item:
            raise LookupError("Marketplace item not found.")
        amount, credits = float(item["price_usd"]), 0
    elif kind == "plan":
        item = PLANS.get(reference_id)
        if not item:
            raise LookupError("Plan not found.")
        amount, credits = float(item["monthly_price"] or 0), 0
    else:
        raise ValueError("Unsupported checkout type.")
    transaction_id = db.execute(
        "INSERT INTO billing_transactions(account_id,kind,reference_id,amount_usd,credits,status,created_at)"
        " VALUES (?,?,?,?,?,?,?)",
        (account_id(user_id), kind, reference_id, amount, credits, "pending", now()),
    )
    return {"id": transaction_id, "status": "pending", "amount_usd": amount, "message": "Checkout created. Connect a payment provider before production billing."}


def api_keys(user_id: int = 1) -> list[dict]:
    # Phase 0-4 (D-20): ``last_used_at`` is never written until Bearer
    # enforcement lands in phase 5, so it is not selected -- a column that is
    # always NULL would invite the UI to show a fake "never used" fact.
    return db.fetch_all(
        "SELECT id,name,token_prefix,scopes,created_at,revoked_at"
        " FROM account_api_keys WHERE account_id=? ORDER BY id DESC",
        (account_id(user_id),),
    )


def create_api_key(name: str, scopes: str = "translate:write jobs:read", user_id: int = 1) -> dict:
    name = str(name).strip()[:80]
    if not name:
        raise ValueError("API key name is required.")
    token = "jbt_live_" + secrets.token_urlsafe(32)
    digest = hashlib.sha256(token.encode("utf-8")).hexdigest()
    key_id = db.execute(
        "INSERT INTO account_api_keys(account_id,name,token_prefix,token_hash,scopes,created_at)"
        " VALUES (?,?,?,?,?,?)",
        (account_id(user_id), name, token[:16], digest, scopes[:200], now()),
    )
    return {"id": key_id, "name": name, "token": token, "token_prefix": token[:16], "scopes": scopes}


def revoke_api_key(key_id: int, user_id: int = 1) -> None:
    db.execute(
        "UPDATE account_api_keys SET revoked_at=? WHERE id=? AND account_id=?",
        (now(), key_id, account_id(user_id)),
    )


def marketplace(kind: str = "", user_id: int = 1) -> list[dict]:
    params: tuple = (account_id(user_id),)
    where = ""
    if kind:
        where = "AND m.kind=?"
        params = (account_id(user_id), kind)
    return db.fetch_all(f"""SELECT m.*, CASE WHEN a.item_id IS NULL THEN 0 ELSE 1 END AS installed
        FROM marketplace_items m LEFT JOIN account_marketplace a ON a.item_id=m.id AND a.account_id=?
        WHERE m.active=1 {where} ORDER BY m.featured DESC,m.rating DESC""", params)


def install_marketplace_item(item_id: str, user_id: int = 1) -> dict:
    item = db.fetch_one("SELECT * FROM marketplace_items WHERE id=? AND active=1", (item_id,))
    if not item:
        raise LookupError("Marketplace item not found.")
    if float(item["price_usd"]) > 0:
        return start_checkout("marketplace", item_id, user_id)
    db.execute(
        "INSERT OR IGNORE INTO account_marketplace(account_id,item_id,installed_at) VALUES (?,?,?)",
        (account_id(user_id), item_id, now()),
    )
    db.execute("UPDATE marketplace_items SET installs=installs+1 WHERE id=?", (item_id,))
    return {"status": "installed", "item_id": item_id}


def orders(user_id: int = 1) -> list[dict]:
    return db.fetch_all(
        "SELECT * FROM translation_orders WHERE account_id=? ORDER BY id DESC",
        (account_id(user_id),),
    )


def create_order(payload: dict, user_id: int = 1) -> dict:
    title = str(payload.get("title", "")).strip()[:200]
    service_type = str(payload.get("service_type", "specialized")).strip()[:40]
    source_language = str(payload.get("source_language", "EN")).strip().upper()[:12]
    target_language = str(payload.get("target_language", "FA")).strip().upper()[:12]
    if not title:
        raise ValueError("Order title is required.")
    timestamp = now()
    order_id = db.execute("""INSERT INTO translation_orders(account_id,title,service_type,source_language,target_language,word_count,budget_usd,deadline,notes,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""", (account_id(user_id), title, service_type, source_language, target_language, max(0, int(payload.get("word_count", 0))), max(0, float(payload.get("budget_usd", 0))), str(payload.get("deadline", ""))[:30] or None, str(payload.get("notes", ""))[:2000], "submitted", timestamp, timestamp))
    return db.fetch_one("SELECT * FROM translation_orders WHERE id=?", (order_id,)) or {}


def create_business_request(payload: dict, user_id: int = 1) -> dict:
    request_type = str(payload.get("request_type", "enterprise")).strip()[:40]
    contact_name = str(payload.get("contact_name", "")).strip()[:120]
    email = str(payload.get("email", "")).strip()[:180]
    if request_type not in {"enterprise", "publisher", "author", "api"}:
        raise ValueError("Unsupported request type.")
    if not contact_name or not email:
        raise ValueError("Contact name and email are required.")
    request_id = db.execute(
        "INSERT INTO business_requests(account_id,request_type,company_name,contact_name,email,details,status,created_at)"
        " VALUES (?,?,?,?,?,?,?,?)",
        (account_id(user_id), request_type, str(payload.get("company_name", ""))[:160], contact_name, email, str(payload.get("details", ""))[:3000], "new", now()),
    )
    return {"id": request_id, "status": "new"}


def publisher_overview(user_id: int = 1) -> dict:
    uid = int(user_id)
    languages = db.fetch_all(
        "SELECT target_language AS language,COUNT(*) AS jobs FROM jobs"
        " WHERE user_id=? GROUP BY target_language ORDER BY jobs DESC",
        (uid,),
    )
    return {
        "books": (db.fetch_one("SELECT COUNT(*) AS count FROM library_books WHERE user_id=? AND archived=0", (uid,)) or {"count": 0})["count"],
        "active_projects": (db.fetch_one("SELECT COUNT(*) AS count FROM jobs WHERE user_id=? AND status IN ('queued','running','paused')", (uid,)) or {"count": 0})["count"],
        "delivered": (db.fetch_one("SELECT COUNT(*) AS count FROM jobs WHERE user_id=? AND status='completed'", (uid,)) or {"count": 0})["count"],
        "estimated_spend": (db.fetch_one("SELECT COALESCE(SUM(estimated_cost),0) AS total FROM jobs WHERE user_id=?", (uid,)) or {"total": 0})["total"],
        "languages": languages,
    }
