# Phase 02 — Core Translation Experience: Plan

## 1. Initial repository state

- Branch `feature/kalima-redesign`, HEAD `58f251e wip: delete translation UI`.
- **Uncommitted Phase 01 work present** (10 modified files + `DESIGN_SYSTEM.md`, `PageHeader.tsx`, `.perch/` untracked). I will not reset, stash, or overwrite any of it.
- Baseline measured this turn: `npm run typecheck` clean, `npm test` = **804 pass / 1 skip / 0 fail**. Matches the Phase 01 report.

## 2. Backend capability map (read-only audit)

| Capability | Status | Contract |
|---|---|---|
| Upload book | **Supported** | `POST /api/jobs/upload` (multipart `book`) → `{file_path, upload_id, filename, size}` |
| Open workshop | **Supported** | `POST /api/calibrations` `{upload_id, model, from_lang, to_lang, outputs}` → session |
| Workshop edit/sample/glossary/approve/start | **Supported** | `PUT /api/calibrations/{id}`, `.../generate`, `.../propose`, `.../feedback`, `.../approve-sample`, `.../approve`, `.../start` |
| Languages | **Supported, 5 only** | `GET /api/languages` → EN, FA, DE, FR, AR. **No auto-detection endpoint.** |
| Job status + progress | **Supported** | `GET /api/jobs/{id}` → `progress{completed,total,percent}`, `eta_seconds`, `chunks_per_minute`, `health`, `can_stop/cancel/resume` |
| Job lifecycle | **7 statuses only** | `queued, running, stopping, paused, completed, failed, cancelled` |
| Stop / cancel / resume | **Supported** | `POST /api/jobs/{id}/{stop,cancel,resume}` |
| Export formats | **Supported, 7 in workshop** | `json_segments, txt_bilingual, markdown, docx, translated_pdf, mobile_pdf, bilingual_pdf`. `srt` + `quality_report` are **rejected** by `CalibrationService.create` |
| Download | **Supported** | `GET /downloads/{job}` + `asset_downloads` map |
| Bilingual reader | **Supported** | `/api/reader/{id}/chapters`, `.../chapters/{n}`, `/reader/{id}` route |
| **Edit translated text after the run** | **Unsupported** | No endpoint. Reader saves only reading settings + bookmarks. Review is read-only. |
| **Language auto-detection** | **Unsupported** | No endpoint; `from_lang` must be chosen explicitly. |
| **Upload progress %** | **Unsupported** | `fetch` + FormData gives no progress events; `XMLHttpRequest` would, but adds a second transport for one screen. |
| **Quality/QA stage** | **Unsupported in this flow** | `quality_report` rejected in calibration; no QA pass runs. |

**Correction to `frontend/AGENTS.md`:** the "workspace uploads twice" note is stale. `POST /api/jobs` now resolves `upload_id`/`upload_token` via `resolve_upload()`, and the calibration path never re-uploads. No action needed; I'll note it in the report rather than editing a shared instruction file.

## 3. What already ships (do not rebuild)

The journey is **already implemented end to end**: `/workspace` intake → `/calibrations/:id` workshop (simple wizard + expert, tone/models/glossary/review-seal) → `/jobs/:id` monitor (5 tabs, real polling) → `/reader/:id` bilingual reader → downloads. Home already leads with "Add book" and a real quick-access rail.

**The genuine gap is the signature processing experience.** `--duration-cinematic` and `--duration-celebration` exist in `tokens.css` and are **used by nothing**. `/jobs/:id` is a competent admin monitor, not the cinematic moment §10.5 specifies. That is where this phase's value is.

## 4. Scope — what I will build

**A. Signature processing experience** (`components/monitor/ProcessingStage.tsx` + `processing.css`)
- SVG + CSS only, no new dependency. Book/page representation, scanning band, source→target particle travel, settle.
- **Bound strictly to real state.** Stage label derives from the actual status + real chunk counts:
  - `queued` → "Waiting for a slot" (indeterminate, no fake %)
  - `running` + `total === 0` → "Preparing the text" (indeterminate)
  - `running` + real counts → "Translating" + real `completed/total` and real ETA
  - `stopping` → "Finishing in-flight sections"
  - `paused` → "Paused" with exact remaining chunks
  - `failed` / `cancelled` → honest failure state
- **No stage 4 (quality review).** The backend never runs one in this flow; showing it would be a lie.
- Reduced motion: static illustration + real numeric progress, no animation.

**B. Delivery reveal** (`components/monitor/DeliveryReveal.tsx`)
- On real `completed` + real `output_path`: cover resolves, single check via `stroke-dashoffset`, actions stagger in. Copy says "Your book is ready", not "Job completed". Actions clickable immediately. Reduced-motion: instant.

**C. Monitor integration** — `JobDetailPage` renders the stage above the tabs while work is live, and the reveal on transition to `completed`. Existing tabs untouched.

**D. Upload polish** — file card with name/format/size, drag-enter response, validation before send. Honest indeterminate "uploading" state (no fabricated %).

**E. Language selector** — swap control (valid only when the pair differs), direction-aware display. Explicitly **no auto-detect**; I will not imply it exists.

**F. i18n** — all new strings in `fa.ts` + `en.ts` (typed against `StringKey`). RTL/LTR verified.

## 5. Explicitly out of scope

- No backend change of any kind. No API contract change. No DB/auth/engine touch.
- No post-run translation editor (no endpoint).
- No QA scores (never computed).
- No Projects / My Books / AI Studio / Settings redesign.
- No new npm dependency.

## 6. Verification

`npm run typecheck` → `npm test` (expect ≥ 804 pass, +new tests for the status→stage mapping) → `npm run build` → `npm run audit:contrast`. New pure logic (`statusToStage`) goes in `lib/` with `./x.ts` specifiers so `node --test` can cover it. Browser check at 375/768/1440 with reduced-motion on and off. Backend is not running on :8765, so live-data verification will use the dev server against the real API if I can start it, otherwise component-level verification and I will say so plainly.

## 7. Deliverable

Structured final report per §21, plus a diff audit confirming every modified file is frontend-only.