// Click-to-map picker. Needs window.__KE (page.js) and window.__KE_PICK = {profileId, columns, fields, submit, successText, name}
(function () {
  if (window.__KE_PICKER_ON) return; window.__KE_PICKER_ON = true;
  const K = window.__KE, CFG = window.__KE_PICK || {};
  const isTop = window.top === window;
  let mode = 'field'; // 'field' | 'submit' | 'pre' | 'off'
  const hl = document.createElement('div');
  hl.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;border:2px solid #ff6a00;background:rgba(255,106,0,.12);border-radius:4px;display:none;transition:all .05s';
  document.documentElement.appendChild(hl);
  const inPanel = (e) => e.composedPath && e.composedPath().some((n) => n.id === '__ke_panel');
  function target(e) {
    const el = e.target; if (!el || !el.closest) return null;
    if (mode === 'submit') return el.closest('button,[role=button],input[type=submit],input[type=button],a') || el;
    if (mode === 'pre' || mode === 'post') return el.closest('button,[role=button],[role=tab],[role=menuitem],[role=option],summary,input[type=button],input[type=submit],a,label,li') || el;
    const c = el.closest('input,select,textarea,[contenteditable=""],[contenteditable="true"],label');
    if (!c) return null;
    if (c.tagName === 'LABEL') { return c.control || c.querySelector('input,select,textarea'); }
    const t = (c.getAttribute('type') || '').toLowerCase();
    if (['hidden', 'submit', 'button', 'image', 'reset'].includes(t)) return null;
    return c;
  }
  document.addEventListener('mousemove', (e) => {
    if (mode === 'off' || inPanel(e)) { hl.style.display = 'none'; return; }
    const t = target(e); if (!t) { hl.style.display = 'none'; return; }
    const r = t.getBoundingClientRect(); hl.style.display = 'block';
    hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px'; hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px';
  }, true);
  function swallow(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }
  ['mousedown', 'mouseup', 'pointerdown', 'pointerup'].forEach((n) => document.addEventListener(n, (e) => { if (mode === 'off' || inPanel(e)) return; if (target(e)) swallow(e); }, true));
  document.addEventListener('click', (e) => {
    if (mode === 'off' || inPanel(e)) return;
    const t = target(e); if (!t) return;
    swallow(e);
    const data = { kind: mode, selectors: K.selectorsFor(t), meta: K.metaOf(t), opts: (mode === 'field' && K.optionsOf) ? K.optionsOf(t) : [], label: K.metaOf(t).label || t.getAttribute('placeholder') || t.getAttribute('aria-label') || t.getAttribute('name') || t.id || t.tagName.toLowerCase(), text: (t.textContent || t.value || '').trim().slice(0, 40) };
    if (mode === 'pre' || mode === 'post') { const real = t; data.pre = true; data.kind = mode; if (isTop) { onPicked(data); setTimeout(() => { try { real.click(); } catch (x) {} }, 60); } else window.top.postMessage({ __ke: 1, type: 'picked', data }, '*'); return; }
    if (isTop) onPicked(data); else window.top.postMessage({ __ke: 1, type: 'picked', data }, '*');
  }, true);
  if (!isTop) return;
  window.addEventListener('message', (e) => { if (e.data && e.data.__ke === 1 && e.data.type === 'picked') onPicked(e.data.data); });

  const fields = JSON.parse(JSON.stringify(CFG.fields || []));
  const pre = JSON.parse(JSON.stringify(CFG.pre || [])); const post = JSON.parse(JSON.stringify(CFG.post || []));
  let submit = CFG.submit || null; let successText = CFG.successText || '';
  const cols = CFG.columns || [];
  const host = document.createElement('div'); host.id = '__ke_panel';
  host.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;';
  const sh = host.attachShadow({ mode: 'open' });
  sh.innerHTML = `<style>
  :host{all:initial} *{box-sizing:border-box;font-family:system-ui,'Segoe UI',Tahoma,sans-serif}
  .p{width:360px;max-height:86vh;overflow:auto;background:#10151f;color:#e8ecf4;border:1px solid #2a3350;border-radius:14px;box-shadow:0 12px 40px rgba(0,0,0,.5);direction:rtl;font-size:13px}
  .h{padding:10px 14px;background:linear-gradient(90deg,#ff6a00,#ff3d77);color:#fff;font-weight:700;cursor:move;border-radius:14px 14px 0 0}
  .b{padding:12px 14px}.hint{color:#9fb0d0;margin-bottom:8px;line-height:1.5}
  .row{display:flex;gap:6px;align-items:center;padding:6px;border:1px solid #232c45;border-radius:8px;margin-bottom:6px;background:#161c2b}
  .row .lb{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
  select,input[type=text]{background:#0c111b;color:#e8ecf4;border:1px solid #2c3757;border-radius:6px;padding:5px;max-width:150px}
  button{cursor:pointer;border:0;border-radius:8px;padding:7px 10px;font-weight:700;color:#fff;background:#2f5597}
  button.g{background:#1f9d55}button.r{background:#c0392b}button.o{background:#ff6a00}button.s{background:#2a3350}
  .x{background:transparent;color:#ff7b7b;padding:2px 6px}.btns{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .tag{font-size:11px;padding:2px 6px;border-radius:99px;background:#2a3350;color:#9fb0d0}
  </style><div class="p"><div class="h" id="hd">✨ تعليم الخانات: ${esc(CFG.name || '')} <span id="mn" style="float:left;cursor:pointer;padding:0 6px">—</span></div><div class="b" id="bd">
  <div class="hint" id="hint"></div><div id="list"></div>
  <div id="preBox"></div><div id="postBox"></div><div id="sub"></div>
  <div style="margin-top:8px">نص يدل على نجاح الإرسال (اختياري): <input type="text" id="succ" style="width:100%;max-width:none;margin-top:4px" placeholder="مثلاً: تم الحفظ بنجاح"></div>
  <div class="btns"><button class="s" id="auto">اكتشاف تلقائي</button><button class="s" id="pickPre">خطوة نقر قبل التعبئة</button><button class="s" id="pickPost">خطوة تأكيد بعد الإرسال</button><button class="s" id="pickSub">اختيار زر الإرسال</button><button class="s" id="pickF">اختيار خانة</button></div>
  <div class="btns"><button class="g" id="save">💾 حفظ</button><button class="r" id="cancel">إلغاء</button></div></div></div>`;
  document.documentElement.appendChild(host);
  function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
  const $ = (id) => sh.getElementById(id);
  $('succ').value = successText; $('succ').oninput = () => { successText = $('succ').value; };
  function guess(label) {
    const n = K.norm(label); if (!n) return '';
    let best = ''; for (const c of cols) { const cn = K.norm(c); if (!cn) continue; if (cn === n) return c; if (n.includes(cn) || cn.includes(n)) best = best || c; } return best;
  }
  function addField(d, quiet) {
    if (fields.some((f) => f.selectors[0] === d.selectors[0] && d.selectors[0])) return;
    if (d.meta && d.meta.type === 'radio' && d.meta.name && fields.some((f) => f.meta && f.meta.type === 'radio' && f.meta.name === d.meta.name)) return;
    if (d.meta && d.meta.type === 'radio' && d.meta.name) d = { ...d, label: d.meta.name };
    let g = guess(d.label); if (!g && d.meta) for (const c of [d.meta.placeholder, d.meta.aria, d.meta.name, d.meta.id]) { g = guess(c); if (g) break; }
    fields.push({ id: 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), label: d.label, template: g ? '{{' + g + '}}' : '', selectors: d.selectors, meta: d.meta, opts: d.opts || [] });
    render();
  }
  function onPicked(d) {
    if (d.kind === 'pre') { pre.push({ id: 'p' + Date.now().toString(36), selectors: d.selectors, text: d.text, label: d.label, wait: 1, optional: false }); mode = 'field'; render(); return; }
    if (d.kind === 'post') { post.push({ id: 'q' + Date.now().toString(36), selectors: d.selectors, text: d.text, label: d.label, wait: 1, optional: false }); mode = 'field'; render(); return; }
    if (d.kind === 'submit') { submit = { selectors: d.selectors, text: d.text }; mode = 'field'; render(); return; }
    addField(d);
  }
  function colOf(t) { const m = /^\{\{(.+)\}\}$/.exec(t || ''); return m ? m[1] : null; }
  function render() {
    $('hint').textContent = mode === 'submit' ? 'دوس على زر الإرسال في الصفحة.' : mode === 'post' ? 'دوس على زر التأكيد في النافذة الثانية. (لو النافذة مش ظاهرة: اضغط حفظ بنفسك الأول بره التعليم، وبعدين اختار الزر.) هيتدوس فعلاً.' : mode === 'pre' ? 'دوس على الزر/التاب اللي لازم يتدوس الأول (زي "عرض وتعديل"). هيتدوس فعلاً عشان تكمل تعليم الخانات اللي بتظهر بعده. مش هيتحفظ كزر إرسال.' : 'دوس على أي خانة في الصفحة واربطها بعمود الإكسيل. تقدر تكتب وتتنقل عادي بره الخانات.';
    const list = $('list'); list.innerHTML = '';
    fields.forEach((f, i) => {
      const row = document.createElement('div'); row.className = 'row';
      const c = colOf(f.template);
      const opts = ['<option value="">— مش مربوطة —</option>'].concat(cols.map((x) => `<option value="${esc(x)}"${x === c ? ' selected' : ''}>${esc(x)}</option>`), ['<option value="__t"' + (f.template && c === null ? ' selected' : '') + '>قالب / قيمة ثابتة…</option>']).join('');
      row.innerHTML = `<span class="lb" title="${esc(f.label)}">${esc(f.label)}</span><select>${opts}</select>` + (f.template && c === null ? `<input type="text" value="${esc(f.template)}" placeholder="مثال: {{الاسم}} {{اللقب}}">` : '') + '<button class="x">✕</button>';
      row.querySelector('select').onchange = (e) => { const v = e.target.value; f.template = v === '__t' ? (f.template && c === null ? f.template : ' ') : v ? '{{' + v + '}}' : ''; render(); };
      const ti = row.querySelector('input'); if (ti) ti.oninput = () => { f.template = ti.value; };
      row.querySelector('.x').onclick = () => { fields.splice(i, 1); render(); };
      row.onmouseenter = () => { const el = K.locate(f); if (el) { const r = el.getBoundingClientRect(); hl.style.display = 'block'; hl.style.left = r.left + 'px'; hl.style.top = r.top + 'px'; hl.style.width = r.width + 'px'; hl.style.height = r.height + 'px'; el.scrollIntoView({ block: 'center' }); } };
      list.appendChild(row);
    });
    for (const [arr, boxId, title] of [[pre, 'preBox', 'نقر أول'], [post, 'postBox', 'تأكيد بعد الإرسال']]) {
      const pb = $(boxId); pb.innerHTML = '';
      arr.forEach((s, i) => { const r = document.createElement('div'); r.className = 'row'; r.innerHTML = `<span class="lb">${i + 1}. ${title}: ${esc(s.text || s.label || s.selectors[0] || '')}</span><span style="font-size:11px">انتظر</span><input type="text" style="width:44px" value="${s.wait}"><label style="font-size:11px"><input type="checkbox"${s.optional ? ' checked' : ''}> لو موجود</label><button class="x">✕</button>`;
        const ins = r.querySelectorAll('input'); ins[0].oninput = () => { s.wait = Math.max(0, Math.min(60, +ins[0].value || 0)); }; ins[1].onchange = () => { s.optional = ins[1].checked; };
        r.querySelector('.x').onclick = () => { arr.splice(i, 1); render(); }; pb.appendChild(r); });
    }
    $('sub').innerHTML = submit ? `<div class="row"><span class="lb">زر الإرسال: ${esc(submit.text || submit.selectors[0] || '')}</span><button class="x" id="rmSub">✕</button></div>` : '<div class="tag">من غير زر إرسال: هيتعبّي بس ومش هيتبعت</div>';
    const rm = $('rmSub'); if (rm) rm.onclick = () => { submit = null; render(); };
  }
  $('pickPost').onclick = () => { mode = 'post'; render(); };
  $('pickPre').onclick = () => { mode = 'pre'; render(); };
  $('pickSub').onclick = () => { mode = 'submit'; render(); };
  $('pickF').onclick = () => { mode = 'field'; render(); };
  $('auto').onclick = () => {
    let n = 0; const found = K.scan();
    for (const d of found) { const before = fields.length; addField({ selectors: d.selectors, meta: d.meta, label: d.label, opts: d.opts }); if (fields.length > before) n++; }
    $('hint').textContent = 'اتضافت ' + n + ' خانة. اربط الباقي بعمود أو امسح اللي مش عايزه.';
  };
  $('cancel').onclick = () => { mode = 'off'; hl.remove(); host.remove(); window.__KE_PICKER_ON = false; };
  $('save').onclick = async () => {
    for (const f of fields) { try { const el = K.locate(f); if (el) { const o = K.optionsOf(el); if (o.length) f.opts = o; } } catch (e) {} }
    const clean = fields.filter((f) => f.selectors.length || f.meta).map((f) => ({ ...f, template: (f.template || '').trim() === '' ? '' : f.template }));
    const st = await chrome.storage.local.get('profiles'); const profiles = st.profiles || {};
    const p = profiles[CFG.profileId]; if (!p) { $('hint').textContent = 'البروفايل مش موجود'; return; }
    p.fields = clean; p.pre = pre; p.post = post; p.submit = submit; p.successText = successText; p.updated = Date.now();
    await chrome.storage.local.set({ profiles });
    try { chrome.runtime.sendMessage({ type: 'ke-profile-saved', profileId: CFG.profileId }); } catch (e) {}
    $('hint').textContent = '✅ اتحفظ (' + clean.filter((f) => f.template).length + ' خانة مربوطة). تقدر تقفل التاب.';
  };
  $('mn').onclick = () => { const b = $('bd'); b.style.display = b.style.display === 'none' ? '' : 'none'; };
  // draggable
  let dx = 0, dy = 0, dr = false; $('hd').onmousedown = (e) => { dr = true; host.style.right = 'auto'; host.style.left = host.getBoundingClientRect().left + 'px'; dx = e.clientX - host.offsetLeft; dy = e.clientY - host.offsetTop; e.preventDefault(); };
  document.addEventListener('mousemove', (e) => { if (dr) { host.style.left = e.clientX - dx + 'px'; host.style.top = e.clientY - dy + 'px'; } }, true);
  document.addEventListener('mouseup', () => { dr = false; }, true);
  render();
})();
