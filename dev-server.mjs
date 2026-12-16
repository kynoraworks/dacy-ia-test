// Local stand-in for Vercel, for trying the app on your own machine: node dev-server.mjs
// Serves public/ and answers /api/save and /api/sessions, storing files in ./.data
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.PORT || 3000);
const ROOT = path.resolve('public');
const DATA = path.resolve('.data');
const KEY = process.env.RESULTS_KEY || 'local';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webm': 'audio/webm', '.svg': 'image/svg+xml' };
const safe = (s) => String(s || '').replace(/[^\w.-]/g, '').slice(0, 80);

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/api/save' && req.method === 'POST') {
    const sid = safe(url.searchParams.get('sid')), name = safe(url.searchParams.get('name'));
    if (!sid || !name) { res.writeHead(400); return res.end('bad'); }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    fs.mkdirSync(path.join(DATA, sid), { recursive: true });
    fs.writeFileSync(path.join(DATA, sid, name), Buffer.concat(chunks));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }
  if (url.pathname === '/api/transcribe' && req.method === 'POST') {
    // Locally there's no OpenAI call: write a fake transcript so the admin page can be tried.
    if (url.searchParams.get('key') !== KEY) { res.writeHead(401); return res.end('{"error":"key"}'); }
    const sid = safe(url.searchParams.get('sid'));
    const t = { made: new Date().toISOString(), model: 'local-fake', text: 'Okay so the delivery, I think that is on Home. Receive. Done.', segments: [{ start: 2000, end: 5000, text: 'Okay so the delivery, I think that is on Home.' }, { start: 6000, end: 8000, text: 'Receive. Done.' }, { start: 15000, end: 19000, text: 'Ordering, where would that be? Order sheet.' }] };
    fs.writeFileSync(path.join(DATA, sid, 'transcript.json'), JSON.stringify(t));
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(t));
  }
  if (url.pathname === '/api/delete' && req.method === 'POST') {
    if (url.searchParams.get('key') !== KEY) { res.writeHead(401); return res.end('{"error":"key"}'); }
    const sid = safe(url.searchParams.get('sid'));
    if (url.searchParams.get('all') === '1') fs.rmSync(DATA, { recursive: true, force: true });
    else if (sid) fs.rmSync(path.join(DATA, sid), { recursive: true, force: true });
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end('{"ok":true}');
  }
  if (url.pathname === '/api/sessions') {
    if (url.searchParams.get('key') !== KEY) { res.writeHead(401); return res.end('{"error":"key"}'); }
    const out = {};
    if (fs.existsSync(DATA)) for (const sid of fs.readdirSync(DATA)) {
      out[sid] = fs.readdirSync(path.join(DATA, sid)).map((f) => ({ name: f, url: '/.data/' + sid + '/' + f, size: fs.statSync(path.join(DATA, sid, f)).size, at: fs.statSync(path.join(DATA, sid, f)).mtime }));
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ sessions: out }));
  }
  let p = url.pathname.startsWith('/.data/') ? path.join(DATA, url.pathname.slice(7)) : path.join(ROOT, url.pathname);
  if (p.endsWith('/')) p += 'index.html';
  if (url.pathname === '/admin') p = path.join(ROOT, 'results.html');
  if (!fs.existsSync(p) && fs.existsSync(p + '.html')) p += '.html';
  if (!p.startsWith(ROOT) && !p.startsWith(DATA)) { res.writeHead(403); return res.end(); }
  if (!fs.existsSync(p)) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
}).listen(PORT, () => console.log('http://localhost:' + PORT + '  (results key: ' + KEY + ')'));
