// Deletes one session, or every session, for the admin page's reset.
// POST /api/delete?key=<RESULTS_KEY>&sid=<session>   or   &all=1
import { list, del } from '@vercel/blob';

const safe = (s) => String(s || '').replace(/[^\w.-]/g, '').slice(0, 80);

export async function POST(request) {
  const url = new URL(request.url);
  if (!process.env.RESULTS_KEY || url.searchParams.get('key') !== process.env.RESULTS_KEY) return Response.json({ error: 'key' }, { status: 401 });
  const all = url.searchParams.get('all') === '1';
  const sid = safe(url.searchParams.get('sid'));
  if (!all && !sid) return Response.json({ error: 'which session?' }, { status: 400 });
  const prefix = all ? 'sessions/' : 'sessions/' + sid + '/';
  let cursor, removed = 0;
  do {
    const page = await list({ prefix, cursor, limit: 1000 });
    const urls = page.blobs.map((b) => b.url);
    if (urls.length) { await del(urls); removed += urls.length; }
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return Response.json({ ok: true, removed });
}
