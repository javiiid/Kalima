# Security Policy

## Reporting a vulnerability

Please do **not** open a public issue for a security problem.

Report it privately through GitHub's vulnerability reporting on this repository
(**Security → Report a vulnerability**), or contact the maintainer directly
through their GitHub profile. Include:

- what the issue is and where it lives (file, route, or component),
- how to reproduce it,
- the impact you believe it has.

You can expect an acknowledgement, and a fix or a clear answer on scope.

## What is in scope

Kalima runs locally today (`127.0.0.1:8765`, loopback only) and is heading for
a hosted launch. In scope:

- authentication and session handling (`app/auth`, `app/account`),
- CSRF / DNS-rebinding guards and request validation in `app/web.py`,
- secret handling and key hygiene (see the Security section of the README),
- reader image sanitisation and output generation,
- anything that could expose a user's API key, files, or data.

## Key hygiene

- `config/config.yaml` is gitignored by a named rule and never committed.
- CI runs `scripts/scan_secrets.py --history` over the working tree and history.
- If you find a committed secret, report it privately; do not paste the value
  into an issue.

## Supported versions

This is a pre-1.0 project under active development. Fixes land on `main`.
