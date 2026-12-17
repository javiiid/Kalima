# Contributing to Kalima

Thanks for taking a look. This file is the short version; the detailed rules
live in [`AGENTS.md`](AGENTS.md) (repo-wide) and
[`frontend/AGENTS.md`](frontend/AGENTS.md) (the React UI).

## Before you start

- Read [`readme.md`](readme.md) for the product and architecture.
- Read [`AGENTS.md`](AGENTS.md) for engineering rules and preservation
  constraints.
- For anything under `frontend/`, read [`frontend/AGENTS.md`](frontend/AGENTS.md)
  and [`DESIGN_SYSTEM.md`](DESIGN_SYSTEM.md).

## Development setup

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m app.web                  # http://127.0.0.1:8765

cd frontend/ui
npm install
npm run dev                        # http://localhost:5173
```

Create `config/config.yaml` by hand (see the Quick start in the README); it is
gitignored and never committed.

## Tests

```bash
python -m pytest -q                # backend
cd frontend/ui && npm run verify   # typecheck → lint → tests
```

Run the narrowest related test first, then the full suite. Do not weaken a test
to make a change pass.

## Commits and pull requests

- Conventional-Commits subjects (`feat:`, `fix:`, `chore:`, `docs:`), one
  logical change per commit.
- Describe the behaviour change, the validation commands you ran, and link the
  issue.
- Never commit keys, books, job state, `config/config.yaml`, `data/`, `temp/`
  or `output/`.

## Reporting security issues

See [`SECURITY.md`](SECURITY.md). Please report privately, not in a public
issue.
