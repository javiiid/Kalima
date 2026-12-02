"""Library section: listing, filtering, shelves, tags, progress, deletion.

The library is the one place a user's whole catalogue is read, so these tests
pin the server-side contract the React page relies on: every filter and sort
is applied over the whole set before paging, and every write is scoped to the
owner.
"""
from __future__ import annotations

from tests.integration.conftest import make_user, seed_book, seed_file, seed_job


def _book_with_file(db, user_id, title, *, status="completed", kind="original", extension="epub"):
    book_id = seed_book(db, user_id, title)
    job_id = f"job-{book_id}"
    seed_job(db, user_id, job_id, status=status, completed=5, total=10)
    seed_file(db, user_id, book_id, kind=kind, job_id=job_id, extension=extension,
              path=f"book-{book_id}.{extension}", display_name=f"{title}.{extension}")
    return book_id


def test_library_lists_seeded_books_with_variants(api, db, user):
    uid, token = user
    book_id = _book_with_file(db, uid, "First Book")
    response = api.get("/api/library", token=token)
    assert response.status == 200
    items = response.json["items"]
    assert [item["id"] for item in items] == [book_id]
    assert items[0]["title"] == "First Book"
    assert items[0]["variants"][0]["status"] == "completed"


def test_search_and_sort_apply_before_paging(api, db, user):
    uid, token = user
    _book_with_file(db, uid, "Beta")
    _book_with_file(db, uid, "Alpha")
    _book_with_file(db, uid, "Gamma")

    by_title = api.get("/api/library?sort=title", token=token)
    assert [item["title"] for item in by_title.json["items"]] == ["Alpha", "Beta", "Gamma"]

    searched = api.get("/api/library?q=alp", token=token)
    assert [item["title"] for item in searched.json["items"]] == ["Alpha"]

    page_one = api.get("/api/library?sort=title&limit=2&page=1", token=token)
    page_two = api.get("/api/library?sort=title&limit=2&page=2", token=token)
    assert [item["title"] for item in page_one.json["items"]] == ["Alpha", "Beta"]
    assert [item["title"] for item in page_two.json["items"]] == ["Gamma"]
    assert page_one.json["total"] == 3


def test_status_and_type_filters(api, db, user):
    uid, token = user
    _book_with_file(db, uid, "Done", status="completed")
    _book_with_file(db, uid, "Broken", status="failed")

    failed = api.get("/api/library?status=failed", token=token)
    assert [item["title"] for item in failed.json["items"]] == ["Broken"]

    pdf_only = api.get("/api/library?type=pdf", token=token)
    assert pdf_only.json["items"] == []


def test_book_detail_and_files(api, db, user):
    uid, token = user
    book_id = _book_with_file(db, uid, "Detail")
    detail = api.get(f"/api/library/{book_id}", token=token)
    assert detail.status == 200
    assert detail.json["title"] == "Detail"

    files = api.get(f"/api/library/{book_id}/files", token=token)
    assert files.status == 200
    assert len(files.json["items"]) == 1


def test_edit_metadata_archive_and_delete(api, db, user):
    uid, token = user
    book_id = _book_with_file(db, uid, "Original Title")

    edited = api.put(f"/api/library/{book_id}", token=token, body={"title": "New Title", "author": "A. Writer"})
    assert edited.status == 200
    assert api.get(f"/api/library/{book_id}", token=token).json["title"] == "New Title"

    archived = api.post(f"/api/library/{book_id}/archive", token=token, body={})
    assert archived.status == 200
    assert api.get("/api/library", token=token).json["items"] == []
    assert [item["id"] for item in api.get("/api/library?status=archived", token=token).json["items"]] == [book_id]

    removed = api.delete(f"/api/library/{book_id}", token=token)
    assert removed.status == 200
    assert api.get(f"/api/library/{book_id}", token=token).status == 404


def test_shelf_and_tag_round_trip(api, db, user):
    uid, token = user
    book_id = _book_with_file(db, uid, "Shelved")

    assert api.put(f"/api/library/{book_id}/shelf", token=token, body={"shelf": "reading"}).status == 200
    on_shelf = api.get("/api/library?shelf=reading", token=token)
    assert [item["id"] for item in on_shelf.json["items"]] == [book_id]

    assert api.put(f"/api/library/{book_id}/tags", token=token, body={"tags": ["Sci-Fi", "classic"]}).status == 200
    tagged = api.get("/api/library?tag=sci-fi", token=token)
    assert [item["id"] for item in tagged.json["items"]] == [book_id]
    assert tagged.json["items"][0]["tags"] == ["classic", "sci-fi"]

    bad_shelf = api.put(f"/api/library/{book_id}/shelf", token=token, body={"shelf": "nonsense"})
    assert bad_shelf.status == 400


def test_reading_progress_feeds_stats(api, db, user):
    uid, token = user
    book_id = _book_with_file(db, uid, "Reading")
    progress = api.post(f"/api/library/{book_id}/progress", token=token, body={"pages": 12, "location": "chapter-2"})
    assert progress.status == 200
    assert progress.json["pages_today"] == 12

    stats = api.get("/api/reading/stats?days=30", token=token)
    assert stats.status == 200
    assert stats.json["total_pages"] == 12


def test_bulk_delete_only_touches_owned_books(api, db):
    uid_a, token_a = make_user(db, "lib-a@example.com")
    uid_b, token_b = make_user(db, "lib-b@example.com")
    mine = _book_with_file(db, uid_a, "Mine")
    theirs = _book_with_file(db, uid_b, "Theirs")

    result = api.post("/api/library/bulk", token=token_a, body={"action": "delete", "ids": [mine, theirs]})
    assert result.status == 200
    assert result.json["deleted"] == 1
    assert api.get("/api/library", token=token_a).json["items"] == []
    # The other user's book is untouched.
    assert [item["id"] for item in api.get("/api/library", token=token_b).json["items"]] == [theirs]


def test_library_is_scoped_per_user(api, db):
    uid_a, token_a = make_user(db, "scope-a@example.com")
    _, token_b = make_user(db, "scope-b@example.com")
    book_id = _book_with_file(db, uid_a, "Private Book")
    assert api.get(f"/api/library/{book_id}", token=token_b).status == 404
    assert api.get("/api/library", token=token_b).json["items"] == []
