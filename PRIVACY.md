# Privacy Policy

**Last updated:** December 19, 2026

SchemaBrief is built around a strict browser-local processing model.

## 1. Your Files & Data Never Leave Your Browser

- All CSV, TSV, Excel, JSON, Parquet, DuckDB, SQLite, and SQL DDL files are read, parsed, profiled, joined, charted, and queried directly inside your browser using DuckDB-Wasm.
- Auto-saved workspaces, named snapshots, and UI preferences are stored exclusively in your browser's local **IndexedDB** and **localStorage**.
- SchemaBrief has no backend database, no user accounts, and no server-side API that uploads or inspects your files, schemas, row values, or SQL queries.
- You can erase all local files, snapshots, and preferences at any time using **Workspace → Local Save & Snapshots → Wipe All Local Data** or by clearing browser site data.

## 2. Anonymous Route-View Analytics

SchemaBrief collects only anonymous, aggregate page-view counts to understand tool usage. It never reads, logs, or transmits file names, column names, row data, SQL text, or exported content.

## 3. Optional Client-Side AI Keys (BYOK)

If you voluntarily configure your own API key in Settings, it stays inside browser local storage and calls go directly from your browser to the provider you configured. SchemaBrief operates no proxy or server-side LLM for user data.

## 4. Questions or Verification

Because SchemaBrief is open source under the MIT License, you can inspect the full codebase and network activity directly at [github.com/pushkaraj007/SchemaBrief-dev](https://github.com/pushkaraj007/SchemaBrief-dev) or open an issue for questions.
