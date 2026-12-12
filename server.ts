import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { createServer as createViteServer } from 'vite';

const ROOT_DIR = process.cwd();

const LIVE_WORKER_BASE =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets';

interface CachedLiveResponse {
  jsonBuffer: Buffer;
  gzipBuffer: Buffer;
  fetchedAt: number;
  syncedAt: string;
}

let cachedLiveFull: CachedLiveResponse | null = null;
let hasSyncedLiveUpstream = false;
let hasAttemptedColdUpstream = false;
let inFlightPromise: Promise<CachedLiveResponse | null> | null = null;
let inFlightStartedAt = 0;

function parseRawCsvServer(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    const next = csvText[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        currentRow.push(currentCell);
        currentCell = '';
      } else if (ch === '\r' && next === '\n') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        currentRow.push(currentCell);
        rows.push(currentRow);
        currentRow = [];
        currentCell = '';
      } else {
        currentCell += ch;
      }
    }
  }

  if (currentCell.length > 0 || currentRow.length > 0) {
    currentRow.push(currentCell);
    rows.push(currentRow);
  }

  return rows;
}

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

const LIVE_DISK_CACHE_TMP_PATH = '/tmp/bicol_live_sheet_cache.json';
const LIVE_DISK_CACHE_PUBLIC_PATH = path.join(
  ROOT_DIR,
  'public/assets/aistudio/bicol_live_sheet_cache.json'
);
const LIVE_DISK_CACHE_DIST_PATH = path.join(
  ROOT_DIR,
  'dist/assets/aistudio/bicol_live_sheet_cache.json'
);

function prewarmFromLatestAttachedCsv(): void {
  // 1. Check persisted live Google Sheet JSON caches (workspace public/dist + /tmp) and pick the newest
  const cacheCandidates = [
    LIVE_DISK_CACHE_TMP_PATH,
    LIVE_DISK_CACHE_PUBLIC_PATH,
    LIVE_DISK_CACHE_DIST_PATH,
  ];
  let newestPayload: Record<string, unknown> | null = null;
  let newestTime = 0;

  for (const candidatePath of cacheCandidates) {
    try {
      if (!fs.existsSync(candidatePath)) continue;
      const rawJson = fs.readFileSync(candidatePath, 'utf-8');
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && parsed.sheets) {
        const ts =
          typeof parsed.syncedAt === 'string' ? Date.parse(parsed.syncedAt) || 1 : 1;
        if (ts >= newestTime) {
          newestTime = ts;
          newestPayload = parsed;
        }
      }
    } catch {
      // Try next cache candidate
    }
  }

  if (newestPayload) {
    cachedLiveFull = encodePayloadToCache(newestPayload);
    cachedLiveFull.fetchedAt = 0;
    return;
  }

  // 2. Fall back to latest attached Bicol spreadsheet CSV (eda3cc67)
  try {
    const candidates = [
      path.join(ROOT_DIR, 'public/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_eda3cc67'),
      path.join(ROOT_DIR, 'public/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_b6dc1044'),
      path.join(ROOT_DIR, 'public/assets/aistudio/REGIONAL_OUTAGE_DATABASE_-_BICOL_7948e017'),
    ];
    for (const filePath of candidates) {
      if (!fs.existsSync(filePath)) continue;
      const csvText = fs.readFileSync(filePath, 'utf-8');
      const parsedRows = parseRawCsvServer(csvText);
      if (parsedRows.length <= 1) continue;
      const rawHeaders = parsedRows[0].map((h, i) => (h && h.trim() ? h.trim() : `Column ${i + 1}`));
      const jsonRows: Record<string, string>[] = [];
      for (let r = 1; r < parsedRows.length; r++) {
        const rowArr = parsedRows[r];
        if (!rowArr || rowArr.length < 5) continue;
        if ((rowArr[0] || '').trim() === 'TBD' && (rowArr[1] || '').trim() === 'TBD') continue;
        if (!rowArr.some((c) => (c || '').trim() !== '' && (c || '').trim() !== 'TBD')) continue;
        const obj: Record<string, string> = {};
        for (let c = 0; c < rawHeaders.length; c++) {
          obj[rawHeaders[c]] = rowArr[c] ?? '';
        }
        jsonRows.push(obj);
      }

      if (jsonRows.length > 0) {
        cachedLiveFull = encodePayloadToCache({
          syncedAt: new Date().toISOString(),
          sheets: {
            DATABASE: {
              headers: rawHeaders,
              rows: jsonRows,
            },
          },
        });
        cachedLiveFull.fetchedAt = 0;
        break;
      }
    }
  } catch (err) {
    console.warn('Pre-warm CSV notice:', err instanceof Error ? err.message : err);
  }
}

async function fetchUpstreamDatabase(): Promise<CachedLiveResponse | null> {
  const now = Date.now();
  // Guard concurrent upstream calls up to 20s
  if (inFlightPromise && now - inFlightStartedAt < 20_000) {
    return inFlightPromise;
  }

  const requestId = now;
  inFlightStartedAt = requestId;
  const currentPromise = (async (): Promise<CachedLiveResponse | null> => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 18_000);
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

      const rawText = await upstream.text();
      const data = JSON.parse(rawText) as Record<string, unknown>;
      const encoded = encodePayloadToCache(data);
      cachedLiveFull = encoded;
      hasSyncedLiveUpstream = true;

      // Persist latest live sheet snapshot to /tmp and workspace public/dist assets asynchronously
      fs.promises
        .writeFile(LIVE_DISK_CACHE_TMP_PATH, encoded.jsonBuffer)
        .catch(() => undefined);
      fs.promises
        .writeFile(LIVE_DISK_CACHE_PUBLIC_PATH, encoded.jsonBuffer)
        .catch(() => undefined);
      if (fs.existsSync(path.dirname(LIVE_DISK_CACHE_DIST_PATH))) {
        fs.promises
          .writeFile(LIVE_DISK_CACHE_DIST_PATH, encoded.jsonBuffer)
          .catch(() => undefined);
      }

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

let cachedDashboardViewJson = '';
let cachedDashboardViewAt = 0;
let lastDashboardViewFingerprint = '';

function startSequentialLiveSyncLoop(): void {
  const runIteration = async () => {
    await fetchUpstreamDatabase();
    setTimeout(runIteration, 2_000);
  };
  runIteration();
}

function sendCachedResponse(
  req: express.Request,
  res: express.Response,
  cacheEntry: CachedLiveResponse
) {
  res.setHeader('Access-Control-Allow-Origin', '*');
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

  // Synchronously pre-warm cache at t=0ms from latest persisted live cache or attached CSV (eda3cc67)
  prewarmFromLatestAttachedCsv();

  // Start non-overlapping background polling loop against live Google Sheet worker
  startSequentialLiveSyncLoop();

  // Proxy endpoint for real-time Google Sheets sync (DATABASE tab & lightweight 592B view=dashboard heartbeat)
  app.get('/api/sheets', async (req, res) => {
    const view = typeof req.query.view === 'string' ? req.query.view : '';
    const force = req.query.force === '1';
    const now = Date.now();

    if (view === 'dashboard') {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');

      if (!force && cachedDashboardViewJson && now - cachedDashboardViewAt < 900) {
        res.status(200).send(cachedDashboardViewJson);
        return;
      }

      try {
        const dashRes = await fetch(`${LIVE_WORKER_BASE}?tab=DATABASE&view=dashboard&_t=${now}`, {
          headers: {
            accept: 'application/json',
            'cache-control': 'no-cache',
            pragma: 'no-cache',
          },
        });
        if (dashRes.ok) {
          const text = await dashRes.text();
          cachedDashboardViewJson = text;
          cachedDashboardViewAt = Date.now();

          try {
            const parsed = JSON.parse(text);
            const fp = JSON.stringify({
              rows: parsed?.sheets?.DATABASE?.rows || [],
              dc: parsed?.dashboardCounts || {},
              cc: parsed?.columnCounts || {},
            });
            if (lastDashboardViewFingerprint && fp !== lastDashboardViewFingerprint) {
              // Sheet changed! Trigger immediate full database refresh
              fetchUpstreamDatabase();
            }
            lastDashboardViewFingerprint = fp;
          } catch {
            // Ignore fingerprint parse issue
          }

          res.status(200).send(text);
          return;
        }
      } catch {
        if (cachedDashboardViewJson) {
          res.status(200).send(cachedDashboardViewJson);
          return;
        }
      }

      res.status(503).json({ error: 'Unable to fetch dashboard view' });
      return;
    }

    // On first cold-start request before upstream finishes, wait up to 6.5s for live upstream,
    // then immediately serve cachedLiveFull (prewarmed from bicol_live_sheet_cache.json) so clients never abort
    if (!hasSyncedLiveUpstream && !hasAttemptedColdUpstream) {
      hasAttemptedColdUpstream = true;
      const firstLive = await Promise.race([
        fetchUpstreamDatabase(),
        new Promise<CachedLiveResponse | null>((resolve) =>
          setTimeout(() => resolve(cachedLiveFull), 6_500)
        ),
      ]);
      if (firstLive) {
        sendCachedResponse(req, res, firstLive);
        return;
      }
    }

    if (cachedLiveFull) {
      const ageMs = now - cachedLiveFull.fetchedAt;
      if (force && ageMs > 1_200) {
        const refreshed = await Promise.race([
          fetchUpstreamDatabase(),
          new Promise<CachedLiveResponse | null>((resolve) =>
            setTimeout(() => resolve(cachedLiveFull), 6_000)
          ),
        ]);
        if (refreshed) {
          sendCachedResponse(req, res, refreshed);
          return;
        }
      } else if (ageMs > 2_000) {
        fetchUpstreamDatabase();
      }
      sendCachedResponse(req, res, cachedLiveFull);
      return;
    }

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
    const distPath = path.join(ROOT_DIR, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.use((_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Bicol Network Monitoring server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
