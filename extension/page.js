// Injected into page frames. Exposes window.__KE helpers (idempotent). Fill + locate logic.
(function () {
  if (window.__KE && window.__KE.v === 3) return;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const norm = (s) => String(s || '').toLowerCase().replace(/[\u064b-\u065f\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[^a-z0-9\u0600-\u06ff]+/g, ' ').trim();
  function deepAll(root, sel, out) {
    out = out || [];
    try { root.querySelectorAll(sel).forEach((e) => out.push(e)); } catch (e) { return out; }
    root.querySelectorAll('*').forEach((e) => { if (e.shadowRoot && e.id !== '__ke_panel') deepAll(e.shadowRoot, sel, out); });
    return out;
  }
  function labelOf(el) {
    let t = '';
    try {
      if (el.labels && el.labels.length) t = [...el.labels].map((l) => l.textContent).join(' ');
      if (!t && el.id) { const l = document.querySelector('label[for="' + CSS.escape(el.id) + '"]'); if (l) t = l.textContent; }
      if (!t) { const l = el.closest('label'); if (l) t = l.textContent; }
      if (!t) { const a = el.getAttribute('aria-labelledby'); if (a) t = a.split(/\s+/).map((i) => (document.getElementById(i) || {}).textContent || '').join(' '); }
      if (!t) { const p = el.previousElementSibling; if (p && /^(LABEL|SPAN|DIV|B|STRONG|P)$/.test(p.tagName) && !p.querySelector('input,select,textarea') && p.textContent.trim().length && p.textContent.length < 50) t = p.textContent; }
    } catch (e) {}
    return (t || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  function metaOf(el) {
    return { tag: el.tagName.toLowerCase(), type: (el.getAttribute('type') || '').toLowerCase(), name: el.getAttribute('name') || '', id: el.id || '', placeholder: el.getAttribute('placeholder') || '', aria: el.getAttribute('aria-label') || '', label: labelOf(el), ce: el.isContentEditable && el.tagName !== 'INPUT' && el.tagName !== 'TEXTAREA' };
  }
  const q = (root, sel) => { try { return deepAll(root, sel); } catch (e) { return []; } };
  const uniq = (sel) => { try { return document.querySelectorAll(sel).length === 1; } catch (e) { return false; } };
  const autoId = (id) => !id || /\d{4,}|^:r|^react|^ember|[0-9a-f]{8}-/.test(id);
  function cssPath(el) {
    const parts = [];
    while (el && el.nodeType === 1 && el !== document.documentElement) {
      let s = el.tagName.toLowerCase();
      if (el.id && !autoId(el.id) && uniq('#' + CSS.escape(el.id))) { parts.unshift('#' + CSS.escape(el.id)); break; }
      const p = el.parentElement;
      if (p) { const same = [...p.children].filter((c) => c.tagName === el.tagName); if (same.length > 1) s += ':nth-of-type(' + (same.indexOf(el) + 1) + ')'; }
      parts.unshift(s); el = p;
      if (el && el.getRootNode() !== document) break;
    }
    return parts.join(' > ');
  }
  function selectorsFor(el) {
    const c = [], tag = el.tagName.toLowerCase();
    const add = (s) => { if (s && !c.includes(s) && uniq(s)) c.push(s); };
    if (el.id && !autoId(el.id)) add('#' + CSS.escape(el.id));
    for (const a of ['name', 'data-testid', 'data-test', 'data-qa', 'data-cy', 'aria-label', 'placeholder', 'autocomplete', 'formcontrolname']) { const v = el.getAttribute(a); if (v) add(tag + '[' + a + '="' + v.replace(/"/g, '\\"') + '"]'); }
    const form = el.closest('form'); const nm = el.getAttribute('name');
    if (form && nm && form.id && !autoId(form.id)) add('#' + CSS.escape(form.id) + ' ' + tag + '[name="' + nm + '"]');
    add(cssPath(el));
    return c;
  }
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return (r.width > 0 || r.height > 0) && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  function score(meta, m) {
    let s = 0;
    if (m.id && meta.id === m.id) s += 5; if (m.name && meta.name === m.name) s += 5;
    if (m.placeholder && meta.placeholder === m.placeholder) s += 3; if (m.aria && meta.aria === m.aria) s += 3;
    if (m.label && norm(meta.label) === norm(m.label)) s += 4;
    if (meta.tag === m.tag) s += 1; if (meta.type === m.type) s += 1;
    return s;
  }
  function locate(field) {
    for (const s of field.selectors || []) { const l = q(document, s); if (l.length) { const v = l.filter(visible); const el = (v[0] || l[0]); if (el) return el; } }
    const m = field.meta; if (!m) return null;
    let best = null, bs = 0;
    for (const el of deepAll(document, m.ce ? '[contenteditable]' : m.tag || 'input')) {
      const sc = score(metaOf(el), m); if (sc > bs) { bs = sc; best = el; }
    }
    return bs >= 5 ? best : null;
  }
  async function waitFor(fn, timeout) {
    const t0 = Date.now(); let r = fn(); if (r) return r;
    return new Promise((resolve) => {
      let done = false; const fin = (v) => { if (done) return; done = true; mo.disconnect(); clearInterval(iv); resolve(v); };
      const chk = () => { const v = fn(); if (v) fin(v); else if (Date.now() - t0 > timeout) fin(null); };
      const mo = new MutationObserver(chk); mo.observe(document.documentElement, { childList: true, subtree: true, attributes: true });
      const iv = setInterval(chk, 250);
    });
  }
  const TRUE = new Set(['1', 'true', 'yes', 'y', 'x', 'on', 'نعم', 'ايوه', 'ايوا', 'صح', '✓', '✔', 'مفعل']);
  function nativeSet(el, v) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const d = Object.getOwnPropertyDescriptor(proto, 'value'); if (d && d.set) d.set.call(el, v); else el.value = v;
  }
  const fire = (el, t) => el.dispatchEvent(new Event(t, { bubbles: true, cancelable: true }));
  function normDate(v, type) {
    let m = String(v).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) { const d = String(v).match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})/); if (d) m = [0, d[3], d[2], d[1]]; }
    if (!m) return v; const y = m[1], mo = m[2].padStart(2, '0'), da = m[3].padStart(2, '0');
    if (type === 'date') return y + '-' + mo + '-' + da;
    if (type === 'datetime-local') { const t = String(v).match(/(\d{1,2}):(\d{2})/); return y + '-' + mo + '-' + da + 'T' + (t ? t[1].padStart(2, '0') + ':' + t[2] : '00:00'); }
    return v;
  }
  async function setValue(el, raw) {
    const v = String(raw); const tag = el.tagName.toLowerCase(); const type = (el.getAttribute('type') || '').toLowerCase();
    el.scrollIntoView && el.scrollIntoView({ block: 'center' });
    if (tag === 'select') {
      const opts = [...el.options]; const nv = norm(v);
      let o = opts.find((x) => x.value === v) || opts.find((x) => x.text.trim() === v.trim()) || opts.find((x) => norm(x.text) === nv || norm(x.value) === nv) || opts.find((x) => nv && (norm(x.text).includes(nv) || (norm(x.text) && nv.includes(norm(x.text)))));
      if (!o) return { ok: false, err: 'القيمة "' + v.slice(0, 30) + '" مش موجودة في القائمة' };
      el.focus(); nativeSet(el, o.value); o.selected = true; fire(el, 'input'); fire(el, 'change'); return { ok: true };
    }
    if (type === 'checkbox') { const want = TRUE.has(v.trim().toLowerCase()); if (el.checked !== want) el.click(); return { ok: el.checked === want, err: 'checkbox' }; }
    if (type === 'radio') {
      const grp = el.name ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')] : [el];
      const nv = norm(v); const r = grp.find((x) => norm(x.value) === nv || norm(labelOf(x)) === nv) || grp.find((x) => nv && norm(labelOf(x)).includes(nv));
      if (!r) return { ok: false, err: 'اختيار الراديو "' + v.slice(0, 30) + '" مش موجود' }; r.click(); return { ok: r.checked };
    }
    if (type === 'file') return { ok: false, err: 'رفع ملفات مش مدعوم' };
    if (el.isContentEditable && tag !== 'input' && tag !== 'textarea') {
      el.focus(); document.execCommand('selectAll', false); if (!document.execCommand('insertText', false, v)) { el.textContent = v; } fire(el, 'input'); fire(el, 'change');
      return { ok: (el.textContent || '').trim() === v.trim() || true };
    }
    el.focus(); fire(el, 'focus');
    const val = type === 'date' || type === 'datetime-local' ? normDate(v, type) : v;
    nativeSet(el, val);
    try { el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: val })); } catch (e) { fire(el, 'input'); }
    fire(el, 'change'); fire(el, 'blur');
    const rb = el.value; const same = rb === val || norm(rb) === norm(val) || String(rb).replace(/\D/g, '') === String(val).replace(/\D/g, '') && /\d/.test(val);
    return same ? { ok: true } : { ok: true, warn: 'القيمة اتعدلت بواسطة الموقع' };
  }
  async function fill(payload) {
    const { fields, waitTimeout } = payload; const res = {};
    let idx = 0;
    for (const f of fields) {
      const wt = idx === 0 || payload.quick ? waitTimeout : Math.min(waitTimeout, 6000);
      if (f.value === '' || f.value == null) { res[f.id] = { ok: true, skipped: true }; continue; }
      const el = await waitFor(() => { const e = locate(f); return e && !e.disabled ? e : null; }, wt);
      idx++;
      if (!el) { res[f.id] = { ok: false, missing: true, err: 'الخانة "' + (f.label || f.id) + '" مش موجودة في الصفحة' }; continue; }
      try { res[f.id] = await setValue(el, f.value); } catch (e) { res[f.id] = { ok: false, err: String(e && e.message || e) }; }
      await sleep(40);
    }
    return { url: location.href, res };
  }
  async function click(payload) {
    const el = await waitFor(() => { for (const s of payload.selectors || []) { const l = q(document, s).filter(visible); if (l.length) return l[0]; } return payload.text ? findByText(payload.text) : null; }, payload.waitTimeout);
    if (!el) return { ok: false, err: 'الزر مش موجود' };
    el.scrollIntoView({ block: 'center' }); await waitFor(() => !el.disabled && el.getAttribute('aria-disabled') !== 'true', 4000);
    el.click(); return { ok: true };
  }
  function findByText(t) { const n = norm(t); return [...document.querySelectorAll('button,[role=button],input[type=submit],a')].find((e) => norm(e.textContent || e.value) === n); }
  async function check(payload) {
    const { successText, successSelector, errorText, timeout } = payload;
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) {
      const body = (document.body && document.body.innerText) || '';
      if (successText && body.includes(successText)) return { ok: true };
      if (successSelector && document.querySelector(successSelector)) return { ok: true };
      if (errorText && body.includes(errorText)) return { ok: false, err: 'الموقع رجّع رسالة خطأ: ' + errorText };
      await sleep(300);
    }
    return { ok: false, err: 'علامة النجاح ما ظهرتش' };
  }
  function optionsOf(el) {
    const clean = (a) => [...new Set(a.map((x) => String(x || '').replace(/\s+/g, ' ').trim()).filter(Boolean))].slice(0, 2000);
    const tag = el.tagName.toLowerCase(), type = (el.getAttribute('type') || '').toLowerCase();
    if (tag === 'select') return clean([...el.options].filter((o) => o.value !== '' && !o.disabled).map((o) => o.text));
    if (type === 'radio') { const grp = el.name ? [...document.querySelectorAll('input[type=radio][name="' + CSS.escape(el.name) + '"]')] : [el]; return clean(grp.map((x) => labelOf(x) || x.value)); }
    return [];
  }
  function scan() {
    const out = []; const seenR = new Set();
    for (const el of deepAll(document, 'input,select,textarea,[contenteditable=""],[contenteditable="true"]')) {
      const t = (el.getAttribute('type') || '').toLowerCase();
      if (['hidden', 'submit', 'button', 'image', 'reset', 'file', 'password'].includes(t)) continue;
      if (!visible(el) || el.disabled || el.readOnly) continue;
      if (t === 'radio' && el.name) { if (seenR.has(el.name)) continue; seenR.add(el.name); }
      const m = metaOf(el); if (t === 'radio' && el.name) m.label = el.name; out.push({ selectors: selectorsFor(el), meta: m, opts: optionsOf(el), label: m.label || m.placeholder || m.aria || m.name || m.id || m.tag });
    }
    return out;
  }
  window.__KE = { v: 3, locate, fill, click, check, scan, selectorsFor, metaOf, optionsOf, visible, norm, labelOf, cssPath, deepAll };
})();
