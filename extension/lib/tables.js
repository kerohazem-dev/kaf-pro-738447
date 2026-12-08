// Reads .xlsx (pure JS, no deps) and .csv into {sheets:[{name,rows:[[...]]}]}
(function (g) {
  const td = new TextDecoder('utf-8');
  async function inflateRaw(u8) {
    const s = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(s).arrayBuffer());
  }
  async function unzip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(buf);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    }
    if (e < 0) throw new Error('الملف مش xlsx صالح');
    const count = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const files = {};
    for (let i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + el + cl;
      const lnl = dv.getUint16(lho + 26, true), lel = dv.getUint16(lho + 28, true);
      const start = lho + 30 + lnl + lel;
      files[name] = { method, data: u8.subarray(start, start + csize) };
    }
    return {
      has: (n) => !!files[n],
      async text(n) {
        const f = files[n]; if (!f) return null;
        const d = f.method === 0 ? f.data : await inflateRaw(f.data);
        return td.decode(d);
      },
      names: () => Object.keys(files),
    };
  }
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/[^A-Z]/gi, '').toUpperCase()) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
  const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  function serialToStr(v) {
    const n = parseFloat(v); if (!isFinite(n)) return v;
    const ms = Math.round((n - 25569) * 86400000);
    const d = new Date(ms); const iso = d.toISOString();
    return Math.abs(n - Math.floor(n)) < 1e-9 ? iso.slice(0, 10) : iso.slice(0, 10) + ' ' + iso.slice(11, 19);
  }
  function relTarget(base, t) {
    if (t.startsWith('/')) return t.slice(1);
    const parts = base.split('/'); parts.pop();
    for (const seg of t.split('/')) { if (seg === '..') parts.pop(); else if (seg !== '.') parts.push(seg); }
    return parts.join('/');
  }
  async function parseXlsx(buf) {
    const z = await unzip(buf);
    const wb = xml(await z.text('xl/workbook.xml'));
    const rels = xml(await z.text('xl/_rels/workbook.xml.rels'));
    const relMap = {};
    for (const r of rels.getElementsByTagName('Relationship')) relMap[r.getAttribute('Id')] = r.getAttribute('Target');
    let shared = [];
    const sst = await z.text('xl/sharedStrings.xml');
    if (sst) {
      for (const si of xml(sst).getElementsByTagName('si')) {
        let t = ''; for (const tn of si.getElementsByTagName('t')) { if (tn.parentNode.nodeName !== 'rPh') t += tn.textContent; }
        shared.push(t);
      }
    }
    const dateXf = new Set();
    const st = await z.text('xl/styles.xml');
    if (st) {
      const sd = xml(st); const custom = {};
      for (const nf of sd.getElementsByTagName('numFmt')) custom[nf.getAttribute('numFmtId')] = nf.getAttribute('formatCode') || '';
      const cx = sd.getElementsByTagName('cellXfs')[0];
      if (cx) [...cx.children].forEach((xf, i) => {
        const id = parseInt(xf.getAttribute('numFmtId') || '0', 10);
        let isD = BUILTIN_DATE.has(id);
        if (!isD && custom[id]) { const f = custom[id].replace(/"[^"]*"|\[[^\]]*\]|\\./g, ''); isD = /[ymdhs]/i.test(f) && !/General/i.test(f); }
        if (isD) dateXf.add(i);
      });
    }
    const sheets = [];
    for (const sh of wb.getElementsByTagName('sheet')) {
      if ((sh.getAttribute('state') || '') !== '' && sh.getAttribute('state') !== 'visible') continue;
      const name = sh.getAttribute('name');
      const rid = sh.getAttribute('r:id') || sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      const path = relTarget('xl/workbook.xml', relMap[rid] || '');
      const sx = await z.text(path); if (!sx) continue;
      const sd = xml(sx);
      // hyperlinks
      const links = {};
      const relPath = path.replace(/([^/]+)$/, '_rels/$1.rels');
      const rt = await z.text(relPath);
      if (rt) {
        const rm = {}; for (const r of xml(rt).getElementsByTagName('Relationship')) rm[r.getAttribute('Id')] = r.getAttribute('Target');
        for (const h of sd.getElementsByTagName('hyperlink')) {
          const id = h.getAttribute('r:id'); if (id && rm[id]) links[h.getAttribute('ref').split(':')[0]] = rm[id];
        }
      }
      const rows = []; let maxC = 0;
      for (const r of sd.getElementsByTagName('row')) {
        const ri = parseInt(r.getAttribute('r'), 10) - 1;
        const arr = rows[isNaN(ri) ? rows.length : ri] = [];
        for (const c of r.getElementsByTagName('c')) {
          const ref = c.getAttribute('r'); const ci = ref ? colIdx(ref) : arr.length;
          const t = c.getAttribute('t'); const s = parseInt(c.getAttribute('s') || '0', 10);
          const vEl = c.getElementsByTagName('v')[0]; let v = vEl ? vEl.textContent : '';
          if (t === 's') v = shared[parseInt(v, 10)] ?? '';
          else if (t === 'inlineStr') v = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
          else if (t === 'b') v = v === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'e') v = '';
          else if (v !== '' && dateXf.has(s)) v = serialToStr(v);
          if (v === '' && ref && links[ref]) v = links[ref];
          arr[ci] = v; if (ci + 1 > maxC) maxC = ci + 1;
        }
      }
      const out = [];
      for (let i = 0; i < rows.length; i++) { const r = rows[i] || []; const o = []; for (let j = 0; j < maxC; j++) o.push(r[j] == null ? '' : String(r[j])); out.push(o); }
      while (out.length && out[out.length - 1].every((x) => x === '')) out.pop();
      sheets.push({ name, rows: out });
    }
    if (!sheets.length) throw new Error('مفيش صفحات في الملف');
    return sheets;
  }
  function parseCsv(text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const first = text.split(/\r?\n/, 1)[0];
    const cnt = (ch) => (first.match(new RegExp('\\' + ch, 'g')) || []).length;
    const delim = [',', ';', '\t'].map((d) => [d, cnt(d)]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cur); cur = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
      else cur += ch;
    }
    if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
    const w = Math.max(0, ...rows.map((r) => r.length));
    const out = rows.map((r) => { while (r.length < w) r.push(''); return r; });
    while (out.length && out[out.length - 1].every((x) => x === '')) out.pop();
    return [{ name: 'CSV', rows: out }];
  }
  async function parseFile(file) {
    const name = file.name; const lower = name.toLowerCase();
    const buf = await file.arrayBuffer();
    let sheets;
    if (lower.endsWith('.xlsx') || lower.endsWith('.xlsm')) sheets = await parseXlsx(buf);
    else if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.tsv')) sheets = parseCsv(new TextDecoder('utf-8').decode(buf));
    else if (lower.endsWith('.xls')) throw new Error('صيغة xls القديمة مش مدعومة. احفظ الملف كـ xlsx أو csv من إكسيل.');
    else throw new Error('نوع الملف مش مدعوم (xlsx / csv)');
    return { name, sheets };
  }
  g.KTables = { parseFile, parseXlsx, parseCsv };
})(typeof window !== 'undefined' ? window : globalThis);
