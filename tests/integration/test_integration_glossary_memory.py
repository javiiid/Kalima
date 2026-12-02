"""Glossary, translation memory and profiles: the reusable-knowledge section.

These are the resources a professional user builds up over many books. The
tests drive the full CRUD surface over HTTP and assert user scoping, because
every one of these tables is a place cross-user leakage would be invisible
until it mattered.
"""
from __future__ import annotations

from tests.integration.conftest import make_user, seed_book


def test_glossary_create_import_list_and_delete(api, db, user):
    _, token = user
    created = api.post("/api/glossaries", token=token, body={"name": "Fantasy", "description": "Names"})
    assert created.status == 201
    gid = created.json["id"]

    imported = api.post(
        f"/api/glossaries/{gid}/import",
        token=token,
        body={"terms": [
            {"source_term": "dragon", "target_term": "اژدها"},
            {"source_term": "king", "target_term": "پادشاه", "notes": "royal"},
            {"source_term": "", "target_term": "ignored"},
        ]},
    )
    assert imported.status == 200
    assert imported.json["imported"] == 2

    listing = api.get("/api/glossaries", token=token)
    assert listing.status == 200
    entry = next(item for item in listing.json["items"] if item["id"] == gid)
    assert entry["term_count"] == 2

    updated = api.put(f"/api/glossaries/{gid}", token=token, body={"description": "Updated"})
    assert updated.status == 200

    assert api.delete(f"/api/glossaries/{gid}", token=token).status == 200
    assert api.get("/api/glossaries", token=token).json["items"] == []


def test_glossary_is_scoped_per_user(api, db):
    _, token_a = make_user(db, "gloss-a@example.com")
    _, token_b = make_user(db, "gloss-b@example.com")
    created = api.post("/api/glossaries", token=token_a, body={"name": "Private"})
    gid = created.json["id"]
    assert api.get("/api/glossaries", token=token_b).json["items"] == []
    assert api.post(f"/api/glossaries/{gid}/import", token=token_b, body={"terms": []}).status == 404


def test_book_glossary_round_trip_with_version_guard(api, db, user):
    uid, token = user
    book_id = seed_book(db, uid, "Glossary Book")

    empty = api.get(f"/api/library/{book_id}/glossary?from=EN&to=FA", token=token)
    assert empty.status == 200
    assert empty.json["version"] == 0
    assert empty.json["terms"] == []

    saved = api.put(
        f"/api/library/{book_id}/glossary",
        token=token,
        body={
            "source_language": "EN",
            "target_language": "FA",
            "version": 0,
            "terms": [{"source_term": "river", "target_term": "رودخانه"}],
        },
    )
    assert saved.status == 200
    assert saved.json["version"] == 1
    assert saved.json["terms"][0]["target_term"] == "رودخانه"

    # Replaying the stale version is refused rather than overwriting.
    stale = api.put(
        f"/api/library/{book_id}/glossary",
        token=token,
        body={"source_language": "EN", "target_language": "FA", "version": 0, "terms": []},
    )
    assert stale.status == 400


def test_memory_create_search_import_export_delete(api, db, user):
    _, token = user
    created = api.post(
        "/api/memory",
        token=token,
        body={"source_text": "hello", "translated_text": "سلام", "source_language": "EN", "target_language": "FA"},
    )
    assert created.status == 201

    missing = api.post("/api/memory", token=token, body={"source_text": "only"})
    assert missing.status == 400

    imported = api.post(
        "/api/memory/import",
        token=token,
        body={"items": [
            {"source_text": "world", "translated_text": "جهان"},
            {"source_text": "sky", "translated_text": "آسمان"},
        ]},
    )
    assert imported.status == 200
    assert imported.json["imported"] == 2

    search = api.get("/api/memory/search", token=token)
    assert search.status == 200
    assert len(search.json["items"]) == 3

    exported = api.get("/api/memory/export", token=token)
    assert exported.status == 200
    assert len(exported.json["items"]) == 3

    first_id = exported.json["items"][0]["id"]
    assert api.delete(f"/api/memory/{first_id}", token=token).status == 200
    assert len(api.get("/api/memory/export", token=token).json["items"]) == 2


def test_profiles_create_list_update_delete(api, db, user):
    _, token = user
    created = api.post(
        "/api/profiles",
        token=token,
        body={"name": "Formal", "system_prompt": "Translate formally.", "temperature": 0.1},
    )
    assert created.status == 201
    pid = created.json["id"]

    duplicate = api.post("/api/profiles", token=token, body={"name": "Formal", "system_prompt": "x"})
    assert duplicate.status == 409

    missing = api.post("/api/profiles", token=token, body={"name": "NoPrompt"})
    assert missing.status == 400

    listing = api.get("/api/profiles", token=token)
    assert "Formal" in [item["name"] for item in listing.json["items"]]

    updated = api.put(f"/api/profiles/{pid}", token=token, body={"temperature": 0.4})
    assert updated.status == 200

    assert api.delete(f"/api/profiles/{pid}", token=token).status == 200
    assert "Formal" not in [item["name"] for item in api.get("/api/profiles", token=token).json["items"]]
