/* KAM – reading a fund statement (UAP) from a PDF, totals by month, and the check against the members' savings.
   No libraries: a small PDF text reader (text PDFs only – not scans), then a tolerant statement parser.
   The parser guesses each line's kind (deposit, interest, withdrawal); the admin can correct any line before anything is saved.
   Pure functions – tested in node (tests/test_calc.mjs) on made-up statements. */

/* ---------------------------------------------------------------- PDF → lines of text */
const _lat = u8 => { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return s; };
const _bytes = s => { const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 255; return u; };
async function _inflate(u8) {
  const ds = new DecompressionStream("deflate"), w = ds.writable.getWriter(); w.write(u8).catch(() => {}); w.close().catch(() => {});
  const r = ds.readable.getReader(), parts = []; let n = 0;
  for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); n += value.length; }
  const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out;
}
function _a85(s) {
  s = s.replace(/\s+/g, ""); if (s.startsWith("<~")) s = s.slice(2); const end = s.indexOf("~>"); if (end >= 0) s = s.slice(0, end);
  const out = []; let g = [];
  for (const ch of s) {
    if (ch === "z" && !g.length) { out.push(0, 0, 0, 0); continue; }
    g.push(ch.charCodeAt(0) - 33);
    if (g.length === 5) { let v = 0; for (const d of g) v = v * 85 + d; out.push((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255); g = []; }
  }
  if (g.length > 1) { const k = g.length; while (g.length < 5) g.push(84); let v = 0; for (const d of g) v = v * 85 + d; const b = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255]; out.push(...b.slice(0, k - 1)); }
  return Uint8Array.from(out);
}
/* the text of a dictionary value: balanced << >> or [ ] starting at i */
function _balanced(s, i) {
  const open = s.slice(i, i + 2) === "<<" ? ["<<", ">>"] : s[i] === "[" ? ["[", "]"] : null; if (!open) return null;
  let d = 0, j = i;
  while (j < s.length) {
    if (s.startsWith(open[0], j)) { d++; j += open[0].length; } else if (s.startsWith(open[1], j)) { d--; j += open[1].length; if (!d) return s.slice(i, j); } else j++;
  }
  return null;
}
function _val(dict, key) {                         /* "/Key value" → { ref } | { text } | null */
  const m = new RegExp("/" + key + "(?![A-Za-z0-9])\\s*").exec(dict); if (!m) return null;
  const i = m.index + m[0].length, r = /^(\d+)\s+\d+\s+R\b/.exec(dict.slice(i, i + 40)); if (r) return { ref: Number(r[1]) };
  const b = _balanced(dict, i); if (b) return { text: b };
  const w = /^\/?[^\s/<>\[\]]+/.exec(dict.slice(i)); return w ? { text: w[0] } : null;
}
const _refs = t => [...String(t).matchAll(/(\d+)\s+\d+\s+R\b/g)].map(x => Number(x[1]));

async function _readObjects(u8) {
  const s = _lat(u8), objs = new Map(), re = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  const starts = []; while ((m = re.exec(s))) starts.push({ num: Number(m[1]), at: m.index + m[0].length });
  for (let k = 0; k < starts.length; k++) {
    const { num, at } = starts[k], stop = k + 1 < starts.length ? starts[k + 1].at : s.length, endobj = s.indexOf("endobj", at), end = endobj >= 0 && endobj < stop ? endobj : stop;
    const body = s.slice(at, end), si = body.search(/stream\r?\n/);
    let dict = body, data = null;
    if (si >= 0 && /^\s*<<[\s\S]*>>\s*$/.test(body.slice(0, si))) {
      dict = body.slice(0, si);
      let from = si + body.slice(si).indexOf("\n") + 1, to = body.lastIndexOf("endstream"); if (to < 0) to = body.length;
      let raw = _bytes(body.slice(from, to).replace(/\r?\n$/, ""));
      const filt = (_val(dict, "Filter") || {}).text || "";
      try {
        if (/ASCII85Decode/.test(filt)) raw = _a85(_lat(raw));
        if (/FlateDecode/.test(filt)) raw = await _inflate(raw);
        else if (/LZWDecode|DCTDecode|CCITTFax|JBIG2|JPX/.test(filt)) raw = null;
      } catch { raw = null; }
      data = raw;
    }
    objs.set(num, { dict, data });
    if (data && /\/Type\s*\/ObjStm/.test(dict)) {                      /* objects packed inside a stream */
      const n = Number((_val(dict, "N") || {}).text), first = Number((_val(dict, "First") || {}).text), t = _lat(data);
      const hd = t.slice(0, first).trim().split(/\s+/).map(Number);
      for (let q = 0; q < n && q * 2 + 1 < hd.length; q++) {
        const o = first + hd[q * 2 + 1], o2 = q + 1 < n ? first + hd[q * 2 + 3] : t.length; objs.set(hd[q * 2], { dict: t.slice(o, o2), data: null });
      }
    }
  }
  return objs;
}

function _cmap(text) {                              /* ToUnicode: code → text, and the code width in bytes */
  const map = new Map(); let width = 0;
  const cs = /begincodespacerange\s*<([0-9A-Fa-f]+)>/.exec(text); if (cs) width = cs[1].length / 2;
  const u16 = h => { let o = ""; for (let i = 0; i + 3 < h.length + 1; i += 4) o += String.fromCharCode(parseInt(h.slice(i, i + 4), 16)); return o; };
  for (const blk of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const x of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g)) { map.set(parseInt(x[1], 16), u16(x[2])); if (!width) width = x[1].length / 2; }
  for (const blk of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const x of blk[1].matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<[0-9A-Fa-f]+>|\[[^\]]*\])/g)) {
      const a = parseInt(x[1], 16), b = parseInt(x[2], 16); if (!width) width = x[1].length / 2;
      if (x[3][0] === "[") { const l = [...x[3].matchAll(/<([0-9A-Fa-f]+)>/g)]; for (let c = a; c <= b && c - a < l.length; c++) map.set(c, u16(l[c - a][1])); }
      else { const h = x[3].slice(1, -1), base = parseInt(h, 16), len = h.length; for (let c = a; c <= b && c - a < 70000; c++) map.set(c, u16((base + c - a).toString(16).padStart(len, "0"))); }
    }
  }
  return { map, width: width || 1 };
}

function _mul(a, b) { return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]]; }

/* the text items of one content stream: { x, y, text, size } */
function _contentItems(src, fonts) {
  const items = []; let i = 0;
  const stack = [], gstack = []; let ctm = [1, 0, 0, 1, 0, 0], tm = [1, 0, 0, 1, 0, 0], tlm = [1, 0, 0, 1, 0, 0], font = null, size = 10, lead = 0;
  const ws = c => c === " " || c === "\n" || c === "\r" || c === "\t" || c === "\f" || c === "\0";
  const delim = c => "()<>[]{}/%".includes(c) || ws(c);
  const decode = raw => {                           /* raw = byte string of a PDF string */
    const f = fonts && fonts[font];
    if (f && f.map.size) { let o = ""; const w = f.width; for (let k = 0; k + w <= raw.length; k += w) { let c = 0; for (let q = 0; q < w; q++) c = c * 256 + raw.charCodeAt(k + q); o += f.map.has(c) ? f.map.get(c) : (w === 1 ? String.fromCharCode(c) : ""); } return o; }
    return raw;
  };
  const place = (text, shift) => {
    if (!text.trim()) { tm = _mul([1, 0, 0, 1, text.length * size * 0.28, 0], tm); return; }
    const p = _mul(tm, ctm); items.push({ x: p[4], y: p[5], text, size: Math.abs(size * (p[3] || 1)) || 10 });
    tm = _mul([1, 0, 0, 1, text.length * size * 0.5 - (shift || 0) / 1000 * size, 0], tm);
  };
  while (i < src.length) {
    const c = src[i];
    if (ws(c)) { i++; continue; }
    if (c === "%") { while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++; continue; }
    if (c === "(") {
      let d = 1, s = ""; i++;
      while (i < src.length && d) {
        const ch = src[i];
        if (ch === "\\") { const n = src[i + 1]; i += 2;
          if (n === "n") s += "\n"; else if (n === "r") s += "\r"; else if (n === "t") s += "\t"; else if (n === "b") s += "\b"; else if (n === "f") s += "\f";
          else if (n >= "0" && n <= "7") { let o = n; while (o.length < 3 && src[i] >= "0" && src[i] <= "7") o += src[i++]; s += String.fromCharCode(parseInt(o, 8) & 255); }
          else if (n === "\n") { /* line continuation */ } else if (n === "\r") { if (src[i] === "\n") i++; } else s += n;
          continue; }
        if (ch === "(") d++; else if (ch === ")") { d--; if (!d) { i++; break; } }
        s += ch; i++;
      }
      stack.push({ s }); continue;
    }
    if (c === "<" && src[i + 1] !== "<") { const j = src.indexOf(">", i); const h = src.slice(i + 1, j < 0 ? src.length : j).replace(/\s+/g, ""); let s = ""; for (let k = 0; k < h.length; k += 2) s += String.fromCharCode(parseInt((h.slice(k, k + 2) + "0").slice(0, 2), 16)); stack.push({ s }); i = (j < 0 ? src.length : j) + 1; continue; }
    if (c === "[") { stack.push({ open: true }); i++; continue; }
    if (c === "]") { const arr = []; while (stack.length && !(stack.at(-1) && stack.at(-1).open)) arr.unshift(stack.pop()); stack.pop(); stack.push({ arr }); i++; continue; }
    if (c === "<" || c === ">") { i += 2; continue; }
    if (c === "/") { let j = i + 1; while (j < src.length && !delim(src[j])) j++; stack.push({ name: src.slice(i + 1, j) }); i = j; continue; }
    let j = i; while (j < src.length && !delim(src[j])) j++; if (j === i) { i++; continue; }
    const tok = src.slice(i, j); i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(tok)) { stack.push({ n: parseFloat(tok) }); continue; }
    const nums = () => stack.filter(x => x.n !== undefined).map(x => x.n);
    const last = () => stack.at(-1) || {};
    switch (tok) {
      case "q": gstack.push(ctm.slice()); break;
      case "Q": if (gstack.length) ctm = gstack.pop(); break;
      case "cm": { const n = nums().slice(-6); if (n.length === 6) ctm = _mul(n, ctm); break; }
      case "BT": tm = [1, 0, 0, 1, 0, 0]; tlm = tm.slice(); break;
      case "Tf": { const nm = stack.filter(x => x.name !== undefined).at(-1), n = nums().at(-1); if (nm) font = nm.name; if (n !== undefined) size = n; break; }
      case "TL": { const n = nums().at(-1); if (n !== undefined) lead = n; break; }
      case "Td": case "TD": { const n = nums().slice(-2); if (n.length === 2) { if (tok === "TD") lead = -n[1]; tlm = _mul([1, 0, 0, 1, n[0], n[1]], tlm); tm = tlm.slice(); } break; }
      case "Tm": { const n = nums().slice(-6); if (n.length === 6) { tlm = n; tm = n.slice(); } break; }
      case "T*": tlm = _mul([1, 0, 0, 1, 0, -lead], tlm); tm = tlm.slice(); break;
      case "Tj": if (last().s !== undefined) place(decode(last().s)); break;
      case "'": case "\"": tlm = _mul([1, 0, 0, 1, 0, -lead], tlm); tm = tlm.slice(); if (last().s !== undefined) place(decode(last().s)); break;
      case "TJ": if (last().arr) {
        let text = "", shift = 0;
        for (const e of last().arr) { if (e.s !== undefined) text += decode(e.s); else if (e.n !== undefined) { if (e.n < -250) text += " "; shift += e.n; } }
        place(text, shift); } break;
      default: break;
    }
    if (!["q", "Q"].includes(tok)) stack.length = 0;
  }
  return items;
}

/* a PDF → lines: [{ page, y, cells: [{ x, text }] }] top to bottom */
async function pdfLines(u8) {
  if (_lat(u8.subarray(0, 8)).indexOf("%PDF") < 0) throw new Error("That is not a PDF file.");
  const objs = await _readObjects(u8), s5 = _lat(u8.subarray(0, Math.min(u8.length, 4096)));
  if (/\/Encrypt\b/.test(_lat(u8.subarray(Math.max(0, u8.length - 2048))) + s5)) throw new Error("This PDF is password-protected. Open it, print it to a new PDF without a password, and upload that.");
  const dictOf = n => (objs.get(n) || {}).dict || "";
  const inherited = (d, key) => { for (let g = 0; g < 8 && d; g++) { const v = _val(d, key); if (v) return v; const p = _val(d, "Parent"); d = p && p.ref ? dictOf(p.ref) : ""; } return null; };
  const pages = [...objs.entries()].filter(([, o]) => /\/Type\s*\/Page(?![A-Za-z])/.test(o.dict)).map(([n]) => n);
  const fontCache = new Map(), lines = [];
  const loadFont = async ref => {
    if (fontCache.has(ref)) return fontCache.get(ref);
    const d = dictOf(ref), tu = _val(d, "ToUnicode"); let f = { map: new Map(), width: 1 };
    if (tu && tu.ref && objs.get(tu.ref) && objs.get(tu.ref).data) f = _cmap(_lat(objs.get(tu.ref).data));
    else if (/\/Subtype\s*\/Type0/.test(d)) f = { map: new Map(), width: 2 };
    fontCache.set(ref, f); return f;
  };
  let pageNo = 0;
  for (const pn of pages) {
    const d = dictOf(pn); pageNo++;
    const res = inherited(d, "Resources"); let rdict = "";
    if (res) rdict = res.ref ? dictOf(res.ref) : res.text;
    const fonts = {}, fv = rdict ? _val(rdict, "Font") : null;
    if (fv) { const fd = fv.ref ? dictOf(fv.ref) : fv.text; for (const m of fd.matchAll(/\/([^\s/<>\[\]()]+)\s+(\d+)\s+\d+\s+R/g)) fonts[m[1]] = await loadFont(Number(m[2])); }
    const cv = _val(d, "Contents"); if (!cv) continue;
    const parts = cv.ref ? (objs.get(cv.ref) && objs.get(cv.ref).data ? [cv.ref] : _refs(dictOf(cv.ref))) : _refs(cv.text);
    const src = parts.map(r => objs.get(r) && objs.get(r).data ? _lat(objs.get(r).data) : "").join("\n");
    const items = _contentItems(src, fonts).filter(it => it.text.trim());
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of items) { const r = rows.find(r => Math.abs(r.y - it.y) <= Math.max(2, it.size * 0.35)); if (r) r.items.push(it); else rows.push({ y: it.y, items: [it] }); }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows) {
      r.items.sort((a, b) => a.x - b.x); const cells = [];
      for (const it of r.items) { const p = cells.at(-1); if (p && it.x - p.end < it.size * 0.45) { p.text += (it.x - p.end > it.size * 0.15 ? " " : "") + it.text; p.end = it.x + it.text.length * it.size * 0.5; } else cells.push({ x: it.x, text: it.text, end: it.x + it.text.length * it.size * 0.5 }); }
      lines.push({ page: pageNo, y: r.y, cells: cells.map(c => ({ x: c.x, text: c.text.replace(/\s+/g, " ").trim() })).filter(c => c.text) });
    }
  }
  const got = lines.filter(l => l.cells.length);
  if (!got.length) throw new Error("No text found in this PDF – it may be a scan or a picture. Download the statement again as a text PDF from the UAP portal.");
  return got;
}

/* ---------------------------------------------------------------- lines → statement rows */
const _MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const _AMT = /^\(?[-+]?\d{1,3}(?:,\d{3})+(?:\.\d+)?\)?(?:\s?(?:CR|DR|Cr|Dr))?$|^\(?[-+]?\d+(?:\.\d{1,2})?\)?(?:\s?(?:CR|DR|Cr|Dr))?$/;
const _isAmount = t => _AMT.test(t.trim()) && !(/^\d{9,}$/.test(t.trim()));
const _amount = t => { const neg = /^\(.*\)$/.test(t.trim()) || /^-/.test(t.trim()), v = parseFloat(t.replace(/[^\d.]/g, "")) || 0; return neg ? -v : v; };

function _dateIn(text, dmy) {                     /* → "YYYY-MM-DD" | "" for the first date in the text */
  let m = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(text); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4}|\d{2})\b/.exec(text);
  if (m) { let a = Number(m[1]), b = Number(m[2]), y = Number(m[3]); if (y < 100) y += 2000; const d = dmy ? a : b, mo = dmy ? b : a; if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`; }
  m = /\b(\d{1,2})[ \-]([A-Za-z]{3,9})\.?,?[ \-](\d{4}|\d{2})\b/.exec(text);
  if (m) { const mo = _MON[m[2].toLowerCase()] || _MON[m[2].slice(0, 3).toLowerCase()]; if (mo) { let y = Number(m[3]); if (y < 100) y += 2000; return `${y}-${String(mo).padStart(2, "0")}-${String(Number(m[1])).padStart(2, "0")}`; } }
  return "";
}
const _lineText = l => l.cells.map(c => c.text).join("  ");
function _dayFirst(lines) {
  let dm = 0, md = 0;
  for (const l of lines) { const m = /\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/.exec(_lineText(l)); if (m) { if (Number(m[1]) > 12) dm++; if (Number(m[2]) > 12) md++; } }
  return !(md > 0 && dm === 0);
}
/* what kind of money movement a line is, from its words: "deposit" | "interest" | "withdrawal" */
function guessKind(desc, credit) {
  const d = String(desc).toLowerCase();
  if (credit) return /interest|\bint\.?\b|dividend|bonus|profit/.test(d) ? "interest" : "deposit";
  return "withdrawal";
}
const UAP_KINDS = { deposit: "Deposit", interest: "Interest", withdrawal: "Withdrawal", ignore: "Ignore" };

function parseStatement(lines) {
  const dmy = _dayFirst(lines), rows = [], warnings = []; let prev = null, opening = null, closing = null, headCols = null;
  for (const l of lines) {
    const text = _lineText(l), low = text.toLowerCase();
    const hc = l.cells.filter(c => /^(debit|debits|withdrawals?|credit|credits|deposits?|balance|amount|paid out|paid in|money out|money in)$/i.test(c.text));
    if (hc.length >= 2 && !_dateIn(text, dmy)) { headCols = hc.map(c => ({ x: c.x, name: c.text.toLowerCase() })); continue; }
    const date = _dateIn(l.cells.slice(0, 3).map(c => c.text).join(" "), dmy);
    const amtCells = l.cells.filter(c => _isAmount(c.text) && !(date && _dateIn(c.text, dmy)));
    const desc = l.cells.filter(c => !_isAmount(c.text) && !(date && _dateIn(c.text, dmy) && c.text.length < 14)).map(c => c.text).join(" ").replace(/\s+/g, " ").trim();
    if (/brought forward|opening balance|balance b\/f|b\/f|previous balance/.test(low) && amtCells.length) { const v = _amount(amtCells.at(-1).text); if (opening === null) opening = v; else if (prev !== null && Math.abs(prev - v) > 1) warnings.push(`Page ${l.page}: the balance brought forward (${v.toLocaleString("en-US")}) is not the balance at the end of the previous page (${prev.toLocaleString("en-US")}) – a line may be missing.`); prev = v; continue; }
    if (/closing balance|balance c\/f|carried forward|c\/f/.test(low) && amtCells.length) { closing = _amount(amtCells.at(-1).text); continue; }
    if (!date || !amtCells.length) continue;
    if (/total|summary|page \d/.test(low) && !/interest|deposit/.test(low)) continue;
    let amount = 0, balance = null, credit = null, how = "";
    const vals = amtCells.map(c => ({ v: _amount(c.text), x: c.x, t: c.text }));
    if (vals.length >= 2) {
      balance = vals.at(-1).v; const rest = vals.slice(0, -1);
      const nz = rest.filter(r => r.v !== 0); const t = (nz.length ? nz : rest)[0]; amount = Math.abs(t.v);
      if (prev !== null && Math.abs(balance - prev) > 0.5 && Math.abs(Math.abs(balance - prev) - amount) <= 1) { credit = balance > prev; how = "balance"; }
      if (credit === null && headCols) { const col = headCols.reduce((b, c) => Math.abs(c.x - t.x) < Math.abs(b.x - t.x) ? c : b); if (/debit|withdraw|paid out|money out/.test(col.name)) credit = false; else if (/credit|deposit|paid in|money in/.test(col.name)) credit = true; if (credit !== null) how = "column"; }
      if (credit === null && /CR|DR/i.test(t.t)) { credit = /CR/i.test(t.t); how = "label"; }
      if (credit !== null && how !== "balance" && prev !== null && Math.abs((credit ? prev + amount : prev - amount) - balance) > 1) warnings.push(`${date}: the balance does not follow from the previous line – check “${desc || "line"}”.`);
    } else {
      const t = vals[0]; amount = Math.abs(t.v);
      if (t.v < 0) credit = false;
      else if (headCols) { const col = headCols.reduce((b, c) => Math.abs(c.x - t.x) < Math.abs(b.x - t.x) ? c : b); if (/debit|withdraw|paid out|money out/.test(col.name)) credit = false; else if (/credit|deposit|paid in|money in/.test(col.name)) credit = true; }
      if (credit === null && /CR|DR/i.test(t.t)) credit = /CR/i.test(t.t);
    }
    if (credit === null) credit = !/withdraw|debit|charge|\btax\b|\bfee\b|transfer out|payment to/i.test(desc);
    if (amount === 0 && balance === null) continue;
    if (balance !== null) prev = balance; else if (prev !== null) prev += credit ? amount : -amount;
    rows.push({ date, month: date.slice(0, 7), desc, amount, credit, balance, kind: guessKind(desc, credit), page: l.page });
  }
  if (!rows.length) warnings.push("No dated lines with amounts were found. This statement's layout may need to be taught to KAM – send a copy with the names and amounts blanked out.");
  return { rows, opening, closing, warnings };
}

/* ---------------------------------------------------------------- totals by month and the reconciliation */
function uapMonths(st) {
  const by = new Map();
  for (const r of st.rows) {
    if (!by.has(r.month)) by.set(r.month, { month: r.month, deposits: 0, interest: 0, withdrawals: 0, rows: [], closing: null });
    const m = by.get(r.month); m.rows.push(r);
    if (r.kind === "deposit") m.deposits += r.amount; else if (r.kind === "interest") m.interest += r.amount; else if (r.kind === "withdrawal") m.withdrawals += r.amount;
    if (r.balance !== null) m.closing = r.balance;
  }
  const out = [...by.values()].sort((a, b) => a.month < b.month ? -1 : 1);
  let prev = st.opening;                                      /* the statement adds up: opening + deposits + interest − withdrawals = closing */
  for (const m of out) { m.open = prev; m.check = m.closing !== null && prev !== null ? Math.round(prev + m.deposits + m.interest - m.withdrawals - m.closing) : null; if (m.closing !== null) prev = m.closing; }
  return out;
}
/* compare each statement month with what KAM holds; db = buildDb(...) */
function uapReconcile(db, months) {
  return months.map(m => {
    const sav = db.tx.filter(t => t.month === m.month && t.kind === "savings"), wd = db.tx.filter(t => t.month === m.month && t.kind === "withdrawal");
    const recSav = sav.reduce((s, t) => s + t.amount, 0), recWd = wd.reduce((s, t) => s + t.amount, 0), f = db.fund.find(x => x.month === m.month && !x.opening);
    /* line up statement deposits with recorded savings of the same amount, to show what is on one side only */
    const left = sav.slice(), onlyStatement = [];
    for (const r of m.rows.filter(r => r.kind === "deposit")) { const k = left.findIndex(t => Math.abs(t.amount - r.amount) < 0.5); if (k >= 0) left.splice(k, 1); else onlyStatement.push(r); }
    return { ...m, recordedSavings: recSav, depositDiff: Math.round(m.deposits - recSav), recordedWithdrawals: recWd, withdrawalDiff: Math.round(m.withdrawals - recWd),
      fund: f || null, interestInKam: f ? f.interest : null, interestDiff: Math.round(m.interest - (f ? f.interest : 0)), onlyStatement, onlyKam: left };
  });
}
async function readStatementPdf(u8) {
  const lines = await pdfLines(u8), st = parseStatement(lines);
  return st;
}
if (typeof module !== "undefined") module.exports = { ...(module.exports || {}), pdfLines, parseStatement, uapMonths, uapReconcile, guessKind, readStatementPdf, UAP_KINDS };
