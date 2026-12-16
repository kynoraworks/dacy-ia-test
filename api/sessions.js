// Lists every recorded session and its files, for the results page.
// GET /api/sessions?key=<RESULTS_KEY>
import { list } from '@vercel/blob';

export async function GET(request) {
  const key = new URL(request.url).searchParams.get('key');
  if (!process.env.RESULTS_KEY || key !== process.env.RESULTS_KEY) return Response.json({ error: 'key' }, { status: 401 });
  const sessions = {};
  let cursor;
  try {
  do {
    const page = await list({ prefix: 'sessions/', cursor, limit: 1000 });
    for (const b of page.blobs) {
      const [, sid, file] = b.pathname.split('/');
      if (!sid || !file) continue;
      // Files are stored with a random suffix: events-0001-AbC123.json -> events-0001.json
      const name = file.replace(/-[A-Za-z0-9]{20,}(\.\w+)$/, '$1');
      (sessions[sid] = sessions[sid] || []).push({ name, url: b.url, size: b.size, at: b.uploadedAt });
    }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  } catch (e) {
    return Response.json({ error: 'storage', detail: String(e && e.message || e) }, { status: 500 });
  }
  return Response.json({ sessions }, { headers: { 'cache-control': 'no-store' } });
}
