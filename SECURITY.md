# Security Policy

## Reporting a Vulnerability

If you discover a security or privacy vulnerability in SchemaBrief, please report it responsibly through **GitHub Security Advisories**:

- [Open a private security advisory](https://github.com/pushkaraj007/SchemaBrief-dev/security/advisories/new)

Please do not open a public issue containing exploit details for unpatched vulnerabilities.

## Security Architecture

- **Browser-local execution:** User datasets are never uploaded to any server.
- **Content Security Policy:** Express serves a strict, WebAssembly-compatible CSP restricting script, worker, and network origins.
- **Pre-flight file guards:** Validates file size, extensions, and binary magic bytes (`.xlsx`, `.parquet`, `.sqlite`) before parsing.
- **Export sanitization:** Neutralizes spreadsheet formula injection (`=`, `+`, `-`, `@`, tab, CR) on exported CSV and Excel files while keeping genuine negative numbers numeric.
- **Read-only SQL guard:** Blocks destructive statements and multi-statement injections in the validated query studio.
- **Zero-leak logging:** Server logs record only method, path, status, request ID, and duration—never query payloads or user data.

## Supported Versions

| Version | Supported |
| --- | --- |
| `0.1.x` | Yes |
| `< 0.1` | No |
