"""Reader section: chapters, chapter HTML, settings, glossary, isolation.

The reader only ever reads a finished EPUB output. These tests seed one real
translated EPUB into an in-memory job and drive the read endpoints, so the
spine walk, the HTML sanitiser and the per-user settings write are exercised
through the same path the browser uses.
"""
from __future__ import annotations

import zipfile
from pathlib import Path

from app import web
from tests.integration.conftest import make_user


def _translated_epub(path: Path) -> None:
    with zipfile.ZipFile(path, "w") as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        archive.writestr(
            "META-INF/container.xml",
            '<container><rootfile full-path="OEBPS/content.opf"/></container>',
        )
        archive.writestr(
            "OEBPS/content.opf",
            '<package><manifest>'
            '<item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/>'
            '<item id="c2" href="c2.xhtml" media-type="application/xhtml+xml"/>'
            '</manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>',
        )
        archive.writestr(
            "OEBPS/c1.xhtml",
            '<html><head><title>فصل اول</title><script>alert(1)</script></head>'
            '<body><h1>سلام</h1><p dir="rtl">متن فارسی <strong>English</strong></p>'
            '<a href="javascript:alert(1)">bad</a></body></html>',
        )
        archive.writestr(
            "OEBPS/c2.xhtml",
            '<html><head><title>Chapter Two</title></head><body><h1>Chapter Two</h1><p>Hello</p></body></html>',
        )


def _reader_job(tmp: Path, user_id: int, job_id: str = "reader-job") -> web.Job:
    output = tmp / f"{job_id}.epub"
    _translated_epub(output)
    job = web.Job(
        job_id, "book.epub", tmp / "book.epub", "epub", output.stat().st_size, {},
        "EN", "FA", "gpt-5.6-luna", "fast", status="completed", user_id=user_id,
        output_path=output,
    )
    web.JOBS[job_id] = job
    return job


def test_chapters_are_listed_from_the_spine(api, db, user, tmp):
    uid, token = user
    _reader_job(tmp, uid)
    response = api.get("/api/reader/reader-job/chapters", token=token)
    assert response.status == 200
    assert [item["title"] for item in response.json["items"]] == ["فصل اول", "Chapter Two"]


def test_chapter_html_is_sanitised(api, db, user, tmp):
    uid, token = user
    _reader_job(tmp, uid)
    response = api.get("/api/reader/reader-job/chapters/0", token=token)
    assert response.status == 200
    html = response.json["html"]
    assert "سلام" in html
    assert "script" not in html
    assert "javascript:" not in html


def test_blocks_need_original_chapter_data(api, db, user, tmp):
    uid, token = user
    _reader_job(tmp, uid)
    response = api.get("/api/reader/reader-job/chapters/0/blocks", token=token)
    assert response.status == 404


def test_reader_glossary_is_empty_without_a_snapshot(api, db, user, tmp):
    uid, token = user
    _reader_job(tmp, uid)
    response = api.get("/api/reader/reader-job/glossary", token=token)
    assert response.status == 200
    assert response.json["items"] == []


def test_reader_settings_partial_write_is_flat(api, db, user):
    _, token = user
    defaults = api.get("/api/reader/settings", token=token)
    assert defaults.status == 200
    assert defaults.json["value"]["reading_font_size"] == 18

    saved = api.put("/api/reader/settings", token=token, body={"reading_font_size": 22})
    assert saved.status == 200
    assert saved.json["value"]["reading_font_size"] == 22

    # A wrapped body is the documented footgun: it must not silently "save".
    api.put("/api/reader/settings", token=token, body={"value": {"reading_font_size": 30}})
    assert api.get("/api/reader/settings", token=token).json["value"]["reading_font_size"] == 22


def test_reader_settings_clamps_out_of_range(api, db, user):
    _, token = user
    response = api.put("/api/reader/settings", token=token, body={"reading_font_size": 99})
    assert response.status == 200
    assert response.json["value"]["reading_font_size"] == 30


def test_reader_is_scoped_to_the_owner(api, db, tmp):
    uid_a, token_a = make_user(db, "reader-a@example.com")
    _, token_b = make_user(db, "reader-b@example.com")
    _reader_job(tmp, uid_a)
    assert api.get("/api/reader/reader-job/chapters", token=token_a).status == 200
    assert api.get("/api/reader/reader-job/chapters", token=token_b).status == 404


def test_missing_asset_is_a_clean_404(api, db, user, tmp):
    uid, token = user
    _reader_job(tmp, uid)
    assert api.get("/reader/reader-job/asset/missing.png").status == 404
