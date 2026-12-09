from datetime import datetime, timezone
import os
from pathlib import Path


UTC = timezone.utc


# ============================================================
# Directory Management
# ============================================================

def ensure_dir(name):
    """
    Create a runtime directory under the configured or default data root.

    Parameters:
        name: Name of the directory to create.

    Returns:
        Path object pointing to the created/existing directory.
    """

    configured_root = os.environ.get("KALIMA_DATA_DIR")
    package_root = Path(__file__).resolve().parent.parent.parent
    if configured_root:
        root = Path(configured_root).expanduser().resolve()
    elif (package_root / "pyproject.toml").is_file():
        root = package_root
    else:
        root = Path.home() / ".kalima"
    dir_path = root / name

    dir_path.mkdir(
        parents=True,
        exist_ok=True
    )

    return dir_path


# ============================================================
# Job ID
# ============================================================

def create_job_id(
    input_epub_path,
    from_lang,
    to_lang,
    model,
    timestamp=None
):
    """
    Create a unique job ID based on input parameters
    and timestamp.
    """

    if timestamp is None:
        timestamp = datetime.now(UTC).strftime(
            "%Y%m%d_%H%M%S"
        )

    base_name = Path(
        input_epub_path
    ).stem

    return (
        f"{base_name}_"
        f"{from_lang}_"
        f"{to_lang}_"
        f"{model}_"
        f"{timestamp}"
    )


# ============================================================
# Temporary Job Structure
# ============================================================

def ensure_temp_structure(job_id):
    """
    Create and return paths for all temporary job files.
    """

    temp_dir = ensure_dir("temp")

    job_dir = temp_dir / job_id

    job_dir.mkdir(
        parents=True,
        exist_ok=True
    )

    paths = {
        "job_dir": job_dir,

        "state_file":
            job_dir / "job_state.json",

        "chunks_file":
            job_dir / "chunks.json",

        "translations_file":
            job_dir / "translations.json",

        "progress_log":
            job_dir / "progress.log",

        "events_log":
            job_dir / "events.jsonl",
        "system_prompt_file":
            job_dir / "system_prompt.txt",

        # Phase 3 PDF routing. ``page_plan.json`` is the per-page decision, kept
        # so a resumed job does not re-profile or re-OCR; ``pages.json`` is the
        # run report (source, chars, quality) for debugging and cost accounting.
        "page_plan_file":
            job_dir / "page_plan.json",

        "pages_report_file":
            job_dir / "pages.json",
    }

    return paths
