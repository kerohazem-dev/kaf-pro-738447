// Pure logic, no chrome.* / DOM: reusable by a desktop (Electron/Playwright) version.
(function (g) {
  const normH = (s) => String(s == null ? '' : s).trim().toLowerCase().replace(/\s+/g, ' ');
  const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
  function normUrl(u) {
    u = String(u || '').trim(); if (!u) return '';
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) { if (/^(localhost|\d{1,3}(\.\d{1,3}){3}|[^\s/:]+\.[^\s/:]{2,})(:\d+)?([\/?#]|$)/i.test(u)) u = (/^(localhost|\d)/i.test(u) ? 'http://' : 'https://') + u; else return ''; }
    try { return new URL(u).href; } catch (e) { return ''; }
  }
  function detectUrlCol(rows) {
    const h = rows[0] || [];
    const byName = h.findIndex((x) => /^(url|link|links|website|site|href|الرابط|رابط|روابط|لينك|الموقع|موقع)$/i.test(String(x).trim()));
    if (byName >= 0) return byName;
    let best = -1, bs = 0; const data = rows.slice(1, 40);
    for (let c = 0; c < h.length; c++) { const n = data.filter((r) => /^(https?:\/\/|www\.)/i.test(String(r[c] || '').trim())).length; if (n > bs && n >= Math.max(1, data.length / 2)) { bs = n; best = c; } }
    return best;
  }
  function renderTemplate(tpl, headers, row) {
    if (!tpl) return '';
    return tpl.replace(/\{\{([^}]+)\}\}/g, (_, name) => {
      const n = normH(name); let i = headers.findIndex((h) => String(h) === name);
      if (i < 0) i = headers.findIndex((h) => normH(h) === n);
      return i >= 0 ? String(row[i] == null ? '' : row[i]).trim() : '';
    }).trim();
  }
  function matchProfile(profiles, url, forcedId) {
    if (forcedId && profiles[forcedId]) return profiles[forcedId];
    let u; try { u = new URL(url); } catch (e) { return null; }
    const h = u.hostname.toLowerCase().replace(/^www\./, ''); let best = null, bs = -1;
    for (const p of Object.values(profiles)) {
      const ph = (p.host || '').toLowerCase().replace(/^www\./, ''); if (!ph) continue;
      if (!(h === ph || h.endsWith('.' + ph))) continue;
      if (p.pathPrefix && !u.pathname.startsWith(p.pathPrefix)) continue;
      const sc = ph.length * 10 + (p.pathPrefix ? p.pathPrefix.length : 0); if (sc > bs) { bs = sc; best = p; }
    }
    return best;
  }
  // tables: [{key,name,rows,urlCol,profileId,include}]
  function buildPlan(tables, profiles) {
    const tasks = [], missing = {};
    for (const t of tables) {
      if (!t.include) continue;
      const headers = t.rows[0] || [];
      for (let r = 1; r < t.rows.length; r++) {
        const row = t.rows[r]; if (!row || row.every((x) => String(x).trim() === '')) continue;
        const raw = t.urlCol >= 0 ? row[t.urlCol] : '';
        let url = normUrl(raw); const forced = t.profileId && t.profileId !== 'auto' ? t.profileId : null;
        let p = url ? matchProfile(profiles, url, forced) : (forced ? profiles[forced] : null);
        if (!url && p && p.startUrl) url = normUrl(p.startUrl);
        const task = { k: t.key + ':' + r, t: t.key, r, url, d: row.map(String), pid: p ? p.id : null, st: 'pending', a: 0 };
        if (!url) { task.st = 'failed'; task.err = raw ? 'رابط غير صالح: ' + String(raw).slice(0, 60) : 'مفيش رابط في الصف'; }
        else if (!p) { task.st = 'failed'; task.err = 'مفيش بروفايل (تعليم خانات) للموقع ' + hostOf(url); missing[hostOf(url)] = (missing[hostOf(url)] || 0) + 1; }
        tasks.push(task);
      }
    }
    return { tasks, missing };
  }
  const STATUS_AR = { pending: 'في الانتظار', running: 'شغال', done: 'نجح', failed: 'فشل', skipped: 'اتخطى' };
  function reportData(job, profiles) {
    const dur = Math.round(((job.finishedAt || Date.now()) - job.startedAt) / 1000);
    const cnt = { done: 0, failed: 0, pending: 0, running: 0 }; const bySite = {};
    for (const t of job.tasks) { cnt[t.st] = (cnt[t.st] || 0) + 1; const h = hostOf(t.url) || '—'; const b = bySite[h] = bySite[h] || { done: 0, failed: 0, other: 0 }; if (t.st === 'done') b.done++; else if (t.st === 'failed') b.failed++; else b.other++; }
    const fmt = (ts) => ts ? new Date(ts).toLocaleString('ar-EG') : '';
    const summary = [['البند', 'القيمة'], ['بداية التشغيل', fmt(job.startedAt)], ['نهاية التشغيل', job.finishedAt ? fmt(job.finishedAt) : 'لسه شغال/واقف'], ['المدة (ثانية)', dur], ['إجمالي الصفوف', job.tasks.length], ['نجح', cnt.done], ['فشل', cnt.failed], ['لم يتم', (cnt.pending || 0) + (cnt.running || 0)], ['وضع التجربة (بدون إرسال)', job.settings.dry ? 'نعم' : 'لا'], [], ['الموقع', 'نجح', 'فشل', 'لم يتم']];
    for (const [h, b] of Object.entries(bySite)) summary.push([h, b.done, b.failed, b.other]);
    const head = ['#', 'الملف / الصفحة', 'رقم الصف في الملف', 'الرابط', 'الموقع (البروفايل)', 'الحالة', 'المحاولات', 'السبب / الخطأ', 'تحذيرات', 'المدة (ثانية)', 'وقت التنفيذ', 'البيانات الأصلية'];
    const rows = [head], status = [];
    job.tasks.forEach((t, i) => {
      const hd = (job.tables[t.t] || {}).headers || [];
      const data = t.d.map((v, j) => (hd[j] || 'عمود' + (j + 1)) + '=' + v).join(' | ');
      rows.push([i + 1, (job.tables[t.t] || {}).name || t.t, t.r + 1, t.url || '', t.pid && profiles[t.pid] ? profiles[t.pid].name : '', STATUS_AR[t.st] || t.st, t.a, t.err || '', t.warn || '', t.ms ? (t.ms / 1000).toFixed(1) : '', fmt(t.ts), data]);
      status.push(t.st === 'done' ? 'ok' : t.st === 'failed' ? 'bad' : 'n');
    });
    const failed = [head]; const fs = [];
    job.tasks.forEach((t, i) => { if (t.st === 'failed') { failed.push(rows[i + 1]); fs.push('bad'); } });
    return { summary, rows, status, failed, fs };
  }
  // sheets of failed rows in original shape (one per source table) for re-import
  function retrySheets(job) {
    const out = [];
    for (const [key, tb] of Object.entries(job.tables)) {
      const fl = job.tasks.filter((t) => t.t === key && (t.st === 'failed' || t.st === 'pending')); if (!fl.length) continue;
      out.push({ name: (tb.name || key).slice(0, 28), rows: [[...tb.headers, 'سبب الفشل'], ...fl.map((t) => [...t.d, t.err || ''])] });
    }
    return out;
  }
  g.KEngine = { normH, hostOf, normUrl, detectUrlCol, renderTemplate, matchProfile, buildPlan, reportData, retrySheets, STATUS_AR };
})(typeof window !== 'undefined' ? window : globalThis);
