import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const LIVE_WORKER_URL =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets?tab=DATABASE';

interface CachedLiveResponse {
  payload: Record<string, unknown>;
  fetchedAt: number;
}

let cachedLive: CachedLiveResponse | null = null;

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Proxy endpoint for real-time Google Sheets sync (DATABASE tab)
  app.get('/api/sheets', async (req, res) => {
    const force = req.query.force === '1';
    const now = Date.now();

    // Serve fresh cache if requested within 10 seconds and not forced
    if (!force && cachedLive && now - cachedLive.fetchedAt < 10_000) {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...cachedLive.payload,
        cached: true,
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(LIVE_WORKER_URL, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (!upstream.ok) {
        throw new Error(`Upstream Google Sheet worker returned HTTP ${upstream.status}`);
      }

      const data = (await upstream.json()) as Record<string, unknown>;
      cachedLive = {
        payload: data,
        fetchedAt: Date.now(),
      };

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...data,
        cached: false,
      });
    } catch (err) {
      // If we have a previous live cache, return it with stale flag
      if (cachedLive) {
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ...cachedLive.payload,
          stale: true,
          warning: err instanceof Error ? err.message : 'Live worker temporarily unreachable',
        });
        return;
      }

      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach live Google Sheet worker',
      });
    }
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
