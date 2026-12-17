// Makes a MADE-UP fund statement as a PDF, for the tests only (no real names or amounts).
// Usage: node tests/uap_fixture.mjs out.pdf [plain|hex|a85]
import fs from "node:fs";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

export const LINES = [   // [date, description, debit, credit, balance]
  ["01/09/2026", "Balance brought forward", "", "", "1,000,000"],
  ["03/09/2026", "Deposit group savings", "", "1,500,000", "2,500,000"],
  ["10/09/2026", "Deposit group savings", "", "1,000,000", "3,500,000"],
  ["30/09/2026", "Interest credited", "", "52,000", "3,552,000"],
  null,   // page break
  ["01/10/2026", "Balance brought forward", "", "", "3,552,000"],
  ["05/10/2026", "Withdrawal loan disbursement", "500,000", "", "3,052,000"],
  ["12/10/2026", "Deposit group savings", "", "800,000", "3,852,000"],
  ["31/10/2026", "Interest credited", "", "48,000", "3,900,000"],
];
const COLS = { date: 40, desc: 120, debit: 380, credit: 450, balance: 540 };   // right edges of the number columns

export function buildPdf(mode = "plain") {
  const size = 9, w = s => s.length * size * 0.5;
  const pages = [[]]; let y = 760;
  const put = (x, text) => { pages.at(-1).push({ x, y, text }); };
  const header = () => { y = 790; put(40, "FUND STATEMENT - MADE-UP TEST DATA"); y = 760; put(COLS.date, "Date"); put(COLS.desc, "Description"); put(COLS.debit - 30, "Debit"); put(COLS.credit - 30, "Credit"); put(COLS.balance - 40, "Balance"); y = 740; };
  header();
  for (const l of LINES) {
    if (!l) { pages.push([]); header(); continue; }
    put(COLS.date, l[0]); put(COLS.desc, l[1]);
    if (l[2]) put(COLS.debit - w(l[2]), l[2]); if (l[3]) put(COLS.credit - w(l[3]), l[3]); put(COLS.balance - w(l[4]), l[4]);
    y -= 16;
  }
  const chars = new Map(); const code = c => { if (!chars.has(c)) chars.set(c, chars.size + 1); return chars.get(c); };
  const esc = s => s.replace(/[\\()]/g, m => "\\" + m);
  const content = items => items.map(it => {
    const body = mode === "hex" ? "<" + [...it.text].map(c => code(c).toString(16).padStart(4, "0")).join("") + ">" : "(" + esc(it.text) + ")";
    return `BT /F1 ${size} Tf 1 0 0 1 ${it.x.toFixed(2)} ${it.y} Tm ${body} Tj ET`;
  }).join("\n");
  const objs = []; const add = s => { objs.push(s); return objs.length; };
  const streams = pages.map(p => content(p));
  const cmap = () => { let t = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange\n<0000> <FFFF>\nendcodespacerange\n"; const e = [...chars]; t += `${e.length} beginbfchar\n` + e.map(([c, k]) => `<${k.toString(16).padStart(4, "0")}> <${c.charCodeAt(0).toString(16).padStart(4, "0")}>`).join("\n") + "\nendbfchar\nendcmap end end"; return t; };
  const bin = []; let pos = 0; const out = []; const push = b => { const buf = Buffer.isBuffer(b) ? b : Buffer.from(b, "latin1"); out.push(buf); pos += buf.length; };
  const offs = []; const obj = (n, dict, data) => { offs[n] = pos; push(`${n} 0 obj\n`); if (data) { push(`<< ${dict} /Length ${data.length} >>\nstream\n`); push(data); push("\nendstream\nendobj\n"); } else push(`${dict}\nendobj\n`); };
  push("%PDF-1.4\n");
  const nPages = pages.length, fontN = 3 + nPages * 2, cmapN = fontN + 1;
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${nPages} /Kids [${pages.map((_, i) => `${3 + i * 2} 0 R`).join(" ")}] /Resources << /Font << /F1 ${fontN} 0 R >> >> /MediaBox [0 0 595 842] >>`);
  pages.forEach((_, i) => {
    obj(3 + i * 2, `<< /Type /Page /Parent 2 0 R /Contents ${4 + i * 2} 0 R >>`);
    let d = zlib.deflateSync(Buffer.from(streams[i], "latin1")), f = "/Filter /FlateDecode";
    if (mode === "a85") { f = "/Filter [/ASCII85Decode /FlateDecode]"; d = Buffer.from(a85(d) + "~>", "latin1"); }
    obj(4 + i * 2, f, d);
  });
  if (mode === "hex") { obj(fontN, `<< /Type /Font /Subtype /Type0 /BaseFont /Made /Encoding /Identity-H /ToUnicode ${cmapN} 0 R >>`); obj(cmapN, "/Filter /FlateDecode", zlib.deflateSync(cmap())); }
  else obj(fontN, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const last = mode === "hex" ? cmapN : fontN, xref = pos;
  push(`xref\n0 ${last + 1}\n0000000000 65535 f \n` + Array.from({ length: last }, (_, i) => String(offs[i + 1]).padStart(10, "0") + " 00000 n \n").join(""));
  push(`trailer\n<< /Size ${last + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return Buffer.concat(out);
}
function a85(buf) {
  let s = ""; for (let i = 0; i < buf.length; i += 4) {
    const n = Math.min(4, buf.length - i); let v = 0; for (let k = 0; k < 4; k++) v = v * 256 + (k < n ? buf[i + k] : 0);
    if (n === 4 && v === 0) { s += "z"; continue; }
    const d = []; for (let k = 0; k < 5; k++) { d.unshift(v % 85); v = Math.floor(v / 85); } s += d.slice(0, n + 1).map(x => String.fromCharCode(x + 33)).join("");
  } return s;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { fs.writeFileSync(process.argv[2] || "uap-test.pdf", buildPdf(process.argv[3] || "plain")); }
