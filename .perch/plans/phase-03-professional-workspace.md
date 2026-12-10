# KALIMA — PHASE 03: PROFESSIONAL WORKSPACE
## Stage A Audit & Implementation Plan

**Date:** 2026-11-28
**Branch:** `feature/kalima-redesign`
**Backend:** frozen, read-only inspection only.

---

## 1. Current application architecture

**Stack (verified):** React 19.2 + TS ~6.0 strict, Vite 8, Tailwind v4 (CSS-first, `@theme` in `tokens.css`), react-router-dom 7, React Query 5. No animation library. Tests: `node --test tests/*.test.ts`.

**Backend:** Python stdlib HTTP server (`app/web.py`, ~3,200 lines), SQLite, thread-based concurrency. Not running locally right now (port 8765 down); Vite dev server is up on 5173.

**Baseline verification (measured, this session):**
- `npx tsc -b --force` → exit 0
- `npm run lint` → 0 errors, 22 warnings
- `node --test tests/*.test.ts` → 834 tests, 833 pass, 1 skipped, **0 fail**

**Design system:** `DESIGN_SYSTEM.md` §9 already specifies the Professional Workspace (layout, chapter nav, comparison, review, terminology, version history, export management). §9.7 marks version history `[PROPOSED]` and diffing `[BLOCKED]`. `tokens.css` carries the finalized black/ivory/orange palette.

---

## 2. Existing routes and relevant components

**Routes in `App.tsx` (verified):**

| Route | Page | Lines |
|---|---|---|
| `/` | DashboardPage | 897 |
| `/jobs` | JobListPage | — |
| `/jobs/:id` | JobDetailPage | 393 |
| `/workspace` | WorkspacePage (intake only) | — |
| `/calibrations/:id` | CalibrationPage | 83 |
| `/convert` | ConversionPage | — |
| `/library` | LibraryPage | 1229 |
| `/reader/:id` | ReaderPage | 1224 |
| `/help`, `/help/articles/:slug` | HelpPage / HelpArticlePage | — |
| `/account`, `/settings` | AccountPage / SettingsPage | — |
| `/landing`, `/login`, `/signup` | standalone (no shell) | — |

**There is no `/library/:id` route.** `api.book(id)` exists in `lib/api.ts` and is called by nobody.

**Key components:**
- `components/monitor/`: `ProcessingStage`, `DeliveryReveal`, `AssetsTab`, `ChunksTab`, `QaTab`, `LogsTab`, `OverviewTab`, `VirtualChunkTable`
- `components/glossary/`: `GlossaryPanel`, `GlossaryReview` — **both fully built and imported by nothing.** Verified: zero imports outside their own directory.
- `components/calibration/`: wizard + expert, 4 steps incl. `StepGlossary`

---

## 3. Actual backend capability map (re-verified read-only)

### Library / projects
- `GET /api/library` — server-side `q`, `status`, `type`, `shelf`, `tag`, `scope` (title|content), `model`, `since`, `until`, `sort` (updated|created|title|size|cost|progress), pagination.
- `GET /api/library/{id}` — one book, full `LibraryBook` shape incl. `variants[]`.
- `GET /api/library/{id}/files` — every `files` row for the book, each carrying `job_id`.
- `POST /api/library/bulk` — delete / resume / download (zip, cap 100).
- Shelves (`want|reading|finished`), tags, reading stats.
- **A book can own multiple translation jobs.** `files` has both `book_id` and `job_id`, so "several translations of one book" is already representable and already returned by `/files`. No new entity needed.

### Reader
- `GET /api/reader/{id}/chapters` → `{book, items:[{id,title,path}]}`
- `GET /api/reader/{id}/chapters/{n}` → sanitized chapter HTML
- `GET /api/reader/{id}/chapters/{n}/blocks` → **real paragraph alignment**: `{id, position, original, translation, original_html, translation_html}`, sorted by position
- `GET /api/reader/{id}/glossary` → approved term pairs from the job's own snapshot
- `GET`/`PUT /api/reader/settings` → theme, mode, font, leading, width, direction, `reading_last_location`, `reading_bookmarks[]`
- `GET /reader/{id}/asset/*` → chapter images, sandboxed CSP
- **Hard guard: every reader endpoint returns 404 `"Translated EPUB is not available yet."` unless `job.filetype == "epub"`.** PDF/DOCX translations have no reader at all.

### Glossary
- `GET /api/library/{id}/glossary?from=&to=` → `{book_id, source_language, target_language, version, terms[]}`
- `PUT /api/library/{id}/glossary` → full replace, **optimistic concurrency on `version`**, max 2000 terms, 409-style error if version stale
- `GET /api/library/{id}/glossary/proposal` → draft
- `POST /api/library/{id}/glossary/propose` → one LLM call, 20–60s
- `PUT /api/library/{id}/glossary/proposal/approve` → promotes ticked terms
- Separate global glossaries: `GET/POST /api/glossaries`, `PUT /api/glossaries/{id}`, `POST /api/glossaries/{id}/import`

### Jobs / exports
- `GET /api/jobs` (`?status=`), `GET /api/jobs/{id}`, `/chunks`, `/logs`, `/events`
- Actions: stop / resume / cancel / rescue; `DELETE /api/jobs/{id}`
- Job payload: `progress{completed,total,percent}`, `health`, `eta_seconds`, `chunks_per_minute`, `assets{}`, `asset_downloads{}`, `qa_report`, `quality`, `can_stop/cancel/resume`
- `GET /downloads/{job}`, `GET /downloads/{job}/{asset}`, `/downloads/rescue/{job}`
- Output formats: `json_segments`, `txt_bilingual`, `markdown`, `docx`, `translated_pdf`, `mobile_pdf`, `bilingual_pdf` (+ `srt`, `quality_report` outside calibration)

### Languages
`GET /api/languages` → EN, FA, DE, FR, AR. Hardcoded list, no detection.

---

## 4. Existing frontend functionality that can be reused

| Surface | Already shipped | Reuse for Phase 03 |
|---|---|---|
| Library | Full server-side search/filter/sort, shelves, tags, bulk, spotlight, `BookRow`, `BookMenu` | Untouched; add a link into the new book workspace |
| Reader | Chapter list, 4 modes, **columns view with synced scroll + swap**, gloss marks, bookmarks w/ notes, TTS, position restore, 8 display controls | Extend, do not rebuild |
| Monitor | `ProcessingStage`, `DeliveryReveal`, `AssetsTab`, chunk table, QA, logs | Reuse by reference; never duplicate |
| Glossary | `GlossaryPanel`, `GlossaryReview` — **built, orphaned** | Wire them in |
| Calibration | Wizard + expert, `StepGlossary`, `GlossaryEditor` | Untouched |

---

## 5. Missing capabilities and limitations

**Blocked by backend — will be excluded, not faked:**

1. **Translation version history.** No endpoint, no table, no diff, no restore. The `versions` key in the library payload is *output assets* (main + named files), not translation versions. §9.7 already marks diffing `[BLOCKED]`.
2. **Post-translation text editing.** No `PUT` for chunk text. `ChunksTab` is read-only by design. No editable reader.
3. **Annotations beyond bookmarks.** Bookmarks exist (per user, bound to a job via the `job` field). No highlight/comment persistence.
4. **Reader for non-EPUB.** PDF/DOCX/MD translations cannot open in the reader.
5. **Automatic language detection.** Not present.
6. **QA stage in the translation flow.** `srt`/`quality_report` rejected by calibration creation. `qa_report`/`quality` on the job payload come from the pipeline scorer and are frequently null.
7. **Project as a first-class entity.** No `projects` table. `library_books` is the book; a "project" is book + its files/jobs. Will be presented as such, not invented.

---

## 6. Proposed Professional Workspace architecture

**The missing surface is a book-level workspace.** Today a book is a row in `/library` with a dropdown menu; everything else is job-scoped. A translator cannot see, in one place, which translations exist for a book, what each cost, which outputs each produced, or what terminology the book carries.

**Add one route: `/library/:id` — the Book Workspace.**

```
┌──────────────────────────────────────────────────────┐
│ Header band: cover · title · author · langs · shelf   │
├────────────────┬─────────────────────────────────────┤
│ Context rail   │ Working pane                        │
│ · Translations │  Overview | Outputs | Glossary      │
│   (jobs list)  │                                     │
│ · Files        │                                     │
└────────────────┴─────────────────────────────────────┘
```

Follows `DESIGN_SYSTEM.md` §9.1 exactly: header band `--color-hero-*`, rail 15–20rem collapsible below `lg`, pane `minmax(0,1fr)`.

**Data sources (all existing):** `GET /api/library/{id}`, `GET /api/library/{id}/files`, `GET /api/jobs` (for live status of each `job_id`), `GET /api/library/{id}/glossary`.

**Why this and not a "Projects" page:** §7.2 of the design system explicitly says do not build a Projects page until the entity is decided. This is the same idea expressed over the real data model — a book and its translations.

---

## 7. Proposed page and component structure

**New files:**

| File | Purpose |
|---|---|
| `src/pages/BookWorkspacePage.tsx` | Route component for `/library/:id` |
| `src/pages/book-workspace.css` | Page-scoped layout |
| `src/components/book/BookHeader.tsx` | Header band: cover, title, author, languages, shelf |
| `src/components/book/TranslationList.tsx` | Rail list of the book's jobs — status, progress, model, cost, last activity |
| `src/components/book/TranslationDetail.tsx` | Selected job: config, live status, outputs, next actions |
| `src/components/book/OutputsPanel.tsx` | Every asset for the selected job, labelled, with real download links |
| `src/components/book/GlossarySection.tsx` | Wraps existing `GlossaryPanel` + `GlossaryReview` |
| `src/lib/book.ts` | Pure helpers: pick active job, group variants, label outputs, derive status — unit-testable under `node --test` |
| `tests/book.test.ts` | Tests for `lib/book.ts` |

**Modified files:**

| File | Change |
|---|---|
| `src/App.tsx` | Add `<Route path="/library/:id" element={<BookWorkspacePage />} />` |
| `src/pages/LibraryPage.tsx` | `BookRow` title and cover become links to `/library/:id`; menu gains "Open workspace" |
| `src/i18n/fa.ts` | New `book.*` keys (source of `StringKey`) |
| `src/i18n/en.ts` | Mirror every new key |
| `src/styles/tokens.css` | Only if a genuinely new semantic token is needed (expected: none) |

**Not touched:** `app/**` (any file), `ProcessingStage`, `DeliveryReveal`, `AssetsTab`, `ReaderPage` internals, `CalibrationPage`, `tokens.css` palette, fonts, auth.

---

## 8. Staged implementation plan

### Stage B — Book workspace shell + project management
- `/library/:id` route, header band, translation rail, selection state.
- Rail shows every job for the book: status badge (real `status`), real progress, model, cost, relative last activity.
- Attention ordering: running → failed → paused → completed, then by `updated_at`. No invented statistics.
- Empty state: book with no translations → clear CTA to `/workspace`.
- 404 state: unknown or unowned book id.

### Stage C — Translation details
- Selected job pane: languages, model, mode, real progress, health, ETA, error text verbatim.
- Reuse `ProcessingStage` and `DeliveryReveal` **by import**, not by copy.
- Actions: open monitor (`/jobs/:id`), open reader (`/reader/:id`, EPUB only), stop/resume/cancel where `can_*` is true.
- No quality score, no confidence, no review percentage.

### Stage D — Chapter navigation and review
Reader is already strong; targeted improvements only:
- Active chapter scrolls into view in the chapter rail (long books currently leave the user at the top).
- Chapter rail shows position ("12 of 84") from real `items.length`.
- Columns view: language codes shown in the sticky headers from `job.source_language` / `target_language` rather than generic "Source"/"Translation".
- Non-EPUB: replace the bare 404 with an explicit, honest "This translation has no in-app reader; download the file" state.
- **No editing, no fake save.**

### Stage E — Glossary and terminology
- Wire `GlossaryPanel` + `GlossaryReview` into the book workspace, keyed by the book's own language pair.
- Add a term editor over `PUT /api/library/{id}/glossary` with the `version` round-trip (optimistic concurrency is real; a stale write must surface, not silently overwrite).
- Explicit warning: glossary changes do **not** alter an already-completed translation.
- Reuse `GlossaryEditor` patterns from calibration rather than a second editor.

### Stage F — Version and export management
- **Version history: excluded.** Render an honest, quiet note in the translation detail: one translation per run, no version restore — with the reason. No fake timeline.
- **Exports: implemented.** `OutputsPanel` lists every `asset_downloads` entry for the selected job with `assetLabel`, real size where numeric, and a working link. Distinguishes translated-only vs bilingual by format. Links to the monitor's Assets tab for the full view.

### Stage G — QA
- `npm run verify` (typecheck → lint → test), `npm run build`, `npm run audit:contrast`.
- New tests: `lib/book.ts` helpers; a routing test that `/library/:id` resolves in the client and no proxy key was added.
- Browser verification at 375 / 390 / 768 / 1280 / 1440, FA+EN, light+dark, RTL+LTR, reduced motion, long titles, long filenames.
- Backend running is required for real-data verification; if no provider key is configured, report "verified against real backend data, not a live translation run" and say so plainly.

---

## 9. Feature classification

| Feature | Classification |
|---|---|
| Book workspace route + header | **Frontend-only enhancement, existing data** |
| Translation list per book | **Fully supported** (`/files` + `/jobs`) |
| Translation detail, live status | **Fully supported** |
| Reuse of ProcessingStage / DeliveryReveal | **Fully supported** |
| Chapter rail scroll-into-view, position | **Frontend-only** |
| Columns language labels | **Frontend-only** |
| Non-EPUB honest state | **Frontend-only** (backend guard is the limitation) |
| Glossary display + proposal + approve | **Fully supported** (components already exist) |
| Glossary manual term edit | **Fully supported** (`PUT` with `version`) |
| Export management per job | **Fully supported** (`asset_downloads`) |
| Version history / diff / restore | **Unsupported — excluded** |
| Post-translation text editing | **Unsupported — excluded** |
| Annotations beyond bookmarks | **Unsupported — excluded** |
| Reader for PDF/DOCX | **Unsupported — excluded** |
| Project entity / new persistence | **Unsupported — excluded** |

---

## 10. Risks and possible regressions

1. **`LibraryPage.tsx` is 1,229 lines and heavily pinned by tests** (`library.test.ts` ~18 suites, `responsive.test.ts` asserts every page uses `.page` with no own padding, and that book rows are grids). Changes limited to link wrapping and one menu item; the new page must use `.page`.
2. **`routing.test.ts` pins the proxy block.** Adding a route adds no proxy key, so it stays green — but the new route must be verified to resolve client-side.
3. **i18n is typed.** `fa.ts` is the source of `StringKey`; a key added there without `en.ts` fails the build. Both files change together.
4. **Glossary `PUT` is a full replace with optimistic concurrency.** A naive editor that drops `version` will either 400 or clobber. Must round-trip `version` and reload on conflict.
5. **Reader changes touch a 1,224-line file with scroll-sync refs.** Keep edits additive and re-run `reading.test.ts`.
6. **Backend not running** means `check:api` and real-data browser checks are blocked until it is started. Will report that explicitly rather than claiming end-to-end verification.
7. **Inherited uncommitted work is large** (17 modified, 9 untracked). Nothing will be reset, cleaned, stashed, committed or pushed.

---

## 11. Git safety

- Branch: `feature/kalima-redesign`. No reset, no `git clean`, no stash, no commit, no push, no merge, no deploy.
- Only the files listed in §7 will be touched.
- Inherited changes preserved as-is.

---

## Approval gate

Stages B–G as scoped above. **No files have been modified.** Awaiting explicit approval before Stage B.