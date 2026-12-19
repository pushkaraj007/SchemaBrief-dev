import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from '../server/middleware.ts';
import { buildSecurityTxt } from '../server/seoMeta.ts';
import { APP_CONFIG } from '../src/engine/appConfig.ts';
import {
  FILE_GUARD_LIMITS,
  formatByteSize,
  neutralizeSpreadsheetFormula,
  sanitizeSqlIdentifier,
  validateFileMetadata,
  validateMagicBytes,
} from '../src/engine/fileGuards.ts';

describe('SchemaBrief File Guards, Resilience & OSS Readiness', () => {
  it('validates file metadata boundaries cleanly', () => {
    expect(validateFileMetadata('empty.csv', 0).ok).toBe(false);
    expect(validateFileMetadata('empty.csv', 0).code).toBe('EMPTY_FILE');

    expect(validateFileMetadata('malware.exe', 1024).ok).toBe(false);
    expect(validateFileMetadata('malware.exe', 1024).code).toBe('UNSUPPORTED_EXT');

    const warn = validateFileMetadata('big.csv', FILE_GUARD_LIMITS.softFileSizeBytes + 1024);
    expect(warn.ok).toBe(true);
    expect(warn.severity).toBe('warn');
    expect(warn.code).toBe('LARGE_FILE_WARN');

    const blocked = validateFileMetadata('huge.csv', FILE_GUARD_LIMITS.hardFileSizeBytes + 1);
    expect(blocked.ok).toBe(false);
    expect(blocked.code).toBe('FILE_TOO_LARGE');

    const ok = validateFileMetadata('sales.parquet', 1024 * 250);
    expect(ok.ok).toBe(true);
    expect(ok.severity).toBe('ok');
    expect(ok.detectedFormat).toBe('parquet');
  });

  it('catches disguised or corrupt binary headers using magic bytes', () => {
    const enc = new TextEncoder();

    expect(validateMagicBytes('parquet', enc.encode('NOTP'), 'fake.parquet').ok).toBe(false);
    expect(validateMagicBytes('parquet', enc.encode('PAR1'), 'real.parquet').ok).toBe(true);

    expect(validateMagicBytes('sqlite', enc.encode('<html>bad</html>'), 'fake.sqlite').ok).toBe(
      false,
    );
    expect(validateMagicBytes('sqlite', enc.encode('SQLite format 3\0'), 'real.sqlite').ok).toBe(
      true,
    );

    expect(validateMagicBytes('excel', enc.encode('col1,col2'), 'renamed.xlsx').ok).toBe(false);
    expect(validateMagicBytes('excel', new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'real.xlsx').ok).toBe(
      true,
    );
  });

  it('neutralizes spreadsheet formula injection while preserving genuine negative numbers', () => {
    expect(neutralizeSpreadsheetFormula('=HYPERLINK("https://evil.example")')).toBe(
      '\'=HYPERLINK("https://evil.example")',
    );
    expect(neutralizeSpreadsheetFormula('+1+1')).toBe("'+1+1");
    expect(neutralizeSpreadsheetFormula('@SUM(A1:A2)')).toBe("'@SUM(A1:A2)");
    expect(neutralizeSpreadsheetFormula('-cmd|/c calc')).toBe("'-cmd|/c calc");
    expect(neutralizeSpreadsheetFormula('-42.5')).toBe('-42.5');
    expect(neutralizeSpreadsheetFormula('Normal text')).toBe('Normal text');
    expect(neutralizeSpreadsheetFormula(123)).toBe(123);
  });

  it('sanitizes SQL identifiers and formats bytes consistently', () => {
    expect(sanitizeSqlIdentifier('2026 Q4 Sales Report!.csv')).toBe('t_2026_Q4_Sales_Report');
    expect(sanitizeSqlIdentifier('---.csv', 'fallback')).toBe('fallback');
    expect(formatByteSize(512)).toBe('512 B');
    expect(formatByteSize(2048)).toBe('2.0 KB');
    expect(formatByteSize(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('serves strict WebAssembly-compatible CSP and open-source security.txt', () => {
    const prodCsp = buildContentSecurityPolicy(true);
    expect(prodCsp).toContain("'wasm-unsafe-eval'");
    expect(prodCsp).toContain("object-src 'none'");
    expect(prodCsp).toContain("base-uri 'self'");
    expect(prodCsp).not.toContain('ws:');

    const secTxt = buildSecurityTxt('https://schemabrief.ai.studio');
    expect(secTxt).toContain(APP_CONFIG.repoUrl);
    expect(secTxt).toContain('security/advisories/new');
  });

  it('ships complete MIT open-source docs, opt-out analytics gate, and v0.1.0 metadata', () => {
    for (const file of [
      'LICENSE',
      'README.md',
      'PRIVACY.md',
      'TERMS.md',
      'SECURITY.md',
      'CONTRIBUTING.md',
      'CHANGELOG.md',
    ]) {
      expect(fs.existsSync(path.resolve(file)), `Missing required OSS doc: ${file}`).toBe(true);
    }

    const pkg = JSON.parse(fs.readFileSync(path.resolve('package.json'), 'utf-8')) as {
      name: string;
      version: string;
      license: string;
    };
    expect(pkg.name).toBe('schemabrief');
    expect(pkg.version).toBe(APP_CONFIG.version);
    expect(pkg.license).toBe('MIT');

    const indexHtml = fs.readFileSync(path.resolve('index.html'), 'utf-8');
    expect(indexHtml).toContain('schemabrief-analytics-opt-out');
    expect(indexHtml).toContain('#0F766E');
    expect(indexHtml).not.toContain('#1A73E8');

    const css = fs.readFileSync(path.resolve('src/index.css'), 'utf-8');
    expect(css).not.toMatch(/#1A73E8|#131314|#8AB4F8/i);
  });
});
