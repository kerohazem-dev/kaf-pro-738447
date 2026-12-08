// Kero AutoFill license server (Cloudflare Worker + KV binding LIC). Stores only code IDs, random install IDs, timestamps.
// Secrets: ADMIN_HASH = "iterations$saltB64$hashB64" (PBKDF2-SHA256). Server-managed codes only (KS-...).
const A = '0123456789ABCDEFGHJKMNPQRSTVWXYZ', H = 3600000;
const te = new TextEncoder();
const b64 = (u) => btoa(String.fromCharCode(...u)), unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const hex = (u) => [...u].map((x) => x.toString(16).padStart(2, '0')).join('');
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type,authorization', 'access-control-allow-methods': 'POST,GET,OPTIONS' };
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });
const getC = async (env, id) => { const v = await env.LIC.get('c:' + id); return v ? JSON.parse(v) : null; };
const putC = (env, c) => env.LIC.put('c:' + c.id, JSON.stringify(c));
const view = (c) => ({ ok: c.status === 'active', status: c.status, exp: c.life ? 0 : c.exp || 0, life: !!c.life, now: Date.now() });
async function activate(env, body) {
  const code = String(body.code || '').trim(), inst = String(body.inst || '').slice(0, 64); if (!code || !inst) return json({ ok: false, err: 'بيانات ناقصة' }, 400);
  let c, now = Date.now();
  if (/^KS[-\s]/i.test(code)) { const id = code.toUpperCase().replace(/^KS[-\s]*/, '').replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); c = await getC(env, id); if (!c) return json({ ok: false, err: 'الكود غير صحيح' }); }
  else return json({ ok: false, err: 'الكود غير صحيح' });
  if (c.status !== 'active') return json({ ok: false, err: c.status === 'revoked' ? 'الكود ده اتلغى' : 'الكود ده موقوف مؤقتاً', status: c.status });
  const known = (c.insts || []).some((x) => x.i === inst);
  if (!c.firstAct && c.redeemBy && now > c.redeemBy + 86400000) return json({ ok: false, err: 'الكود ده انتهت مهلة استخدامه' });
  if (!known && (c.insts || []).length >= (c.maxInst || 1)) return json({ ok: false, err: 'الكود ده مستخدم على جهاز تاني (الحد الأقصى ' + (c.maxInst || 1) + ')' });
  if (!c.firstAct) { c.firstAct = now; c.exp = c.life ? 0 : now + c.hours * H; }
  if (!known) { c.insts = [...(c.insts || []), { i: inst, ts: now }]; }
  c.last = now; await putC(env, c);
  return json({ ...view(c), id: c.id });
}
async function check(env, body) {
  const c = await getC(env, String(body.id || '')); const inst = String(body.inst || '');
  if (!c || !(c.insts || []).some((x) => x.i === inst)) return json({ ok: false, status: 'unknown', now: Date.now() });
  c.last = Date.now(); await putC(env, c); return json(view(c));
}
// ---- admin ----
async function pbkdf2(pw, salt, it) { const k = await crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: it }, k, 256)); }
const hmac = async (secret, data) => { const k = await crypto.subtle.importKey('raw', te.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); return b64(new Uint8Array(await crypto.subtle.sign('HMAC', k, te.encode(data)))).replace(/[+/=]/g, ''); };
const teq = (a, b) => { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };
async function login(env, body) {
  const fail = parseInt((await env.LIC.get('fail')) || '0', 10); if (fail >= 8) return json({ ok: false, err: 'محاولات كتير. جرّب بعد 15 دقيقة.' }, 429);
  const [it, salt, hash] = String(env.ADMIN_HASH || '').split('$'); if (!hash) return json({ ok: false, err: 'السيرفر مش متظبط' }, 500);
  const got = b64(await pbkdf2(String(body.password || ''), unb64(salt), parseInt(it, 10)));
  if (!teq(got, hash)) { await env.LIC.put('fail', String(fail + 1), { expirationTtl: 900 }); return json({ ok: false, err: 'الباسورد غلط' }, 401); }
  await env.LIC.delete('fail'); const exp = Date.now() + 12 * H; return json({ ok: true, token: exp + '.' + (await hmac(env.ADMIN_HASH, 'adm' + exp)) });
}
async function authed(env, req) { const t = (req.headers.get('authorization') || '').replace(/^Bearer /, ''); const [exp, sig] = t.split('.'); if (!exp || !sig || +exp < Date.now()) return false; return teq(sig, await hmac(env.ADMIN_HASH, 'adm' + exp)); }
function newId() { const u = crypto.getRandomValues(new Uint8Array(7)); let bits = 0, v = 0, o = ''; for (const b of u) { v = (v << 8) | b; bits += 8; while (bits >= 5) { bits -= 5; o += A[(v >> bits) & 31]; v &= (1 << bits) - 1; } } return o.slice(0, 10); }
async function adminApi(env, path, body) {
  if (path === 'mint') {
    const n = Math.min(100, Math.max(1, +body.n || 1)), out = [], now = Date.now(), life = body.hours === 'life';
    const hrs = life ? 0 : Math.floor(+body.hours); if (!life && !(hrs >= 1 && hrs <= 876000)) return json({ ok: false, err: 'مدة غير صحيحة' }, 400);
    for (let i = 0; i < n; i++) { const id = newId(); const c = { id, kind: 'srv', status: 'active', life, hours: hrs, redeemBy: body.redeemDays ? now + body.redeemDays * 86400000 : 0, maxInst: Math.min(50, Math.max(1, +body.maxInst || 1)), insts: [], note: String(body.note || '').slice(0, 60), created: now }; await putC(env, c); out.push('KS-' + id.slice(0, 5) + '-' + id.slice(5)); }
    return json({ ok: true, codes: out });
  }
  if (path === 'list') { const l = await env.LIC.list({ prefix: 'c:', limit: 1000 }); const items = []; for (const k of l.keys) { const c = await getC(env, k.name.slice(2)); if (c) items.push({ ...c, insts: (c.insts || []).length }); } items.sort((a, b) => b.created - a.created); return json({ ok: true, items }); }
  if (path === 'update') {
    let c = await getC(env, String(body.id || '')); if (!c) return json({ ok: false, err: 'مش موجود' }, 404); const a = body.action;
    if (a === 'suspend' && c.status !== 'revoked') c.status = 'suspended'; else if (a === 'resume' && c.status === 'suspended') c.status = 'active'; else if (a === 'revoke') c.status = 'revoked'; else if (a === 'restore' && c.status === 'revoked') c.status = 'active';
    else if (a === 'renew') { if (body.hours === 'life') { c.life = true; c.exp = 0; } else { const h = Math.floor(+body.hours); if (!(h >= 1)) return json({ ok: false, err: 'مدة غير صحيحة' }, 400); if (c.life) return json({ ok: false, err: 'الكود مدى الحياة' }, 400); if (!c.firstAct) c.hours = (c.hours || 0) + h; else c.exp = Math.max(c.exp || 0, Date.now()) + h * H; } }
    else if (a === 'maxInst') c.maxInst = Math.min(50, Math.max(1, +body.value || 1)); else if (a === 'resetInst') c.insts = []; else if (a === 'note') c.note = String(body.value || '').slice(0, 60); else if (a === 'delete') { await env.LIC.delete('c:' + c.id); return json({ ok: true }); } else return json({ ok: false, err: 'إجراء غير معروف' }, 400);
    await putC(env, c); return json({ ok: true, item: { ...c, insts: (c.insts || []).length } });
  }
  return json({ ok: false, err: 'not found' }, 404);
}
export default {
  async fetch(req, env) {
    const u = new URL(req.url), p = u.pathname;
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    try {
      if (p === '/admin' || p === '/admin/') return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      if (req.method !== 'POST') return new Response('Kero AutoFill license server', { headers: CORS });
      const body = await req.json().catch(() => ({}));
      if (p === '/api/activate') return activate(env, body);
      if (p === '/api/check') return check(env, body);
      if (p === '/admin/api/login') return login(env, body);
      if (p.startsWith('/admin/api/')) { if (!(await authed(env, req))) return json({ ok: false, err: 'unauth' }, 401); return adminApi(env, p.slice(11), body); }
    } catch (e) { return json({ ok: false, err: 'خطأ في السيرفر' }, 500); }
    return json({ ok: false, err: 'not found' }, 404);
  },
};
const ADMIN_HTML = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kero AutoFill Admin</title><style>body{background:#0d1220;color:#e8ecf4;font:14px/1.5 system-ui,Tahoma,sans-serif;max-width:980px;margin:16px auto;padding:0 12px}.c{background:#151c2e;border:1px solid #2a3558;border-radius:14px;padding:12px;margin:10px 0}input,select{background:#0b101c;color:#e8ecf4;border:1px solid #2a3558;border-radius:8px;padding:7px;font:inherit}button{background:#ff6a00;color:#fff;border:0;border-radius:8px;padding:7px 11px;font-weight:700;cursor:pointer;margin:2px}button.s{background:#2a3558}button.r{background:#c0392b}table{border-collapse:collapse;width:100%}td,th{padding:6px;border-bottom:1px solid #2a3558;text-align:start;font-size:13px}.ok{color:#6ee59b}.bad{color:#ff8f8f}pre{direction:ltr;white-space:pre-wrap;background:#0b101c;padding:8px;border-radius:8px}.tw{overflow:auto}</style></head><body>
<h2>🔑 لوحة أكواد Kero AutoFill</h2><div id="lg" class="c"><input id="pw" type="password" placeholder="الباسورد"> <button id="li">دخول</button> <span id="le" class="bad"></span></div>
<div id="ad" hidden><div class="c"><b>كود جديد</b><br>المدة: <select id="h"><option value="1">ساعة</option><option value="6">6 ساعات</option><option value="24">يوم</option><option value="72">3 أيام</option><option value="168" selected>7 أيام</option><option value="720">30 يوم</option><option value="2160">90 يوم</option><option value="8760">سنة</option><option value="life">مدى الحياة</option><option value="x">مخصص بالساعات…</option></select> <input id="hx" type="number" min="1" placeholder="ساعات" style="width:90px;display:none"> مهلة تفعيل (أيام، 0=بدون): <input id="rd" type="number" value="30" min="0" style="width:70px"> أجهزة: <input id="mi" type="number" value="1" min="1" style="width:60px"> عدد: <input id="n" type="number" value="1" min="1" max="100" style="width:60px"> ملاحظة (اسم/رمز، من غير بيانات شخصية): <input id="nt" maxlength="60"> <button id="mk">توليد</button><pre id="out" hidden></pre></div>
<div class="c"><b>الأكواد</b> <button class="s" id="rf">تحديث</button><div class="tw"><table id="t"></table></div></div></div>
<script>
let T=localStorage.kaTok||'';const $=i=>document.getElementById(i);
const api=async(p,b)=>{const r=await fetch('/admin/api/'+p,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+T},body:JSON.stringify(b||{})});if(r.status===401&&p!=='login'){T='';localStorage.kaTok='';show();throw new Error('unauth')}return r.json()};
function show(){$('lg').hidden=!!T;$('ad').hidden=!T;if(T)load()}
$('li').onclick=async()=>{const r=await api('login',{password:$('pw').value});if(r.ok){T=r.token;localStorage.kaTok=T;$('pw').value='';show()}else $('le').textContent=r.err};
$('h').onchange=()=>{$('hx').style.display=$('h').value==='x'?'':'none'};
$('mk').onclick=async()=>{const h=$('h').value==='x'?+$('hx').value:$('h').value;const r=await api('mint',{hours:h,redeemDays:+$('rd').value,maxInst:+$('mi').value,n:+$('n').value,note:$('nt').value});if(r.ok){$('out').hidden=false;$('out').textContent=r.codes.join('\\n');load()}else alert(r.err)};
$('rf').onclick=load;
const fm=ms=>ms?new Date(ms).toLocaleString('ar-EG'):'—';
async function load(){const r=await api('list');if(!r.ok)return;const st={active:'<span class=ok>شغال</span>',suspended:'<span class=bad>موقوف</span>',revoked:'<span class=bad>ملغي</span>'};
$('t').innerHTML='<tr><th>الكود</th><th>ملاحظة</th><th>الحالة</th><th>المدة</th><th>ينتهي</th><th>أجهزة</th><th>إجراءات</th></tr>'+r.items.map(c=>'<tr><td dir=ltr>'+(c.kind==='srv'?'KS-'+c.id.slice(0,5)+'-'+c.id.slice(5):'KAF1:'+c.id)+'</td><td>'+(c.note||'')+'</td><td>'+(st[c.status]||c.status)+'</td><td>'+(c.life?'مدى الحياة':c.hours+' ساعة')+'</td><td>'+(c.life?'—':c.firstAct?fm(c.exp):'لم يُفعّل')+'</td><td>'+c.insts+'/'+c.maxInst+'</td><td>'+(c.status==='active'?'<button class=s data-a=suspend data-i='+c.id+'>إيقاف</button>':c.status==='suspended'?'<button data-a=resume data-i='+c.id+'>استئناف</button>':'<button data-a=restore data-i='+c.id+'>استرجاع</button>')+(c.status!=='revoked'?'<button class=r data-a=revoke data-i='+c.id+'>إلغاء</button>':'')+'<button class=s data-a=renew data-i='+c.id+'>تجديد</button><button class=s data-a=maxInst data-i='+c.id+'>أجهزة</button><button class=s data-a=resetInst data-i='+c.id+'>فك الربط</button><button class=r data-a=delete data-i='+c.id+'>حذف</button></td></tr>').join('')}
$('t').onclick=async e=>{const a=e.target.dataset.a;if(!a)return;const id=e.target.dataset.i;let b={id,action:a};
if(a==='renew'){const v=prompt('تجديد بكام ساعة؟ (مثلاً 24 / 720 / life)');if(!v)return;b.hours=v==='life'?'life':+v}
if(a==='maxInst'){const v=prompt('أقصى عدد أجهزة؟');if(!v)return;b.value=+v}
if(a==='revoke'&&!confirm('إلغاء الكود نهائياً؟'))return;if(a==='delete'&&!confirm('حذف الكود؟'))return;
const r=await api('update',b);if(!r.ok)alert(r.err);load()};
show();
</script></body></html>`;
