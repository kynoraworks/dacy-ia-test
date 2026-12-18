// Results: list sessions, then for one session show task results, a replay with audio, and heatmaps.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = window.TEST;
  const TASKS = [T.practice].concat(T.tasks);
  const fmt = (ms) => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const SECTION = (v) => ({ ordersheet: 'stock', buying: 'stock', dish: 'menu' }[v] || v);
  let key = sessionStorage.getItem('rk') || '';
  let def = null;

  // ---------- data ----------
  async function api(path) {
    const r = await fetch(path, { cache: 'no-store' });
    if (r.status === 401) throw new Error('key');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error === 'storage' ? 'storage: ' + (j.detail || '') : 'server');
    return j;
  }
  async function loadSession(files) {
    const by = (re) => files.filter((f) => re.test(f.name)).sort((a, b) => a.name.localeCompare(b.name));
    const meta = await fetchJson(by(/^meta\.json$/)[0]);
    const done = await fetchJson(by(/^done\.json$/)[0]);
    const parts = await Promise.all(by(/^events-\d+\.json$/).map(fetchJson));
    const events = parts.filter(Array.isArray).flat().sort((a, b) => a.t - b.t);
    const audio = by(/^audio-\d+\./);
    const tf = files.filter((f) => f.name === 'transcript.json').sort((a, b) => String(a.at).localeCompare(String(b.at))).pop();
    const transcript = await fetchJson(tf);
    return { meta: meta || {}, done, events, audio, transcript };
  }
  async function fetchJson(f) { if (!f) return null; try { return await (await fetch(f.url)).json(); } catch (e) { return null; } }

  // Audio time and session time differ by when recording started and any pauses.
  function audioClock(ev) {
    const aStart = (ev.find((e) => e.type === 'audio-start') || {}).t;
    const pauses = []; let p0 = null;
    for (const e of ev) { if (e.type === 'pause') p0 = e.t; if (e.type === 'resume' && p0 != null) { pauses.push([p0, e.t]); p0 = null; } }
    const t2a = (t) => { let a = t - aStart; for (const [s0, e0] of pauses) if (t > s0) a -= Math.min(t, e0) - s0; return a; };
    const a2t = (a) => { let t = aStart + a; for (const [s0, e0] of pauses) if (t > s0) t += e0 - s0; return t; };
    return { aStart, t2a, a2t };
  }
  function speech(ev, transcript) {
    if (!transcript || !transcript.segments) return [];
    const { aStart, a2t } = audioClock(ev);
    if (aStart == null) return [];
    return transcript.segments.map((x) => ({ t: a2t(x.start), end: a2t(x.end), text: x.text }));
  }
  function analyse(ev) {
    const tasks = [];
    let cur = null;
    for (const e of ev) {
      if (e.type === 'task-start') { cur = { id: e.task, index: e.index, start: e.t, startState: e.state, startScreen: e.screen, actions: [], clicks: [], moves: [], typed: [], keys: [], hidden: 0, comments: [] }; tasks.push(cur); continue; }
      if (!cur) continue;
      if (e.type === 'action') cur.actions.push(e);
      else if (e.type === 'click' && !e.ui && cur && !cur.end) cur.clicks.push(e);
      else if (e.type === 'move' && !cur.end) cur.moves.push(e);
      else if (e.type === 'type' && !cur.end) cur.typed.push(e);
      else if (e.type === 'key' && !cur.end) cur.keys.push(e);
      else if (e.type === 'comment' && !cur.end) cur.comments.push(e);
      else if (e.type === 'task-end') { cur.end = e.t; cur.outcome = e.outcome; cur.screens = e.screens || []; }
      else if (e.type === 'rating' && e.task === cur.id) { cur.ease = e.ease; cur.comment = e.comment; }
    }
    for (const t of tasks) {
      const spec = TASKS.find((x) => x.id === t.id) || {};
      t.title = spec.title || t.id; t.ask = spec.ask || ''; t.budget = spec.budget; t.expected = spec.expected || '';
      t.time = (t.end || t.start) - t.start;
      t.misclicks = t.clicks.filter((c) => !c.hit).length;
      const views = [SECTION(String(t.startScreen || 'home').split('|')[0])].concat(t.actions.map((a) => SECTION(String(a.screen).split('|')[0])));
      t.hops = 0; t.route = [views[0]];
      for (let i = 1; i < views.length; i++) if (views[i] !== views[i - 1]) { if (views[i - 1] !== 'home' && views[i] !== 'home') t.hops++; t.route.push(views[i]); }
      const stamps = [t.start].concat(t.actions.map((a) => a.t)).concat([t.end || t.start]);
      t.longest = 0; for (let i = 1; i < stamps.length; i++) t.longest = Math.max(t.longest, stamps[i] - stamps[i - 1]);
      t.hesitations = stamps.slice(1).filter((s, i) => s - stamps[i] > 8000).length;
    }
    return tasks;
  }
  function outcomePill(o) {
    if (o === 'completed') return '<span class="rp ok">Completed</span>';
    if (o === 'gave up') return '<span class="rp bad">Gave up</span>';
    if (o === 'said done, not finished') return '<span class="rp meh">Said done, not finished</span>';
    if (o === 'said-done') return '<span class="rp ok">Said done</span>';
    return '<span class="rp meh">' + esc(o || 'Not finished') + '</span>';
  }

  const ICON_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>';
  const ICON_DOWN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>';

  // ---------- list ----------
  async function showList() {
    $('login').hidden = true; $('detail').hidden = true; $('list').hidden = false; $('logout').hidden = false;
    $('list').innerHTML = '<div class="panel">Loading sessions…</div>';
    let data;
    try { data = await api('/api/sessions?key=' + encodeURIComponent(key)); } catch (e) { sessionStorage.removeItem('rk'); $('list').hidden = true; $('login').hidden = false; $('login-msg').textContent = e.message === 'key' ? 'That password didn’t work.' : /^storage/.test(e.message) ? 'The password is right, but the storage isn’t set up: connect a Blob store to this project in Vercel, then redeploy. (' + e.message.slice(9, 160) + ')' : 'Couldn’t load sessions.'; return; }
    const ids = Object.keys(data.sessions || {}).sort().reverse();
    const head = `<div class="page-head"><div><h1>Sessions</h1><p class="sub">Every visit to the link starts a new session. Delete your own test runs before you share it.</p></div>
      <div class="acts"><a class="b" href="/?run=test" target="_blank" rel="noopener">Try it yourself</a><button class="b pri" id="copy-link">${ICON_LINK}Copy test link</button>${ids.length ? '<button class="b ghost danger" id="del-all">Delete all</button>' : ''}</div></div>`;
    if (!ids.length) { $('list').innerHTML = head + '<div class="panel empty"><h2>No sessions yet</h2><p class="small">Once someone takes the test, their session shows here.</p></div>'; wireCopy(); return; }
    const metas = {};
    const rows = await Promise.all(ids.map(async (id) => {
      const files = data.sessions[id];
      const meta = await fetchJson(files.find((f) => f.name === 'meta.json'));
      const done = files.some((f) => f.name === 'done.json');
      const audio = files.filter((f) => /^audio-/.test(f.name));
      const mb = files.reduce((a, f) => a + (f.size || 0), 0) / 1e6;
      metas[id] = { meta, done };
      const name = meta && meta.who && meta.who.name ? meta.who.name : (meta && meta.testRun ? 'You' : 'No name');
      const role = meta && meta.testRun ? 'Test run' : (meta && meta.who && meta.who.role) || '';
      const status = meta && meta.testRun ? '<span class="rp">Test run</span>' : done ? '<span class="rp ok">Finished</span>' : '<span class="rp meh">Not finished</span>';
      return `<tr><td><div class="who"><b>${esc(name)}</b><span>${esc(role)}</span></div></td><td>${esc(meta && meta.started ? new Date(meta.started).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : id)}</td><td>${status}</td><td>${meta && meta.mic ? 'Recorded' : '<span class="muted">No mic</span>'}</td><td class="mono">${esc(meta ? meta.vw + ' × ' + meta.vh : '')}</td><td class="num mono">${mb.toFixed(1)} MB</td><td class="num"><span class="row-acts"><button class="b sm ink" data-id="${esc(id)}">Open</button><button class="b sm ghost danger" data-del="${esc(id)}">Delete</button></span></td></tr>`;
    }));
    const all = Object.values(metas), real = all.filter((x) => !(x.meta && x.meta.testRun));
    const tiles = `<div class="tiles"><div class="tile"><div class="k">Sessions</div><div class="v">${real.length}</div><div class="n">not counting test runs</div></div><div class="tile"><div class="k">Finished</div><div class="v">${real.filter((x) => x.done).length}</div><div class="n">reached the end</div></div><div class="tile"><div class="k">Not finished</div><div class="v">${real.filter((x) => !x.done).length}</div><div class="n">still going, or left early</div></div><div class="tile"><div class="k">Test runs</div><div class="v">${all.length - real.length}</div><div class="n">${all.length - real.length ? 'delete before you share' : 'none to tidy up'}</div></div></div>`;
    $('list').innerHTML = head + tiles + `<div class="panel flush"><table class="list"><thead><tr><th style="width:24%">Who</th><th>Started</th><th>Status</th><th>Voice</th><th>Screen</th><th class="num">Size</th><th class="num"><span class="sr">Actions</span></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
    wireCopy();
    $('list').querySelectorAll('button[data-id]').forEach((b) => b.addEventListener('click', () => { location.hash = b.dataset.id; }));
    $('list').querySelectorAll('button[data-del]').forEach((b) => b.addEventListener('click', () => removeSessions(b.dataset.del)));
    if ($('del-all')) $('del-all').addEventListener('click', () => removeSessions(null));
  }

  function wireCopy() {
    const b = $('copy-link'); if (!b) return;
    b.addEventListener('click', async () => {
      const url = location.origin + '/';
      try { await navigator.clipboard.writeText(url); b.lastChild.textContent = 'Copied'; } catch (e) { window.prompt('Copy this link', url); }
      setTimeout(() => { b.lastChild.textContent = 'Copy test link'; }, 1800);
    });
  }

  async function removeSessions(id) {
    const msg = id ? 'Delete this session? Its recording, clicks and answers go for good.' : 'Delete every session? All recordings, clicks and answers go for good.';
    if (!window.confirm(msg)) return;
    const r = await fetch('/api/delete?key=' + encodeURIComponent(key) + (id ? '&sid=' + encodeURIComponent(id) : '&all=1'), { method: 'POST' });
    if (!r.ok) { alert('Couldn’t delete. Try again.'); return; }
    if (location.hash) location.hash = ''; else showList();
  }

  // ---------- detail ----------
  let session = null, tasks = [], player = null;
  async function showDetail(id) {
    $('login').hidden = true; $('list').hidden = true; $('detail').hidden = false; $('logout').hidden = false;
    $('detail').innerHTML = '<div class="panel">Loading session…</div>';
    let data;
    try { data = await api('/api/sessions?key=' + encodeURIComponent(key)); } catch (e) { location.hash = ''; return; }
    const files = (data.sessions || {})[id];
    if (!files) { $('detail').innerHTML = '<div class="panel">Session not found. <a href="#">Back</a></div>'; return; }
    if (!def) {
      const src = (await (await fetch('/prototype/Main.dc.html')).text()).replace('height: 100vh; min-height: 600px;', 'height: 100%; min-height: 0;');
      def = DCRuntime.loadSource(src);
      const st = document.createElement('style'); st.textContent = def.css.replace(/body\{[^}]*\}/, ''); document.head.appendChild(st);
    }
    session = await loadSession(files);
    tasks = analyse(session.events);
    session.said = speech(session.events, session.transcript);
    for (const t of tasks) t.said = session.said.filter((x) => x.end >= t.start && x.t <= (t.end || t.start));
    render(id, files);
  }

  function render(id, files) {
    const ev = session.events, meta = session.meta;
    const real = tasks.filter((t) => t.id !== 'practice');
    const completed = real.filter((t) => t.outcome === 'completed' || t.outcome === 'said-done').length;
    const answers = ev.filter((e) => e.type === 'answer');
    const totalActions = real.reduce((a, t) => a + t.actions.length, 0), totalBudget = real.reduce((a, t) => a + (t.budget || 0), 0);
    const totalMiss = real.reduce((a, t) => a + t.misclicks, 0), totalHops = real.reduce((a, t) => a + t.hops, 0);
    const eases = real.filter((t) => t.ease).map((t) => t.ease);
    const dur = ev.length ? ev[ev.length - 1].t - ev[0].t : 0;
    const rows = real.map((t) => `<tr>
      <td><strong>${esc(t.title)}</strong><div class="small">${esc(t.ask)}</div></td>
      <td>${outcomePill(t.outcome)}</td>
      <td class="num">${fmt(t.time)}</td>
      <td class="num ${t.budget != null && t.actions.length > t.budget ? 'over' : ''}">${t.actions.length}${t.budget != null ? ' / ' + t.budget : ''}</td>
      <td class="num">${t.misclicks}</td>
      <td class="num">${t.hops}</td>
      <td class="num">${t.hesitations}</td>
      <td class="num">${t.ease ? t.ease + ' / 7' : '–'}</td>
      <td>${esc(t.comment || '')}</td>
      <td><button class="b" data-seek="${t.start}">Watch</button></td></tr>`).join('');
    const paths = real.map((t) => `<details><summary>${esc(t.title)} · ${outcomePill(t.outcome)} · ${t.actions.length} clicks, ${t.hops} section ${t.hops === 1 ? 'switch' : 'switches'}</summary>
      <p class="small">Expected: ${esc(t.expected)}</p>
      <p class="small">Route through sections: ${esc(t.route.join(' → '))}</p>
      <ol class="path">${t.actions.map((a) => `<li><button class="b" data-seek="${a.t}" style="min-height:0;padding:1px 6px;font-size:11px">${fmt(a.t - t.start)}</button> ${esc(a.label || '(unlabelled)')} <span class="small">→ ${esc(prettyScreen(a.screen))}</span>${a.toast ? ' <span class="small">· “' + esc(a.toast) + '”</span>' : ''}</li>`).join('')}
      ${t.clicks.filter((c) => !c.hit).map((c) => `<li class="miss">${fmt(c.t - t.start)} clicked on nothing: ${esc(c.label || 'empty space')}</li>`).join('')}</ol>
      ${t.said.length ? '<p class="small" style="margin-top:10px"><strong>Said during this task</strong></p><blockquote style="margin:4px 0 0;padding-left:12px;border-left:3px solid #E5482E">' + t.said.map((x) => esc(x.text)).join(' ') + '</blockquote>' : ''}
      ${t.typed.length ? '<p class="small">Typed: ' + t.typed.map((x) => '“' + esc(x.value) + '”').filter((v, i, a) => a.indexOf(v) === i).slice(-6).join(', ') + '</p>' : ''}
      </details>`).join('');
    $('detail').innerHTML = `
      <button class="b ghost back" id="back">← All sessions</button>
      <div class="page-head">
        <div><h1>${meta.who && meta.who.name ? esc(meta.who.name) : meta.testRun ? 'Test run' : 'Session'}${meta.who && meta.who.role ? ' <span class="muted">· ' + esc(meta.who.role) + '</span>' : ''}</h1>
        <p class="sub">${esc(meta.started ? new Date(meta.started).toLocaleString('en-GB') : id)} · ${fmt(dur)} · screen ${esc(meta.vw)} × ${esc(meta.vh)} · ${meta.mic ? 'voice recorded' : 'no voice'}${session.done ? '' : ' · <strong>not finished</strong>'}</p></div>
        <div class="acts"><button class="b pri" id="for-claude" title="One file with everything Claude needs to read this session and improve the prototype">${ICON_DOWN}Download for Claude</button><button class="b ghost danger" id="del-one">Delete</button></div>
      </div>
      <div class="tiles">
        <div class="tile"><div class="k">Completed</div><div class="v">${completed} <small>of ${real.length}</small></div></div>
        <div class="tile"><div class="k">Clicks vs fewest</div><div class="v">${totalActions} <small>/ ${totalBudget}</small></div></div>
        <div class="tile"><div class="k">Section switches</div><div class="v">${totalHops}</div></div>
        <div class="tile"><div class="k">Clicks on nothing</div><div class="v">${totalMiss}</div></div>
        <div class="tile"><div class="k">Average ease</div><div class="v">${eases.length ? (eases.reduce((a, b) => a + b, 0) / eases.length).toFixed(1) + ' <small>/ 7</small>' : '–'}</div></div>
        <div class="tile"><div class="k">Comments</div><div class="v">${ev.filter((e) => e.type === 'comment').length}</div></div>
      </div>
      <div class="panel" id="voice">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap"><h2 style="margin:0">What they said</h2><div id="voice-acts" style="display:flex;gap:8px;flex-wrap:wrap"></div></div>
        <p class="small" id="voice-note" style="margin:8px 0 12px"></p>
        <div class="log" id="said" style="max-height:340px"></div>
      </div>
      <div class="panel night">
        <h2>Replay</h2>
        <div class="grid2">
          <div><div class="stage-wrap" id="stage-wrap"></div></div>
          <div><h3>What happened</h3><div class="log" id="log"></div></div>
        </div>
      </div>
      <div class="panel">
        <h2>Tasks</h2>
        <p class="small">Clicks count presses on the prototype, against the fewest clicks the task takes. Section switches count moves from one section to another (going to or from Home is free). Pauses are gaps of more than 8 seconds between clicks.</p>
        <div style="overflow-x:auto"><table><thead><tr><th>Task</th><th>Result</th><th class="num">Time</th><th class="num">Clicks</th><th class="num">On nothing</th><th class="num">Switches</th><th class="num">Pauses</th><th class="num">Ease</th><th>Comment</th><th></th></tr></thead><tbody>${rows}</tbody></table></div>
      </div>
      <div class="panel">
        <h2>Heatmaps</h2>
        <div class="legend"><span><i style="background:#2e7d32"></i>Click on a button or field</span><span><i style="background:#c62828"></i>Click on nothing</span><span><i style="background:rgba(31,95,209,.5)"></i>Where the mouse spent time</span><span><i style="background:#7B3FE4"></i>Pinned comment</span></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <label for="hm-task" style="margin:0;align-self:center">Task</label><select id="hm-task">${real.map((t, i) => `<option value="${i}">${esc(t.title)}</option>`).join('')}</select>
          <label for="hm-screen" style="margin:0;align-self:center">Screen</label><select id="hm-screen"></select>
        </div>
        <div id="heat"></div>
      </div>
      <div class="panel"><h2>Comments</h2>${(() => { const cs = ev.filter((e) => e.type === 'comment'); return cs.length ? '<table><thead><tr><th>#</th><th>Task</th><th>Where</th><th>Comment</th><th></th></tr></thead><tbody>' + cs.map((c) => `<tr><td>${c.n}</td><td>${esc((TASKS.find((x) => x.id === c.task) || {}).title || c.task)}</td><td class="small">${esc(prettyScreen(c.screen))}</td><td>${esc(c.text)}</td><td><button class="b" data-seek="${c.t}">Watch</button></td></tr>`).join('') + '</tbody></table>' : '<p class="small">No pinned comments. Check the voice recording for spoken ones.</p>'; })()}</div>
      <div class="panel"><h2>Paths, task by task</h2>${paths}</div>
      <div class="panel"><h2>Answers at the end</h2>${answers.length ? answers.map((a) => `<h3>${esc(a.question)}</h3><p>${esc(a.text) || '<span class="small">No typed answer (check the recording).</span>'}</p>`).join('') : '<p class="small">Not answered.</p>'}
        ${(() => { const lastEnd = Math.max(0, ...tasks.map((t) => t.end || 0)); const after = session.said.filter((x) => x.t >= lastEnd); return after.length ? '<h3>Said out loud during the questions</h3><blockquote style="margin:4px 0 12px;padding-left:12px;border-left:3px solid #E5482E">' + after.map((x) => esc(x.text)).join(' ') + '</blockquote>' : ''; })()}
        <p><button class="b" id="dl">Download all raw data (JSON)</button></p></div>`;
    $('back').addEventListener('click', () => { if (player) player.stop(); location.hash = ''; });
    $('for-claude').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([forClaude(id)], { type: 'text/markdown' }));
      a.download = 'dacy-test-' + id + '-for-claude.md'; a.click();
    });
    $('del-one').addEventListener('click', () => { if (player) player.stop(); removeSessions(id); });
    $('dl').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify({ meta, events: ev }, null, 1)], { type: 'application/json' }));
      a.download = 'dacy-test-' + id + '.json'; a.click();
    });
    player = makePlayer($('stage-wrap'), $('log'), ev, meta, session.audio, session.said);
    drawVoice(id);
    $('detail').querySelectorAll('[data-seek]').forEach((b) => b.addEventListener('click', () => { player.seek(Number(b.dataset.seek)); $('stage-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    const hmTask = $('hm-task'), hmScreen = $('hm-screen');
    const fillScreens = () => {
      const t = real[Number(hmTask.value)];
      const keys = screensOf(t);
      hmScreen.innerHTML = keys.map((k, i) => `<option value="${i}">${esc(prettyScreen(k.key))} · ${k.clicks} clicks</option>`).join('');
      drawHeat(t, keys[0]);
      hmScreen.onchange = () => drawHeat(t, keys[Number(hmScreen.value)]);
    };
    hmTask.addEventListener('change', fillScreens);
    if (real.length) fillScreens();
  }
  function prettyScreen(k) {
    const [view, tab, overlay, drawer, modal, flow] = String(k || '').split('|');
    const name = { home: 'Home', stock: 'Stock', ordersheet: 'Order sheet', menu: 'Menu', recipes: 'Recipes', dish: 'Dish', bookings: 'Table booking', menus: 'Menus', orders: 'Orders', team: 'Team', rota: 'Schedule', checks: 'Operations', compliance: 'Compliance', finance: 'Finance', reports: 'Reports', report: 'Report', settings: 'Settings', mywork: 'My work' }[view] || view;
    return [name + (tab ? ' › ' + tab : ''), overlay ? overlay + ' menu' : '', drawer ? 'drawer: ' + drawer.split(':').slice(1).join(':') : '', modal ? modal.replace('modal:', 'dialog: ') : '', flow ? flow.replace('flow:', 'flow: ') : ''].filter(Boolean).join(' · ');
  }

  // ---------- one file for Claude: everything readable, no screen snapshots ----------
  function forClaude(id) {
    const ev = session.events, meta = session.meta, real = tasks.filter((t) => t.id !== 'practice');
    const startT = tasks.length ? tasks[0].start : 0, at = (t) => fmt(t - startT);
    const L = [];
    L.push('# Dacy navigation test: session ' + id, '');
    L.push('Tester: ' + (meta.who ? [meta.who.name || 'no name', meta.who.role].join(', ') : 'unknown'), '');
    L.push('Started ' + (meta.started || '?') + (meta.testRun ? ' · test run' : '') + ' · screen ' + meta.vw + '×' + meta.vh + ' · ' + (meta.mic ? 'voice recorded' : 'no voice') + ' · ' + (session.said.length ? 'transcribed' : 'not transcribed'), '');
    L.push('Prototype: the Dacy IA prototype (design canvas Main.dc.html). Screens are written as view | tab | menu | drawer | dialog | flow.', '');
    L.push('## Tasks', '', '| Task | Result | Time | Clicks / fewest | On nothing | Section switches | Pauses >8s | Ease /7 | Comment |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const t of real) L.push('| ' + [t.title, t.outcome || '', fmt(t.time), t.actions.length + ' / ' + t.budget, t.misclicks, t.hops, t.hesitations, t.ease || '', (t.comment || '').replace(/\|/g, '/')].join(' | ') + ' |');
    L.push('');
    for (const t of tasks) {
      L.push('## ' + (t.id === 'practice' ? 'Practice' : 'Task ' + (t.index + 1)) + ': ' + t.title, '', 'Asked: ' + t.ask, 'Expected path: ' + (t.expected || '–'), 'Result: ' + (t.outcome || '–') + ' in ' + fmt(t.time) + (t.ease ? ' · ease ' + t.ease + '/7' : '') + (t.comment ? ' · wrote: “' + t.comment + '”' : ''), '');
      L.push('What happened:');
      const items = [].concat(t.actions.map((a) => ({ t: a.t, s: 'clicked “' + (a.label || '?') + '” → ' + prettyScreen(a.screen) + (a.toast ? ' (message: “' + a.toast + '”)' : '') })),
        t.clicks.filter((c) => !c.hit).map((c) => ({ t: c.t, s: 'clicked on nothing near “' + (c.label || 'empty space') + '” on ' + prettyScreen(c.screen) })),
        t.typed.filter((x, i, arr) => i === arr.length - 1 || arr[i + 1].field !== x.field).map((x) => ({ t: x.t, s: 'typed “' + x.value + '” in ' + (x.field || 'a field') })),
        t.comments.map((c) => ({ t: c.t, s: 'PINNED COMMENT ' + c.n + ' on ' + prettyScreen(c.screen) + ' at (' + c.x + ', ' + c.y + '): “' + c.text + '”' })),
        t.said.map((x) => ({ t: x.t, s: 'SAID: “' + x.text + '”' })));
      items.sort((a, b) => a.t - b.t).forEach((x) => L.push('- ' + at(x.t) + ' ' + x.s));
      if (!items.length) L.push('- nothing');
      L.push('');
    }
    const lastEnd = Math.max(0, ...tasks.map((t) => t.end || 0));
    L.push('## End questions', '');
    for (const a of ev.filter((e) => e.type === 'answer')) L.push('**' + a.question + '**', '', a.text ? 'Typed: ' + a.text : 'Typed: nothing', '');
    const after = session.said.filter((x) => x.t >= lastEnd);
    if (after.length) L.push('Said out loud during the questions: ' + after.map((x) => x.text).join(' '), '');
    if (session.said.length) { L.push('## Full transcript', ''); session.said.forEach((x) => L.push('- ' + at(x.t) + ' ' + x.text)); L.push(''); }
    else if (meta.mic) L.push('## Transcript', '', 'Not transcribed yet: press “Transcribe the recording” on the admin page, then download this file again.', '');
    return L.join('\n');
  }

  // ---------- voice and transcript ----------
  function drawVoice(id) {
    const acts = $('voice-acts'), note = $('voice-note'), list = $('said');
    const said = session.said;
    if (!session.audio.length) { note.textContent = 'No voice was recorded in this session.'; list.style.display = 'none'; return; }
    const mins = Math.max(1, Math.round(session.audio.length * 5 / 60));
    acts.innerHTML = '<button class="b" id="dl-audio">Download the recording</button>' + (said.length ? '<button class="b" id="dl-text">Download the transcript</button><button class="b" id="re-tr">Transcribe again</button>' : '<button class="b pri" id="do-tr">Transcribe the recording</button>');
    const startT = tasks.length ? tasks[0].start : 0;
    if (said.length) {
      note.textContent = 'About ' + mins + (mins === 1 ? ' minute' : ' minutes') + ' of voice. Click a line to jump the replay there; it plays with the voice. Transcribed automatically, so check anything important against the recording.';
      const taskAt = (t) => { const k = tasks.filter((x) => x.start <= t).pop(); return k ? (k.id === 'practice' ? 'Practice' : 'Task ' + (k.index + 1)) : ''; };
      list.innerHTML = said.map((x, i) => `<div data-t="${x.t}" data-i="${i}"><time>${fmt(x.t - startT)}</time><span><span class="small">${esc(taskAt(x.t))}</span> ${esc(x.text)}</span></div>`).join('');
      list.querySelectorAll('div[data-t]').forEach((r) => r.addEventListener('click', () => { player.seek(Number(r.dataset.t)); $('stage-wrap').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    } else {
      note.textContent = 'About ' + mins + (mins === 1 ? ' minute' : ' minutes') + ' of voice. Press Play on the replay to hear it in time with what they did, or transcribe it to read it here and under each task.';
      list.style.display = 'none';
    }
    const transcribe = async (btn) => {
      btn.disabled = true; btn.textContent = 'Transcribing… (about a minute)';
      const r = await fetch('/api/transcribe?key=' + encodeURIComponent(key) + '&sid=' + encodeURIComponent(id), { method: 'POST' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        btn.disabled = false; btn.textContent = 'Transcribe the recording';
        note.textContent = j.error === 'no-openai-key' ? 'Transcribing needs an OpenAI key: add OPENAI_API_KEY in Vercel (Settings › Environment Variables), then redeploy.' : 'Transcribing didn’t work: ' + (j.detail || j.error || r.status);
        return;
      }
      showDetail(id);
    };
    if ($('do-tr')) $('do-tr').addEventListener('click', (e) => transcribe(e.target));
    if ($('re-tr')) $('re-tr').addEventListener('click', (e) => { if (confirm('Transcribe this recording again?')) transcribe(e.target); });
    $('dl-audio').addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Preparing…';
      const parts = await Promise.all(session.audio.map((f) => fetch(f.url).then((r) => r.blob())));
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(parts, { type: parts[0].type || 'audio/webm' }));
      a.download = 'dacy-test-' + id + '.' + session.audio[0].name.split('.').pop(); a.click();
      e.target.disabled = false; e.target.textContent = 'Download the recording';
    });
    if ($('dl-text')) $('dl-text').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([said.map((x) => '[' + fmt(x.t - startT) + '] ' + x.text).join('\n')], { type: 'text/plain' }));
      a.download = 'dacy-test-' + id + '-transcript.txt'; a.click();
    });
  }
  // ---------- heatmaps ----------
  function statesOf(t) {
    const out = [{ t: t.start, key: t.startScreen, state: t.startState }];
    for (const a of t.actions) out.push({ t: a.t, key: a.screen, state: a.state });
    return out;
  }
  function screensOf(t) {
    const st = statesOf(t), map = new Map();
    for (const s of st) if (!map.has(s.key)) map.set(s.key, { key: s.key, state: s.state, clicks: 0 });
    for (const c of t.clicks) { const k = c.screen; if (map.has(k)) map.get(k).clicks++; }
    return Array.from(map.values());
  }
  function stageFor(container, vw, vh, maxW) {
    const scale = Math.min(1, maxW / vw);
    container.innerHTML = '';
    const stage = document.createElement('div'); stage.className = 'stage'; stage.style.width = vw * scale + 'px'; stage.style.height = vh * scale + 'px';
    const inner = document.createElement('div'); inner.className = 'stage-inner'; inner.style.width = vw + 'px'; inner.style.height = vh + 'px'; inner.style.transform = 'scale(' + scale + ')';
    inner.setAttribute('aria-hidden', 'true');
    stage.appendChild(inner); container.appendChild(stage);
    return { stage, inner, scale };
  }
  function drawHeat(t, scr) {
    const box = $('heat');
    if (!scr) { box.innerHTML = '<p class="small">No screens recorded.</p>'; return; }
    const vw = session.meta.vw || 1440, vh = session.meta.vh || 900;
    box.innerHTML = '<div class="heat"></div><p class="small" id="heat-note"></p>';
    const holder = box.firstChild;
    const { stage, inner, scale } = stageFor(holder, vw, vh, Math.min(holder.clientWidth || 1000, 1200));
    DCRuntime.snapshot(inner, def, { persona: T.persona }, scr.state || {});
    const cv = document.createElement('canvas'); cv.width = vw * scale; cv.height = vh * scale;
    cv.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
    stage.appendChild(cv);
    const g = cv.getContext('2d');
    // mouse time on this screen
    const st = statesOf(t);
    const moves = t.moves.filter((m) => { let k = st[0].key; for (const s of st) if (s.t <= m.t) k = s.key; return k === scr.key; });
    for (const m of moves) {
      const gr = g.createRadialGradient(m.x * scale, m.y * scale, 0, m.x * scale, m.y * scale, 28 * scale + 6);
      gr.addColorStop(0, 'rgba(31,95,209,.10)'); gr.addColorStop(1, 'rgba(31,95,209,0)');
      g.fillStyle = gr; g.fillRect(m.x * scale - 40, m.y * scale - 40, 80, 80);
    }
    const clicks = t.clicks.filter((c) => c.screen === scr.key);
    clicks.forEach((c, i) => {
      const x = c.x * (vw / (c.vw || vw)) * scale, y = c.y * (vh / (c.vh || vh)) * scale;
      g.beginPath(); g.arc(x, y, 11, 0, Math.PI * 2);
      g.fillStyle = c.hit ? 'rgba(46,125,50,.85)' : 'rgba(198,40,40,.9)'; g.fill();
      g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x, y + 0.5);
    });
    t.comments.filter((c) => c.screen === scr.key).forEach((c) => {
      const x = c.x * scale, y = c.y * scale;
      g.beginPath(); g.moveTo(x, y); g.arc(x + 12, y - 12, 12, Math.PI * 0.5, Math.PI * 2.0 + Math.PI * 0.0); g.closePath();
      g.fillStyle = '#7B3FE4'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 11px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('C' + c.n, x + 12, y - 12);
    });
    $('heat-note').textContent = clicks.length + ' clicks and ' + Math.round(moves.length / 10) + ' seconds of mouse movement on this screen. Numbers show the order of clicks. If they scrolled, dots on lower parts of a page can sit slightly off.';
  }

  // ---------- replay ----------
  function makePlayer(wrap, logEl, ev, meta, audioFiles, said) {
    const vw = meta.vw || 1440, vh = meta.vh || 900;
    const width = Math.max(320, wrap.clientWidth - 20);
    const holder = document.createElement('div'); wrap.appendChild(holder);
    const { stage, inner, scale } = stageFor(holder, vw, vh, width);
    const rt = DCRuntime.snapshot(inner, def, { persona: T.persona }, {});
    const cursor = document.createElement('div'); cursor.className = 'cursor'; cursor.style.display = 'none'; stage.appendChild(cursor);
    const between = document.createElement('div'); between.className = 'between'; stage.appendChild(between);
    const states = ev.filter((e) => (e.type === 'task-start' || e.type === 'action') && e.state);
    const moves = ev.filter((e) => e.type === 'move');
    const clicks = ev.filter((e) => e.type === 'click' && !e.ui);
    const scrolls = ev.filter((e) => e.type === 'scroll' && e.label === 'MAIN');
    const starts = ev.filter((e) => e.type === 'task-start'), ends = ev.filter((e) => e.type === 'task-end');
    const cmts = ev.filter((e) => e.type === 'comment');
    const cap = document.createElement('div'); cap.className = 'caption'; stage.appendChild(cap);
    const pinLayer = document.createElement('div'); pinLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:4'; stage.appendChild(pinLayer);
    const first = starts.length ? starts[0].t : (ev[0] ? ev[0].t : 0);
    const last = ev.length ? ev[ev.length - 1].t : 0;
    // controls
    const ctr = document.createElement('div'); ctr.className = 'controls';
    ctr.innerHTML = `<button class="b" id="pp">Play</button><input type="range" id="sl" min="${first}" max="${last}" value="${first}" step="100" aria-label="Position in the session"><span id="tm" style="font-variant-numeric:tabular-nums">0:00</span>
      <label for="spd" style="margin:0;color:#fff;font-weight:400">Speed</label><select id="spd"><option>1</option><option>1.5</option><option>2</option><option>4</option></select>`;
    wrap.appendChild(ctr);
    const marks = document.createElement('div'); marks.className = 'marks';
    marks.innerHTML = starts.map((s) => `<span style="left:${((s.t - first) / Math.max(1, last - first)) * 100}%">${s.index < 0 ? 'P' : s.index + 1}</span>`).join('');
    wrap.appendChild(marks);
    const audio = document.createElement('audio'); audio.controls = false; audio.preload = 'auto'; wrap.appendChild(audio);
    const note = document.createElement('p'); note.className = 'small'; note.style.color = '#ccc'; note.style.margin = '6px 0 0'; wrap.appendChild(note);
    // audio: join the parts, and map audio time to session time (pauses stop both)
    const { aStart, t2a, a2t } = audioClock(ev);
    let hasAudio = false;
    if (audioFiles.length && aStart != null) {
      note.textContent = 'Loading the voice recording…';
      Promise.all(audioFiles.map((f) => fetch(f.url).then((r) => r.blob()))).then((parts) => {
        audio.src = URL.createObjectURL(new Blob(parts, { type: parts[0].type || 'audio/webm' }));
        hasAudio = true; note.textContent = 'Voice recording loaded. It plays in time with the replay.';
      }).catch(() => { note.textContent = 'The voice recording couldn’t be loaded.'; });
    } else note.textContent = 'No voice recording in this session.';
    // log
    const items = ev.filter((e) => e.type === 'task-start' || e.type === 'action' || e.type === 'comment' || (e.type === 'click' && !e.ui && !e.hit) || e.type === 'task-end' || e.type === 'type' || e.type === 'pause' || e.type === 'resume');
    const base = first;
    logEl.innerHTML = items.map((e, i) => {
      const txt = e.type === 'task-start' ? '<strong>' + esc(e.index < 0 ? 'Practice' : 'Task ' + (e.index + 1) + ': ' + ((TASKS.find((x) => x.id === e.task) || {}).title || e.task)) + '</strong>'
        : e.type === 'task-end' ? '<em>' + esc(e.outcome) + '</em>'
        : e.type === 'click' ? '<span style="color:#b71c1c">Clicked on nothing</span>'
        : e.type === 'type' ? 'Typed “' + esc(e.value) + '”'
        : e.type === 'comment' ? '<span style="color:#7B3FE4">💬 Comment ' + e.n + ': “' + esc(e.text) + '”</span>'
        : e.type === 'pause' ? 'Paused recording' : e.type === 'resume' ? 'Resumed'
        : esc(e.label || '(unlabelled)') + ' <span class="small">→ ' + esc(prettyScreen(e.screen)) + '</span>';
      return `<div data-i="${i}" data-t="${e.t}"><time>${fmt(e.t - base)}</time><span>${txt}</span></div>`;
    }).join('');
    const logRows = Array.from(logEl.children);
    logRows.forEach((r) => r.addEventListener('click', () => seek(Number(r.dataset.t))));
    // drawing
    let curT = first, curState = null, lastClick = -1, playing = false, raf = 0, clock = 0, clockAt = 0;
    const sl = ctr.querySelector('#sl'), tm = ctr.querySelector('#tm'), pp = ctr.querySelector('#pp'), spd = ctr.querySelector('#spd');
    function idx(arr, t) { let lo = 0, hi = arr.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m].t <= t) { r = m; lo = m + 1; } else hi = m - 1; } return r; }
    function draw(t) {
      curT = t;
      const si = idx(states, t);
      const st = si >= 0 ? states[si] : null;
      if (st && st !== curState) { curState = st; rt.inst.state = Object.assign({}, rt.inst.state, st.state); rt.render(); }
      const sc = scrolls[idx(scrolls, t)];
      const main = inner.querySelector('main');
      if (main) main.scrollTop = sc && (!st || sc.t >= st.t) ? sc.y : 0;
      const lastStart = starts[idx(starts, t)], lastEnd = ends[idx(ends, t)];
      const inTask = lastStart && (!lastEnd || lastEnd.t < lastStart.t);
      between.style.display = inTask ? 'none' : 'flex';
      between.textContent = !lastStart ? 'Before the first task' : 'Between tasks: rating or answering questions';
      const sk = st ? (st.type === 'task-start' ? st.screen : st.screen) : '';
      pinLayer.innerHTML = inTask ? cmts.filter((c) => c.t <= t && c.screen === sk).map((c) => `<div class="rpin" style="left:${c.x * scale}px;top:${c.y * scale}px"><b>${c.n}</b><span>${esc(c.text)}</span></div>`).join('') : '';
      const mi = idx(moves, t);
      if (mi >= 0 && inTask) { cursor.style.display = 'block'; cursor.style.left = moves[mi].x * scale + 'px'; cursor.style.top = moves[mi].y * scale + 'px'; } else cursor.style.display = 'none';
      const ci = idx(clicks, t);
      if (ci !== lastClick) {
        if (ci > lastClick && ci >= 0 && t - clicks[ci].t < 700) { const r = document.createElement('div'); r.className = 'ripple'; r.style.left = clicks[ci].x * scale + 'px'; r.style.top = clicks[ci].y * scale + 'px'; if (!clicks[ci].hit) r.style.borderColor = '#ff9800'; stage.appendChild(r); setTimeout(() => r.remove(), 800); }
        lastClick = ci;
      }
      const sp = (said || []).filter((x) => x.t <= t && x.end + 800 >= t).pop();
      cap.textContent = sp ? sp.text : ''; cap.style.display = sp ? 'block' : 'none';
      const saidRows = document.querySelectorAll('#said div[data-t]');
      if (saidRows.length) { const si = (said || []).indexOf(sp); saidRows.forEach((r, i) => r.classList.toggle('cur', i === si)); }
      sl.value = t; tm.textContent = fmt(t - first) + ' / ' + fmt(last - first);
      const li = idx(items, t);
      logRows.forEach((r, i) => r.classList.toggle('cur', i === li));
      if (li >= 0 && playing) { const r = logRows[li]; if (r && (r.offsetTop < logEl.scrollTop || r.offsetTop > logEl.scrollTop + logEl.clientHeight - 30)) logEl.scrollTop = r.offsetTop - 60; }
    }
    function tick() {
      let t;
      if (hasAudio && !audio.paused) t = a2t(audio.currentTime * 1000);
      else t = clock + (performance.now() - clockAt) * Number(spd.value);
      if (t >= last) { t = last; pause(); }
      draw(t);
      if (playing) raf = requestAnimationFrame(tick);
    }
    function play() {
      playing = true; pp.textContent = 'Pause';
      clock = curT; clockAt = performance.now();
      if (hasAudio) { const a = t2a(curT); if (a >= 0) { audio.currentTime = a / 1000; audio.playbackRate = Number(spd.value); audio.play().catch(() => {}); } }
      raf = requestAnimationFrame(tick);
    }
    function pause() { playing = false; pp.textContent = 'Play'; cancelAnimationFrame(raf); audio.pause(); }
    function seek(t) { const was = playing; pause(); draw(t); if (was) play(); }
    pp.addEventListener('click', () => (playing ? pause() : play()));
    sl.addEventListener('input', () => seek(Number(sl.value)));
    spd.addEventListener('change', () => { if (playing) { pause(); play(); } });
    draw(first);
    return { seek, stop: pause };
  }

  // ---------- routing ----------
  function route() {
    if (!key) { $('login').hidden = false; $('list').hidden = true; $('detail').hidden = true; $('key').focus(); return; }
    const id = location.hash.slice(1);
    if (id) showDetail(id); else showList();
  }
  $('logout').addEventListener('click', () => { sessionStorage.removeItem('rk'); key = ''; location.hash = ''; $('logout').hidden = true; route(); });
  $('login-form').addEventListener('submit', (e) => { e.preventDefault(); key = $('key').value.trim(); sessionStorage.setItem('rk', key); route(); });
  window.addEventListener('hashchange', route);
  route();
})();
