// Runs the test: consent, mic, practice, tasks, questions. Records everything and uploads it as it goes.
(function () {
  const T = window.TEST;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sid = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '-' + Math.random().toString(36).slice(2, 8);
  const t0 = performance.now();
  const now = () => Math.round(performance.now() - t0);
  const stageEl = $('stage');

  // Keep the prototype just under the bar, however tall the bar gets.
  new ResizeObserver(() => document.documentElement.style.setProperty('--bar', $('bar').offsetHeight + 'px')).observe($('bar'));
  const stageBox = () => stageEl.getBoundingClientRect();
  const rel = (e) => { const r = stageBox(); return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top), vw: Math.round(r.width), vh: Math.round(r.height) }; };

  // ---------- uploading ----------
  let seq = 0, buffer = [], paused = false, live = false, uploads = 0, failed = 0;
  async function save(name, body, type) {
    uploads++;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetch('/api/save?sid=' + sid + '&name=' + encodeURIComponent(name), { method: 'POST', headers: { 'content-type': type || 'application/json' }, body });
        if (r.ok) { uploads--; return true; }
      } catch (e) { /* retry */ }
      await new Promise((res) => setTimeout(res, 800 * (attempt + 1)));
    }
    uploads--; failed++;
    return false;
  }
  function log(type, data) {
    if (paused && type !== 'resume') return;
    buffer.push(Object.assign({ t: now(), type }, data || {}));
  }
  function flush(useBeacon) {
    if (!buffer.length) return;
    const name = 'events-' + String(++seq).padStart(4, '0') + '.json';
    const body = JSON.stringify(buffer);
    buffer = [];
    if (useBeacon && navigator.sendBeacon) navigator.sendBeacon('/api/save?sid=' + sid + '&name=' + name, new Blob([body], { type: 'application/json' }));
    else save(name, body);
  }
  setInterval(() => { if (live) flush(); }, 8000);
  window.addEventListener('pagehide', () => { log('leave'); flush(true); });
  document.addEventListener('visibilitychange', () => log('visibility', { state: document.visibilityState }));

  // ---------- voice and the live waveform ----------
  let stream = null, rec = null, audioSeq = 0, audioStart = null, analyser = null, waveData = null;
  const waves = new Set();
  async function askMic() {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.75;
      ctx.createMediaStreamSource(stream).connect(analyser);
      waveData = new Uint8Array(analyser.frequencyBinCount);
      log('mic', { granted: true });
      requestAnimationFrame(drawWaves);
      return true;
    } catch (e) {
      log('mic', { granted: false, error: String(e && e.name || e) });
      return false;
    }
  }
  function drawWaves() {
    if (analyser) analyser.getByteFrequencyData(waveData);
    for (const cv of waves) {
      if (!cv.isConnected) { waves.delete(cv); continue; }
      // Size from CSS, never from the canvas's own pixel size, or it grows every frame on high-density screens.
      const dpr = devicePixelRatio || 1, box = cv.getBoundingClientRect(), w = Math.round(box.width), h = Math.round(box.height);
      if (!w || !h) continue;
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      const bw = 3, bars = Math.max(8, Math.floor((w + 2) / 5)), gap = (w - bars * bw) / (bars - 1);
      g.fillStyle = paused ? 'rgba(167,167,162,.8)' : cv.dataset.color || '#E5482E';
      for (let i = 0; i < bars; i++) {
        const bin = Math.floor(2 + (i / bars) * (waveData ? waveData.length * 0.55 : 1));
        const v = paused || !waveData ? 0 : waveData[bin] / 255;
        const bh = Math.min(h, Math.max(3, v * h * 1.15));
        const x = i * (bw + gap), y = (h - bh) / 2;
        g.beginPath();
        if (g.roundRect) g.roundRect(x, y, bw, bh, 1.5); else g.rect(x, y, bw, bh);
        g.fill();
      }
    }
    requestAnimationFrame(drawWaves);
  }
  function startAudio() {
    if (!stream || rec) return;
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg'].find((x) => window.MediaRecorder && MediaRecorder.isTypeSupported(x)) || '';
    try { rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined); } catch (e) { log('audio-error', { error: String(e) }); return; }
    const mime = rec.mimeType || type, ext = mime.includes('mp4') ? 'mp4' : mime.includes('ogg') ? 'ogg' : 'webm';
    rec.ondataavailable = (e) => { if (e.data && e.data.size) save('audio-' + String(++audioSeq).padStart(4, '0') + '.' + ext, e.data, mime || 'audio/webm'); };
    rec.onstart = () => { audioStart = now(); log('audio-start', { mime }); };
    rec.start(5000);
  }
  function stopAudio() { return new Promise((res) => { if (!rec || rec.state === 'inactive') return res(); rec.onstop = () => res(); rec.stop(); }); }
  function showMic() {
    const m = $('mic'); m.hidden = false;
    if (!stream) { m.classList.add('none'); $('mic-text').textContent = 'Voice not recorded'; $('pause').hidden = true; $('wave').hidden = true; return; }
    $('wave').dataset.color = '#F0643F'; waves.add($('wave'));
    const recStarted = Date.now(); let pausedMs = 0, pausedAt = 0;
    setInterval(() => {
      if (paused) { if (!pausedAt) pausedAt = Date.now(); $('mic-text').textContent = 'Paused'; return; }
      if (pausedAt) { pausedMs += Date.now() - pausedAt; pausedAt = 0; }
      const sec = Math.floor((Date.now() - recStarted - pausedMs) / 1000);
      $('mic-text').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    }, 500);
  }
  const ICON_PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';
  const ICON_PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
  $('pause').addEventListener('click', () => {
    if (!paused) {
      log('pause'); flush(); paused = true;
      if (rec && rec.state === 'recording') rec.pause();
      $('pause').innerHTML = ICON_PLAY; $('pause').setAttribute('aria-label', 'Resume recording');
      $('mic').classList.add('off'); $('mic-text').textContent = 'Paused';
    } else {
      paused = false; log('resume');
      if (rec && rec.state === 'paused') rec.resume();
      $('pause').innerHTML = ICON_PAUSE; $('pause').setAttribute('aria-label', 'Pause recording');
      $('mic').classList.remove('off');
    }
  });

  // ---------- the prototype ----------
  let def, rt, fresh, task = null, taskIndex = -1, toasts = [], screens = [], lastMove = 0;
  function screenKey(s) {
    let tab = '';
    try { tab = rt.inst.tabName() || ''; } catch (e) { /* none */ }
    return [s.view, tab, s.overlay || '', s.drawer ? (s.drawer.kind || '') + ':' + (s.drawer.title || '') : '', s.modal ? 'modal:' + (s.modal.title || '') : '', s.flow ? 'flow:' + s.flow + ':' + s.step : ''].join('|');
  }
  function snap(s) { try { return JSON.parse(JSON.stringify(s)); } catch (e) { return null; } }
  function labelOf(el) {
    if (!el) return '';
    const a = el.closest && el.closest('button,a,input,label,select,[role=button],[role=option],tr');
    const t = a || el;
    return ((t.getAttribute && (t.getAttribute('aria-label') || t.getAttribute('title'))) || (t.textContent || t.value || t.placeholder || '')).replace(/[▸▾▴▶◀←→✕]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  async function bootPrototype() {
    const src = (await (await fetch('/prototype/Main.dc.html')).text()).replace('height: 100vh; min-height: 600px;', 'height: 100%; min-height: 0;');
    def = DCRuntime.loadSource(src);
    const st = document.createElement('style'); st.textContent = def.css.replace(/body\{[^}]*\}/, ''); document.head.appendChild(st);
    rt = DCRuntime.mount($('app'), def, { persona: T.persona }, {
      onError: (e) => log('proto-error', { error: String(e && e.message || e) }),
      onRender: () => drawPins(),
      onAction: ({ ev, el, before }) => {
        if (!task) return;
        const s = rt.inst.state;
        const key = screenKey(s);
        if (s.toast && s.toast.msg && (!before.toast || before.toast.msg !== s.toast.msg)) toasts.push(s.toast.msg);
        if (screens[screens.length - 1] !== key) screens.push(key);
        log('action', { task: task.id, ev, label: labelOf(el), from: screenKey(before), screen: key, toast: s.toast && s.toast.msg || null, state: snap(s) });
        checkDone();
      }
    });
    fresh = snap(rt.inst.state);
  }
  // Each task starts on Home with the prototype reset, but the nav groups stay as the tester left them.
  function resetPrototype() { const navOpen = rt.inst.state.navOpen; rt.setState(Object.assign(snap(fresh), navOpen ? { navOpen: snap(navOpen) } : {})); }

  // ---------- comments, like pins in Figma ----------
  const comments = [];
  let commenting = false, pending = null;
  function setCommenting(on) {
    if (!task) on = false;
    if (on === commenting && on) return;
    commenting = on;
    $('comment').setAttribute('aria-pressed', String(on));
    $('catcher').hidden = !on; $('cbanner').hidden = !on;
    if (!on) { $('cbox').hidden = true; pending = null; }
    log(on ? 'comment-mode-on' : 'comment-mode-off', { task: task && task.id });
  }
  $('comment').addEventListener('click', () => setCommenting(!commenting));
  $('catcher').addEventListener('click', (e) => {
    const p = rel(e);
    pending = Object.assign(p, { screen: screenKey(rt.inst.state) });
    const box = $('cbox'); box.hidden = false;
    const bw = 300, bh = 170;
    box.style.left = Math.min(Math.max(8, p.x + 16), p.vw - bw - 8) + 'px';
    box.style.top = Math.min(Math.max(8, p.y - 10), p.vh - bh - 8) + 'px';
    $('ctext').value = ''; $('ctext').focus();
    $('catcher').hidden = true; $('cbanner').hidden = true;
  });
  $('cbox').addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('ctext').value.trim();
    if (text && pending) {
      const c = Object.assign({ n: comments.length + 1, text, task: task && task.id }, pending);
      comments.push(c);
      log('comment', Object.assign({ state: snap(rt.inst.state) }, c));
    }
    setCommenting(false); drawPins();
  });
  $('ccancel').addEventListener('click', () => setCommenting(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && commenting) { setCommenting(false); return; }
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement && document.activeElement.tagName);
    if (!typing && task && ov.hidden && (e.key === 'c' || e.key === 'C') && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); setCommenting(!commenting); }
  });
  function drawPins() {
    const layer = $('pins');
    const key = rt ? screenKey(rt.inst.state) : '';
    layer.innerHTML = comments.filter((c) => c.screen === key).map((c) => `<button class="pin" type="button" style="left:${c.x}px;top:${c.y}px" aria-label="Your comment ${c.n}: ${esc(c.text)}"><span>${c.n}</span><span class="pin-tip">${esc(c.text)}</span></button>`).join('');
  }

  // ---------- raw input ----------
  document.addEventListener('click', (e) => {
    if (!live || !task) return;
    if (e.target.closest('#bar, #ov, #cbox, #catcher, .pin')) return;
    let inter = !!e.target.closest('button,a,input,label,select,textarea,[role=button],[role=option]');
    for (let n = e.target; !inter && n && n !== stageEl; n = n.parentNode) if (n.__h && n.__h.click) inter = true;
    log('click', Object.assign(rel(e), { task: task.id, hit: inter, label: labelOf(e.target), screen: screenKey(rt.inst.state) }));
  }, true);
  document.addEventListener('mousemove', (e) => {
    if (!live || !task) return;
    const t = now(); if (t - lastMove < 100) return; lastMove = t;
    const p = rel(e); if (p.y < 0) return;
    log('move', { x: p.x, y: p.y });
  }, { passive: true });
  document.addEventListener('scroll', (e) => {
    if (!live || !task) return;
    const el = e.target === document ? document.scrollingElement : e.target;
    if (!el || !stageEl.contains(el)) return;
    log('scroll', { y: Math.round(el.scrollTop || 0), label: el.id || el.tagName });
  }, { capture: true, passive: true });
  document.addEventListener('input', (e) => {
    if (!live || !task || !stageEl.contains(e.target) || e.target.closest('#cbox')) return;
    log('type', { task: task.id, field: labelOf(e.target), value: String(e.target.value || '').slice(0, 120) });
  }, true);
  document.addEventListener('keydown', (e) => {
    if (!live || !task) return;
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab' || e.metaKey || e.ctrlKey) log('key', { task: task.id, key: (e.metaKey ? 'Meta+' : '') + (e.ctrlKey ? 'Ctrl+' : '') + e.key });
  }, true);
  window.addEventListener('resize', () => { const r = stageBox(); log('resize', { vw: Math.round(r.width), vh: Math.round(r.height) }); });

  // ---------- step cards ----------
  const ov = $('ov'), card = $('ov-card');
  function show(html, focusSel, isPage) {
    $('task').hidden = true; $('acts').hidden = true; $('t-ok').textContent = '';
    $('app').setAttribute('aria-hidden', 'true');
    ov.hidden = false;
    ov.classList.toggle('page', !!isPage);
    card.innerHTML = html;
    const f = card.querySelector(focusSel || 'h1, h2');
    if (f) { f.setAttribute('tabindex', '-1'); f.focus(); }
  }
  const LOGO = $('bar').querySelector('.logo').outerHTML;
  const ARROW = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>';
  const STEPS = ['You', 'Mic', 'Practice', 'Tasks'];
  const steps = (n) => '<ol class="steps" aria-label="Step ' + n + ' of 4">' + STEPS.map((x, i) => '<li class="' + (i + 1 < n ? 'done' : i + 1 === n ? 'now' : '') + '"' + (i + 1 === n ? ' aria-current="step"' : '') + '>' + (i + 1) + ' ' + x + '</li>').join('') + '</ol>';
  const dots = (i) => '<span class="dots" aria-hidden="true">' + T.tasks.map((_, k) => '<i class="' + (k < i ? 'on' : k === i ? 'now' : '') + '"></i>').join('') + '</span>';
  const page = (meta, body, foot) => `<div class="pg-head"><div class="pg-brand">${LOGO}<span class="tag">Prototype test</span></div><span class="pg-meta">${meta || ''}</span></div>${body}${foot ? '<div class="pg-foot">' + foot + '</div>' : ''}`;
  const split = (left, right) => `<div class="pg-main"><section class="pg-left">${left}</section><section class="pg-right">${right}</section></div>`;
  function hideOv() { ov.hidden = true; $('app').removeAttribute('aria-hidden'); }

  function welcome() {
    const roles = (T.roles || ['Owner', 'Manager', 'Staff', 'Other']).map((r) => `<option>${esc(r)}</option>`).join('');
    const ico = {
      mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
      click: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M5 3l14 7-6 2-2 6z"/></svg>',
      note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>'
    };
    show(page('About 20 minutes', split(`
      <div class="kicker">${esc(T.kicker || T.owner)}</div>
      <h1 id="ov-title">${esc(T.headline || 'Help us test the new design.')}</h1>
      <p class="lead">You’ll try ${T.tasks.length} everyday jobs in a clickable wireframe. It’s plain and grey on purpose: we’re only testing where things live, not how they look.</p>
      <div class="rec3">
        <div>${ico.mic}<b>Your voice</b><span>Talk out loud as you go</span></div>
        <div>${ico.click}<b>Your clicks</b><span>Only inside this page</span></div>
        <div>${ico.note}<b>Your answers</b><span>Comments and ratings</span></div>
      </div>
      <p class="small">No camera, nothing outside this page, and you can pause any time. ${esc(T.keep)}</p>`, `
      ${steps(1)}
      <h2>Who’s testing?</h2>
      <label class="field-l"><span class="row">Your name <span class="opt">Optional</span></span><input id="who-name" autocomplete="name" value="${esc(new URLSearchParams(location.search).get('who') || '')}"></label>
      <label class="field-l">Your role<select id="who-role">${roles}</select></label>
      <label class="check"><input type="checkbox" id="agree"> <span>I’m happy for ${esc(T.owner)} to record this session.</span></label>
      <button class="kp verm lg block" id="go" disabled>Continue ${ARROW}</button>`), 'We’re testing the design, not you. Getting lost tells us what to fix.'), '#ov-title', true);
    $('agree').addEventListener('change', (e) => { $('go').disabled = !e.target.checked; });
    $('go').addEventListener('click', () => { who = { name: $('who-name').value.trim(), role: $('who-role').value }; log('consent', { agreed: true, ua: navigator.userAgent, who }); micStep(); });
  }
  let who = { name: '', role: '' };

  async function micStep() {
    show(page('Step 2 of 4', split(`
      <div class="kicker">Microphone</div>
      <h1 id="ov-title">Think out loud.</h1>
      <p class="lead">Say what you’re looking for, what you expect and what surprises you. It’s the most useful part of the test.</p>
      <ol class="numlist"><li data-n="01"><span>Your browser asks to use the microphone. Choose <strong>Allow</strong>.</span></li><li data-n="02"><span>Say a few words and watch the bars move.</span></li></ol>`, `
      ${steps(2)}
      <div class="recbox"><div class="recbox-top"><span><span class="mic-dot" aria-hidden="true"></span><span id="rec-state">Waiting for permission</span></span></div><canvas id="bigwave" height="72" aria-hidden="true"></canvas></div>
      <p class="status" id="mic-msg" role="status">Choose Allow when your browser asks.</p>
      <div class="stack"><button class="kp verm lg block" id="ok" disabled>I can see it moving</button><button class="kp link" id="nomic">Continue without voice</button></div>`), 'Mic blocked? Allow it from the icon in the address bar, then reload.'), '#ov-title', true);
    $('nomic').addEventListener('click', () => { log('mic-skipped'); howItWorks(); });
    $('ok').addEventListener('click', howItWorks);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('mic-msg').textContent = 'This browser can’t record audio. You can type your thoughts as comments instead.'; return; }
    const ok = await askMic();
    if (ok) { $('rec-state').textContent = 'Listening'; $('mic-msg').classList.add('good'); $('mic-msg').innerHTML = TICK + '<span>Microphone on. The bars move when you speak.</span>'; $('ok').disabled = false; $('bigwave').dataset.color = '#F0643F'; waves.add($('bigwave')); }
    else { $('rec-state').textContent = 'Blocked'; $('mic-msg').textContent = 'The microphone is blocked. Allow it from the icon in the address bar and reload, or continue without voice and type comments instead.'; }
  }

  function howItWorks() {
    if (!live) {
      live = true;
      const r = stageBox();
      save('meta.json', JSON.stringify({ sid, who, testRun: new URLSearchParams(location.search).get('run') === 'test', started: new Date().toISOString(), ua: navigator.userAgent, vw: Math.round(r.width), vh: Math.round(r.height), dpr: devicePixelRatio, mic: !!stream, tasks: T.tasks.map((x) => ({ id: x.id, title: x.title, ask: x.ask, budget: x.budget, expected: x.expected || '' })), after: T.after }));
      startAudio();
      showMic();
    }
    show(page('Step 3 of 4', split(`
      <div class="kicker">How it works</div>
      <h1 id="ov-title">One task at a time.</h1>
      <p class="lead">${esc(T.intro)}</p>`, `
      ${steps(3)}
      <ol class="numlist">
        <li data-n="01"><span>Your task sits in the bar at the top. The prototype is everything underneath.</span></li>
        <li data-n="02"><span>Press <strong>Done</strong> when you think you’ve finished. Some tasks finish on their own.</span></li>
        <li data-n="03"><span>Press <strong>I’m stuck</strong> if you can’t find it. That helps us too.</span></li>
        <li data-n="04"><span>Press <strong>Comment</strong> (or C) and click anywhere to pin a note. Or just say it out loud.</span></li>
      </ol>
      <p class="small">${stream ? 'The dark pill at the top right shows the microphone is on. You can pause it any time.' : 'Your voice isn’t being recorded, so comments are the best way to tell us what you think.'} First, a practice task. It doesn’t count.</p>
      <button class="kp verm lg block" id="go">Start the practice task ${ARROW}</button>`)), '#ov-title', true);
    $('go').addEventListener('click', () => runTask(T.practice, -1));
  }

  // ---------- running a task ----------
  let doneTimer = null, taskStartedAt = 0, triedCount = 0;
  // Each task is shown big in the middle first, then moves into the bar when they start.
  function runTask(t, i) {
    show(`
      <div class="head-row sb"><span class="kicker">${i < 0 ? 'Practice task' : 'Task ' + (i + 1) + ' of ' + T.tasks.length}</span>${i < 0 ? '' : dots(i)}</div>
      <h1 class="t-big" id="ov-title">${esc(t.title)}</h1>
      <p class="ask-big">${esc(t.ask)}</p>
      <div class="krow split"><span class="small">You start on Home. The task stays in the bar at the top while you work.</span><button class="kp verm lg" id="begin">Start task ${ARROW}</button></div>`);
    card.classList.add('task-intro');
    $('begin').addEventListener('click', () => {
      card.classList.add('fly');
      setTimeout(() => { card.classList.remove('fly', 'task-intro'); beginTask(t, i); $('task').classList.remove('flash'); void $('task').offsetWidth; $('task').classList.add('flash'); }, 450);
    });
    $('begin').focus();
  }
  function beginTask(t, i) {
    task = t; taskIndex = i; toasts = []; screens = []; taskStartedAt = now();
    resetPrototype();
    screens.push(screenKey(rt.inst.state));
    hideOv();
    $('task').hidden = false; $('acts').hidden = false;
    $('t-step').textContent = i < 0 ? 'Practice' : (i + 1) + ' / ' + T.tasks.length;
    $('t-step').hidden = i < 0;
    $('t-step').setAttribute('aria-label', i < 0 ? 'Practice task' : 'Task ' + (i + 1) + ' of ' + T.tasks.length);
    $('t-title').textContent = t.title;
    $('t-ask').textContent = t.ask;
    $('t-ok').textContent = '';
    $('done').disabled = false; $('stuck').disabled = false;
    log('task-start', { task: t.id, index: i, screen: screens[0], state: snap(rt.inst.state) });
    drawPins();
    $('t-title').setAttribute('tabindex', '-1'); $('t-title').focus();
  }
  function checkDone() {
    if (!task || !task.done || doneTimer) return;
    let ok = false;
    try { ok = task.done(rt.inst.state, toasts, screens); } catch (e) { ok = false; }
    if (ok) {
      log('task-auto-done', { task: task.id });
      $('t-ok').innerHTML = TICK.replace('<svg', '<svg width="14" height="14"') + 'Done';
      $('done').disabled = true; $('stuck').disabled = true;
      doneTimer = setTimeout(() => endTask('completed'), 1400);
    }
  }
  function endTask(outcome) {
    clearTimeout(doneTimer); doneTimer = null;
    if (commenting) setCommenting(false);
    const t = task;
    let detected = null;
    if (t.done) { try { detected = !!t.done(rt.inst.state, toasts, screens); } catch (e) { detected = false; } }
    const result = outcome === 'said-done' && t.done ? (detected ? 'completed' : 'said done, not finished') : outcome;
    if (t.id !== 'practice') triedCount++;
    log('task-end', { task: t.id, outcome: result, screens: screens.slice(), toasts: toasts.slice() });
    task = null;
    flush();
    rate(t, result);
  }
  $('done').addEventListener('click', () => endTask('said-done'));
  $('stuck').addEventListener('click', () => endTask('gave up'));

  function rate(t, result) {
    const practice = t.id === 'practice';
    const chip = result === 'completed' ? `<span class="chip-ok">${TICK}${practice ? 'Practice done' : 'Task ' + (taskIndex + 1) + ' done'}</span>` : `<span class="chip-ok no">${result === 'gave up' ? 'Skipped, and that’s useful' : 'Thanks'}</span>`;
    const secs = Math.max(0, Math.round((now() - taskStartedAt) / 1000));
    const scale = [1, 2, 3, 4, 5, 6, 7].map((n) => `<button type="button" data-n="${n}" aria-pressed="false" aria-label="${n}${n === 1 ? ', very hard' : n === 7 ? ', very easy' : ''}">${n}</button>`).join('');
    show(`
      <div class="head-row">${chip}<span class="small mono">${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}</span></div>
      <h2 id="ov-title">How easy was that?</h2>
      <div>
        <div class="scale" role="group" aria-label="Ease, 1 very hard to 7 very easy">${scale}</div>
        <div class="scale-ends"><span>Very hard</span><span>Very easy</span></div>
      </div>
      <div><label class="q" for="why">Anything that surprised you? <span class="small" style="display:block;font-weight:400;margin-top:2px">Optional. You can also just say it out loud.</span></label><textarea class="field" id="why"></textarea></div>
      <div class="krow"><button class="kp verm lg" id="next" disabled>${practice ? 'Start the real tasks' : taskIndex + 1 < T.tasks.length ? 'Next task' : 'Last few questions'} ${ARROW}</button></div>`);
    let n = 0;
    card.querySelectorAll('.scale button').forEach((b) => b.addEventListener('click', () => {
      n = Number(b.dataset.n);
      card.querySelectorAll('.scale button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      $('next').disabled = false;
    }));
    $('next').addEventListener('click', () => {
      log('rating', { task: t.id, ease: n, comment: $('why').value.trim() });
      const next = taskIndex + 1;
      if (next < T.tasks.length) runTask(T.tasks[next], next); else afterQuestions();
    });
  }

  function afterQuestions() {
    const qs = T.after.map((q, i) => `<div><label class="q" for="a${i}">${esc(q)}</label><textarea class="field" id="a${i}"></textarea></div>`).join('');
    const nWord = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'][T.after.length];
    show(page('Last step', split(`
      <div class="kicker">Your view</div>
      <h1 id="ov-title">${T.after.length === 1 ? 'One last question.' : nWord ? nWord + ' last questions.' : 'Last few questions.'}</h1>
      <p class="lead">Type or say your answers, whichever is easier.${stream ? ' The microphone is still on.' : ''}</p>`, `
      <div class="qs">${qs}</div>
      <button class="kp verm lg block" id="fin">Finish ${ARROW}</button>`)), '#ov-title', true);
    $('fin').addEventListener('click', finish);
  }

  async function finish() {
    T.after.forEach((q, i) => log('answer', { question: q, text: $('a' + i).value.trim() }));
    log('end', { audioStart, comments: comments.length });
    show(page('', `<div class="thanks"><h1 id="ov-title">Saving your session…</h1><p role="status">Please keep this tab open for a few seconds.</p></div>`), '#ov-title', true);
    await stopAudio();
    if (stream) stream.getTracks().forEach((x) => x.stop());
    $('mic').hidden = true;
    flush();
    const started = Date.now();
    while (uploads > 0 && Date.now() - started < 60000) await new Promise((r) => setTimeout(r, 400));
    live = false;
    await save('done.json', JSON.stringify({ finished: new Date().toISOString(), failed }));
    const mins = Math.max(1, Math.round(now() / 60000));
    show(page('', `<div class="thanks"><span class="tick" style="color:#fff">${TICK}</span><h1 id="ov-title">Thank you${who.name ? ', ' + esc(who.name.split(' ')[0]) : ''}.</h1>
      <p>${failed ? 'Some parts didn’t upload (' + failed + '). Please let ' + esc(T.owner) + ' know.' : 'Everything is saved. You can close this tab. We’ll use what you showed us to fix the design.'}</p>
      <div class="tally"><span><b>${triedCount}</b>tasks tried</span><span><b>${mins} min</b>of your time</span><span><b>${comments.length}</b>${comments.length === 1 ? 'comment' : 'comments'} left</span></div></div>`), '#ov-title', true);
  }

  // ---------- start ----------
  bootPrototype().then(welcome).catch((e) => show('<h1 id="ov-title">Something went wrong loading the prototype.</h1><p>' + esc(e.message || e) + '</p>'));
})();
