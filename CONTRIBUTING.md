# Contributing to SchemaBrief

Thank you for helping make SchemaBrief better.

## Branching & Workflow

- **`main`** holds tagged, stable releases (`v0.1.0`, etc.).
- **`develop`** is the default integration branch for ongoing work.

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/pushkaraj007/SchemaBrief-dev.git
   cd schemabrief
   git checkout develop
   npm install
   ```
2. Create a feature branch from `develop`:
   ```bash
   git checkout -b feat/your-change
   ```
3. Run the local dev server:
   ```bash
   npm run dev
   ```
4. Before opening a pull request against **`develop`**, verify all checks pass:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

## Commit Style

Use concise [Conventional Commits](https://www.conventionalcommits.org/):
- `feat:` new user-facing capability
- `fix:` bug fix
- `refactor:` code structure cleanup without behavior change
- `docs:` documentation updates
- `test:` test additions or fixes

## Guidelines

- **Preserve local-first privacy:** Never send user files, schemas, rows, or SQL text to external servers.
- **Keep UI standardized & simple:** Use `h-9` toolbar controls, group related secondary actions in `ActionDropdown`, and avoid nested scrolling traps.
- **No unsafe sinks:** Do not introduce `dangerouslySetInnerHTML`, `eval()`, `window.alert()`, or unescaped HTML interpolation.
- **Update tests & changelog:** Add Vitest coverage for parser/guard/backend changes and note user-visible updates under `[Unreleased]` in `CHANGELOG.md`.

## License

By contributing, you agree that your contributions will be licensed under the [MIT License](./LICENSE).
