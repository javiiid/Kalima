# KALIMA — agent guide

Kalima is a **professional book translation platform**. A user uploads a book,
chooses a target language, and Kalima translates the whole book with
context-awareness, resumability, and a human-approved glossary.

**Every Book. Every Language. Nothing Lost.**

This file is the central instruction manual for agents working in this repo. It
covers product identity, design philosophy, engineering rules, preservation
constraints, and the implementation workflow. Visual and motion specifics live
in [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md) — read both before UI work.

Product direction is a **hosted launch**. The code still runs local-only today
(`127.0.0.1:8765`, OpenAI-compatible API, thread-based concurrency, resumable
on-disk jobs), and every local-only assumption is marked for migration in
[`LAUNCH.md`](LAUNCH.md). `app/main.py` is CLI entry; `app/web.py` is the
web/API server. Full product spec in [`readme.md`](readme.md); Persian docs in
[`README_FA.md`](README_FA.md).

Scoped guides exist and take precedence inside their subtree:
- [`frontend/AGENTS.md`](frontend/AGENTS.md) — the React UI. Dense, specific,
  and authoritative for anything under `frontend/`. Read it before touching UI.

---

## 1. Product identity

### What Kalima is

A translation instrument for whole books. The unit of work is a **book**, not a
paragraph, a page, or a chat message. Everything in the product exists to get a
complete book from one language into another without losing structure, meaning,
or the author's voice.

### What Kalima is not

- Not a digital library or a reading app. The reader exists to *verify*
  translations, not to be the product.
- Not a document management system.
- Not a generic AI chatbot.
- Not a text-translation utility for snippets. Chunking, glossary snapshots,
  resumability and cost estimation all assume a long, expensive, interruptible
  job.

### Two audiences, one product

| | Everyday user | Professional user |
|---|---|---|
| Who | Wants the book translated | Translators, editors, publishers, researchers |
| Needs | Upload → language → start → track → download | Voice, glossary, model choice, budget, review, versions |
| Surface | `/workspace` intake, dashboard, library | Calibration workshop, monitor, reader, glossary |

**The core UX principle is Simple Entry, Professional Depth.** One product, not
two. The simple path must never require understanding the professional one, and
the professional path must never be a separate application. Progressive
disclosure, shared engine, shared project record.

### Brand positioning

Premium, minimal, intelligent, precise, literary, calm but alive. The public
surfaces (landing, auth) are a fixed ink-and-emerald world; the application is a
calmer working surface. See `DESIGN_SYSTEM.md` §3 for the palette split and the
open question about unifying it.

### The tagline is fixed

`Every Book. Every Language. Nothing Lost.` — approved, final, set as three
lines with three jobs in `HeroSection.tsx`. Do not reword, re-punctuate, or
translate it loosely. The `<h1>` carries the whole sentence as its accessible
name; the spans are presentational.

---

## 2. Product principles

Non-negotiable. When a change conflicts with one of these, the change is wrong.

1. **Translation-first architecture.** Every screen either starts, advances,
   inspects, or delivers a translation. A feature that does none of these is
   scope, not product.
2. **Simple Entry, Professional Depth.** The default path is three decisions:
   file, target language, start. Depth is opt-in.
3. **Professional book translation, not generic text translation.** Chunking is
   semantic and tag-aware; the glossary is snapshotted per job; the author's
   voice is a first-class setting.
4. **Accuracy and preservation of meaning.** Never trade fidelity for speed in
   a prompt. Never auto-add glossary terms mid-translation.
5. **Respect original structure.** EPUB spine, chapters, headings, images and
   formatting survive the round trip where the format supports it.
6. **Transparent processing.** Real chunk counts, real costs, real statuses.
   A pause is a pause, not a failure. Never fabricate progress.
7. **Consistent experience.** One component vocabulary, one token set, one
   navigation model. No competing design systems.
8. **Accessibility and internationalization.** Persian/RTL is the default
   language, not a translation of an English product. WCAG 2.2 AA is enforced
   by test, not by intention.

---

## 3. Design philosophy

**Raycast × Apple × Original Kalima Identity.**

- From **Raycast**: precision, compactness, keyboard-first clarity, dense
  information that still reads instantly, interaction quality in the small
  things.
- From **Apple**: restraint, fluidity, hierarchy, polished transitions,
  confidence in whitespace.
- From **Kalima**: the emerald identity, the literary character, the ink
  surfaces, the mark.

These are sources of inspiration, not templates. Do not clone either product's
chrome, spacing, or iconography. Kalima should be recognizable as itself.

Concretely, in this codebase that means:
- Restraint over decoration. No gradients for their own sake, no neon, no
  glassmorphism, no decorative emerald washes.
- Hierarchy from surface lightness and type scale, not from shadow (dark mode
  carries almost no shadow — see `tokens.css`).
- Density where professionals work (monitor tables, glossary), air where
  newcomers decide (intake, calibration).
- Motion that explains state, never motion that performs.

Full specification: `DESIGN_SYSTEM.md`.

---

## 4. Engineering rules

Derived from the actual codebase. Do not invent a parallel architecture.

### Stack (verified)

**Frontend** — `frontend/ui/`
- React 19.2, TypeScript ~6.0 (strict), Vite 8, `@vitejs/plugin-react`
- Tailwind CSS v4 via `@tailwindcss/vite` — **CSS-first config**, tokens declared
  in `@theme` inside `src/styles/tokens.css`. There is no `tailwind.config.js`.
- `react-router-dom` 7 (declarative `<Routes>` in `src/App.tsx`)
- `@tanstack/react-query` 5 for server state
- `react-hook-form` + `zod` + `@hookform/resolvers` for forms
- `oxlint` for linting. **No animation library** — no Framer Motion, no GSAP.
- Tests: `node --test tests/*.test.ts` (31 files). No Jest, no Vitest.

**Backend** — `app/`
- Python 3.11+, stdlib HTTP server in `app/web.py` (~3,200 lines)
- SQLite at `data/kalima.db` (`app/storage/database.py`)
- Thread-based parallelism (`max_concurrency: 12`), deliberately not asyncio
- 89 test modules under `tests/`, run with `python -m pytest -q`

### Component organization

- `src/components/ui/` — primitives: `Tabs`, `Slider`, `Field`, `SettingRow`,
  `Switch`, `SegmentedControl`, `Select`, `SaveBar`.
- `src/components/<domain>/` — feature components (`monitor/`, `calibration/`,
  `glossary/`, `landing/`, `auth/`, `settings/`, `help/`, `estimate/`,
  `conversion/`).
- `src/pages/` — route components, one per route, each with a sibling `.css`
  for page-scoped layout.
- `src/lib/` — pure logic, importable by `node --test`. **A lib module that a
  test imports must use `./x.ts`, not `./x`** — `node --test` strips types but
  resolves nothing.
- `src/hooks/`, `src/i18n/`, `src/styles/`.

### Styling conventions

- `src/styles/tokens.css` is the **only** colour and type source for the
  internal app. No hex, no Tailwind colour classes in components. Add a semantic
  token first.
- `src/styles/ink.css` owns the public-surface palette (`--k-*` roles) for
  landing and auth. It is a separate world by design — see `DESIGN_SYSTEM.md` §3.
- `src/styles/ui.css` holds primitive component styles; `tokens.css` holds the
  larger shared component layer (`.btn-*`, `.badge-*`, `.progress-*`,
  `.surface-card`, `.skeleton`, `.empty`, `.toast`, `.collapsible`).
- Page-scoped CSS lives beside the page (`pages/landing.css`, `pages/dashboard.css`).
- Utility classes are Tailwind; anything repeated more than twice becomes a
  component class with a token behind it.
- **`min-w-0` on any grid/flex item holding user text.** A grid item defaults to
  `min-width: auto` and a long filename will widen the page.
- **`truncate` in an RTL line cuts the wrong end.** Put `dir="ltr"` on the
  truncating element itself.
- Type floor is 12px (`--text-caption`); running text needs line-height ≥ 1.6
  because Persian joining breaks below it.

### API integration conventions

- All HTTP goes through `request()` in `src/lib/api.ts`, which throws `ApiError`
  with a status — never let a raw `SyntaxError` reach a page.
- Server state via React Query. Do not duplicate server data into local state
  and then let the two drift.
- `/api/jobs/upload` returns `file_path`, not `upload_id`. `POST /api/calibrations`
  wants a bare filename. Use `withUploadId()` / `uploadIdFrom()`; never slice
  paths at a call site.
- `PUT /api/reader/settings` takes a **flat partial** (`{reading_font_size: 20}`);
  `{value: {...}}` returns `ok: true` while saving nothing.
- `POST /api/provider-config/test` returns `models` as a **number**, not a list.
- Library filtering, sorting and search are all server-side query params on
  `library_summary`. Never filter or reorder one page client-side.
- `badgeClass` / `statusLabel` in `src/lib/format.ts` must fall back for unknown
  future statuses.

### State management conventions

- Server state: React Query, keyed by resource.
- Session/auth: `src/lib/auth.ts` + `AuthEvent`; the backend is authoritative.
- Theme: `useTheme` follows the OS until the user presses the toggle.
  `localStorage['jbook-study-dark']` is `'1'`/`'0'`, and **absent ≠ `'0'`** —
  absent means "follow `prefers-color-scheme`". Collapsing them is what made the
  app come up white on a dark-mode phone.
- Language: `src/i18n/` — `fa` is the default and the source of `StringKey`.
  Every user-facing string goes through `t()`.

### Authentication requirements

- Password + OTP email + Google/Apple OAuth, throttled.
- `Host` is checked on **all** methods (DNS-rebinding); `Origin`/`Sec-Fetch-Site`
  on mutating methods; bind loopback only in the current local build.
- The launch target is configurable bind behind a TLS reverse proxy, real CSRF
  tokens, `Secure` cookies, and login rate-limiting. The old "no brute-force
  lockout, it would be theatre" reasoning applied to loopback-only and **dies at
  launch**.
- Do not modify authentication as part of UI work.

### Error handling rules

- Backend failure reasons are Persian strings from `_friendly_error` in
  `app/web.py`. `SERVER_ERROR_EN` in `src/lib/format.ts` mirrors them
  character-for-character; anything unmatched passes through untouched rather
  than being guessed at.
- Every async surface needs three explicit states: loading, error, empty.
  A blank screen is a bug.
- Never swallow an error into a toast and leave the UI claiming success.

### Accessibility requirements

- WCAG 2.2 AA, asserted by `tests/tokens.contrast.test.ts` (144 pairs) in both
  themes and all four reader themes.
- Visible focus everywhere. Keyboard reachable everything. Semantic HTML.
- `prefers-reduced-motion` respected — every animation in `tokens.css`,
  `ui.css`, `auth.css`, `account.css` already has a reduce branch. Keep it.
- Touch targets ≥ 44×44 CSS px on mobile.
- Status is never carried by colour alone; every badge also has a label.

### Responsive implementation standards

- Tailwind default breakpoints; `lg` = 64rem is the rail breakpoint.
- Desktop rail is 15rem (`lg:me-60`); mobile bottom bar is `--mobile-nav-height`
  (4rem), declared once and read by the shell's padding.
- **Viewport height is owned once, in `tokens.css` `body`.** Do not stack
  `min-h-dvh` on the shell — `dvh` re-resolves when the mobile browser bar slides.
- Mobile is not a compressed desktop. See `DESIGN_SYSTEM.md` §11.

### Testing requirements

- Python: `python -m pytest -q` (~635 tests). Single module:
  `python -m pytest tests/test_library.py -q`.
- UI: `npm run verify` from `frontend/ui/` = typecheck → lint → test.
  - `npm run typecheck` is `tsc -b --force`. **Never `npx tsc --noEmit`** — the
    root tsconfig is solution-style (`files: []`), so `--noEmit` checks nothing
    and exits 0. This hid 4 errors before.
  - `npm run audit:contrast` builds real components and checks 622 elements in
    both themes.
  - `npm run check:api` asserts live backend vs TS types.
- Tests never touch `data/kalima.db`; `tests/conftest.py` redirects
  `KALIMA_DB_PATH` to a temp file before any app import.
- If system temp is restricted:
  `python -m pytest -q -p no:cacheprovider --basetemp .test-tmp\full`.

---

## 5. Preservation constraints

Mandatory. Violating one of these is a failed task even if the UI looks better.

- **Do not break existing functionality.** If a feature is not in your design
  concept, that is your concept's problem, not the feature's.
- **Do not replace working APIs without a verified technical reason.** "Cleaner"
  is not a reason.
- **Do not rewrite the translation engine as part of UI work.** `app/translation/`,
  `app/pipeline/`, `app/jobs/` are out of scope for interface changes.
- **Do not modify authentication unnecessarily.**
- **Do not introduce fake data into production interfaces.** No placeholder
  jobs, no invented statistics, no lorem ipsum in a shipped surface.
- **Do not simulate backend processing states.** If the backend reports one
  status, show one status. Ambient animation may continue; the numbers may not
  lie.
- **Do not introduce duplicate components or competing design systems.** There
  is already one stale system at `design-system/j-book-translate/` — do not add
  a third. See `DESIGN_SYSTEM.md` §1.
- **Do not change unrelated functionality during focused UI tasks.**
- **Do not remove existing features because they are absent from a concept.**
- **Do not re-sanitise chapter HTML in TypeScript.** `sanitize_html` stays Python;
  the React UI renders with `dangerouslySetInnerHTML` and must not re-implement it.
- **Do not rename the theme key `jbook-study-dark`** or users' themes silently reset.
- **`ROW_H = 96`** in `src/lib/virtual.ts` must equal the `height` in `tokens.css`
  and `ROW_H = 96, OVERSCAN = 6` in `app/jobs/detail_page.py`, or rows overlap
  and the scrollbar lies.
- **The product name is کالیما**, never کالیوا. `tests/brand-name.test.ts` holds it.

---

## 6. Motion design rules

Motion is a first-class part of Kalima's identity, not optional polish. A UI
change that adds or alters a transition is not complete until motion is
considered.

- Motion communicates state change, navigation, processing, progress,
  completion, or interaction. Decorative motion is rejected.
- Direction: **70% Apple-like fluidity + Raycast-like precision, with 30%
  cinematic transformation reserved for key product moments** (the translation
  run and the delivery). These are emphasis ratios, not a time budget.
- **There is no animation library.** Motion is CSS transitions, CSS keyframes,
  and `IntersectionObserver` (see `useReveal` in `LandingPage.tsx`). Adding
  Framer Motion or GSAP is a proposal requiring justification, not a default.
- Every animation needs a `prefers-reduced-motion` branch.
- Animate `transform` and `opacity`. Never animate layout properties in a loop.
- Never show fake progress. The signature processing animation must be bound to
  real job status and real chunk counts.

Full token set, durations, easings, and per-component standards:
`DESIGN_SYSTEM.md` §10.

---

## 7. Implementation workflow

Every significant UI task follows this sequence. Do not skip steps 1–4.

1. **Inspect the existing implementation.** Read the page, its CSS, its
   components, and the Python page it was ported from if one exists.
2. **Understand dependencies.** Which tokens, which lib modules, which API
   endpoints, which tests pin this behaviour.
3. **Read the relevant design-system rules.** `DESIGN_SYSTEM.md` for the
   component, motion, and layout standards that apply.
4. **Identify preservation constraints.** What must keep working. What tests
   will fail if you are careless.
5. **Plan the change.** Name the files, the tokens, the components.
6. **Implement using the existing architecture.** No new library, no new token
   family, no parallel component.
7. **Verify functionality.** `npm run verify` and the relevant pytest module.
8. **Test responsive behaviour.** 375px, 768px, 1024px, 1440px. Measure in a
   browser after touching a list that shows filenames.
9. **Check visual consistency.** Contrast audit, both themes, RTL.
10. **Report exactly what changed and what was tested.** Files, tokens,
    commands run, results.

---

## 8. Architecture facts that matter

- Thread-based parallelism (`max_concurrency: 12`, hard cap in
  `app/core/config.py`), **not asyncio** — deliberate, preserves commit order and
  stop/resume. `app/core/rate_limit.py` (`AdaptiveRateLimiter`) halves the
  ceiling on `429`, honours `Retry-After`, and is stoppable via `stop_event`.
- Job capacity lives in `app/jobs/scheduler.py` (`JobScheduler`), which replaced
  the process-wide `RUN_LOCK`. Slots and per-user cap come from
  `get_scheduler_config()` (`translation.max_parallel_jobs` ≤ 4,
  `translation.max_jobs_per_user`; env `KALIMA_JOB_SLOTS` /
  `KALIMA_JOBS_PER_USER`). Fairness is round-robin across users, FIFO inside one.
  Provider traffic is capped globally by `app/core/provider_gate.py`; each job's
  output goes to its own buffer through `app/core/job_log.py`.
- **Job statuses are exactly:** `queued`, `running`, `stopping`, `paused`,
  `completed`, `failed`, `cancelled`. Any UI that invents a status is wrong.
  `stopping` and `paused` are distinct: one is in flight, one is at rest.
- `Ctrl+C` at concurrency 12 can waste up to 12 paid requests (finished but
  uncommitted). Nothing is ever mis-marked complete; resume is always safe.
- Glossary is snapshotted at job start so chunk 1 uses the same terms as chunk
  300. `glossary_mode: off` (default) | `deferred` | `inline`. Proposal = 12
  sampled chunks → 1 LLM call → user ticks approvals; a server-side filter drops
  terms not literally in the sampled text. **Never auto-add during translation.**
- **Translation runs through a calibration workshop.** `/workspace` is intake
  only: it stores the upload and opens `/api/calibrations`. The workshop
  (`/calibrations/:id`, four steps: tone → models → glossary → review/seal)
  settles voice, glossary, model and budget on 1–3 real samples, seals the
  profile, and only then does the full book run. `/workspace` has no queue, no
  `POST /api/jobs`, and no tone picker — the workshop owns those. The estimate
  dialog on `/workspace` is the **rescue** path only.
- `srt` and `quality_report` are rejected in a calibration session, so they are
  not offered there.
- Runtime dirs `data/`, `temp/`, `/output/` are gitignored and never committed.
  The leading slash in `/output/` is load-bearing: bare `output/` would swallow
  source `app/output/`. Verify: `git check-ignore -v app/output/convert.py` must
  print nothing. For launch these become per-user storage — do not hardcode new
  paths outside `app/core/paths.py`.
- **Biggest known gap:** domain tables (`jobs`, glossaries, library, translation
  memory) have **no `user_id`** while `users`/`auth_sessions` do. Any new table
  or query must be user-scoped from day one.
- Model default comes from `resolve_default_model()` reading `config.yaml`.
  Never hardcode a model; empty model field = configured default. Unknown model
  → `400`, not silent fallback.

---

## 9. Known-broken (don't "fix" by adding one string)

- `--mode pdfbilingual` is offered in `app/cli/parser.py` and the web form but
  rejected in `translator.py` (`ValueError`). Needs a product decision.
- SRT output is generated but untranslated content.
- Non-UTF-8 EPUB chapters are silently skipped.
- The PDF vision prompt is hardcoded DE→EN in `pdf_handler.py`.
- No OCR / `get_text()` fast path — every PDF renders as image.
- `load_batch_state` picks the newest `batch_status_*.json` by mtime with no book
  filter (cross-book state bleed).
- Workspace uploads twice (estimate, then `POST /api/jobs` with the File again),
  orphaning one temp file per run. The backend comment promises an `upload_token`
  lookup that `POST /api/jobs` never implemented — needs a backend change.
- Phase 6 (serve `dist/` from Python, delete old templates) is the launch
  deployment path and is **not started**. It is irreversible and needs
  `app/web.py` changes.

---

## 10. Commits

Conventional-style subjects (`feat: …`, `chore: …`), one logical change.
PRs: behaviour + validation commands + issue link + screenshots for
dashboard/library/reader changes. Never commit keys, books, job state, `.venv/`,
`config/config.yaml`, or `frontend/ui/public/fonts/` binaries (Python owns them).

---

## 11. Setup & commands

```bash
# Backend
python -m venv .venv
source .venv/bin/activate          # Windows: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m app.web                  # http://127.0.0.1:8765
python -m app.main --help          # CLI

# Frontend (from frontend/ui/)
npm install
npm run dev                        # http://localhost:5173, proxies /api /downloads /covers
npm run verify                     # typecheck → lint → test
```

`config/config.yaml` is the only config source. Create it manually (see
`readme.md` sample); never commit it. Saving from `/account` rewrites it with
`yaml.safe_dump` and **strips comments** — values survive, explanations don't.

Vite proxies `/api`, `/downloads`, `/covers` to the backend, plus chapter images
under `/reader/<id>/asset/*` via a `bypass` rule — no CORS in dev. For launch the
UI targets the hosted API via `KALIMA_API` (legacy `JBT_API` fallback).
