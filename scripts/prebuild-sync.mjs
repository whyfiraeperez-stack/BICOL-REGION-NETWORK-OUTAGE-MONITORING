import fs from 'fs';
import path from 'path';

const LIVE_WORKER_URL =
  'https://regional-network-monitoring.almasorupdate.workers.dev/api/sheets?tab=DATABASE';
const OUTPUT_PATH = path.join(
  process.cwd(),
  'public/assets/aistudio/bicol_live_sheet_cache.json'
);

async function syncLiveSheetBeforeBuild() {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    console.log('Syncing latest live Google Sheet snapshot before build...');
    const res = await fetch(LIVE_WORKER_URL, {
      headers: {
        accept: 'application/json',
        'cache-control': 'no-cache',
        pragma: 'no-cache',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const text = await res.text();
    const parsed = JSON.parse(text);
    const rows = parsed?.sheets?.DATABASE?.rows;
    if (Array.isArray(rows) && rows.length > 0) {
      fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
      fs.writeFileSync(
        OUTPUT_PATH,
        JSON.stringify({
          ...parsed,
          syncedAt: parsed.syncedAt || new Date().toISOString(),
        }),
        'utf-8'
      );
      let run = 0;
      let comp = 0;
      for (const r of rows) {
        const s = String(r.STATUS || '').trim().toUpperCase();
        if (s === 'RUNNING') run++;
        else if (s === 'COMPLETED') comp++;
      }
      console.log(
        `Synced live Google Sheet snapshot (${run + comp} valid tickets: ${run} Running, ${comp} Completed) -> public/assets/aistudio/bicol_live_sheet_cache.json`
      );
    }
  } catch (err) {
    console.warn(
      'Prebuild live sheet sync notice (continuing with existing cache):',
      err instanceof Error ? err.message : err
    );
  } finally {
    clearTimeout(timeout);
  }
}

syncLiveSheetBeforeBuild();
