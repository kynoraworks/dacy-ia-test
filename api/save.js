// Stores one piece of a session (events, audio chunk, metadata) in Vercel Blob.
// POST /api/save?sid=<session>&name=<file>   body = the file
import { put } from '@vercel/blob';

const safe = (s) => String(s || '').replace(/[^\w.-]/g, '').slice(0, 80);
const MAX = 8 * 1024 * 1024;

export async function POST(request) {
  const url = new URL(request.url);
  const sid = safe(url.searchParams.get('sid'));
  const name = safe(url.searchParams.get('name'));
  if (!sid || !name || !/^(events-\d{4}\.json|audio-\d{4}\.(webm|mp4|ogg)|meta\.json|done\.json)$/.test(name)) {
    return Response.json({ error: 'bad name' }, { status: 400 });
  }
  const body = await request.arrayBuffer();
  if (body.byteLength > MAX) return Response.json({ error: 'too big' }, { status: 413 });
  const type = request.headers.get('content-type') || 'application/octet-stream';
  try {
    await put('sessions/' + sid + '/' + name, body, { access: 'public', contentType: type, addRandomSuffix: true });
  } catch (e) {
    return Response.json({ error: 'storage', detail: String(e && e.message || e) }, { status: 500 });
  }
  return Response.json({ ok: true });
}
