from pathlib import Path

from app.core import paths


def test_configured_runtime_root(monkeypatch, tmp_path):
    monkeypatch.setenv("KALIMA_DATA_DIR", str(tmp_path / "runtime"))
    for name in ("data", "temp", "output"):
        assert paths.ensure_dir(name) == tmp_path / "runtime" / name
        assert (tmp_path / "runtime" / name).is_dir()


def test_installed_package_defaults_to_user_directory(monkeypatch, tmp_path):
    monkeypatch.delenv("KALIMA_DATA_DIR", raising=False)
    monkeypatch.setattr(paths, "__file__", str(tmp_path / "site-packages" / "app" / "core" / "paths.py"))
    monkeypatch.setattr(Path, "home", lambda: tmp_path / "home")
    assert paths.ensure_dir("data") == tmp_path / "home" / ".kalima" / "data"
