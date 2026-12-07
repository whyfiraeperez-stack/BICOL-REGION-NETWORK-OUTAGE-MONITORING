import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LIVE_WORKER_BASE =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets';

interface CachedLiveResponse {
  jsonBuffer: Buffer;
  gzipBuffer: Buffer;
  fetchedAt: number;
  syncedAt: string;
}

let cachedLiveFull: CachedLiveResponse | null = null;
let inFlightPromise: Promise<CachedLiveResponse | null> | null = null;
let inFlightStartedAt = 0;

function encodePayloadToCache(payload: Record<string, unknown>): CachedLiveResponse {
  const syncedAt =
    typeof payload.syncedAt === 'string' ? payload.syncedAt : new Date().toISOString();
  const jsonStr = JSON.stringify({
    ...payload,
    syncedAt,
  });
  const jsonBuffer = Buffer.from(jsonStr, 'utf-8');
  const gzipBuffer = zlib.gzipSync(jsonBuffer, { level: zlib.constants.Z_BEST_SPEED });
  return {
    jsonBuffer,
    gzipBuffer,
    fetchedAt: Date.now(),
    syncedAt,
  };
}

async function fetchUpstreamDatabase(): Promise<CachedLiveResponse | null> {
  const now = Date.now();
  // Guard against stuck promises: if an in-flight request is younger than 10s, share it; otherwise replace it
  if (inFlightPromise && now - inFlightStartedAt < 10_000) {
    return inFlightPromise;
  }

  const requestId = now;
  inFlightStartedAt = requestId;
  const currentPromise = (async (): Promise<CachedLiveResponse | null> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 9_500);
    try {
      const upstreamUrl = `${LIVE_WORKER_BASE}?tab=DATABASE`;
      const upstream = await fetch(upstreamUrl, {
        headers: {
          accept: 'application/json',
          'cache-control': 'no-cache',
          pragma: 'no-cache',
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        },
        signal: controller.signal,
      });

      if (!upstream.ok) {
        throw new Error(`Upstream Google Sheet worker returned HTTP ${upstream.status}`);
      }

      // Read full body inside the abort timeout window so a stalled stream never hangs forever
      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as Record<string, unknown>;
      const encoded = encodePayloadToCache(data);
      cachedLiveFull = encoded;
      return encoded;
    } catch (err) {
      console.warn(
        'Background Google Sheet sync notice:',
        err instanceof Error ? err.message : err
      );
      return cachedLiveFull;
    } finally {
      clearTimeout(timeout);
      if (inFlightStartedAt === requestId) {
        inFlightPromise = null;
      }
    }
  })();

  inFlightPromise = currentPromise;
  return currentPromise;
}

function sendCachedResponse(
  req: express.Request,
  res: express.Response,
  cacheEntry: CachedLiveResponse
) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Vary', 'Accept-Encoding');

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (acceptEncoding.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', String(cacheEntry.gzipBuffer.length));
    res.status(200).send(cacheEntry.gzipBuffer);
    return;
  }

  res.setHeader('Content-Length', String(cacheEntry.jsonBuffer.length));
  res.status(200).send(cacheEntry.jsonBuffer);
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  // Pre-warm live Google Sheet cache immediately on startup and refresh every 6 seconds
  fetchUpstreamDatabase();
  setInterval(() => {
    fetchUpstreamDatabase();
  }, 6_000);

  // Proxy endpoint for real-time Google Sheets sync (DATABASE tab)
  app.get('/api/sheets', async (req, res) => {
    const force = req.query.force === '1';
    const now = Date.now();

    // If we already have a warm cache, serve it in <10ms (540 KB gzipped)
    // and trigger a background refresh if cache is > 4s old or force=1
    if (cachedLiveFull) {
      const ageMs = now - cachedLiveFull.fetchedAt;
      if (force || ageMs > 4_000) {
        fetchUpstreamDatabase();
      }
      sendCachedResponse(req, res, cachedLiveFull);
      return;
    }

    // Cold-start first request: await the initial upstream fetch
    const fresh = await fetchUpstreamDatabase();
    if (fresh) {
      sendCachedResponse(req, res, fresh);
      return;
    }

    res.status(502).json({
      error: 'Unable to reach live Google Sheet worker',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bicol Network Monitoring server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
