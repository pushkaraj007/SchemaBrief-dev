# Changelog

All notable changes to SchemaBrief are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Planned
- Modular decomposition of larger studio components (`ExploreView`, `VisualsStudioView`, `QueryLabView`).
- Automated end-to-end browser tests for core workflows.

## [0.1.0] - 2026-12-19

Initial public pre-1.0 open-source release.

### Added
- Five browser-local DuckDB-Wasm studios: **Explore**, **Visuals**, **Diff**, **Merge & Lookup**, and **Query Lab**.
- Standardized reusable `ActionDropdown` component grouping **Transform** and **Export** (`CSV` / `Excel .xlsx`) actions consistently across studios.
- Viewport-locked desktop workspace shell with internal sticky-header table scrolling and collapsible Data Catalog rail.
- Balanced two-column Landing screen with drag-and-drop upload, Paste SQL DDL tab, and opt-in 3-file sample dataset.
- Pre-flight file guards (extension, magic bytes, 50 MB warn / 250 MB cap), spreadsheet formula-injection neutralization, and 30s DuckDB-Wasm worker timeout recovery.
- Per-studio `StudioErrorBoundary` with retry, engine reset, and pre-filled GitHub issue links.
- In-app **Privacy, Terms, Docs, Changelog & Support** modal plus explicit Analytics Opt-Out (`schemabrief-analytics-opt-out`).
- Structured Express server (`server/config.ts`, `server/middleware.ts`, `server/routes.ts`, `server/errorHandler.ts`) with `/api/health`, iframe-safe CSP, and graceful shutdown.
- MIT License, GitHub issue templates, CI workflow, and `main` + `develop` branch structure.
