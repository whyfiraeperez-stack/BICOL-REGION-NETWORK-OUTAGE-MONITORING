/**
 * Cloudflare Worker entrypoint for Bicol Network Monitoring
 * Handles /api/sheets live Google Sheet syncing on Cloudflare Workers (bicol-region-network-outage-monitoring.almasorupdate.workers.dev)
 * and delegates static SPA assets to env.ASSETS.
 */

const LIVE_UPSTREAM_BASE =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets';

let isolateCachedBody = null;
let isolateFetchedAt = 0;
let isolateInFlight = null;

function pemToArrayBuffer(pem) {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function base64UrlEncodeString(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlEncodeBuffer(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function fetchDirectGoogleSheetIfConfigured(env, tab) {
  const sheetId =
    env?.GOOGLE_SHEET_ID || env?.SPREADSHEET_ID || env?.SHEET_ID || env?.VITE_GOOGLE_SHEET_ID;
  if (!sheetId) return null;

  let clientEmail = env?.GOOGLE_SERVICE_ACCOUNT_EMAIL || env?.GOOGLE_CLIENT_EMAIL;
  let privateKey = env?.GOOGLE_PRIVATE_KEY;

  if ((!clientEmail || !privateKey) && env?.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT_JSON);
      clientEmail = parsed.client_email;
      privateKey = parsed.private_key;
    } catch {
      // Ignore malformed JSON
    }
  }

  let apiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
    sheetId
  )}/values/${encodeURIComponent(tab)}`;
  const headers = { accept: 'application/json' };

  if (clientEmail && privateKey) {
    const nowSec = Math.floor(Date.now() / 1000);
    const headerSegment = base64UrlEncodeString(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const payloadSegment = base64UrlEncodeString(
      JSON.stringify({
        iss: clientEmail,
        scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
        aud: 'https://oauth2.googleapis.com/token',
        exp: nowSec + 3600,
        iat: nowSec,
      })
    );
    const signingInput = `${headerSegment}.${payloadSegment}`;
    const cryptoKey = await crypto.subtle.importKey(
      'pkcs8',
      pemToArrayBuffer(privateKey),
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const signature = await crypto.subtle.sign(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      new TextEncoder().encode(signingInput)
    );
    const jwt = `${signingInput}.${base64UrlEncodeBuffer(signature)}`;

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
    });
    if (!tokenRes.ok) return null;
    const tokenData = await tokenRes.json();
    if (!tokenData?.access_token) return null;
    headers.authorization = `Bearer ${tokenData.access_token}`;
  } else if (env?.GOOGLE_API_KEY) {
    apiUrl += `?key=${encodeURIComponent(env.GOOGLE_API_KEY)}`;
  } else {
    return null;
  }

  const sheetRes = await fetch(apiUrl, { headers });
  if (!sheetRes.ok) return null;
  const sheetData = await sheetRes.json();
  const values = Array.isArray(sheetData?.values) ? sheetData.values : [];
  if (values.length <= 1) return null;

  const rawHeaders = values[0].map((h, i) =>
    h && String(h).trim() ? String(h).trim() : `Column ${i + 1}`
  );
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    const rowArr = values[r];
    if (!Array.isArray(rowArr) || rowArr.length < 2) continue;
    const obj = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      obj[rawHeaders[c]] = rowArr[c] !== undefined && rowArr[c] !== null ? String(rowArr[c]) : '';
    }
    rows.push(obj);
  }

  return JSON.stringify({
    syncedAt: new Date().toISOString(),
    sheets: {
      [tab]: {
        headers: rawHeaders,
        rows,
      },
    },
  });
}

async function pullUpstreamLiveJson(env, tab, view) {
  const upstreamUrl = new URL(LIVE_UPSTREAM_BASE);
  upstreamUrl.searchParams.set('tab', tab);
  if (view) {
    upstreamUrl.searchParams.set('view', view);
  }

  // 1. Primary on Cloudflare Workers: Direct Service Binding to regional-network-monitoring
  if (
    env &&
    env.REGIONAL_NETWORK_WORKER &&
    typeof env.REGIONAL_NETWORK_WORKER.fetch === 'function'
  ) {
    try {
      const boundReq = new Request(upstreamUrl.toString(), {
        method: 'GET',
        headers: {
          accept: 'application/json',
          'cache-control': 'no-cache',
          pragma: 'no-cache',
        },
      });
      const boundRes = await env.REGIONAL_NETWORK_WORKER.fetch(boundReq);
      if (boundRes && boundRes.ok) {
        const text = await boundRes.text();
        if (text && text.trim().startsWith('{')) {
          return text;
        }
      }
    } catch {
      // Fall through to direct Google Sheets or public fetch
    }
  }

  // 2. Secondary: Direct Google Sheets API v4 if credentials are provided on this Worker
  try {
    const directBody = await fetchDirectGoogleSheetIfConfigured(env, tab);
    if (directBody) return directBody;
  } catch {
    // Fall through to public fetch
  }

  // 3. Tertiary: Global fetch (with global_fetch_strictly_public compatibility flag)
  const upstreamRes = await fetch(upstreamUrl.toString(), {
    method: 'GET',
    headers: {
      accept: 'application/json',
      'cache-control': 'no-cache',
      pragma: 'no-cache',
      'user-agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    },
    cf: {
      cacheTtl: 0,
      cacheEverything: false,
    },
  });

  if (!upstreamRes.ok) {
    throw new Error(`Upstream returned HTTP ${upstreamRes.status}`);
  }

  const text = await upstreamRes.text();
  if (!text || !text.trim().startsWith('{')) {
    throw new Error('Invalid JSON from upstream worker');
  }
  return text;
}

async function refreshIsolateCache(env, tab) {
  if (isolateInFlight) return isolateInFlight;
  isolateInFlight = (async () => {
    try {
      const freshBody = await pullUpstreamLiveJson(env, tab, null);
      if (freshBody) {
        isolateCachedBody = freshBody;
        isolateFetchedAt = Date.now();
      }
      return freshBody;
    } finally {
      isolateInFlight = null;
    }
  })();
  return isolateInFlight;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === '/api/sheets' || url.pathname.startsWith('/api/sheets')) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type, Accept',
          },
        });
      }

      const tab = url.searchParams.get('tab') || 'DATABASE';
      const view = url.searchParams.get('view');
      const force = url.searchParams.get('force') === '1';

      // Fast path for view=dashboard or custom views
      if (view) {
        try {
          const body = await pullUpstreamLiveJson(env, tab, view);
          return new Response(body, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'access-control-allow-origin': '*',
              'cache-control': 'no-store, no-cache, must-revalidate',
              'x-bicol-network-worker': 'handled',
            },
          });
        } catch (err) {
          return new Response(
            JSON.stringify({ error: err instanceof Error ? err.message : 'Upstream error' }),
            {
              status: 502,
              headers: {
                'content-type': 'application/json; charset=utf-8',
                'access-control-allow-origin': '*',
                'cache-control': 'no-store',
              },
            }
          );
        }
      }

      const now = Date.now();
      const cacheAgeMs = now - isolateFetchedAt;

      // If isolate cache is warm (< 3.5s old) and not forced, return immediately; if > 3.5s, trigger background refresh
      if (isolateCachedBody && !force && cacheAgeMs < 3_500) {
        return new Response(isolateCachedBody, {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'access-control-allow-origin': '*',
            'cache-control': 'no-store, no-cache, must-revalidate',
            'x-bicol-network-worker': 'handled-cache',
          },
        });
      }

      try {
        const freshBody = await refreshIsolateCache(env, tab);
        if (freshBody) {
          return new Response(freshBody, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'access-control-allow-origin': '*',
              'cache-control': 'no-store, no-cache, must-revalidate',
              'x-bicol-network-worker': 'handled-live',
            },
          });
        }
      } catch {
        if (isolateCachedBody) {
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(refreshIsolateCache(env, tab).catch(() => undefined));
          }
          return new Response(isolateCachedBody, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'access-control-allow-origin': '*',
              'cache-control': 'no-store, no-cache, must-revalidate',
              'x-bicol-network-worker': 'handled-stale',
            },
          });
        }
      }

      // Final fallback inside Worker: serve bundled bicol_live_sheet_cache.json from static ASSETS
      if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        const fallbackUrl = new URL('/assets/aistudio/bicol_live_sheet_cache.json', request.url);
        const assetRes = await env.ASSETS.fetch(new Request(fallbackUrl.toString()));
        if (assetRes && assetRes.ok) {
          return new Response(assetRes.body, {
            status: 200,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              'access-control-allow-origin': '*',
              'cache-control': 'no-store, no-cache, must-revalidate',
              'x-bicol-network-worker': 'handled-asset-fallback',
            },
          });
        }
      }

      return new Response(JSON.stringify({ error: 'Unable to reach live Google Sheet worker' }), {
        status: 502,
        headers: {
          'content-type': 'application/json; charset=utf-8',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
      });
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
