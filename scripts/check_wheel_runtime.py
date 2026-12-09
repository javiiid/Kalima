"""Verify runtime paths in a non-editable wheel installation.

Run this with the installed wheel's interpreter and Python's -I flag.
"""
import os
import subprocess
import sys
import sysconfig
from pathlib import Path
from tempfile import TemporaryDirectory


def check_paths(root: Path) -> None:
    import app

    installed = Path(sysconfig.get_path("purelib")).resolve()
    assert Path(app.__file__).resolve().is_relative_to(installed)

    os.environ["KALIMA_DATA_DIR"] = str(root)
    os.environ.pop("KALIMA_DB_PATH", None)

    from app import web
    from app.core.paths import ensure_temp_structure
    from app.core.structured_logging import get_app_logger
    from app.storage.database import db

    assert db.path == root / "data" / "kalima.db"
    assert db.path.is_file()
    assert web.user_upload_dir(42) == root / "data" / "uploads" / "42"
    assert web.user_output_dir(42) == root / "output" / "web" / "42"
    assert ensure_temp_structure("smoke")["job_dir"] == root / "temp" / "smoke"
    logger = get_app_logger()
    assert logger.path == root / "data" / "logs" / "app.jsonl"
    logger.emit("wheel_smoke")
    assert logger.path.is_file()


def main() -> None:
    # The child exits and releases SQLite handles before Windows cleans up.
    with TemporaryDirectory(prefix="kalima-wheel-") as directory:
        subprocess.run([sys.executable, "-I", str(Path(__file__).resolve()), directory], check=True)
    print("Installed wheel runtime paths verified.")


if __name__ == "__main__":
    if len(sys.argv) == 2:
        check_paths(Path(sys.argv[1]).resolve())
    else:
        main()
