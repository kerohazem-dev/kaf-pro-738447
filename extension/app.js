'use strict';
const E = KEngine;
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const DEF = { concurrency: 3, retries: 2, waitTimeout: 15, loadTimeout: 40, hostLimit: 3, submit: true, delayMs: 400, successTimeout: 8 };
let S = { files: {}, tset: {}, profiles: {}, settings: { ...DEF }, job: null };
let running = null; // runtime of current run

async function load() {
  const st = await chrome.storage.local.get(['files', 'tset', 'profiles', 'settings', 'job']);
  S.files = st.files || {}; S.tset = st.tset || {}; S.profiles = st.profiles || {}; S.settings = { ...DEF, ...(st.settings || {}) }; S.job = st.job || null;
}
const save = (k) => chrome.storage.local.set({ [k]: S[k] });
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.profiles) { S.profiles = ch.profiles.newValue || {}; renderSites(); renderPlan(); } });

// ---------- license ----------
let LIC = { ok: false };
async function refreshLic(showLock) {
  LIC = await KLicense.status(); const b = $('#licBadge');
  b.textContent = LIC.ok ? 'متفعّل: ' + LIC.label : 'مقفول'; b.className = 'tag ' + (LIC.ok ? 't-done' : 't-failed');
  if (!LIC.ok || showLock) { $('#lockMsg').textContent = LIC.ok ? 'ادخل كود جديد لتمديد المدة (بيتضاف على المدة الباقية).' : LIC.msg; $('#codeX').hidden = !LIC.ok; $('#lock').hidden = false; } else $('#lock').hidden = true;
  return LIC.ok;
}
$('#licBadge').onclick = () => refreshLic(true);
$('#codeX').onclick = () => { $('#lock').hidden = true; };
$('#codeGo').onclick = async () => { const r = await KLicense.activate($('#codeIn').value); $('#codeErr').textContent = r.ok ? '' : r.err; if (r.ok) { $('#codeIn').value = ''; await refreshLic(false); renderPlan(); } };
async function needLic() { if (await refreshLic(false)) return true; return false; }
KLicense.sync(false).then(() => refreshLic(false));
setInterval(async () => { await KLicense.sync(false); if (!running) refreshLic(false); }, 600000);
// ---------- tabs ----------
document.querySelectorAll('nav button').forEach((b) => b.onclick = () => {
  document.querySelectorAll('nav button').forEach((x) => x.classList.toggle('on', x === b));
  for (const t of ['data', 'sites', 'run']) $('#tab-' + t).hidden = t !== b.dataset.tab;
  if (b.dataset.tab === 'run') renderPlan();
});
const goTab = (t) => $('nav button[data-tab=' + t + ']').click();
function modal(txt) { $('#mtxt').textContent = txt; $('#modal').hidden = false; }
$('#mx').onclick = () => { $('#modal').hidden = true; };

// ---------- tables ----------
function allTables() {
  const out = [];
  for (const f of Object.values(S.files)) f.sheets.forEach((sh, i) => {
    const key = f.id + '#' + i; const ts = S.tset[key] || (S.tset[key] = { include: true, urlCol: E.detectUrlCol(sh.rows), profileId: 'auto' });
    out.push({ key, fileId: f.id, name: f.name + (f.sheets.length > 1 ? ' / ' + sh.name : ''), rows: sh.rows, ...ts });
  });
  return out;
}
async function addFiles(list) {
  const msgs = [];
  for (const file of list) {
    try { const r = await KTables.parseFile(file); const id = uid(); S.files[id] = { id, name: r.name, sheets: r.sheets, added: Date.now() };
      msgs.push('<div class="ok">✔ ' + esc(r.name) + ': ' + r.sheets.map((s) => esc(s.name) + ' (' + Math.max(0, s.rows.length - 1) + ' صف)').join('، ') + '</div>');
    } catch (e) { msgs.push('<div class="bad">✘ ' + esc(file.name) + ': ' + esc(e.message || e) + '</div>'); }
  }
  await save('files'); allTables(); await save('tset'); $('#dataMsg').innerHTML = msgs.join(''); renderFiles(); renderPlan();
}
$('#fileIn').onchange = (e) => { addFiles([...e.target.files]); e.target.value = ''; };
const drop = $('#drop');
['dragover', 'dragenter'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((n) => drop.addEventListener(n, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => addFiles([...e.dataTransfer.files]));
function renderFiles() {
  const box = $('#files'); box.innerHTML = '';
  const tabs = allTables();
  for (const f of Object.values(S.files)) {
    const c = document.createElement('div'); c.className = 'card fcard';
    c.innerHTML = '<h3>📄 ' + esc(f.name) + ' <button class="btn r" style="margin-inline-start:auto">حذف الملف</button></h3>';
    c.querySelector('button').onclick = async () => { if (!confirm('حذف الملف ' + f.name + '؟')) return; delete S.files[f.id]; Object.keys(S.tset).forEach((k) => k.startsWith(f.id + '#') && delete S.tset[k]); await save('files'); await save('tset'); renderFiles(); renderPlan(); };
    f.sheets.forEach((sh, i) => {
      const key = f.id + '#' + i, ts = S.tset[key]; const d = document.createElement('div'); d.className = 'sheetrow';
      const hdr = sh.rows[0] || [];
      d.innerHTML = '<div class="row2"><label><input type="checkbox" ' + (ts.include ? 'checked' : '') + '> <b>' + esc(sh.name) + '</b> (' + Math.max(0, sh.rows.length - 1) + ' صف)</label>' +
        '<label>عمود الروابط: <select class="uc"><option value="-1">— مفيش (يستخدم رابط البروفايل) —</option>' + hdr.map((h, j) => '<option value="' + j + '"' + (j === ts.urlCol ? ' selected' : '') + '>' + esc(h || 'عمود ' + (j + 1)) + '</option>').join('') + '</select></label>' +
        '<label>البروفايل: <select class="pp"><option value="auto">تلقائي حسب الموقع</option>' + Object.values(S.profiles).map((p) => '<option value="' + p.id + '"' + (p.id === ts.profileId ? ' selected' : '') + '>' + esc(p.name) + '</option>').join('') + '</select></label><button class="btn s pv">معاينة</button></div><div class="tw pvbox" hidden></div>';
      d.querySelector('input').onchange = async (e) => { ts.include = e.target.checked; await save('tset'); renderPlan(); };
      d.querySelector('.uc').onchange = async (e) => { ts.urlCol = +e.target.value; await save('tset'); renderPlan(); };
      d.querySelector('.pp').onchange = async (e) => { ts.profileId = e.target.value; await save('tset'); renderPlan(); };
      d.querySelector('.pv').onclick = () => { const b = d.querySelector('.pvbox'); b.hidden = !b.hidden; if (!b.hidden) b.innerHTML = '<table><tr>' + hdr.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr>' + sh.rows.slice(1, 9).map((r) => '<tr>' + r.map((x) => '<td>' + esc(x) + '</td>').join('') + '</tr>').join('') + '</table>'; };
      c.appendChild(d);
    });
    box.appendChild(c);
  }
}

// ---------- profiles / sites ----------
function renderSites() {
  const box = $('#profiles'); box.innerHTML = ''; const ps = Object.values(S.profiles);
  if (!ps.length) box.innerHTML = '<div class="card hint">لسه مفيش مواقع. دوس "موقع / صفحة جديدة" وبعدها علّم الخانات بنقرة.</div>';
  const tabs = allTables();
  for (const p of ps) {
    const c = document.createElement('div'); c.className = 'card';
    const mapped = (p.fields || []).filter((f) => f.template);
    c.innerHTML = '<h3>🌐 ' + esc(p.name) + ' <small>' + esc(p.host) + (p.pathPrefix ? esc(p.pathPrefix) : '') + '</small></h3>' +
      '<div class="row2"><span class="tag t-pending">' + (p.fields || []).length + ' خانة (' + mapped.length + ' مربوطة)</span><span class="tag ' + (p.submit ? 't-done' : 't-pending') + '">' + (p.submit ? 'فيه زر إرسال' : 'بدون إرسال') + '</span></div>' +
      '<div class="flds"></div>' +
      '<div class="grid" style="margin-top:8px"><label>الاسم<input type="text" data-k="name" value="' + esc(p.name) + '"></label><label>الدومين (host)<input type="text" data-k="host" value="' + esc(p.host) + '"></label><label>مسار يبدأ بـ (اختياري)<input type="text" data-k="pathPrefix" value="' + esc(p.pathPrefix || '') + '"></label><label>رابط البداية (لو الصف من غير رابط)<input type="text" data-k="startUrl" value="' + esc(p.startUrl || '') + '"></label><label>نص نجاح الإرسال<input type="text" data-k="successText" value="' + esc(p.successText || '') + '"></label><label>نص خطأ من الموقع (اختياري)<input type="text" data-k="errorText" value="' + esc(p.errorText || '') + '"></label><label>انتظار بعد الإرسال (ثانية) لو مفيش نص نجاح<input type="number" min="0" max="60" data-k="waitAfter" value="' + (p.waitAfter == null ? 2 : p.waitAfter) + '"></label></div>' +
      '<div class="bar"><button class="btn o learn">🎯 تعليم / تعديل الخانات</button><button class="btn s test">🧪 تجربة على أول صف</button><button class="btn g tpl">📄 قالب إكسيل من الربط</button><button class="btn s exp">تصدير</button><button class="btn r del">حذف</button></div>';
    const fl = c.querySelector('.flds');
    (p.fields || []).forEach((f) => {
      const cols = (tabs[0] && tabs[0].rows[0]) || []; const allCols = [...new Set(tabs.flatMap((t) => t.rows[0] || []))];
      const m = /^\{\{(.+)\}\}$/.exec(f.template || ''); const row = document.createElement('div'); row.className = 'pf';
      row.innerHTML = '<span class="l" title="' + esc(f.selectors && f.selectors[0]) + '">' + esc(f.label) + '</span><select>' + '<option value="">— مش مربوطة —</option>' + allCols.map((x) => '<option value="' + esc(x) + '"' + (m && m[1] === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + (m && !allCols.includes(m[1]) ? '<option selected value="' + esc(m[1]) + '">' + esc(m[1]) + ' (غير موجود)</option>' : '') + '<option value="__t"' + (f.template && !m ? ' selected' : '') + '>قالب / ثابت…</option></select>' + (f.template && !m ? '<input type="text" value="' + esc(f.template) + '">' : '');
      row.querySelector('select').onchange = async (e) => { const v = e.target.value; f.template = v === '__t' ? ' ' : v ? '{{' + v + '}}' : ''; await save('profiles'); renderSites(); };
      const ti = row.querySelector('input'); if (ti) ti.onchange = async () => { f.template = ti.value; await save('profiles'); };
      fl.appendChild(row);
    });
    c.querySelectorAll('input[data-k]').forEach((i) => i.onchange = async () => { const k = i.dataset.k; if (k === 'waitAfter') p.waitAfter = +i.value; else p[k] = i.value.trim(); if (k === 'host') p.host = E.hostOf('https://' + p.host.replace(/^https?:\/\//, '')) || p.host; await save('profiles'); renderPlan(); });
    c.querySelector('.learn').onclick = () => startLearn(p.id);
    c.querySelector('.tpl').onclick = async () => {
      const used = new Set(); let added = 0;
      for (const f of (p.fields || [])) { if ((f.template || '').trim() === '' && (f.label || '').trim()) { let n = String(f.label).trim().replace(/[{}]/g, ''), k = n, i = 2; while ([...(p.fields || [])].some((x) => x !== f && (x.template || '') === '{{' + k + '}}')) k = n + ' ' + i++; f.template = '{{' + k + '}}'; added++; } }
      const cols = []; for (const f of (p.fields || [])) { const re = /\{\{([^}]+)\}\}/g; let m; while ((m = re.exec(f.template || ''))) { const n = m[1].trim(); if (!used.has(n)) { used.add(n); cols.push(n); } } }
      if (!cols.length) { alert('مفيش خانات مربوطة. اعمل تعليم الأول.'); return; }
      if (added) { await save('profiles'); renderSites(); }
      let lk = 'Link'; while (used.has(lk)) lk += '_'; const hdr = [lk, ...cols];
      const row = [p.startUrl || ('https://' + p.host + (p.pathPrefix || '')), ...cols.map(() => '')];
      const vals = []; cols.forEach((n, i) => { const f = (p.fields || []).find((x) => (x.template || '').trim() === '{{' + n + '}}' && x.opts && x.opts.length); if (f) vals.push({ col: i + 1, list: f.opts }); });
      download(KXlsxWrite.build([{ validations: vals, name: (p.name || 'قالب').slice(0, 28).replace(/[\\/?*\[\]:]/g, ' '), rows: [hdr, row], widths: [40, ...cols.map(() => 22)] }]), 'template-' + p.host + '.xlsx');
    };
    c.querySelector('.test').onclick = () => testProfile(p.id);
    c.querySelector('.exp').onclick = () => download(new Blob([JSON.stringify([p], null, 1)], { type: 'application/json' }), 'profile-' + p.host + '.json');
    c.querySelector('.del').onclick = async () => { if (!confirm('حذف بروفايل ' + p.name + '؟')) return; delete S.profiles[p.id]; await save('profiles'); renderSites(); renderPlan(); };
    box.appendChild(c);
  }
}
$('#expProf').onclick = () => download(new Blob([JSON.stringify(Object.values(S.profiles), null, 1)], { type: 'application/json' }), 'kero-autofill-profiles.json');
$('#impProf').onchange = async (e) => { try { const arr = JSON.parse(await e.target.files[0].text()); let n = 0; for (const p of arr) { if (!p.host || !Array.isArray(p.fields)) continue; p.id = uid(); S.profiles[p.id] = p; n++; } await save('profiles'); renderSites(); alert('اتستورد ' + n + ' بروفايل'); } catch (er) { alert('ملف غير صالح'); } e.target.value = ''; };
$('#newSite').onclick = () => {
  const f = $('#newForm'); f.hidden = false; const tabs = allTables();
  const firstUrl = (() => { for (const t of tabs) if (t.urlCol >= 0 && t.rows[1]) { const u = E.normUrl(t.rows[1][t.urlCol]); if (u) return u; } return ''; })();
  f.innerHTML = '<h3>موقع / صفحة جديدة</h3><div class="grid"><label>اسم (مثلاً: فورم الطلبات)<input type="text" id="nsName"></label><label>رابط صفحة للتعليم عليها<input type="text" id="nsUrl" value="' + esc(firstUrl) + '" placeholder="https://..."></label></div><p class="hint">هتتفتح الصفحة في نافذة جديدة وتلاقي لوحة تعليم. سجّل دخولك الأول لو لازم.</p><div class="bar"><button class="btn g" id="nsGo">فتح والبدء</button><button class="btn s" id="nsX">إلغاء</button></div>';
  $('#nsX').onclick = () => { f.hidden = true; };
  $('#nsGo').onclick = async () => {
    const url = E.normUrl($('#nsUrl').value); if (!url) { alert('رابط غير صالح'); return; }
    const id = uid(); const host = E.hostOf(url);
    S.profiles[id] = { id, name: $('#nsName').value.trim() || host, host, pathPrefix: '', startUrl: url, fields: [], submit: null, successText: '', errorText: '', waitAfter: 2, created: Date.now() };
    await save('profiles'); f.hidden = true; renderSites(); startLearn(id, url);
  };
};
let learnTab = null;
async function injectPicker(tabId, pid) {
  const p = S.profiles[pid]; const st = await chrome.storage.local.get('profiles'); const cur = (st.profiles || {})[pid] || p;
  const cols = [...new Set(allTables().flatMap((t) => (t.rows[0] || []).map(String).filter(Boolean)))];
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['page.js'] });
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: (cfg) => { window.__KE_PICK = cfg; }, args: [{ profileId: pid, name: cur.name, columns: cols, fields: cur.fields || [], pre: cur.pre || [], post: cur.post || [], submit: cur.submit || null, successText: cur.successText || '' }] });
  await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['picker.js'] });
}
async function startLearn(pid, url) {
  if (!(await needLic())) return;
  const p = S.profiles[pid]; url = url || p.startUrl || ('https://' + p.host);
  const w = await chrome.windows.create({ url, type: 'normal', width: 1280, height: 860 }); const tabId = w.tabs[0].id; learnTab = { tabId, pid };
  const inject = async () => { try { await waitComplete(tabId, 30000); await injectPicker(tabId, pid); } catch (e) { console.warn(e); } };
  const onUpd = (id, info) => { if (id === tabId && info.status === 'complete') inject(); };
  chrome.tabs.onUpdated.addListener(onUpd); chrome.tabs.onRemoved.addListener(function f(id) { if (id === tabId) { chrome.tabs.onUpdated.removeListener(onUpd); chrome.tabs.onRemoved.removeListener(f); } });
  await inject();
}

// ---------- chrome driver (page automation) ----------
async function waitComplete(tabId, timeout) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    let t; try { t = await chrome.tabs.get(tabId); } catch (e) { throw new Error('التاب اتقفل'); }
    if (t.url && t.url.startsWith('chrome-error://')) throw new Error('الصفحة ما فتحتش (خطأ شبكة أو رابط غلط)');
    if (t.status === 'complete' && t.url && t.url !== 'about:blank' && !t.pendingUrl) return t;
    await sleep(250);
  }
  return chrome.tabs.get(tabId); // proceed; fill phase waits for fields anyway
}
const exec = async (tabId, opts, func, args) => { const r = await chrome.scripting.executeScript({ target: { tabId, ...opts }, func, args: args || [] }); return r; };
const injectKE = (tabId, all) => chrome.scripting.executeScript({ target: { tabId, allFrames: !!all }, files: ['page.js'] });

async function ensureSlot(rt, slot) {
  const s = rt.slots[slot];
  if (s && s.windowId) { try { await chrome.windows.get(s.windowId); return s; } catch (e) {} }
  const n = Object.keys(rt.slots).length;
  const w = await chrome.windows.create({ url: 'about:blank', type: 'normal', focused: false, width: 980, height: 700 });
  rt.slots[slot] = { windowId: w.id, tabId: w.tabs[0].id }; return rt.slots[slot];
}
async function openInSlot(rt, slot, url, timeout) {
  const s = await ensureSlot(rt, slot);
  const nt = await chrome.tabs.create({ windowId: s.windowId, url, active: true });
  const old = s.tabId; s.tabId = nt.id; if (old != null && !rt.keepTabs) chrome.tabs.remove(old).catch(() => {});
  return waitComplete(nt.id, timeout);
}

// single attempt. returns {ok, err, retry, warn, detail}
async function attemptTask(rt, slot, task, prof, settings, dry) {
  const tb = rt.job.tables[task.t]; const headers = tb.headers; const detail = [];
  let tab;
  try { tab = await openInSlot(rt, slot, task.url, settings.loadTimeout * 1000); } catch (e) { return { ok: false, err: e.message, retry: true, detail }; }
  const tabId = tab.id; let frameOfField = 0;
  try {
    await injectKE(tabId, false);
    for (const [si, st] of (prof.pre || []).entries()) {
      const pr = await exec(tabId, { frameIds: [0] }, (p) => window.__KE.click(p), [{ selectors: st.selectors, text: st.text, waitTimeout: st.optional ? 2500 : (settings.waitTimeout * 1000) }]);
      const pres = pr[0] && pr[0].result;
      if (!pres || !pres.ok) { if (st.optional) { detail.push('↷ نقر أول ' + (si + 1) + ' (' + (st.text || st.label || '') + '): مش موجود، اتخطى'); continue; } return { ok: false, err: 'خطوة النقر الأول "' + (st.text || st.label || si + 1) + '" مش لاقيها', retry: true, detail }; }
      detail.push('✔ نقر أول: ' + (st.text || st.label || si + 1));
      await sleep(Math.max(0, st.wait == null ? 1 : st.wait) * 1000);
      await injectKE(tabId, false);
    }
    const fields = (prof.fields || []).filter((f) => f.template && f.template.trim()).map((f) => ({ id: f.id, label: f.label, selectors: f.selectors, meta: f.meta, value: E.renderTemplate(f.template, headers, task.d) }));
    const wt = settings.waitTimeout * 1000;
    let res = {};
    if (fields.length) {
      const r = await exec(tabId, { frameIds: [0] }, (p) => window.__KE.fill(p), [{ fields, waitTimeout: wt }]);
      res = (r[0] && r[0].result && r[0].result.res) || {};
      const miss = fields.filter((f) => res[f.id] && res[f.id].missing);
      if (miss.length) { // try sub-frames quickly
        try {
          await injectKE(tabId, true);
          const rr = await exec(tabId, { allFrames: true }, (p) => window.__KE.fill(p), [{ fields: miss, waitTimeout: 1500, quick: true }]);
          for (const fr of rr) { if (fr.frameId === 0 || !fr.result) continue; for (const f of miss) { const x = fr.result.res[f.id]; if (x && !x.missing && x.ok) { res[f.id] = x; frameOfField = fr.frameId; } } }
        } catch (e) {}
      }
    }
    const bad = fields.filter((f) => !res[f.id] || !res[f.id].ok);
    const warns = fields.filter((f) => res[f.id] && res[f.id].warn).map((f) => f.label + ': ' + res[f.id].warn);
    for (const f of fields) detail.push((res[f.id] && res[f.id].ok ? '✔ ' : '✘ ') + f.label + (res[f.id] && res[f.id].err ? ' (' + res[f.id].err + ')' : ''));
    if (bad.length) {
      const cur = await chrome.tabs.get(tabId).catch(() => null); const hint = cur && E.hostOf(cur.url) && E.hostOf(cur.url) !== E.hostOf(task.url) ? ' [اتحوّل لـ ' + E.hostOf(cur.url) + ': محتاج تسجيل دخول؟]' : '';
      return { ok: false, err: bad.map((f) => (res[f.id] && res[f.id].err) || f.label).join('؛ ') + hint, retry: true, detail };
    }
    if (dry || !settings.submit || !prof.submit) return { ok: true, warn: warns.join('؛ ') + (prof.submit && !dry && settings.submit ? '' : ''), detail, dryDone: true };
    // submit
    task.sub = true; rt.dirty();
    const cr = await exec(tabId, { frameIds: [frameOfField] }, (p) => window.__KE.click(p), [{ selectors: prof.submit.selectors, text: prof.submit.text, waitTimeout: 6000 }]);
    const cres = cr[0] && cr[0].result;
    if (!cres || !cres.ok) { task.sub = false; return { ok: false, err: (cres && cres.err) || 'فشل الضغط على زر الإرسال', retry: true, detail }; }
    for (const [si, st] of (prof.post || []).entries()) {
      const pr = await exec(tabId, { frameIds: [0] }, (p) => window.__KE.click(p), [{ selectors: st.selectors, text: st.text, waitTimeout: st.optional ? 3000 : (settings.waitTimeout * 1000) }]).catch(() => null);
      const pres = pr && pr[0] && pr[0].result;
      if (!pres || !pres.ok) { if (st.optional) { detail.push('↷ تأكيد ' + (si + 1) + ': مش ظاهر، اتخطى'); continue; } return { ok: false, err: 'اتبعت لكن زر التأكيد "' + (st.text || st.label || si + 1) + '" ما ظهرش (مش هيتعاد تلقائي عشان ما يتكررش الإدخال)', retry: false, detail }; }
      detail.push('✔ تأكيد: ' + (st.text || st.label || si + 1));
      await sleep(Math.max(0, st.wait == null ? 1 : st.wait) * 1000);
    }
    // verify
    const wantCheck = (prof.successText || prof.successSelector || prof.errorText);
    if (!wantCheck) { await sleep(Math.max(0.3, prof.waitAfter == null ? 2 : prof.waitAfter) * 1000); return { ok: true, warn: warns.join('؛ '), detail }; }
    const deadline = Date.now() + settings.successTimeout * 1000; let last = { ok: false, err: 'علامة النجاح ما ظهرتش' };
    await sleep(500);
    while (Date.now() < deadline) {
      try {
        await injectKE(tabId, false);
        const vr = await exec(tabId, { frameIds: [0] }, (p) => window.__KE.check(p), [{ successText: prof.successText, successSelector: prof.successSelector, errorText: prof.errorText, timeout: 1500 }]);
        last = (vr[0] && vr[0].result) || last; if (last.ok || (last.err && /خطأ/.test(last.err))) break;
      } catch (e) { /* navigating */ }
      await sleep(400);
    }
    if (last.ok) return { ok: true, warn: warns.join('؛ '), detail };
    return { ok: false, err: 'اتبعت لكن ' + last.err + ' (مش هيتعاد تلقائي عشان ما يتكررش الإدخال)', retry: false, detail };
  } catch (e) {
    const m = String((e && e.message) || e);
    if (task.sub) return { ok: false, err: 'حصل خطأ بعد الإرسال: ' + m, retry: false, detail };
    return { ok: false, err: /Cannot access|error page|showing error/i.test(m) ? 'الصفحة مش متاحة أو محجوبة' : m, retry: true, detail };
  }
}

// ---------- run engine ----------
function currentTables() { return allTables(); }
function renderPlan() {
  const tabs = currentTables(); const inc = tabs.filter((t) => t.include);
  const { tasks, missing } = E.buildPlan(tabs, S.profiles);
  const ok = tasks.filter((t) => t.st === 'pending').length, bad = tasks.length - ok;
  let h = '<div>' + (inc.length ? 'جداول مختارة: <b>' + inc.length + '</b> · صفوف: <b>' + tasks.length + '</b> · جاهزة: <b class="ok">' + ok + '</b>' + (bad ? ' · مش جاهزة: <b class="bad">' + bad + '</b>' : '') : '<span class="hint">ارفع ملف في تبويب "البيانات" الأول.</span>') + '</div>';
  const ms = Object.entries(missing); if (ms.length) h += '<div class="bad">مواقع من غير بروفايل: ' + ms.map(([k, v]) => esc(k) + ' (' + v + ')').join('، ') + ' ← اعمل لها بروفايل في تبويب "المواقع".</div>';
  $('#planInfo').innerHTML = h; $('#startBtn').disabled = !!running || ok === 0; $('#testBtn').disabled = !!running || ok === 0;
  const box = $('#settings'); if (!box.dataset.done) {
    box.dataset.done = 1; const sets = [['concurrency', 'عدد النوافذ المتوازية', 1, 10], ['retries', 'محاولات إعادة عند الفشل', 0, 6], ['waitTimeout', 'أقصى انتظار لظهور الخانة (ث)', 3, 90], ['loadTimeout', 'أقصى انتظار لتحميل الصفحة (ث)', 10, 180], ['hostLimit', 'أقصى عدد متوازي لنفس الموقع', 1, 10], ['delayMs', 'راحة بين الصفوف (م.ث)', 0, 10000], ['successTimeout', 'انتظار تأكيد النجاح (ث)', 2, 60]];
    box.innerHTML = sets.map(([k, l, mn, mx]) => '<label>' + l + '<input type="number" min="' + mn + '" max="' + mx + '" data-s="' + k + '" value="' + S.settings[k] + '"></label>').join('') + '<label>الإرسال<select data-s="submit"><option value="1">اضغط زر الإرسال (حسب البروفايل)</option><option value="0">عبّي بس بدون إرسال</option></select></label>';
    box.querySelectorAll('[data-s]').forEach((i) => i.onchange = async () => { const k = i.dataset.s; S.settings[k] = k === 'submit' ? i.value === '1' : Math.max(+i.min || 0, Math.min(+i.max || 1e9, +i.value || 0)); await save('settings'); });
    box.querySelector('select').value = S.settings.submit ? '1' : '0';
  }
}

function newRuntime(job) {
  const rt = { job, slots: {}, paused: false, stopped: false, keepTabs: false, active: {}, _t: null, finished: null };
  rt.dirty = () => { if (rt._t) return; rt._t = setTimeout(async () => { rt._t = null; S.job = job; await chrome.storage.local.set({ job }); }, 1200); };
  return rt;
}
async function flushJob(rt) { if (rt._t) { clearTimeout(rt._t); rt._t = null; } S.job = rt.job; await chrome.storage.local.set({ job: rt.job }); }

async function processTask(rt, slot, task) {
  const job = rt.job; const prof = S.profiles[task.pid]; const st = job.settings; const t0 = Date.now();
  task.st = 'running'; task.err = ''; task.sub = false; rt.dirty(); ui();
  if (!prof) { task.st = 'failed'; task.err = 'البروفايل اتحذف'; return; }
  let r;
  for (let a = 0; a <= st.retries; a++) {
    if (rt.stopped) { task.st = 'pending'; return; }
    task.a = a + 1;
    r = await attemptTask(rt, slot, task, prof, st, !!st.dry);
    if (r.ok || !r.retry || rt.stopped) break;
    task.err = r.err; ui(); await sleep(1200 * Math.pow(2, a));
  }
  task.ms = Date.now() - t0; task.ts = Date.now(); task.warn = r.warn || '';
  if (r.ok) { task.st = 'done'; task.err = ''; } else { task.st = 'failed'; task.err = r.err; }
  task.detail = (st.dry || task.st === 'failed') ? (r.detail || []).join('\n') : undefined;
  rt.lastDetail = r.detail; rt.dirty();
}
async function worker(rt, slot) {
  const job = rt.job;
  while (!rt.stopped) {
    if (rt.paused) { await sleep(400); continue; }
    if (!(await KLicense.status()).ok) { rt.stopped = true; refreshLic(false); break; }
    const limit = job.settings.hostLimit;
    const task = job.tasks.find((t) => t.st === 'pending' && (rt.active[E.hostOf(t.url)] || 0) < limit);
    if (!task) { if (job.tasks.some((t) => t.st === 'pending') || Object.keys(rt.active).length) { await sleep(500); continue; } break; }
    const h = E.hostOf(task.url); task.st = 'running'; rt.active[h] = (rt.active[h] || 0) + 1;
    try { await processTask(rt, slot, task); } catch (e) { task.st = 'failed'; task.err = String(e.message || e); } finally { rt.active[h]--; if (!rt.active[h]) delete rt.active[h]; }
    ui(); await sleep(job.settings.delayMs);
    if (job.settings.single) break;
  }
}
async function runJob(rt) {
  running = rt; ui(); const job = rt.job; job.status = 'running';
  try { await Promise.all(Array.from({ length: Math.min(job.settings.concurrency, Math.max(1, job.tasks.filter((t) => t.st === 'pending').length)) }, (_, i) => worker(rt, i))); } catch (e) { console.error(e); }
  const pend = job.tasks.some((t) => t.st === 'pending');
  job.status = rt.stopped ? 'stopped' : pend ? 'paused' : 'done'; if (!pend) job.finishedAt = Date.now();
  if (!rt.keepTabs) for (const s of Object.values(rt.slots)) chrome.windows.remove(s.windowId).catch(() => {});
  await flushJob(rt); running = null; paint(); renderPlan(); renderResume();
}
function makeJob(settings, tabs, tasks) {
  const tables = {}; for (const t of tabs) if (t.include) tables[t.key] = { name: t.name, headers: (t.rows[0] || []).map(String) };
  return { id: uid(), startedAt: Date.now(), status: 'running', settings: { ...S.settings, ...settings }, tables, tasks };
}
$('#startBtn').onclick = async () => {
  if (running || !(await needLic())) return; const tabs = currentTables(); const { tasks } = E.buildPlan(tabs, S.profiles);
  if (S.job && S.job.status !== 'done' && S.job.tasks.some((t) => t.st === 'pending') && !confirm('فيه تشغيل قديم ناقص. هتبدأ تشغيل جديد وتلغيه؟')) return;
  const rt = newRuntime(makeJob({ dry: false }, tabs, tasks)); S.job = rt.job; $('#progress').hidden = false; runJob(rt);
};
$('#testBtn').onclick = async () => {
  if (running || !(await needLic())) return; const tabs = currentTables(); const { tasks } = E.buildPlan(tabs, S.profiles); const first = tasks.find((t) => t.st === 'pending'); if (!first) return;
  const rt = newRuntime(makeJob({ dry: true, single: true, concurrency: 1, retries: 0 }, tabs, [first])); rt.keepTabs = true; $('#progress').hidden = false; await runJob(rt);
  const t = rt.job.tasks[0]; modal((t.st === 'done' ? '✅ التجربة نجحت (بدون إرسال). راجع النافذة المفتوحة.' : '❌ التجربة فشلت: ' + t.err) + '\n\n' + (rt.lastDetail || []).join('\n') + '\n\nالصفحة فاضلة مفتوحة عشان تراجعها.');
};
async function testProfile(pid) {
  if (running) { alert('فيه تشغيل شغال'); return; }
  if (!(await needLic())) return;
  const tabs = currentTables(); const { tasks } = E.buildPlan(tabs, S.profiles); const first = tasks.find((t) => t.st === 'pending' && t.pid === pid);
  if (!first) { alert('مفيش صف في ملفاتك بيطابق البروفايل ده. ارفع ملف فيه رابط للموقع، أو اختار البروفايل يدوي للجدول.'); return; }
  const rt = newRuntime(makeJob({ dry: true, single: true, concurrency: 1, retries: 0 }, tabs, [first])); rt.keepTabs = true; await runJob(rt);
  const t = rt.job.tasks[0]; modal((t.st === 'done' ? '✅ التعبئة نجحت (بدون إرسال).' : '❌ فشلت: ' + t.err) + '\n\n' + (rt.lastDetail || []).join('\n'));
}
$('#pauseBtn').onclick = () => { if (!running) return; running.paused = !running.paused; running.job.status = running.paused ? 'paused' : 'running'; running.dirty(); ui(); };
$('#stopBtn').onclick = () => { if (!running || !confirm('إيقاف التشغيل؟ اللي خلص بيفضل محفوظ وتقدر تكمل بعدين.')) return; running.stopped = true; };
$('#flt').onchange = () => ui();
$('#retryBtn').onclick = async () => {
  if (running || !S.job || !(await needLic())) return; let n = 0;
  for (const t of S.job.tasks) if (t.st === 'failed' && !(t.err || '').includes('بروفايل')) { t.st = 'pending'; t.a = 0; t.err = ''; n++; }
  // re-resolve profiles for tasks that failed for missing profile
  for (const t of S.job.tasks) if (t.st === 'failed' && !t.pid && t.url) { const p = E.matchProfile(S.profiles, t.url); if (p) { t.pid = p.id; t.st = 'pending'; t.err = ''; n++; } }
  if (!n) { alert('مفيش صفوف فاشلة تتعاد.'); return; } S.job.finishedAt = null; const rt = newRuntime(S.job); runJob(rt);
};
$('#repXlsx').onclick = () => { if (!S.job) return; const d = E.reportData(S.job, S.profiles);
  download(KXlsxWrite.build([{ name: 'الملخص', rows: d.summary, widths: [34, 18, 12, 12] }, { name: 'كل الصفوف', rows: d.rows, status: d.status, widths: [6, 28, 12, 44, 22, 12, 10, 60, 30, 12, 22, 70] }, { name: 'الفاشل', rows: d.failed.length > 1 ? d.failed : [d.failed[0], ['لا يوجد صفوف فاشلة']], status: d.fs, widths: [6, 28, 12, 44, 22, 12, 10, 60, 30, 12, 22, 70] }]), 'kero-autofill-report-' + new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-') + '.xlsx'); };
$('#failXlsx').onclick = () => { if (!S.job) return; const sh = E.retrySheets(S.job); if (!sh.length) { alert('مفيش صفوف فاشلة.'); return; } download(KXlsxWrite.build(sh), 'kero-autofill-failed-rows.xlsx'); };
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
let uiT = 0;
function ui() {
  if (uiT) return; uiT = setTimeout(() => { uiT = 0; paint(); }, 200);
}
function paint() {
  const job = running ? running.job : S.job; if (!job) return; $('#progress').hidden = false;
  const c = { done: 0, failed: 0, pending: 0, running: 0 }; job.tasks.forEach((t) => { c[t.st] = (c[t.st] || 0) + 1; });
  const total = job.tasks.length || 1, fin = c.done + c.failed; $('#pfill').style.width = (fin / total * 100).toFixed(1) + '%';
  const el = ((job.finishedAt || Date.now()) - job.startedAt) / 1000; const rate = c.done + c.failed ? (c.done + c.failed) / el : 0; const eta = rate && c.pending ? Math.round(c.pending / rate) : 0;
  const stTxt = { running: 'شغال', paused: 'واقف مؤقتاً', stopped: 'متوقف', done: 'خلص' }[job.status] || job.status;
  $('#pstats').innerHTML = '<b>' + stTxt + '</b> · ' + fin + ' / ' + job.tasks.length + ' · <span class="ok">نجح ' + c.done + '</span> · <span class="bad">فشل ' + c.failed + '</span> · شغال ' + c.running + ' · منتظر ' + c.pending + (job.settings.dry ? ' · <b>(تجربة بدون إرسال)</b>' : '') + (eta ? ' · متبقي تقريباً ' + Math.floor(eta / 60) + 'د ' + (eta % 60) + 'ث' : '');
  $('#startBtn').hidden = !!running; $('#testBtn').hidden = !!running; $('#pauseBtn').hidden = !running; $('#stopBtn').hidden = !running; $('#pauseBtn').textContent = running && running.paused ? '▶ كمّل' : '⏸ إيقاف مؤقت';
  $('#retryBtn').disabled = !!running;
  const f = $('#flt').value; const rows = []; let n = 0;
  for (let i = 0; i < job.tasks.length && rows.length < 300; i++) { const t = job.tasks[i]; if (f && t.st !== f) continue; const tb = job.tables[t.t] || {}; rows.push('<tr><td>' + (i + 1) + '</td><td>' + esc(tb.name) + '</td><td>' + (t.r + 1) + '</td><td>' + esc(E.hostOf(t.url)) + '</td><td><span class="tag t-' + t.st + '">' + E.STATUS_AR[t.st] + '</span></td><td>' + (t.a || '') + '</td><td title="' + esc(t.err) + '">' + esc(t.err || t.warn || '') + '</td></tr>'); }
  $('#logT tbody').innerHTML = rows.join('');
}
function renderResume() {
  const b = $('#resumeBanner'); const j = S.job;
  if (!j || running) { b.hidden = true; return; }
  const pend = j.tasks.filter((t) => t.st === 'pending').length;
  if (j.status !== 'done' && pend) { b.hidden = false; b.innerHTML = '<b>فيه تشغيل واقف:</b> خلص ' + j.tasks.filter((t) => t.st === 'done' || t.st === 'failed').length + ' من ' + j.tasks.length + ' (فاضل ' + pend + '). <button class="btn g" id="resumeGo">▶ كمّل من آخر صف</button>'; $('#resumeGo').onclick = async () => { if (!(await needLic())) return; $('#progress').hidden = false; runJob(newRuntime(j)); }; }
  else b.hidden = true;
}
async function init() {
  await load(); await refreshLic(false);
  if (S.job) { // crash recovery: running tasks -> pending, unless already submitted
    for (const t of S.job.tasks) if (t.st === 'running') { if (t.sub) { t.st = 'failed'; t.err = 'اتقطع بعد الضغط على الإرسال: اتأكد يدوياً قبل الإعادة'; } else t.st = 'pending'; }
    if (S.job.status === 'running') S.job.status = 'paused'; await chrome.storage.local.set({ job: S.job });
  }
  allTables(); await save('tset'); renderFiles(); renderSites(); renderPlan(); renderResume(); paint();
  window.__KA = { S, E, runJob, newRuntime, makeJob, allTables, addFiles, running: () => running };
}
init();
