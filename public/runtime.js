// Runs a design-canvas component (an .dc.html file) on its own, with no other dependencies.
// It reads the file's <x-dc> template and its component script, renders the template from
// renderVals(), and re-renders on every setState. Every handler call is reported to onAction.
(function () {
  const VOID = new Set(['input', 'br', 'img', 'meta', 'link', 'hr', 'source', 'area', 'col', 'embed', 'wbr']);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  // ---------- template parsing ----------
  function parse(html) {
    const root = { tag: '#root', attrs: [], kids: [] };
    const stack = [root];
    const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=>\/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(html))) {
      const top = stack[stack.length - 1];
      if (m[0].startsWith('<!--')) continue;
      if (m[1]) {
        const tag = m[1].toLowerCase();
        for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; }
        continue;
      }
      if (m[2]) {
        const tag = m[2].toLowerCase();
        const attrs = [];
        const ar = /([^\s=>\/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
        let a;
        while ((a = ar.exec(m[3] || ''))) attrs.push([a[1], a[2] !== undefined ? a[2] : a[3] !== undefined ? a[3] : a[4] !== undefined ? a[4] : '']);
        const node = { tag, attrs: attrs.filter(([k]) => !k.startsWith('hint-')), kids: [] };
        top.kids.push(node);
        if (!VOID.has(tag) && !m[4]) stack.push(node);
        continue;
      }
      if (m[5]) {
        const txt = m[5].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ');
        if (txt.trim() || /\S/.test(txt) || (txt.includes(' ') && !txt.includes('\n'))) top.kids.push({ text: txt });
      }
    }
    return root;
  }

  // ---------- binding ----------
  function lookup(path, scope) {
    const parts = path.split('.');
    let v;
    for (let i = scope.length - 1; i >= 0; i--) if (scope[i] && Object.prototype.hasOwnProperty.call(scope[i], parts[0])) { v = scope[i][parts[0]]; break; }
    for (let i = 1; i < parts.length && v != null; i++) v = v[parts[i]];
    return v;
  }
  const ONE = /^\{\{\s*([\w.$]+)\s*\}\}$/;
  function bind(str, scope) {
    const one = str.match(ONE);
    if (one) return lookup(one[1], scope);
    return str.replace(/\{\{\s*([\w.$]+)\s*\}\}/g, (_, p) => { const v = lookup(p, scope); return v == null ? '' : String(v); });
  }

  // ---------- template -> virtual nodes ----------
  function build(nodes, scope, inSvg, out) {
    for (const n of nodes) {
      if (n.text !== undefined) { out.push({ text: n.text.includes('{{') ? bind(n.text, scope) : n.text }); continue; }
      if (n.tag === 'helmet') continue;
      if (n.tag === 'sc-if') {
        const a = n.attrs.find(([k]) => k === 'value');
        if (a && bind(a[1], scope)) build(n.kids, scope, inSvg, out);
        continue;
      }
      if (n.tag === 'sc-for') {
        const l = n.attrs.find(([k]) => k === 'list'), as = n.attrs.find(([k]) => k === 'as');
        const list = l ? bind(l[1], scope) : null;
        if (Array.isArray(list)) list.forEach((item, i) => build(n.kids, scope.concat([{ [as ? as[1] : 'item']: item, $index: i }]), inSvg, out));
        continue;
      }
      const svg = inSvg || n.tag === 'svg';
      const v = { tag: n.tag, svg, attrs: {}, on: {}, props: {}, kids: [] };
      for (const [k, raw] of n.attrs) {
        const val = raw.includes('{{') ? bind(raw, scope) : raw;
        if (/^on[A-Z]/.test(k)) { if (typeof val === 'function') v.on[k.slice(2).toLowerCase()] = val; continue; }
        if (k === 'defaultValue' || k === 'defaultvalue') { v.props.defaultValue = val == null ? '' : String(val); continue; }
        if (k === 'checked' || k === 'disabled' || k === 'autoFocus' || k === 'autofocus') { v.props[k.toLowerCase()] = val === '' ? true : !!val && val !== 'false'; continue; }
        if (k === 'value' && (n.tag === 'input' || n.tag === 'select' || n.tag === 'textarea')) { v.props.value = val == null ? '' : String(val); continue; }
        if (val === false || val == null) continue;
        v.attrs[k === 'className' ? 'class' : k] = val === true ? '' : String(val);
      }
      if (n.kids.length) build(n.kids, scope, svg && n.tag !== 'foreignobject', v.kids);
      out.push(v);
    }
    return out;
  }

  // ---------- virtual nodes -> DOM (patching in place, so typed text survives re-renders) ----------
  function create(v, rt) {
    if (v.text !== undefined) return document.createTextNode(v.text);
    const el = v.svg ? document.createElementNS(SVG_NS, v.tag) : document.createElement(v.tag);
    el.__h = {};
    el.__ev = new Set();
    if (v.props.defaultValue !== undefined) el.value = v.props.defaultValue;
    update(el, v, rt);
    for (const k of v.kids) el.appendChild(create(k, rt));
    if (v.props.autofocus) setTimeout(() => { try { el.focus(); } catch (e) {} }, 0);
    return el;
  }
  function update(el, v, rt) {
    const old = el.__attrs || {};
    for (const k in old) if (!(k in v.attrs)) el.removeAttribute(k);
    for (const k in v.attrs) if (old[k] !== v.attrs[k]) { try { el.setAttribute(k, v.attrs[k]); } catch (e) {} }
    el.__attrs = v.attrs;
    if ('checked' in v.props) el.checked = v.props.checked;
    if ('disabled' in v.props) el.disabled = v.props.disabled;
    if ('value' in v.props && el.value !== v.props.value && document.activeElement !== el) el.value = v.props.value;
    el.__h = v.on;
    for (const ev in v.on) if (!el.__ev.has(ev)) {
      el.__ev.add(ev);
      el.addEventListener(ev, (e) => { const h = el.__h[ev]; if (h) rt.fire(h, e, el, ev); });
    }
  }
  function same(node, v) {
    if (v.text !== undefined) return node.nodeType === 3;
    return node.nodeType === 1 && node.__h && node.localName === v.tag;
  }
  function patchKids(parent, vkids, rt) {
    const nodes = Array.from(parent.childNodes);
    vkids.forEach((v, i) => {
      const node = nodes[i];
      if (node && same(node, v)) {
        if (v.text !== undefined) { if (node.nodeValue !== v.text) node.nodeValue = v.text; }
        else { update(node, v, rt); patchKids(node, v.kids, rt); }
      } else if (node) parent.replaceChild(create(v, rt), node);
      else parent.appendChild(create(v, rt));
    });
    for (let i = nodes.length - 1; i >= vkids.length; i--) parent.removeChild(nodes[i]);
  }

  // ---------- loading a .dc.html file ----------
  function loadSource(src) {
    const tpl = src.split('<x-dc>')[1].split('</x-dc>')[0];
    const m = src.match(/<script type="text\/x-dc"[^>]*>([\s\S]*?)<\/script>/);
    const styles = (tpl.match(/<helmet>([\s\S]*?)<\/helmet>/) || [, ''])[1].match(/<style>([\s\S]*?)<\/style>/g) || [];
    return { tree: parse(tpl), script: m ? m[1] : '', css: styles.map((s) => s.replace(/<\/?style>/g, '')).join('\n') };
  }
  function makeClass(script) {
    class DCLogic {
      constructor(props) { this.props = props || {}; }
      setState(u) {
        const patch = typeof u === 'function' ? u(this.state) : u;
        this.state = Object.assign({}, this.state, patch);
        if (this.__rt) this.__rt.schedule();
      }
    }
    // eslint-disable-next-line no-new-func
    return new Function('DCLogic', script + '\nreturn Component;')(DCLogic);
  }

  // A running instance in a container. onAction(info) after every handler call.
  function mount(container, def, props, opts) {
    const o = opts || {};
    const Comp = def.Comp || (def.Comp = makeClass(def.script));
    const inst = new Comp(props || {});
    if (o.state) inst.state = Object.assign({}, inst.state, o.state);
    let queued = false;
    const rt = {
      inst,
      render() {
        let vals;
        try { vals = inst.renderVals(); } catch (e) { if (o.onError) o.onError(e); return; }
        const v = build(def.tree.kids, [vals], false, []);
        patchKids(container, v, rt);
        if (o.onRender) o.onRender(inst.state);
      },
      schedule() { if (queued) return; queued = true; Promise.resolve().then(() => { queued = false; rt.render(); }); },
      fire(h, e, el, ev) {
        if (o.readOnly) return;
        const before = inst.state;
        try { h(e); } catch (err) { if (o.onError) o.onError(err); }
        if (o.onAction) o.onAction({ ev, el, e, before, after: inst.state });
      },
      setState(s) { inst.state = Object.assign({}, inst.state, s); rt.render(); }
    };
    inst.__rt = rt;
    rt.render();
    return rt;
  }

  // Renders one state once, with no handlers (for replays and heatmaps).
  function snapshot(container, def, props, state) {
    return mount(container, def, props, { state, readOnly: true });
  }

  async function load(url) {
    const src = await (await fetch(url)).text();
    return loadSource(src);
  }

  window.DCRuntime = { load, loadSource, mount, snapshot, parse };
})();
