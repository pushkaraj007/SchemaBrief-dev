import type {
  AnalyzedSchema,
  SqlDialect,
  SqlValidationIssue,
  SqlValidationResult,
} from './types.ts';

const WRITE_KEYWORD_REGEX =
  /^\s*(?:DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|CREATE|REPLACE|MERGE|GRANT|REVOKE|ATTACH|DETACH|COPY|PRAGMA|EXEC|CALL)\b/i;

const MULTI_STMT_WRITE_REGEX =
  /;\s*(?:DROP|DELETE|UPDATE|INSERT|ALTER|TRUNCATE|CREATE|REPLACE|MERGE|GRANT|REVOKE|ATTACH|DETACH|COPY|PRAGMA|EXEC|CALL)\b/i;

const READ_PREFIX_REGEX = /^\s*(?:SELECT|WITH|EXPLAIN|DESCRIBE|SHOW|SUMMARIZE|PRAGMA\s+TABLE_INFO|VALUES)\b/i;

const SQL_RESERVED_AFTER_TABLE = new Set([
  'ON',
  'WHERE',
  'GROUP',
  'ORDER',
  'LIMIT',
  'OFFSET',
  'JOIN',
  'LEFT',
  'RIGHT',
  'INNER',
  'OUTER',
  'CROSS',
  'FULL',
  'NATURAL',
  'HAVING',
  'QUALIFY',
  'WINDOW',
  'UNION',
  'INTERSECT',
  'EXCEPT',
  'FETCH',
  'SET',
  'USING',
  'VALUES',
]);

/**
 * Strips SQL comments and single-quoted string literals (replacing strings with '')
 * so structural regex checks never false-trigger on text inside quotes.
 */
function stripCommentsAndLiterals(sql: string): {
  cleaned: string;
  unclosedQuote: boolean;
  unbalancedParens: number;
} {
  let out = '';
  let i = 0;
  let inSingle = false;
  let inDouble = false;
  let parenDepth = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        while (i < sql.length && sql[i] !== '\n') i++;
        continue;
      }
      if (ch === '/' && next === '*') {
        i += 2;
        while (i < sql.length && !(sql[i] === '*' && sql[i + 1] === '/')) i++;
        i += 2;
        out += ' ';
        continue;
      }
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        i += 2;
        continue;
      }
      inSingle = !inSingle;
      out += "'";
      i++;
      continue;
    }

    if (ch === '"' && !inSingle) {
      if (inDouble && next === '"') {
        out += '""';
        i += 2;
        continue;
      }
      inDouble = !inDouble;
      out += '"';
      i++;
      continue;
    }

    if (inSingle) {
      i++;
      continue;
    }

    if (!inDouble) {
      if (ch === '(') parenDepth++;
      else if (ch === ')') parenDepth--;
    }

    out += ch;
    i++;
  }

  return {
    cleaned: out.trim(),
    unclosedQuote: inSingle || inDouble,
    unbalancedParens: parenDepth,
  };
}

/**
 * Zero-dependency, DuckDB-aware deterministic SQL safety & schema validator.
 * Blocks write/DDL statements, validates table & qualified column existence,
 * warns on shadow tables, and catches crimson fan-out join traps.
 */
export function validateSqlAgainstSchema(
  rawSql: string,
  schema: AnalyzedSchema,
  _dialect: SqlDialect,
): SqlValidationResult {
  const sql = (rawSql || '').trim();
  const issues: SqlValidationIssue[] = [];

  if (!sql) {
    return {
      valid: false,
      readOnlySafe: true,
      statementType: 'EMPTY',
      referencedTables: [],
      referencedColumns: [],
      issues: [{ severity: 'error', code: 'SYNTAX_ERROR', message: 'Enter a SQL query to validate.' }],
    };
  }

  const { cleaned, unclosedQuote, unbalancedParens } = stripCommentsAndLiterals(sql);

  if (WRITE_KEYWORD_REGEX.test(cleaned) || MULTI_STMT_WRITE_REGEX.test(cleaned)) {
    issues.push({
      severity: 'error',
      code: 'UNSAFE_WRITE',
      message:
        'Blocked: Only read-only SELECT / WITH queries are allowed. Destructive or write statements are rejected.',
    });
    return {
      valid: false,
      readOnlySafe: false,
      statementType: 'UNSAFE',
      referencedTables: [],
      referencedColumns: [],
      issues,
    };
  }

  if (unclosedQuote) {
    issues.push({
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message: 'Unclosed string literal or quoted identifier detected.',
    });
  }

  if (unbalancedParens !== 0) {
    issues.push({
      severity: 'error',
      code: 'SYNTAX_ERROR',
      message:
        unbalancedParens > 0
          ? `Missing ${unbalancedParens} closing parenthesis ")".`
          : `Unexpected ${Math.abs(unbalancedParens)} extra closing parenthesis ")".`,
    });
  }

  const statementType = /^\s*WITH\b/i.test(cleaned)
    ? 'WITH'
    : /^\s*SUMMARIZE\b/i.test(cleaned)
      ? 'SUMMARIZE'
      : /^\s*DESCRIBE\b/i.test(cleaned)
        ? 'DESCRIBE'
        : /^\s*EXPLAIN\b/i.test(cleaned)
          ? 'EXPLAIN'
          : 'SELECT';

  if (!READ_PREFIX_REGEX.test(cleaned)) {
    issues.push({
      severity: 'warning',
      code: 'SYNTAX_ERROR',
      message: 'Query should start with SELECT, WITH, SUMMARIZE, DESCRIBE, or EXPLAIN.',
    });
  }

  const knownTables = new Map<
    string,
    { name: string; cols: Set<string>; role: string; shadowOf?: string }
  >();
  for (const t of schema.tables) {
    knownTables.set(t.name.toUpperCase(), {
      name: t.name,
      cols: new Set(t.columns.map((c) => c.name.toUpperCase())),
      role: t.role,
      shadowOf: t.shadowOf,
    });
  }

  // Collect CTE names so they are never flagged as unknown tables
  const cteNames = new Set<string>();
  const cteRegex = /\b(?:WITH|,)\s*(?:RECURSIVE\s+)?["`[]?([A-Za-z_][A-Za-z0-9_$]*)["`\]]?\s+AS\s*\(/gi;
  let cm: RegExpExecArray | null;
  while ((cm = cteRegex.exec(cleaned)) !== null) {
    if (cm[1]) cteNames.add(cm[1].toUpperCase());
  }

  const referencedTables = new Set<string>();
  const referencedColumns = new Set<string>();
  const aliasToTable = new Map<string, string>();

  // Extract FROM / JOIN table identifiers + optional aliases
  const fromJoinRegex =
    /\b(?:FROM|JOIN)\s+(?!\()(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_$]*))(?:\s+(?:AS\s+)?(?:"([^"]+)"|`([^`]+)`|\[([^\]]+)\]|([A-Za-z_][A-Za-z0-9_$]*)))?/gi;

  let m: RegExpExecArray | null;
  while ((m = fromJoinRegex.exec(cleaned)) !== null) {
    const tbl = (m[1] || m[2] || m[3] || m[4] || '').trim();
    const maybeAlias = (m[5] || m[6] || m[7] || m[8] || '').trim();
    if (!tbl) continue;

    const tblUp = tbl.toUpperCase();
    // Skip table functions like read_csv(...) or information_schema
    if (tblUp === 'INFORMATION_SCHEMA' || tblUp === 'DUAL') continue;

    if (!cteNames.has(tblUp)) {
      referencedTables.add(tbl);
      aliasToTable.set(tblUp, tblUp);
    }
    if (maybeAlias && !SQL_RESERVED_AFTER_TABLE.has(maybeAlias.toUpperCase())) {
      aliasToTable.set(maybeAlias.toUpperCase(), tblUp);
    }
  }

  // 1. Validate referenced tables exist & check for shadow tables
  for (const tbl of referencedTables) {
    const upper = tbl.toUpperCase();
    const meta = knownTables.get(upper);
    if (!meta) {
      issues.push({
        severity: 'error',
        code: 'UNKNOWN_TABLE',
        message: `Unknown table "${tbl}" — not present in the loaded schema.`,
      });
    } else if (meta.role === 'shadow') {
      issues.push({
        severity: 'warning',
        code: 'SHADOW_TABLE',
        message: `Shadow table "${meta.name}" referenced. ${
          meta.shadowOf
            ? `Prefer current master table "${meta.shadowOf}" to avoid duplicate historical snapshots.`
            : 'Verify you intend to query archival rows.'
        }`,
      });
    }
  }

  // 2. Validate qualified column references (table_or_alias.column)
  const qualColRegex =
    /(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))\s*\.\s*(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))/g;
  let qm: RegExpExecArray | null;
  while ((qm = qualColRegex.exec(cleaned)) !== null) {
    const prefix = (qm[1] || qm[2] || '').trim();
    const colName = (qm[3] || qm[4] || '').trim();
    if (!prefix || !colName || colName === '*') continue;

    const prefixUp = prefix.toUpperCase();
    const resolvedTableUpper = aliasToTable.get(prefixUp);
    if (!resolvedTableUpper || cteNames.has(resolvedTableUpper)) continue;

    referencedColumns.add(`${prefix}.${colName}`);
    const meta = knownTables.get(resolvedTableUpper);
    if (meta && !meta.cols.has(colName.toUpperCase())) {
      issues.push({
        severity: 'error',
        code: 'UNKNOWN_COLUMN',
        message: `Unknown column "${prefix}.${colName}" — column "${colName}" does not exist on table "${meta.name}".`,
      });
    }
  }

  // 3. Detect Crimson Fan-Out Join Trap predicates in JOIN ... ON a.COL = b.COL
  const trapColNames = new Set(
    schema.edges
      .filter((e) => e.kind === 'trap')
      .flatMap((e) => [e.sourceColumn.toUpperCase(), e.targetColumn.toUpperCase()]),
  );
  if (trapColNames.size > 0) {
    const joinOnRegex =
      /\bON\s+[A-Za-z_][A-Za-z0-9_$]*\.(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))\s*=\s*[A-Za-z_][A-Za-z0-9_$]*\.(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))/gi;
    let jm: RegExpExecArray | null;
    while ((jm = joinOnRegex.exec(cleaned)) !== null) {
      const leftCol = (jm[1] || jm[2] || '').toUpperCase();
      const rightCol = (jm[3] || jm[4] || '').toUpperCase();
      if (leftCol && leftCol === rightCol && trapColNames.has(leftCol)) {
        issues.push({
          severity: 'error',
          code: 'FAN_OUT_JOIN',
          message: `Many-to-Many row multiplication detected on "${leftCol}". Joining on non-unique column "${leftCol}" multiplies rows and inflates SUM()/COUNT() totals.`,
        });
      }
    }
  }

  const readOnlySafe = !issues.some((i) => i.code === 'UNSAFE_WRITE');
  const hasErrors = issues.some((i) => i.severity === 'error');

  return {
    valid: !hasErrors,
    readOnlySafe,
    statementType,
    referencedTables: Array.from(referencedTables),
    referencedColumns: Array.from(referencedColumns),
    issues,
  };
}
