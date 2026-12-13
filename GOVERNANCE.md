# Governance

DAS-Forge is kept by one maintainer. (По-русски: проект ведёт один мейнтейнер; здесь записано, кто и что решает, и как выдаются права.)

## Members and access

| Person | Role | Access to sensitive resources |
|---|---|---|
| [DarkyAndSparky](https://github.com/DarkyAndSparky) | Maintainer (owner) | full repository access, repository settings and rulesets, Actions secrets, npm publishing for `@das-forge/core`, the private security reports |

No one else has write access, secrets or publishing rights. This table is the list of members with access to sensitive resources and is updated in the same pull request that changes access.

## Roles and responsibilities

- **Maintainer**: decides what is merged, publishes releases, handles security reports (see [SECURITY.md](SECURITY.md)), keeps the dependency and secret policies below, and grants or removes access.
- **Contributor**: anyone who opens an issue or a pull request following [CONTRIBUTING.md](CONTRIBUTING.md). A contributor has no access to secrets or to the repository settings.
- **Reporter**: anyone who reports a vulnerability privately (see [SECURITY.md](SECURITY.md)).

## Granting escalated permissions

Write access, access to secrets or the right to publish are granted only by the maintainer, and only to a person who has a history of accepted and reviewed pull requests in this repository. The maintainer reviews that history before granting, gives the lowest level that the work needs (for example, triage before write), and records the change in the table above. Access is removed when it is no longer needed or when the person has been inactive for a long time.

## Project secrets and credentials

- **Where they live**: only as GitHub Actions secrets of this repository (for example `NPM_TOKEN`, `GITLEAKS_LICENSE`). Never in the code, in issues or in logs; gitleaks scans every change.
- **Who can use them**: workflows on version tags (`release.yml`) and the security checks. Workflows triggered by pull requests do not receive publishing secrets and run with read-only permissions.
- **Preferred**: no long-lived secret at all. Publishing to npm uses trusted publishing (a short-lived GitHub identity token) where the package settings allow it, see [docs/guide/18-releases.md](docs/guide/18-releases.md).
- **When a token is needed**: a granular token limited to the one package, with the lowest rights and an expiry date.
- **Rotation**: at least once a year, at once on any suspicion of a leak, when the maintainer changes, and when a person with access leaves. After rotation the old value is revoked, not just replaced.
- **If a secret leaks**: revoke it first, then replace it, then check the activity log of the service for misuse, and record what happened in the changelog if users are affected.

## Changing this document

Through a pull request, like any other change.
