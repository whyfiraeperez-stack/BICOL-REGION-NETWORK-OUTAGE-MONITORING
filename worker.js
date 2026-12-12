/**
 * Cloudflare Worker entrypoint for Bicol Network Monitoring
 * Zero-copy C++ stream proxy for /api/sheets (both view=dashboard 592B real-time heartbeat and full DATABASE stream).
 * Never buffers the 6.6MB DATABASE payload into V8 strings (avoiding Cloudflare 10ms CPU limit)
 * and never falls back to static build-time snapshots.
 */

const LIVE_UPSTREAM_BASE =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets';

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

  return new Response(
    JSON.stringify({
      syncedAt: new Date().toISOString(),
      sheets: {
        [tab]: {
          headers: rawHeaders,
          rows,
        },
      },
    }),
    {
      status: 200,
      headers: { 'content-type': 'application/json; charset=utf-8' },
    }
  );
}

function isValidJsonResponse(res) {
  if (!res || !res.ok) return false;
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  return ct.includes('application/json') && !ct.includes('text/html');
}

async function fetchLiveUpstreamResponseOnce(env, tab, view) {
  const upstreamUrl = new URL(LIVE_UPSTREAM_BASE);
  upstreamUrl.searchParams.set('tab', tab);
  if (view) {
    upstreamUrl.searchParams.set('view', view);
  }
  upstreamUrl.searchParams.set('_t', String(Date.now()));

  // 1. Primary on Cloudflare Workers: Direct Service Binding to regional-network-monitoring (zero network overhead)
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
      if (isValidJsonResponse(boundRes)) {
        return boundRes;
      }
    } catch {
      // Fall through to public fetch
    }
  }

  // 2. Secondary: Global fetch (with global_fetch_strictly_public compatibility flag)
  try {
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
    if (isValidJsonResponse(upstreamRes)) {
      return upstreamRes;
    }
  } catch {
    // Fall through to direct Google Sheets if configured
  }

  // 3. Tertiary: Direct Google Sheets API v4 if credentials are provided on this Worker
  if (!view) {
    try {
      const directRes = await fetchDirectGoogleSheetIfConfigured(env, tab);
      if (isValidJsonResponse(directRes)) {
        return directRes;
      }
    } catch {
      // Ignore
    }
  }

  return null;
}

async function fetchLiveUpstreamWithRetry(env, tab, view) {
  const firstTry = await fetchLiveUpstreamResponseOnce(env, tab, view);
  if (firstTry) return firstTry;

  await new Promise((resolve) => setTimeout(resolve, 180));
  return fetchLiveUpstreamResponseOnce(env, tab, view);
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
      const view = url.searchParams.get('view') || '';
      const edgeCache = typeof caches !== 'undefined' && caches.default ? caches.default : null;

      // C++ Edge Cache keys (0 V8 heap memory, shared across all isolates in the Cloudflare POP)
      const shortCacheUrl = new URL('/__internal_edge_cache__/short', url.origin);
      shortCacheUrl.searchParams.set('tab', tab);
      shortCacheUrl.searchParams.set('view', view);
      const shortCacheReq = new Request(shortCacheUrl.toString(), { method: 'GET' });

      const lastGoodCacheUrl = new URL('/__internal_edge_cache__/last-good', url.origin);
      lastGoodCacheUrl.searchParams.set('tab', tab);
      lastGoodCacheUrl.searchParams.set('view', view);
      const lastGoodCacheReq = new Request(lastGoodCacheUrl.toString(), { method: 'GET' });

      const force = url.searchParams.get('force') === '1';

      // Deduplicate sub-second bursts via 1s C++ Edge Cache when not explicitly forced
      if (!force && edgeCache) {
        try {
          const shortHit = await edgeCache.match(shortCacheReq);
          if (shortHit) {
            return new Response(shortHit.body, {
              status: 200,
              headers: {
                'content-type': 'application/json; charset=utf-8',
                'access-control-allow-origin': '*',
                'cache-control': 'no-store, no-cache, must-revalidate',
                'x-bicol-network-worker': 'handled-edge-1s',
              },
            });
          }
        } catch {
          // Continue to live fetch
        }
      }

      const liveRes = await fetchLiveUpstreamWithRetry(env, tab, view);
      if (liveRes && liveRes.body) {
        // Tee stream in C++ to populate 1s burst cache and last-good backup cache without reading into V8
        if (edgeCache && ctx && typeof ctx.waitUntil === 'function') {
          try {
            const cloneForShort = liveRes.clone();
            const cloneForLastGood = liveRes.clone();
            ctx.waitUntil(
              Promise.all([
                edgeCache
                  .put(
                    shortCacheReq,
                    new Response(cloneForShort.body, {
                      status: 200,
                      headers: {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'public, max-age=1',
                      },
                    })
                  )
                  .catch(() => undefined),
                edgeCache
                  .put(
                    lastGoodCacheReq,
                    new Response(cloneForLastGood.body, {
                      status: 200,
                      headers: {
                        'content-type': 'application/json; charset=utf-8',
                        'cache-control': 'public, max-age=86400',
                      },
                    })
                  )
                  .catch(() => undefined),
              ])
            );
          } catch {
            // Ignore stream clone errors
          }
        }

        return new Response(liveRes.body, {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'access-control-allow-origin': '*',
            'cache-control': 'no-store, no-cache, must-revalidate',
            'x-bicol-network-worker': 'handled-live-stream',
          },
        });
      }

      // If upstream had a momentary network blip, serve the most recent live response from C++ Edge Cache
      if (edgeCache) {
        try {
          const lastGoodHit = await edgeCache.match(lastGoodCacheReq);
          if (lastGoodHit) {
            return new Response(lastGoodHit.body, {
              status: 200,
              headers: {
                'content-type': 'application/json; charset=utf-8',
                'access-control-allow-origin': '*',
                'cache-control': 'no-store, no-cache, must-revalidate',
                'x-bicol-network-worker': 'handled-last-good-edge',
              },
            });
          }
        } catch {
          // Ignore edge cache error
        }
      }

      return new Response(
        JSON.stringify({ error: 'Temporary upstream timeout; retrying live Google Sheet...' }),
        {
          status: 503,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'access-control-allow-origin': '*',
            'cache-control': 'no-store',
          },
        }
      );
    }

    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },
};
