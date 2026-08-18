# Changelog

All notable changes to WitnessAI are documented here.

## [Unreleased]

### Added

- **Conditional steps** — `if` / `unless` guards skip a step when text is missing (or present). Otherwise is the opposite guard on the next step.
- **Target login** — save credentials on a product; the worker reuses Playwright `storageState` on later runs.
- **Paste a case** — English becomes a reviewed What/When/Where prompt; structured fixture prose parses offline, free-form uses `parse.v1`.
- **Ship-as-you-go** — Cursor rule and skill commit each tested slice, update this changelog, and write `docs/features` notes. Checks are package typecheck (`schema`, `web`, `worker`), not PHP/Pest.
