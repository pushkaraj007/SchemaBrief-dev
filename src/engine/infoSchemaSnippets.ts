import type { SqlDialect } from './types.ts';

export const INFORMATION_SCHEMA_SNIPPETS: Record<SqlDialect, string> = {
  PostgreSQL: `-- Run locally in psql / DBeaver — exports metadata JSON ONLY (zero row data)
SELECT json_agg(t) AS schema_catalog
FROM (
  SELECT
    c.table_name,
    c.column_name,
    c.data_type,
    (c.is_nullable = 'YES') AS nullable,
    EXISTS (
      SELECT 1 FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
      WHERE tc.constraint_type = 'PRIMARY KEY'
        AND tc.table_schema = c.table_schema
        AND tc.table_name = c.table_name
        AND kcu.column_name = c.column_name
    ) AS is_pk
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
  ORDER BY c.table_name, c.ordinal_position
) t;`,
  MySQL: `-- Exports schema metadata JSON ONLY (zero row data)
SELECT JSON_ARRAYAGG(
  JSON_OBJECT(
    'table_name', TABLE_NAME,
    'column_name', COLUMN_NAME,
    'data_type', COLUMN_TYPE,
    'nullable', IS_NULLABLE = 'YES',
    'is_pk', COLUMN_KEY = 'PRI'
  )
) AS schema_catalog
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = DATABASE();`,
  'SQL Server': `-- Exports schema metadata JSON ONLY (zero row data)
SELECT
  c.TABLE_NAME AS table_name,
  c.COLUMN_NAME AS column_name,
  c.DATA_TYPE AS data_type,
  CASE WHEN c.IS_NULLABLE = 'YES' THEN CAST(1 AS BIT) ELSE CAST(0 AS BIT) END AS nullable,
  CASE WHEN pk.COLUMN_NAME IS NOT NULL THEN CAST(1 AS BIT) ELSE CAST(0 AS BIT) END AS is_pk
FROM INFORMATION_SCHEMA.COLUMNS c
LEFT JOIN (
  SELECT ku.TABLE_NAME, ku.COLUMN_NAME
  FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS tc
  JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE ku ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME
  WHERE tc.CONSTRAINT_TYPE = 'PRIMARY KEY'
) pk ON pk.TABLE_NAME = c.TABLE_NAME AND pk.COLUMN_NAME = c.COLUMN_NAME
FOR JSON PATH;`,
  Oracle: `-- Exports schema metadata rows (export query result as JSON in SQL Developer)
SELECT
  c.TABLE_NAME AS table_name,
  c.COLUMN_NAME AS column_name,
  c.DATA_TYPE AS data_type,
  CASE WHEN c.NULLABLE = 'Y' THEN 1 ELSE 0 END AS nullable
FROM USER_TAB_COLUMNS c
ORDER BY c.TABLE_NAME, c.COLUMN_ID;`,
  DuckDB: `-- Exports local DuckDB metadata JSON ONLY (zero row data)
SELECT json_group_array(json_object(
  'table_name', table_name,
  'column_name', column_name,
  'data_type', data_type,
  'nullable', is_nullable = 'YES'
)) AS schema_catalog
FROM information_schema.columns
WHERE table_schema = 'main';`,
  Snowflake: `-- Exports Snowflake metadata JSON ONLY (zero row data)
SELECT ARRAY_AGG(OBJECT_CONSTRUCT(
  'table_name', TABLE_NAME,
  'column_name', COLUMN_NAME,
  'data_type', DATA_TYPE,
  'nullable', IS_NULLABLE = 'YES'
)) AS schema_catalog
FROM INFORMATION_SCHEMA.COLUMNS
WHERE TABLE_SCHEMA = CURRENT_SCHEMA();`,
};
