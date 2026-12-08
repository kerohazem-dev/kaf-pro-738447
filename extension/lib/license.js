// Server-managed activation codes (KS-...). All state is checked against the Cloudflare Worker.
(function (g) {
  const SERVER = (typeof globalThis !== 'undefined' && globalThis.KAF_SERVER) || 'https://kaf-license.kerohazem405.workers.dev';
  const GRACE = 3 * 86400000, EVERY = 6 * 3600000;
  const FOREVER = 253402300000000;
  async function getLic() { return (await chrome.storage.local.get('lic')).lic || null; }
  async function status() {
    const lic = await getLic(); const now = Date.now();
    if (!lic || !lic.exp) return { ok: false, reason: 'none', msg: 'الإضافة مقفولة. ادخل كود التفعيل.' };
    if (lic.seen && now < lic.seen - 10 * 60000) return { ok: false, reason: 'clock', msg: 'ساعة الجهاز اتغيّرت للخلف. صحّح الوقت أو ادخل كود جديد.', lic };
    if (lic.srv && lic.srv.status && lic.srv.status !== 'active') return { ok: false, reason: lic.srv.status, msg: lic.srv.status === 'revoked' ? 'الكود ده اتلغى من الأدمن. ادخل كود جديد.' : 'الكود ده موقوف مؤقتاً من الأدمن.', lic };
    if (lic.srv && lic.srv.sid && now - (lic.srv.ok || 0) > GRACE) return { ok: false, reason: 'offline', msg: 'لازم النت يتوصّل مرة عشان نتأكد من الكود (عدّت 3 أيام من غير تحقق).', lic };
    if (now >= lic.exp) return { ok: false, reason: 'expired', msg: 'انتهت صلاحية الكود. ادخل كود جديد.', lic };
    if (now - (lic.seen || 0) > 60000) { lic.seen = Math.max(now, lic.seen || 0); await chrome.storage.local.set({ lic }); }
    const left = lic.exp - now; return { ok: true, lic, left, life: lic.exp >= FOREVER, daysLeft: Math.ceil(left / 86400000), label: lic.exp >= FOREVER ? 'مدى الحياة' : left < 86400000 * 2 ? 'باقي ' + Math.max(1, Math.ceil(left / 3600000)) + ' ساعة' : 'باقي ' + Math.ceil(left / 86400000) + ' يوم' };
  }
  async function post(path, body) {
    const c = new AbortController(); const t = setTimeout(() => c.abort(), 10000);
    try { const r = await fetch(SERVER + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: c.signal }); return await r.json(); } catch (e) { return null; } finally { clearTimeout(t); }
  }
  async function inst() { let i = (await chrome.storage.local.get('inst')).inst; if (!i) { i = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, '0')).join(''); await chrome.storage.local.set({ inst: i }); } return i; }
  async function activate(code) {
    code = String(code || '').trim(); const now = Date.now();
    if (!/^KS[-\s]/i.test(code)) return { ok: false, err: 'الكود غير صحيح' };
    const lic = (await getLic()) || {};
    const sv = await post('/api/activate', { code, inst: await inst() });
    if (!sv) return { ok: false, err: 'الكود ده محتاج نت عشان يتفعّل' };
    if (sv.ok === false && sv.err) return { ok: false, err: sv.err };
    if (!sv.ok) return { ok: false, err: 'الكود غير صحيح' };
    const life = !!sv.life; const exp = life ? FOREVER : (sv.exp || now);
    const n = { exp, seen: now, act: now, life, srv: { sid: sv.id, status: 'active', ok: now, chk: now } };
    await chrome.storage.local.set({ lic: n }); return { ok: true, life, lic: n };
  }
  async function sync(force) {
    const lic = await getLic(); if (!lic || !lic.srv || !lic.srv.sid) return { ok: true, skipped: true };
    const now = Date.now(); if (!force && now - (lic.srv.chk || 0) < EVERY) return { ok: true, skipped: true };
    const r = await post('/api/check', { id: lic.srv.sid, inst: await inst() }); if (!r) return { ok: false, offline: true };
    lic.srv.chk = now;
    if (r.status === 'unknown') { /* server doesn't know this install: keep local state */ lic.srv.ok = now; }
    else { lic.srv.status = r.status; lic.srv.ok = now; if (r.status === 'active') { if (r.life) { lic.exp = FOREVER; lic.life = true; } else if (r.exp) lic.exp = r.exp; } }
    if (r.now && r.now > (lic.seen || 0)) lic.seen = Math.min(r.now, Date.now() + 86400000);
    await chrome.storage.local.set({ lic }); return { ok: true, status: r.status };
  }
  g.KLicense = { status, activate, sync };
})(typeof window !== 'undefined' ? window : globalThis);
