"""Quick-convert section: no-LLM file conversion and its downloads.

``/api/convert`` is the side door that turns an uploaded book into other
formats without spending provider credit. It has its own upload, its own
registry and its own download guard, so it gets its own end-to-end test.
"""
from __future__ import annotations

from tests.integration.conftest import make_user


def test_convert_txt_to_json_and_markdown(api, db, user):
    _, token = user
    response = api.upload(
        "/api/convert",
        fields={"convert_outputs": "json_segments,markdown"},
        files={"convert_book": ("sample.txt", b"First paragraph.\n\nSecond paragraph.\n")},
        token=token,
    )
    assert response.status == 201, response.body
    convert_id = response.json["id"]
    names = {version["name"] for version in response.json["versions"]}
    assert {"json_segments", "markdown"} <= names

    json_download = api.get(f"/downloads/convert/{convert_id}/json_segments", token=token)
    assert json_download.status == 200
    assert json_download.body

    markdown_download = api.get(f"/downloads/convert/{convert_id}/markdown", token=token)
    assert markdown_download.status == 200
    assert b"First paragraph" in markdown_download.body


def test_convert_rejects_unsupported_extension(api, db, user):
    _, token = user
    response = api.upload(
        "/api/convert",
        fields={"convert_outputs": "markdown"},
        files={"convert_book": ("book.docx", b"not really a docx")},
        token=token,
    )
    assert response.status == 400


def test_convert_requires_at_least_one_format(api, db, user):
    _, token = user
    response = api.upload(
        "/api/convert",
        fields={},
        files={"convert_book": ("sample.txt", b"Hello.\n")},
        token=token,
    )
    assert response.status == 400


def test_convert_output_is_scoped_to_the_owner(api, db):
    _, token_a = make_user(db, "conv-a@example.com")
    _, token_b = make_user(db, "conv-b@example.com")
    response = api.upload(
        "/api/convert",
        fields={"convert_outputs": "markdown"},
        files={"convert_book": ("sample.txt", b"Hello.\n")},
        token=token_a,
    )
    convert_id = response.json["id"]
    assert api.get(f"/downloads/convert/{convert_id}/markdown", token=token_a).status == 200
    assert api.get(f"/downloads/convert/{convert_id}/markdown", token=token_b).status == 404
