import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = path.resolve(__dirname, '..');

function readPackageVersion(): string {
  try {
    const raw = fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf-8');
    const parsed = JSON.parse(raw) as { version?: string };
    return typeof parsed.version === 'string' && parsed.version.trim() ? parsed.version : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

export interface ServerConfig {
  port: number;
  nodeEnv: string;
  isProduction: boolean;
  appVersion: string;
  explicitPublicUrl?: string;
  envAppUrl?: string;
  googleSiteVerification?: string;
  apiRateLimitPerMin: number;
}

export function loadServerConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const parsedPort = Number(process.env.PORT);
  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 3000,
    nodeEnv,
    isProduction: nodeEnv === 'production',
    appVersion: readPackageVersion(),
    explicitPublicUrl: process.env.CANONICAL_URL || process.env.PUBLIC_APP_URL,
    envAppUrl: process.env.APP_URL,
    googleSiteVerification: process.env.GOOGLE_SITE_VERIFICATION,
    apiRateLimitPerMin: Number(process.env.API_RATE_LIMIT_PER_MIN) || 120,
  };
}
