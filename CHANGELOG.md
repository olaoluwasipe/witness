# Changelog

All notable changes to WitnessAI are documented here.

## [Unreleased]

### Changed

- **Case form** — Add step / Add If sit under each row so you can insert without scrolling to the list header.

### Fixed

- **Conditional steps** — If/Otherwise can wrap across lines and include spaces; the guard field accepts returns (collapsed to a single phrase when matching).

### Added

- **If / Yes / No blocks** — a flowchart section runs one arm of nested steps when text is on the page; per-step `if` / `unless` guards stay.
- **Conditional steps** — `if` / `unless` guards skip a step when text is missing (or present). Otherwise is the opposite guard on the next step.
- **Target login** — save credentials on a product; the worker reuses Playwright `storageState` on later runs.
- **Paste a case** — English becomes a reviewed What/When/Where prompt; structured fixture prose parses offline, free-form uses `parse.v1`.
- **Ship-as-you-go** — Cursor rule and skill commit each tested slice, update this changelog, and write `docs/features` notes. Checks are package typecheck (`schema`, `web`, `worker`), not PHP/Pest.
