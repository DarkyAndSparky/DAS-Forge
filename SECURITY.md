# Security policy

## Supported versions

DAS-Forge core is developed in small steps; only the **latest published release** of `@das-forge/core` receives security fixes. Before the first release (0.2.0) the current development build is the only supported one. This is an open-source project kept by a maintainer: fixes are made as long as the project has one, on a best-effort basis and without a response-time promise. If the project loses its maintainer, the README says so, and then the latest release is the last one that was supported.

## Reporting a vulnerability

Please **do not open a public issue** for a security problem.

1. Preferred: use GitHub's private reporting: *Security → Report a vulnerability* in this repository.
2. Otherwise write to **thedasforgeproject@gmail.com** with the subject `DAS-Forge security`.

Include: the affected version, what you did, what you expected and what happened, and a minimal way to reproduce it. A proof of concept is welcome; please do not test against systems you do not own.

## What to expect

| Step | Target |
|---|---|
| Acknowledgement of your report | 3 working days |
| First assessment (confirmed or not, severity) | 10 working days |
| Fix or mitigation for a confirmed high/critical issue | 30 days |
| Public advisory and credit (if you wish) | with the fix release |

This is a one-person project: the targets are goals, not a contract. If a deadline is missed you will be told why.

## Scope

In scope: the code in `packages/core`, the application template (`templates/app`), the Docker image built from this repository and the release workflow.

Out of scope: vulnerabilities in third-party packages that are already public (report them upstream; the core's dependency check and Dependabot follow them), findings that need a compromised server or administrator account, missing hardening that is documented as the operator's job (`docs/guide/10-operations.md`), denial of service by sheer traffic volume.

## Dependency findings (policy)

- Every pull request runs `npm audit --omit=dev --audit-level=high` and `npm audit signatures` (`.github/workflows/security.yml`). A finding of high or critical severity in a production dependency fails the check, and `main` does not accept a change with a failing check. Dependabot proposes updates for npm, Cargo, Docker and GitHub Actions. The Rust crates of the desktop client are checked with cargo-deny (RustSec vulnerabilities in the whole tree, licences, crate sources; `templates/client/src-tauri/deny.toml`) and the licences of production npm packages with license-checker (`security.yml`, jobs `rust-deps` and `npm licenses`).
- Target for fixing: critical and high in 30 days (the same as for our own code), medium in 90 days, low when convenient. A finding that does not apply to the project (the vulnerable function is not reachable, or the advisory is only an "unmaintained" notice) is not hidden: it is recorded with the reason in `packages/core/CHANGELOG.md`.
- A release is not published while the dependency check fails (`release.yml` runs the lint, type check, tests and the same `npm audit` before it publishes anything).
- Licences: dependencies must be compatible with MIT; a new dependency with a copyleft or unknown licence is raised in the pull request and decided by the maintainer before merging.
- Known limits: "unmaintained" notices are checked only for crates the client names itself (the Tauri tree carries several that are not vulnerabilities); weak copyleft (LGPL: sharp's libvips and libheif-js) is allowed on purpose because these are separate libraries, not copied into our code; anything else with an unlisted licence fails the check and is decided by the maintainer.

## Safe harbour

Good-faith research that follows this policy will not be pursued. Please give a reasonable time to fix before disclosing details.
