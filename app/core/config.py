from pathlib import Path

import os
from urllib.parse import urlparse

import yaml


# ============================================================
# Project Configuration
# ============================================================

PROJECT_ROOT = Path(__file__).resolve().parents[2]

CONFIG_FILE = PROJECT_ROOT / "config" / "config.yaml"

# ============================================================
# Single source of truth for the API base URL
# ============================================================
# Every part of the app (CLI, web dashboard, account settings
# page, health check, translation engine) must resolve the
# base URL through config.yaml. This constant is only used as
# a fallback/default when config.yaml has no value yet.
DEFAULT_BASE_URL = "https://api.gapgpt.app/v1"


# ============================================================
# Concurrency ceiling
# ============================================================
# Single source of truth for the parallel translation limit. The translator
# clamps to it, the web API validates against it, and the account settings page
# reports it, so raising the ceiling is a one-line change.
#
# 12 simultaneous chat completions is already aggressive for a single provider
# account. Going higher without a matching tier usually just buys HTTP 429s,
# which cost a round trip plus backoff each time. Raise
# ``requests_per_minute`` in config.yaml first and let the adaptive limiter
# find the real ceiling.
MAX_TRANSLATION_CONCURRENCY = 12


# ============================================================
# Job scheduling
# ============================================================
# How many web translation jobs may run at once, and how many of those slots a
# single account may hold. This is the replacement for the process-wide
# RUN_LOCK that used to serialise every book: the scheduler is fair (round
# robin across users) but capacity is still a deliberate budget, because two
# books mean two pipelines competing for the same CPU and the same provider.
#
# Provider traffic is capped separately by the shared gate
# (``max_concurrency``), so raising this does not multiply open requests; the
# jobs share one ceiling. Raise it when the machine and the provider can
# absorb a second book's worth of chunk work.
MAX_PARALLEL_JOBS_DEFAULT = 2
MAX_PARALLEL_JOBS_CEILING = 4
MAX_JOBS_PER_USER_DEFAULT = 1

# Upload ceiling. The old value was a literal in two request handlers; the
# System tab needs one number both of them read.
MAX_UPLOAD_MB_DEFAULT = 1024
MAX_UPLOAD_MB_CEILING = 4096


def get_scheduler_config():
    """
    Return the job-scheduler settings, with defaults filled in.

    Keys, both under ``translation`` in config.yaml:

        max_parallel_jobs   int   jobs that may run at the same time (1..4)
        max_jobs_per_user   int   how many slots one account may hold

    ``KALIMA_JOB_SLOTS`` and ``KALIMA_JOBS_PER_USER`` override config.yaml,
    which is how the test suite and a container set capacity without editing
    the file. ``max_jobs_per_user`` is clamped to the slot count: a rule that
    one user may hold more slots than exist is not a rule.
    """

    try:
        settings = get_translation_config()
    except (FileNotFoundError, ValueError):
        settings = {}

    def _as_int(value, fallback, minimum=1, maximum=None):
        try:
            parsed = int(value)
        except (TypeError, ValueError):
            return fallback
        parsed = max(minimum, parsed)
        return min(parsed, maximum) if maximum is not None else parsed

    slots = _as_int(
        os.environ.get("KALIMA_JOB_SLOTS") or settings.get("max_parallel_jobs"),
        MAX_PARALLEL_JOBS_DEFAULT,
        maximum=MAX_PARALLEL_JOBS_CEILING,
    )
    per_user = _as_int(
        os.environ.get("KALIMA_JOBS_PER_USER") or settings.get("max_jobs_per_user"),
        MAX_JOBS_PER_USER_DEFAULT,
    )

    return {
        "max_parallel_jobs": slots,
        "max_jobs_per_user": min(per_user, slots),
    }


def get_limits_config() -> dict:
    """Upload limits, with defaults filled in."""
    try:
        config = read_config_safe()
    except (FileNotFoundError, ValueError):
        config = {}
    limits = config.get("limits") or {}
    if not isinstance(limits, dict):
        limits = {}
    try:
        upload_mb = int(limits.get("max_upload_mb", MAX_UPLOAD_MB_DEFAULT))
    except (TypeError, ValueError):
        upload_mb = MAX_UPLOAD_MB_DEFAULT
    upload_mb = max(1, min(upload_mb, MAX_UPLOAD_MB_CEILING))
    return {"max_upload_mb": upload_mb}


def get_upload_limit_bytes() -> int:
    return get_limits_config()["max_upload_mb"] * 1024 * 1024


def get_storage_config() -> dict:
    """Storage behaviour. ``auto_cleanup`` is opt-in: preserving resumable
    state was the historical behaviour and is the safer default."""
    try:
        config = read_config_safe()
    except (FileNotFoundError, ValueError):
        config = {}
    storage = config.get("storage") or {}
    if not isinstance(storage, dict):
        storage = {}
    value = storage.get("auto_cleanup", False)
    if isinstance(value, str):
        value = value.strip().lower() in {"1", "true", "yes", "on"}
    return {"auto_cleanup": bool(value)}


# Account portal low-credit banner. A display threshold only: at or below it
# the portal warns; nothing is blocked and no price is implied.
LOW_BALANCE_CREDITS_DEFAULT = 10


# Phase 3 — crypto checkout. Everything lives under ``billing.crypto`` in
# config.yaml. ``enabled`` is an explicit operator switch: per the execution
# plan it stays false until the watcher is live and one real mainnet
# transaction has been manually verified; ``capabilities.checkout`` mirrors it
# and the whole purchase surface stays hidden while it is false. The xpub is
# the WATCH-ONLY account key (m/44'/195'/0' for TRON) — a private key here
# would violate D-23 and is rejected by the address derivation never signing.
CRYPTO_DEFAULTS = {
    "enabled": False,
    "xpub": "",
    "trongrid_base": "https://api.trongrid.io",
    "usdt_contract": "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t",
    "api_key": "",
    "poll_seconds": 30,
    "confirmations": 19,
}


def get_crypto_config() -> dict:
    """Crypto checkout settings, with defaults filled in.

    Keys, all under ``billing.crypto`` in config.yaml:

        enabled        bool   explicit operator switch (capabilities.checkout)
        xpub           str    watch-only TRON account xpub (D-23)
        trongrid_base  str    chain reader base URL
        usdt_contract  str    USDT-TRC20 contract address
        api_key        str    optional TronGrid API key
        poll_seconds   int    watcher cycle interval
        confirmations  int    confirmations required before granting (19)
    """
    try:
        config = read_config_safe()
    except (FileNotFoundError, ValueError):
        config = {}
    billing = config.get("billing") if isinstance(config, dict) else None
    crypto = (billing or {}).get("crypto") if isinstance(billing, dict) else None
    crypto = crypto if isinstance(crypto, dict) else {}

    def _as_bool(value):
        if isinstance(value, bool):
            return value
        return str(value).strip().lower() in {"1", "true", "yes", "on"}

    resolved = dict(CRYPTO_DEFAULTS)
    resolved["enabled"] = _as_bool(crypto.get("enabled", CRYPTO_DEFAULTS["enabled"]))
    resolved["xpub"] = str(crypto.get("xpub") or "").strip()
    resolved["trongrid_base"] = str(crypto.get("trongrid_base") or CRYPTO_DEFAULTS["trongrid_base"]).rstrip("/") or CRYPTO_DEFAULTS["trongrid_base"]
    resolved["usdt_contract"] = str(crypto.get("usdt_contract") or CRYPTO_DEFAULTS["usdt_contract"]).strip()
    resolved["api_key"] = str(crypto.get("api_key") or "").strip()
    try:
        resolved["poll_seconds"] = max(10, int(crypto.get("poll_seconds") or CRYPTO_DEFAULTS["poll_seconds"]))
    except (TypeError, ValueError):
        resolved["poll_seconds"] = CRYPTO_DEFAULTS["poll_seconds"]
    try:
        resolved["confirmations"] = max(1, int(crypto.get("confirmations") or CRYPTO_DEFAULTS["confirmations"]))
    except (TypeError, ValueError):
        resolved["confirmations"] = CRYPTO_DEFAULTS["confirmations"]
    return resolved


def get_billing_config() -> dict:
    """Wallet threshold for the account portal's low-credit banner.

    ``billing.low_balance_credits`` from config.yaml, defaulting to
    ``LOW_BALANCE_CREDITS_DEFAULT``. The banner itself always points at the
    credit ledger -- a real destination -- never at a purchase flow that does
    not exist yet (phase 3 turns that on with ``capabilities.checkout``).
    """
    config = read_config_safe()
    billing = config.get("billing") if isinstance(config, dict) else None
    if not isinstance(billing, dict):
        billing = {}
    try:
        value = int(billing.get("low_balance_credits", LOW_BALANCE_CREDITS_DEFAULT))
    except (TypeError, ValueError):
        value = LOW_BALANCE_CREDITS_DEFAULT
    return {"low_balance_credits": max(1, value)}


def get_analytics_config() -> dict:
    """Usage-ledger retention.

    ``api_calls`` grows with every provider request, so raw rows are pruned
    after ``analytics.retention_days``. Aggregates are computed on read, not
    stored, so pruning only shortens how far back the page can look.
    """
    try:
        config = read_config_safe()
    except (FileNotFoundError, ValueError):
        config = {}
    analytics = config.get("analytics") or {}
    if not isinstance(analytics, dict):
        analytics = {}
    try:
        days = int(analytics.get("retention_days", 180))
    except (TypeError, ValueError):
        days = 180
    return {"retention_days": max(7, min(days, 3650))}


# ============================================================
# Load Configuration
# ============================================================

def read_config():
    """
    Load application configuration from config.yaml.

    The configuration file is expected to contain settings
    such as API credentials and translation configuration.

    Returns:
        dict: Application configuration.

    Raises:
        FileNotFoundError:
            If config.yaml does not exist.

        ValueError:
            If the configuration file is empty or invalid.
    """

    try:

        with CONFIG_FILE.open(
            "r",
            encoding="utf-8"
        ) as f:

            config = yaml.safe_load(f)

        if config is None:

            raise ValueError(
                "Configuration file is empty."
            )

        if not isinstance(config, dict):

            raise ValueError(
                "Configuration file must contain "
                "a YAML dictionary."
            )

        return config

    except FileNotFoundError:

        print(
            f"Error: {CONFIG_FILE} not found.\n"
            "Please create config/config.yaml "
            "with your API configuration."
        )

        print(
            "\nExample config.yaml content:\n"
            "\n"
            "openai:\n"
            "  api_key: 'your-api-key-here'\n"
            "  base_url: 'https://api.gapgpt.app/v1'\n"
            "\n"
            "translation:\n"
            "  default_model: 'gpt-5.6-luna'\n"
            "  default_from_lang: 'EN'\n"
            "  default_to_lang: 'FA'\n"
            "  default_mode: 'fast'\n"
            "  temperature: 0.2\n"
            "  max_retries: 5\n"
            "  retry_delay: 5\n"
            "  max_retry_delay: 60\n"
            "\n"
            "  # optional: jobs allowed to translate at once (hard cap 4), and\n"
            "  # how many of those slots one account may hold\n"
            "  max_parallel_jobs: 2\n"
            "  max_jobs_per_user: 1"
        )

        raise

    except yaml.YAMLError as e:

        raise ValueError(
            f"Could not parse {CONFIG_FILE}.\n"
            f"YAML error: {e}"
        ) from e


def read_config_safe():
    """
    Same as ``read_config`` but never raises: returns an empty
    dict when config.yaml is missing, empty, or invalid. Used by
    code paths (like the dashboard) that must keep working even
    before the user has configured anything yet.
    """

    try:

        return read_config()

    except (FileNotFoundError, ValueError):

        return {}


def write_config(config):
    """
    Persist ``config`` back to config.yaml, creating the
    ``config/`` directory if it does not exist yet.

    This is the single write path every part of the app must go
    through when it needs to change the API configuration, so
    that the CLI, the web dashboard, and the account settings
    page always agree on one base URL.
    """

    CONFIG_FILE.parent.mkdir(parents=True, exist_ok=True)

    temporary = CONFIG_FILE.with_suffix(".yaml.tmp")
    try:
        with temporary.open("w", encoding="utf-8", newline="\n") as f:
            yaml.safe_dump(config, f, allow_unicode=True, sort_keys=False)
            f.flush()
            os.fsync(f.fileno())
        temporary.replace(CONFIG_FILE)
    finally:
        if temporary.exists():
            temporary.unlink()


def normalize_base_url(value):
    """Normalize and validate an OpenAI-compatible API base URL."""
    base_url = str(value or "").strip()
    if not base_url:
        return DEFAULT_BASE_URL
    if "://" not in base_url:
        base_url = "https://" + base_url
    base_url = base_url.rstrip("/")
    parsed = urlparse(base_url)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        raise ValueError("Base URL باید یک آدرس معتبر با http یا https باشد.")
    if parsed.hostname == "api.gapgpt.app" and not parsed.path.rstrip("/").endswith("/v1"):
        base_url += "/v1"
    return base_url


def update_openai_config(base_url=None, api_key=None):
    """
    Update the ``openai`` section of config.yaml in place and
    return the resulting section.

    ``base_url`` and ``api_key`` are only overwritten when a
    truthy value is passed in, so callers can update just one of
    them (e.g. the dashboard's "test connection" form, which
    lets the user leave the API key blank to keep the existing
    one). If no base URL has ever been set, it defaults to
    ``DEFAULT_BASE_URL`` so every part of the app converges on
    the same address instead of drifting apart.
    """

    config = read_config_safe()

    openai_config = dict(config.get("openai") or {})

    if base_url:

        openai_config["base_url"] = normalize_base_url(base_url)

    elif not openai_config.get("base_url"):

        openai_config["base_url"] = DEFAULT_BASE_URL

    if api_key:

        openai_config["api_key"] = api_key

    config["openai"] = openai_config

    write_config(config)

    return openai_config


# ============================================================
# OpenAI Configuration
# ============================================================

def get_openai_config():
    """
    Return OpenAI-compatible API configuration.

    Returns:
        dict:
            {
                "api_key": "...",
                "base_url": "..."
            }
    """

    config = read_config()

    openai_config = config.get("openai")

    if not openai_config:

        raise ValueError(
            "Missing 'openai' section in config.yaml."
        )

    api_key = openai_config.get("api_key")

    if not api_key:

        raise ValueError(
            "Missing 'openai.api_key' in config.yaml."
        )

    base_url = normalize_base_url(openai_config.get("base_url") or DEFAULT_BASE_URL)

    return {
        "api_key": api_key,
        "base_url": base_url
    }


# ============================================================
# Translation Configuration
# ============================================================

def get_translation_config():
    """
    Return translation configuration.

    Returns:
        dict: Translation settings.
    """

    config = read_config()

    translation_config = config.get(
        "translation",
        {}
    )

    return translation_config


# ============================================================

# Chunking. The defaults here describe the *old* behaviour, because turning this
# on changes every chunk boundary in every book and that is not a decision to make
# by default in someone's working install.

SEMANTIC_CHUNKING_DEFAULT = False
CHUNK_MAX_TOKENS_DEFAULT = 1200
CHUNK_CONTEXT_WINDOW_DEFAULT = 2


def get_chunking_config():
    """
    Return the chunking settings, with defaults filled in.

    Keys, all under ``translation`` in config.yaml:

        semantic_chunking   bool     use the paragraph-first chunker
        chunk_max_tokens    int      budget per chunk, in estimated tokens
        chunk_context_window int     preceding blocks of context to send

    Why a flag at all: chunks are identified by position -- ``chunk-0``,
    ``chunk-1`` -- and a saved translation is keyed by that id. Changing the
    chunker changes what ``chunk-7`` *is*, so a job resumed after the change
    would keep some translations and redo others, and the output book would mix
    two different segmentations. This has to be a deliberate switch, taken with
    the job history in mind.
    """

    settings = get_translation_config()

    def _as_bool(value, fallback):
        if value is None:
            return fallback
        if isinstance(value, bool):
            return value
        return str(value).strip().lower() in {"1", "true", "yes", "on"}

    def _as_int(value, fallback, minimum=0):
        try:
            parsed = int(value)
        except (TypeError, ValueError):
            return fallback
        return max(minimum, parsed)

    return {
        "semantic_chunking": _as_bool(
            settings.get("semantic_chunking"),
            SEMANTIC_CHUNKING_DEFAULT,
        ),
        "chunk_max_tokens": _as_int(
            settings.get("chunk_max_tokens"),
            CHUNK_MAX_TOKENS_DEFAULT,
            minimum=100,
        ),
        "chunk_context_window": _as_int(
            settings.get("chunk_context_window"),
            CHUNK_CONTEXT_WINDOW_DEFAULT,
        ),
    }



# ============================================================
#
# PDF text fast path. When a PDF already carries a text layer, extracting it
# locally costs nothing and lets the PDF ride the same chunker and translation
# memory as EPUB. Default is on: it only ever replaces paid vision calls for
# text that is already in the file, and the vision path remains the fallback
# for image-only scans.

# PDF OCR pre-layer (phase 2). When a PDF has no usable text layer, OCRmyPDF
# can build one locally for free. "auto" means: run it when the tools are
# actually installed, otherwise skip silently and keep the vision fallback.
# "on" forces the attempt (still degrades safely when tools are missing),
# "off" disables it entirely.
PDF_TEXT_FASTPATH_DEFAULT = True

PDF_OCR_DEFAULT = "auto"

# Phase 3 -- per-page routing. ``layout: auto`` turns on column/footnote aware
# extraction; ``off`` restores the phase 2 text exactly. The quality gate only
# ever downgrades OCR output to the vision path, so it is safe to leave on.
PDF_LAYOUT_DEFAULT = "auto"
PDF_QUALITY_GATE_DEFAULT = True
PDF_MIN_PAGE_CHARS_DEFAULT = 50
PDF_MAX_GARBAGE_RATIO_DEFAULT = 0.35
PDF_VISION_FALLBACK_DEFAULT = "page"
PDF_OCR_PAGES_THRESHOLD_DEFAULT = 0.3


def get_pdf_config():
    """Return PDF pipeline settings, with defaults filled in.

    Keys, all under ``pdf`` in config.yaml:

        text_fastpath   bool   extract text locally instead of vision calls
        ocr             str    "auto" | "on" | "off" -- local OCR for scans
        ocr_language    str    Tesseract code to force, else derived from source
        ocr_timeout     int    seconds before OCR is abandoned for vision
        layout          str    "auto" | "on" | "off" -- column/footnote order
        quality_gate    bool   reject garbage OCR text before translation
        min_page_chars  int    chars below which a page carries no usable text
        max_garbage_ratio float share of symbol/control chars allowed in a page
        vision_fallback str    "page" | "file" -- scope of the vision fallback
        ocr_pages_threshold float scan share below which OCR runs on --pages
    """

    config = read_config()

    pdf_config = config.get("pdf", {})

    def _as_bool(value, fallback):
        if value is None:
            return fallback
        if isinstance(value, bool):
            return value
        return str(value).strip().lower() in {"1", "true", "yes", "on"}

    def _as_int(value, fallback, minimum=0):
        try:
            parsed = int(value)
        except (TypeError, ValueError):
            return fallback
        return max(minimum, parsed)

    def _as_float(value, fallback, minimum=0.0, maximum=None):
        try:
            parsed = float(value)
        except (TypeError, ValueError):
            return fallback
        parsed = max(minimum, parsed)
        if maximum is not None:
            parsed = min(maximum, parsed)
        return parsed

    ocr_mode = pdf_config.get("ocr")
    if ocr_mode is None:
        ocr_mode = PDF_OCR_DEFAULT
    ocr_mode = str(ocr_mode).strip().lower()
    if ocr_mode not in {"auto", "on", "off"}:
        ocr_mode = PDF_OCR_DEFAULT

    ocr_language = pdf_config.get("ocr_language")
    ocr_language = str(ocr_language).strip() if ocr_language else None

    layout = pdf_config.get("layout")
    layout = str(layout).strip().lower() if layout is not None else PDF_LAYOUT_DEFAULT
    if layout not in {"auto", "on", "off"}:
        layout = PDF_LAYOUT_DEFAULT

    vision_fallback = pdf_config.get("vision_fallback")
    if vision_fallback is None:
        vision_fallback = PDF_VISION_FALLBACK_DEFAULT
    vision_fallback = str(vision_fallback).strip().lower()
    if vision_fallback not in {"page", "file"}:
        vision_fallback = PDF_VISION_FALLBACK_DEFAULT

    return {
        "text_fastpath": _as_bool(
            pdf_config.get("text_fastpath"),
            PDF_TEXT_FASTPATH_DEFAULT,
        ),
        "ocr": ocr_mode,
        "ocr_language": ocr_language,
        "ocr_timeout": _as_int(pdf_config.get("ocr_timeout"), 1800, minimum=30),
        "layout": layout,
        "quality_gate": _as_bool(
            pdf_config.get("quality_gate"),
            PDF_QUALITY_GATE_DEFAULT,
        ),
        "min_page_chars": _as_int(
            pdf_config.get("min_page_chars"),
            PDF_MIN_PAGE_CHARS_DEFAULT,
            minimum=1,
        ),
        "max_garbage_ratio": _as_float(
            pdf_config.get("max_garbage_ratio"),
            PDF_MAX_GARBAGE_RATIO_DEFAULT,
            minimum=0.0,
            maximum=1.0,
        ),
        "vision_fallback": vision_fallback,
        "ocr_pages_threshold": _as_float(
            pdf_config.get("ocr_pages_threshold"),
            PDF_OCR_PAGES_THRESHOLD_DEFAULT,
            minimum=0.0,
            maximum=1.0,
        ),
    }
