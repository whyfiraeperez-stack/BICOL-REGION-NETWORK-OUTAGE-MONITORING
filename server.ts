import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LIVE_WORKER_BASE =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets';

interface CachedLiveResponse {
  payload: Record<string, unknown>;
  fetchedAt: number;
}

let cachedLiveFull: CachedLiveResponse | null = null;
let inFlightPromise: Promise<Record<string, unknown> | null> | null = null;

async function fetchUpstreamDatabase(): Promise<Record<string, unknown> | null> {
  // Share a single in-flight promise so concurrent requests never return null or 502 while refreshing
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      const upstreamUrl = `${LIVE_WORKER_BASE}?tab=DATABASE&_t=${Date.now()}`;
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
      clearTimeout(timeout);

      if (!upstream.ok) {
        throw new Error(`Upstream Google Sheet worker returned HTTP ${upstream.status}`);
      }

      const data = (await upstream.json()) as Record<string, unknown>;
      cachedLiveFull = {
        payload: data,
        fetchedAt: Date.now(),
      };
      return data;
    } catch (err) {
      console.warn(
        'Background Google Sheet sync notice:',
        err instanceof Error ? err.message : err
      );
      return cachedLiveFull?.payload ?? null;
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Pre-warm live Google Sheet cache immediately on startup and refresh every 4 seconds for fast auto-sync
  fetchUpstreamDatabase();
  setInterval(() => {
    fetchUpstreamDatabase();
  }, 4_000);

  // Proxy endpoint for real-time Google Sheets sync (DATABASE tab)
  app.get('/api/sheets', async (req, res) => {
    const force = req.query.force === '1';
    const now = Date.now();

    // Serve ultra-fresh cache (< 3 seconds old) immediately unless force=1
    if (!force && cachedLiveFull && now - cachedLiveFull.fetchedAt < 3_000) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...cachedLiveFull.payload,
        cached: true,
      });
      return;
    }

    // If we already have a very recent cache (< 4 seconds old) even on force=1, return it immediately
    // while triggering a fresh background pull so the UI responds in <15ms
    if (cachedLiveFull && now - cachedLiveFull.fetchedAt < 4_000) {
      fetchUpstreamDatabase();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...cachedLiveFull.payload,
        cached: false,
      });
      return;
    }

    const fresh = await fetchUpstreamDatabase();
    if (fresh) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...fresh,
        cached: false,
      });
      return;
    }

    if (cachedLiveFull) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...cachedLiveFull.payload,
        stale: true,
      });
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
