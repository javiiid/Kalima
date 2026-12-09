# KALIMA Launch Plan (hosted)

Kalima targets a **hosted launch** and defaults to loopback for local
development. [ROADMAP.md](ROADMAP.md) tracks the remaining work before a
commercial release. [deploy/README.md](deploy/README.md) covers deployment
and operational checks.

## Phase A — multi-user correctness

1. **Data ownership.** Jobs, files, library books, glossaries, translation
   memory and calibration sessions have a `user_id`. The migration assigns
   existing rows to the first user. Job and library routes scope access to
   the signed-in user.
2. **Authentication.** Login throttling, password change and reset, session
   revocation and double-submit CSRF are implemented. Production mode enables
   `Secure` cookies. Sessions use digest-only tokens and cookies use
   `HttpOnly; SameSite=Lax`.
3. **Billing.** The server holds the platform provider key and records user
   credits. Calibration can settle measured usage. Auditing and settling
   full-book spend against provider usage remain in PATCH 2.
4. **Host and origin policy.** The server accepts explicit allowlists and
   uses loopback by default. Hosted deployments set `KALIMA_HOST` and the
   allowed hosts and origins.
5. **Uploads.** A job can reuse the upload ID instead of uploading again.
   Uploads and outputs are scoped per user and storage quotas are enforced.
   Streaming and earlier quota checks remain in roadmap §2B.6.

Acceptance: two users, two browsers — neither sees the other's books, jobs,
glossary, or spend; revoked session stops working; exhausted credits block
dispatch with a clear message. Full pytest green.

## Phase B — production deployment

1. **Serve the product.** The Python server serves the React bundle on the
   same origin as the API when the bundle is available.
2. **TLS + proxy.** Docker and Caddy configuration are in the repository.
   Verify certificate issuance and headers on the deployment domain.
3. **Backups + observability.** WAL-safe SQLite backups, structured logs and
   metrics are available. Confirm log collection, alerts and a restore drill
   in the target environment.
4. **Release checks.** CI defines tests, versioned package builds and secret
   scanning. Confirm the checks on the release revision and verify rotation
   of the historical credentials listed in the roadmap.
5. **OCR off the request path.** Phase 3 already limits OCRmyPDF to the scan
   pages of a book (`pdf.ocr_pages_threshold`, `--pages`), but OCR is still
   CPU-bound and runs inside the job thread. Hosted needs a separate worker
   queue so one scanned book cannot starve every other translation.
6. **Job capacity.** The web server no longer serialises every book behind a
   process-wide lock: `app/jobs/scheduler.py` runs a fair, capacity-limited
   queue (`translation.max_parallel_jobs`, hard cap 4; one slot per user by
   default), and the shared gate in `app/core/provider_gate.py` keeps total
   provider traffic at `max_concurrency` no matter how many jobs run. At
   launch those slots become the per-node capacity knob; moving the queue
   itself to the worker tier is the same job as item 5. `JobScheduler` is
   still in-process (threads, not a broker), which is the deliberate
   single-node shape — a second node means a real queue, not a bigger number.

Acceptance: fresh VPS → running product in <30 min from the docs; kill -9 the
container mid-book → resume works; restore-from-backup drill passes.

## Phase C — growth (after launch, not before)

- Object storage for books/outputs (paths stay behind `app/core/paths.py`).
- Postgres path if single-node SQLite becomes the bottleneck (WAL is fine
  until then — do not migrate prematurely).
- Team workspaces, public sharing links with expiry.
- PWA + offline reading; mobile polish; help-center videos.

## What does NOT change

Thread-based engine, per-chunk resume, glossary snapshot + human approval,
adaptive rate limiting, Python-side sanitization, bilingual RTL UI, the
291→651-test discipline (`python -m pytest -q` before every PR), Conventional
Commits. The launch changes who the server serves — not how translation works.
