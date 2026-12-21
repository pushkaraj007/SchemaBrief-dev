import {
  PRIMARY_PUBLIC_ORIGIN,
  PUBLIC_SEO_ROUTES,
  getIndexNowKey,
} from '../server/seoMeta.ts';

async function pingIndexNow(): Promise<void> {
  const origin = (process.env.PUBLIC_APP_URL || PRIMARY_PUBLIC_ORIGIN).trim().replace(/\/+$/, '');
  const host = new URL(origin).hostname.toLowerCase();
  const key = getIndexNowKey(origin, process.env.INDEXNOW_KEY);
  const keyLocation = `${origin}/${key}.txt`;
  const urlList = PUBLIC_SEO_ROUTES.map((r) => `${origin}${r.path === '/' ? '/' : r.path}`);

  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({
      host,
      key,
      keyLocation,
      urlList,
    }),
  });

  const body = await res.text().catch(() => '');
  console.log(`[indexnow] HTTP ${res.status} for ${urlList.length} URLs (key: ${keyLocation}) ${body}`);
  if (res.status !== 200 && res.status !== 202) {
    process.exitCode = 1;
  }
}

pingIndexNow().catch((err) => {
  console.error('[indexnow] Failed:', err);
  process.exit(1);
});
