/**
 * Centralized SchemaBrief application metadata, open-source links, and version info.
 * Single source of truth used across topbar, footer, trust modals, and issue links.
 */
export const APP_CONFIG = {
  name: 'SchemaBrief',
  version: '0.1.0',
  license: 'MIT',
  tagline: 'Private In-Browser Data & SQL Studio',
  canonicalOrigin: 'https://schemabrief.pages.dev',
  repoUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev',
  issuesUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/issues',
  newBugUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/issues/new?template=bug_report.yml',
  newFeatureUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/issues/new?template=feature_request.yml',
  releasesUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/releases',
  licenseUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/blob/main/LICENSE',
  privacyUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/blob/main/PRIVACY.md',
  securityUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/blob/main/SECURITY.md',
  changelogUrl: 'https://github.com/pushkaraj007/SchemaBrief-dev/blob/main/CHANGELOG.md',
  creator: {
    name: 'Pushkaraj Chaudhari',
    portfolioUrl: 'https://pushkaraj.pages.dev/',
    githubUrl: 'https://github.com/pushkaraj007',
    linkedinUrl: 'https://www.linkedin.com/in/pushkaraj-chaudhari',
  },
  writeUps: [
    {
      title: 'Why SchemaBrief runs 100% locally in DuckDB-Wasm',
      url: 'https://pushkaraj.pages.dev/writing/building-schemabrief-a-100-browser-local-data-workbench-with-duckdb-wasm',
      summary: 'Architecture rationale, local-first trade-offs, and browser WebAssembly execution model.',
    },
    {
      title: 'Engineering deep dive: engine, safety & context pruning',
      url: 'https://pushkaraj.pages.dev/writing/inside-schemabrief-duckdb-wasm-context-pruning-and-engineering-a-real-sql-engine-in-the-browser',
      summary: 'Deep dive into DuckDB-Wasm execution, duplicate-trap detection, and reproducible step auditing.',
    },
  ],
  changelog: [
    {
      version: '0.1.0',
      date: '2026-12-19',
      title: 'Initial Public Open-Source Release (Pre-1.0)',
      items: [
        'Five browser-local studios powered by DuckDB-Wasm: Explore, Visuals, Diff, Merge & Lookup, and Query Lab.',
        'Standardized h-9 toolbar hierarchy with grouped Transform and Export (CSV / Excel .xlsx) dropdowns across studios.',
        'Viewport-locked desktop layout with internal table/chart scrolling and collapsible Data Catalog rail.',
        'Balanced two-column Landing screen with drag-and-drop file loading, Paste DDL tab, and 3-file sample pack.',
        'Pre-flight file guards, formula-safe CSV/XLSX exports, per-studio error boundaries, and IndexedDB auto-save with snapshots.',
        'MIT License, Privacy/Terms/Security docs, Analytics Opt-Out, structured Express server, and Vitest test suite.',
      ],
    },
  ],
} as const;

export function buildGitHubIssueLink(title: string, details: string): string {
  const params = new URLSearchParams({
    title: title.slice(0, 100),
    body: details.slice(0, 1200),
  });
  return `${APP_CONFIG.issuesUrl}/new?${params.toString()}`;
}
