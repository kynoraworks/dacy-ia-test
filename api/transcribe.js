// Turns a session's voice recording into a timed transcript, and saves it next to the session.
// POST /api/transcribe?key=<RESULTS_KEY>&sid=<session>
// Needs OPENAI_API_KEY in the Vercel project. Uses OpenAI's Whisper model, which returns timed segments.
import { list, put } from '@vercel/blob';

const safe = (s) => String(s || '').replace(/[^\w.-]/g, '').slice(0, 80);
const HINT = 'Dacy, Kynora, rota, stocktake, par, variance, payroll, timesheets, Matthew Clark, Rye & Crumb, brioche buns, Aisha Rahman, food cost, compliance, checklists.';

export async function POST(request) {
  const url = new URL(request.url);
  if (!process.env.RESULTS_KEY || url.searchParams.get('key') !== process.env.RESULTS_KEY) return Response.json({ error: 'key' }, { status: 401 });
  if (!process.env.OPENAI_API_KEY) return Response.json({ error: 'no-openai-key' }, { status: 500 });
  const sid = safe(url.searchParams.get('sid'));
  if (!sid) return Response.json({ error: 'which session?' }, { status: 400 });
  try {
    const blobs = [];
    let cursor;
    do {
      const page = await list({ prefix: 'sessions/' + sid + '/', cursor, limit: 1000 });
      blobs.push(...page.blobs);
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
    const name = (b) => b.pathname.split('/').pop().replace(/-[A-Za-z0-9]{20,}(\.\w+)$/, '$1');
    const parts = blobs.filter((b) => /^audio-\d+\./.test(name(b))).sort((a, b) => name(a).localeCompare(name(b)));
    if (!parts.length) return Response.json({ error: 'no-audio' }, { status: 404 });
    const ext = name(parts[0]).split('.').pop();
    const buffers = await Promise.all(parts.map((b) => fetch(b.url).then((r) => r.arrayBuffer())));
    const audio = new Blob(buffers, { type: ext === 'mp4' ? 'audio/mp4' : ext === 'ogg' ? 'audio/ogg' : 'audio/webm' });
    if (audio.size > 24 * 1024 * 1024) return Response.json({ error: 'too-long', detail: 'Recording is over 24 MB' }, { status: 413 });

    const form = new FormData();
    form.append('file', audio, 'session.' + ext);
    form.append('model', 'whisper-1');
    form.append('language', 'en');
    form.append('prompt', HINT);
    form.append('response_format', 'verbose_json');
    form.append('timestamp_granularities[]', 'segment');
    const r = await fetch('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { authorization: 'Bearer ' + process.env.OPENAI_API_KEY }, body: form });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return Response.json({ error: 'openai', detail: (j.error && j.error.message) || r.statusText }, { status: 502 });

    const transcript = { made: new Date().toISOString(), model: 'whisper-1', text: j.text || '', segments: (j.segments || []).map((s) => ({ start: Math.round(s.start * 1000), end: Math.round(s.end * 1000), text: String(s.text || '').trim() })).filter((s) => s.text) };
    await put('sessions/' + sid + '/transcript.json', JSON.stringify(transcript), { access: 'public', contentType: 'application/json', addRandomSuffix: true });
    return Response.json(transcript);
  } catch (e) {
    return Response.json({ error: 'failed', detail: String(e && e.message || e) }, { status: 500 });
  }
}
