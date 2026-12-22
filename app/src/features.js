/* KAM 1.4 – History, closing a month, data folder updates, Help, ▶ Present, What's new, receipts, backups, Excel export, PDF.
   Declarations only; main.js wires the buttons and runs the start code. */

/* ---------------------------------------------------------------- one-click data folder updates (as in Horizons: never changes existing notes,
   only adds what a new version needs – missing settings and folders) */
const STRUCTURE_VERSION = 5;
const STRUCTURE = [
  { v: 2, what: "Amounts shown as plain numbers (Settings › How amounts are shown)", settings: { amount_display: "numbers" } },
  { v: 2, what: "A History folder that logs every change", folder: "history" },
  { v: 2, what: "An archive folder: deleted notes go there and can be restored", folder: "archive/deleted" },
  { v: 2, what: "A folder for closed months", folder: "closed months" },
  { v: 3, what: "A setting for the Gmail account that sends the personal statements (Settings › Gmail account for statements)", settings: { mail_account: "" } },
  { v: 4, what: "A folder for the milestones of plans and projects", folder: "milestones" },
  { v: 5, what: "Folders for the meeting calendar and for investments (stocks, assets, income and costs, prices), and settings for online share prices", folder: "meetings/calendar", settings: { quote_provider: "", quote_key: "" } },
  { v: 5, what: "A folder for investments", folder: "investments" },
];
const structureVersion = () => num(db && db.settings.structure_version) || 1;
function structureBanner() {
  if (!db || store.demo || !settingsNote() || structureVersion() >= STRUCTURE_VERSION) return "";
  const todo = STRUCTURE.filter(x => x.v > structureVersion());
  return `<div class="banner warn noprint" id="structBanner"><b>This data folder can be updated for KAM ${APP.version}.</b> It adds:<ul>${todo.map(x => `<li>${esc(x.what)}</li>`).join("")}</ul>
  <span class="muted small">Nothing already in the folder is changed.</span><div class="row"><button class="primary" id="structUpdate" title="Add what this version needs to the data folder">Update the data folder</button></div></div>`;
}
async function applyStructure() {
  const todo = STRUCTURE.filter(x => x.v > structureVersion()), s = settingsNote(), add = {};
  for (const x of todo) {
    for (const [k, v] of Object.entries(x.settings || {})) if (s.props[k] === undefined || s.props[k] === "") add[k] = v;
    if (x.folder) await dirFor(x.folder, true);
  }
  await saveNote(s, { ...add, structure_version: STRUCTURE_VERSION });
}

/* ---------------------------------------------------------------- History: every create / change / delete, one note per month */
function describeNote(n) {
  const p = n.props || {};
  switch (n.type) {
    case "transaction": return `${KINDS[p.kind] || p.kind} ${money(p.amount)}${p.member ? " · " + mName(db.memberCode(p.member)) : ""} · ${p.date}`;
    case "fund": return `Fund statement ${p.month}${p.interest !== undefined ? " · interest " + money(p.interest) : ""}`;
    case "member": return `Member ${p.title || n.name} (${p.code || ""})`;
    case "loan": return `Loan ${p.code || n.name}${p.member ? " · " + mName(db.memberCode(p.member)) : ""} · ${money(p.amount)}`;
    case "settings": return "Settings";
    case "close": return `Month ${p.month} closed`;
    default: return `${n.type} · ${p.title || n.name}`;
  }
}
const monthOfNote = n => { const p = n.props || {}; return n.type === "transaction" ? String(p.date || "").slice(0, 7) : n.type === "fund" ? String(p.month || "") : ""; };
async function logHistory(action, n, before) {
  if (!db || ["history", "report"].includes(n.type)) return;
  if (action === "Changed" && n.type === "settings" && before && JSON.stringify({ ...before.props, modified: 0 }) === JSON.stringify({ ...n.props, modified: 0 }) && before.body === n.body) return;
  const now = nowISO(), mk = now.slice(0, 7), who = db.settings.admin ? `${mName(db.settings.admin)}` : "the admin";
  const nm = monthOfNote(n), flag = nm && closedMonths().has(nm) && n.type !== "close" ? " · ⚠ in a closed month" : "";
  const line = `- ${now.slice(0, 16).replace("T", " ")} · ${who} · ${action} · ${describeNote(n)}${flag} · ${n.path}`;
  const h = notesOf("history").find(x => x.props.month === mk);
  if (h) await saveNote(h, {}, (h.body ? h.body + "\n" : "") + line);
  else await createNote("history", { month: mk, title: "History" }, line);
}
store.hook = logHistory;
function historyLines() {
  return notesOf("history").flatMap(h => String(h.body || "").split(/\r?\n/).filter(l => l.startsWith("- ")).map(l => { const p = l.slice(2).split(" · "); return { when: p[0], who: p[1], action: p[2], what: p.slice(3, -1).join(" · "), path: p.at(-1), flagged: l.includes("⚠") }; }))
    .sort((a, b) => b.when.localeCompare(a.when));
}
function pageHistory() {
  const all = historyLines(), months = [...new Set(all.map(x => x.when.slice(0, 7)))], q = view.histQ.toLowerCase();
  const list = all.filter(x => (!view.histMonth || x.when.startsWith(view.histMonth)) && (!q || `${x.who} ${x.action} ${x.what}`.toLowerCase().includes(q)));
  return `<h1>History</h1><p>Every change saved in KAM – who made it, what and when. Kept in the data folder, so it travels with the handover.</p>
  <div class="row noprint"><input type="search" id="histQ" value="${esc(view.histQ)}" placeholder="Search – a name, savings, loan…" title="Show only lines with these words"><select id="histMonth" title="Only one month"><option value="">All months</option>${months.map(m => `<option ${m === view.histMonth ? "selected" : ""}>${m}</option>`).join("")}</select></div>
  ${list.length ? tbl(["When", "Who", "What happened", ""], list.slice(0, 500).map(x => tr([esc(x.when), esc(x.who), `<b>${esc(x.action)}</b> · ${esc(x.what)}`, x.flagged ? `<span class="tag warn" title="Changed after the month was closed">closed month</span>` : ""], x.flagged ? "flag" : ""))) : `<p class="muted">Nothing yet – changes appear here as they are saved.</p>`}`;
}

/* ---------------------------------------------------------------- closing a month */
const closedMonths = () => new Set(notesOf("close").map(n => String(n.props.month || "")));
function closeMonthDialog(mk) {
  const txs = db.tx.filter(t => t.month === mk), fund = db.fund.find(f => f.month === mk && !f.opening), cs = checks(db, alloc).filter(c => c.level === "err");
  const ok = c => `<span class="tag ${c ? "ok" : "warn"}">${c ? "✓" : "check"}</span>`;
  $("dlgBody").innerHTML = `<h2 style="margin-top:0">Close ${MONTHS_LONG[Number(mk.slice(5)) - 1]} ${mk.slice(0, 4)}?</h2>
  <p>Close a month once its payments and the fund statement are checked against the bank, mobile money and UAP statements. Later changes in a closed month ask first and are flagged in History.</p>
  <ul><li>${ok(txs.length)} ${txs.length} payment${txs.length === 1 ? "" : "s"} recorded for the month</li><li>${ok(fund)} Fund statement ${fund ? "entered" : "not entered yet"}</li><li>${ok(!cs.length)} ${cs.length ? cs.length + " data problems (see Settings › Checks)" : "No data problems"}</li></ul>
  <div class="row"><button class="primary" id="doClose" title="Mark the month as closed">Close the month</button><button id="dlgCancel" title="Don't close">Cancel</button></div>`;
  $("dlg").showModal(); $("dlgCancel").onclick = () => $("dlg").close();
  $("doClose").onclick = () => guarded(async () => { await createNote("close", { month: mk, closed: todayISO(), by: db.settings.admin || "" }); $("dlg").close(); refreshDb(); render(); status(`${MONTHS_LONG[Number(mk.slice(5)) - 1]} is closed.`); });
}
/* asked before a change lands in a closed month; true = go ahead */
function okToChangeClosed(mk) {
  if (!mk || !closedMonths().has(mk)) return true;
  return confirm(`${MONTHS_LONG[Number(mk.slice(5)) - 1]} ${mk.slice(0, 4)} is closed – its figures were checked. Change it anyway? The change is flagged in History.`);
}

/* ---------------------------------------------------------------- receipts to the member */
function receiptLinks(t) {
  const m = memberByCode(t.member); if (!m) return "";
  const text = `${db.settings.sacco_name || "SACCO"}: received ${money(t.amount)} – ${(KINDS[t.kind] || t.kind).toLowerCase()}${t.month ? ` for ${MONTHS_LONG[Number(t.month.slice(5)) - 1]} ${t.month.slice(0, 4)}` : ""} from ${m.name}${t.date ? ` (${t.date})` : ""}. Thank you!${amountNote() ? ` ${amountNote()}.` : ""}`;
  const phone = String(m.phone || "").replace(/[^\d]/g, "");
  return `<a class="btn" href="mailto:${encodeURIComponent(m.email || "")}?subject=${encodeURIComponent(`Receipt – ${db.settings.sacco_name || "SACCO"}`)}&body=${encodeURIComponent(text)}" title="${m.email ? "Email the receipt to " + esc(m.name) : "No email address – fill it in yourself"}">Email receipt</a>
  <a class="btn" href="https://wa.me/${phone}?text=${encodeURIComponent(text)}" target="_blank" rel="noopener" title="${phone ? "WhatsApp the receipt to " + esc(m.name) : "Opens WhatsApp – choose " + esc(m.name)}">WhatsApp receipt</a>`;
}
function receiptDialog(t) {
  $("dlgBody").innerHTML = `<h2 style="margin-top:0">Receipt for ${esc(mName(t.member))}</h2><p>${esc(KINDS[t.kind] || t.kind)} ${money(t.amount)} · ${esc(t.date)}</p><div class="row">${receiptLinks(t)}<button id="dlgCancel" title="Close">Close</button></div>`;
  $("dlg").showModal(); $("dlgCancel").onclick = () => $("dlg").close();
}

/* ---------------------------------------------------------------- backup */
const backupAge = () => { const d = db.settings.last_backup; return d ? Math.round((Date.now() - Date.parse(d + "T12:00:00")) / 864e5) : Infinity; };
async function downloadBackup(kind) {
  const n = await handoverZip(kind === "handover" ? "handover" : "backup");
  const s = settingsNote(); if (s && !store.demo) { await saveNote(s, { last_backup: todayISO() }); refreshDb(); render(); }
  status(`${kind === "handover" ? "Handover" : "Backup"} zip downloaded (${n} files). Keep it somewhere safe.`);
}

/* ---------------------------------------------------------------- Excel export: a real .xlsx made here (no library) */
function xlsxBlob(sheets) {
  const enc = new TextEncoder(), x = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const col = i => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const names = sheets.map((sh, i) => (sh.name.replace(/[\[\]:*?\/\\]/g, " ").slice(0, 31)) || `Sheet${i + 1}`);
  const sheetXml = sh => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${(sh.rows[0] || []).map((_, i) => `<col min="${i + 1}" max="${i + 1}" width="${i === 0 ? 30 : 15}" customWidth="1"/>`).join("")}</cols><sheetData>${sh.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = `${col(ci)}${ri + 1}`, st = ri === 0 || (sh.bold && sh.bold.includes(ri)) ? ' s="1"' : "";
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number" && isFinite(v)) return `<c r="${ref}"${st}><v>${v}</v></c>`;
    return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${x(v)}</t></is></c>`; }).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const files = [
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`],
    ["_rels/.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="3" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`],
    ...sheets.map((sh, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(sh)]),
  ];
  return makeZip(files.map(([name, s]) => ({ name, data: enc.encode(s) })));
}
function exportSheets() {
  const asOf = repMonthKey(), mn = c => mName(c), years = dataYears(db);
  const sheets = [{ name: "Members", rows: [["Name", "Code", "Short name", "Status", "Role", "Country", "City", "Time zone", "Email", "Phone", "Monthly target", "Annual target", "Joined"],
    ...db.members.map(m => [m.name, m.code, sName(m.code), m.status || "", m.role || "", m.country || "", m.city || "", m.timezone || "", m.email || "", m.phone || "", num(m.monthly_target), num(m.annual_target), m.joined || ""])] },
  { name: "Payments", rows: [["Date", "Member", "Code", "Kind", "Amount", "Loan", "Project", "Reference", "Source"], ...db.tx.map(t => [t.date, t.member ? mn(t.member) : "", t.member, KINDS[t.kind] || t.kind, t.amount, t.loan, t.project, t.ref, t.source])] }];
  for (const y of years) {
    const rows = [["Member / row", "B/F", ...MONTHS, `${y} total`, "Total"]], bold = [];
    for (const m of activeMembers(db)) { bold.push(rows.length); rows.push([`${m.name} (${m.code})`]); for (const r of receiptRows(m.code, y)) rows.push([r.label, r.bf, ...r.vals, r.year === null ? "" : r.year, r.total]); }
    const rs = receiptSummary(db, y); bold.push(rows.length); rows.push(["Receipt summary"]);
    for (const [k, l] of [["savings", "Total savings"], ["membership", "Total membership"], ["welfare", "Total welfare"], ["penalty", "Total penalties"], ["loan_interest", "Loan interest received"], ["loan_repayment", "Loan repayment"], ["investment_return", "Return on investment"], ["other_income", "Other income"], ["total", "Total collections"]])
      rows.push([l, "", ...rs.rows[k], rs.rows[k].reduce((a, b) => a + b, 0)]);
    sheets.push({ name: `Receipts ${y}`, rows, bold });
  }
  sheets.push({ name: "Fund", rows: [["Month", "Deposits", "Withdrawals", "Interest", "Monthly total", "Running total", "Opening balance"], ...fundRows(db).map(f => [f.month, f.deposits, f.withdrawals, f.interest, f.total, f.running, f.opening ? "yes" : ""])] });
  const ms = [...alloc.byMonth.keys()].sort();
  sheets.push({ name: "Interest shares", rows: [["Member", "Code", ...ms, "Total"], ...db.members.map(m => [m.name, m.code, ...ms.map(k => alloc.byMonth.get(k).get(m.code) || 0), interestOf(alloc, m.code)])] });
  sheets.push({ name: "Loans", rows: [["Member", "Loan", "Guarantor", "Applied", "Approved", "Paid out", "Amount", "Rate per month", "Months", "Purpose", "Status", "Repaid", "Outstanding", "Interest charged", "Interest paid"],
    ...db.loans.map(l => { const s = loanState(db, l, asOf); return [mn(l.member), l.code, l.guarantor ? mn(l.guarantor) : "", l.applied || "", l.approved || "", l.paid_out || "", l.amount, l.rate, l.months, l.purpose || "", s.status, s.repaid, s.outstanding, s.interestCharged, s.interestPaid]; })] });
  for (const y of years) sheets.push({ name: `Statements ${y}`, rows: [["Member", "Code", "Accumulated savings", "Membership", "Welfare", "Penalties", "Loan interest received", "Loan repayment", "Interest shared (year)", "Fund balance (end of year)", `Borrowing ${y}`, `Loan paid ${y}`, "Loan outstanding"],
    ...db.members.map(m => { const s = statement(db, alloc, m.code, y); return [m.name, m.code, s.savings, s.membership, s.welfare, s.penalties, s.loanInterest, s.loanRepayment, s.interestYear, s.fundBalance, s.borrowingYear, s.repaidYear, s.outstanding]; })] });
  sheets.push({ name: "Projects", rows: [["Project / activity", "Code", "Objective", "Committee", "Cost", "Progress %", "Start", "End", "Comment"], ...db.projects.map(p => [p.title, p.code || "", linkName(p.objective), p.committee || "", num(p.cost), num(p.progress), p.start || "", p.end || "", p.comment || ""])] });
  sheets.push({ name: "Objectives", rows: [["Objective", "Code", "Measure"], ...db.objectives.map(o => [o.title, o.code || "", o.measure || ""])] });
  sheets.push({ name: "Meetings", rows: [["Date", "Meeting", "Attendees", "Notes"], ...db.meetings.map(m => [m.date || "", m.title || "", asList(m.attendees).map(a => mn(db.memberCode(a))).join(", "), String(m.note.body || "")])] });
  return sheets;
}
function exportXlsx() {
  const blob = xlsxBlob(exportSheets()), a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = `KAM-export-${todayISO()}.xlsx`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  status("Excel file downloaded – it opens in Excel, Google Sheets and LibreOffice.");
}

/* ---------------------------------------------------------------- PDF: a clean A4 page, saved from the print window */
function printArea(html) {
  if (printArea.busy) return; printArea.busy = true;
  let a = $("printArea"); if (!a) { a = document.createElement("div"); a.id = "printArea"; document.body.appendChild(a); }
  a.innerHTML = html; document.body.classList.add("printarea");
  const done = () => { document.body.classList.remove("printarea"); window.removeEventListener("afterprint", done); printArea.busy = false; };
  window.addEventListener("afterprint", done); setTimeout(() => { window.print(); setTimeout(done, 500); }, 50);
}
function pdfUpdate() {
  const u = updateParts(), rows = activeMembers(db).map(m => memberRow(db, m, view.year, view.month));
  const fm = Array.from({ length: 12 }, (_, i) => { const f = db.fund.find(x => x.month === monthKey(view.year, i + 1) && !x.opening); return f ? f.interest : 0; });
  printArea(`<div class="pdfhead">${document.querySelector("header .brand svg").outerHTML}<span>${esc(db.settings.sacco_name || "KAM")}</span></div>${u.html}
  ${barChart({ title: `Savings ${view.year} against target to date`, labels: rows.map(r => sName(r.code)), bars: [{ name: `${view.year} savings`, values: rows.map(r => r.yearSavings) }], lines: [{ name: "Target to date", values: rows.map(r => r.currentTarget) }], rotate: true })}
  ${barChart({ title: `Fund interest by month, ${view.year}`, labels: MONTHS, bars: [{ name: "Fund interest", values: fm }] })}`);
}
function pdfMember(code) { printArea(`<div class="pdfhead">${document.querySelector("header .brand svg").outerHTML}<span>${esc(db.settings.sacco_name || "KAM")} – statement ${view.year}</span></div>${amountNote() ? `<p class="small">${esc(amountNote())}</p>` : ""}${memberView(code)}`); }

/* ---------------------------------------------------------------- ▶ Present: the financial position as slides */
function presentSlides() {
  const k = kpis(db, alloc, view.year, view.month), rows = activeMembers(db).map(m => memberRow(db, m, view.year, view.month)), month = `${MONTHS_LONG[view.month - 1]} ${view.year}`;
  const fm = Array.from({ length: 12 }, (_, i) => { const f = db.fund.find(x => x.month === monthKey(view.year, i + 1) && !x.opening); return f ? f.interest : 0; });
  const next = db.meetings.filter(m => String(m.date) >= todayISO()).sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
  const cnt = r => rows.filter(x => x.risk === r).length, fu = followUps();
  const loans = db.loans.map(l => ({ l, s: loanState(db, l, repMonthKey()) })).filter(x => x.s.outstanding > 0 || x.s.status === "requested");
  return [
    `<div class="slide title">${document.querySelector("header .brand svg").outerHTML}<h1>${esc(db.settings.sacco_name || "KAM")}</h1><h2>Financial position · ${month}</h2>${amountNote() ? `<p class="muted">${esc(amountNote())}</p>` : ""}</div>`,
    `<div class="slide"><h2>Key figures</h2><div class="kpis big">${kp("Total saved", money(k.totalSaved), "")}${kp(`Saved in ${view.year}`, money(k.yearSaved), "")}${kp("Fund value", money(k.fundValue), "")}${kp(`Interest ${view.year}`, money(k.interestYear), "")}${kp(`Interest in ${MONTHS_LONG[view.month - 1]}`, money(k.interestLastMonth), "")}${kp("Members", `${k.registered} of ${k.total} registered`, "")}</div></div>`,
    `<div class="slide"><h2>Members against target</h2><p><span class="tag ok">${cnt("On Track")} on track</span> <span class="tag warn">${cnt("Watch")} to watch</span> <span class="tag bad">${cnt("At Risk")} at risk</span></p>${barChart({ title: `Savings ${view.year} against target to date`, labels: rows.map(r => sName(r.code)), tips: rows.map(r => r.name), bars: [{ name: `${view.year} savings`, values: rows.map(r => r.yearSavings) }], lines: [{ name: "Target to date", values: rows.map(r => r.currentTarget) }], rotate: true })}</div>`,
    `<div class="slide"><h2>The fund and its interest</h2><div class="kpis big">${kp("Fund value", money(k.fundValue), "")}${kp("Interest to date", money(k.interestAll), "")}${kp("Highest per day", money(k.highestDaily), "")}</div>${barChart({ title: `Fund interest by month, ${view.year}`, labels: MONTHS, bars: [{ name: "Fund interest", values: fm }] })}</div>`,
    `<div class="slide"><h2>Loans</h2>${loans.length ? tbl(["Member and loan", ["Amount", "n"], ["Outstanding", "n"], ["Interest due", "n"], "Due by", "Status"], loans.map(({ l, s }) => tr([`${esc(mName(l.member))} ${codePill(l.code, "Loan code")}`, N(l.amount), N(s.outstanding), N(s.interestDue), esc(s.dueMonth), pillFor(s.status)]))) : "<p>No open loans.</p>"}</div>`,
    `<div class="slide"><h2>Projects and activities</h2>${tbl(["Project / activity", "Committee", "Progress", "End"], db.projects.map(p => tr([nameCode(p.title, p.code, "Project code"), esc(p.committee), `<progress max="100" value="${num(p.progress)}"></progress> ${num(p.progress)}%`, esc(p.end)])))}</div>`,
    `<div class="slide"><h2>To follow up (${fu.length})</h2><ul class="big">${fu.slice(0, 9).map(x => `<li class="${x.level === "bad" ? "bad" : ""}">${esc(x.text)}</li>`).join("")}</ul>${fu.length > 9 ? `<p class="muted">… and ${fu.length - 9} more on Home.</p>` : ""}</div>`,
    `<div class="slide"><h2>Highlights and next meeting</h2>${asList(db.settings.highlights).length ? `<ol class="big">${asList(db.settings.highlights).map(h => `<li>${esc(h)}</li>`).join("")}</ol>` : "<p>No highlights written.</p>"}<p class="big">Next meeting: <b>${next ? esc(next.date) : "not set"}</b></p></div>`,
  ];
}
const pres = { i: 0, slides: [] };
function startPresent() {
  pres.slides = presentSlides(); pres.i = 0;
  let o = $("present"); if (!o) { o = document.createElement("div"); o.id = "present"; document.body.appendChild(o); }
  o.hidden = false; showSlide();
  try { if (o.requestFullscreen) o.requestFullscreen().catch(() => {}); } catch {}
}
function showSlide() {
  const o = $("present"); pres.i = Math.max(0, Math.min(pres.slides.length - 1, pres.i));
  o.innerHTML = `${pres.slides[pres.i]}<div class="presbar"><button id="pBack" title="Previous slide (←)">←</button><span>${pres.i + 1} / ${pres.slides.length}</span><button id="pNext" title="Next slide (→ or space)">→</button><button id="pStop" title="Stop presenting (Esc)">Stop</button></div>`;
  $("pBack").onclick = () => { pres.i--; showSlide(); }; $("pNext").onclick = () => { pres.i++; showSlide(); }; $("pStop").onclick = stopPresent;
}
function stopPresent() { const o = $("present"); if (o) o.hidden = true; try { if (document.fullscreenElement) document.exitFullscreen(); } catch {} }

/* ---------------------------------------------------------------- update the app itself (1.10)
   Only when the admin presses the button: download the newest KAM from the official GitHub repository and, after a confirmation,
   save it over the admin's own KAM file. The data folder is not touched and nothing from it is sent anywhere. */
const UPDATE_URL = "https://raw.githubusercontent.com/Mugagga2026/KAM/main/dist/KAM.html";
const appHosted = () => /^https?:$/.test(location.protocol);   /* opened from a web address: that page is always the newest, there is no file to save over */
const verParts = v => String(v).split(".").map(n => parseInt(n, 10) || 0);
function isNewer(a, b) { const x = verParts(a), y = verParts(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; }
function readAppInfo(text) {   /* the version and date inside a KAM file, or null when it is not one */
  const m = String(text).match(/const APP = \{"version": "([^"]+)", "date": "([^"]+)"/);
  return m ? { version: m[1], date: m[2] } : null;
}
async function fetchLatestApp() {
  const r = await fetch(UPDATE_URL, { cache: "no-store" });
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`);
  const text = await r.text(), info = readAppInfo(text);
  if (!/^<!DOCTYPE html>/i.test(text) || !info || text.length < 100000) throw new Error("The downloaded file does not look like KAM, so nothing was changed.");
  return { ...info, text };
}
async function installApp(latest) {   /* the admin picks the file they open KAM from; it is checked and then replaced */
  if (!window.showOpenFilePicker) throw new Error("This browser cannot save over a file. Use Chrome or Edge.");
  const [h] = await showOpenFilePicker({ multiple: false, types: [{ description: "Your KAM file", accept: { "text/html": [".html", ".htm", ".Html"] } }] });
  if (!readAppInfo(await (await h.getFile()).text())) throw new Error("That file is not a KAM app file – nothing was changed.");
  const w = await h.createWritable(); await w.write(latest.text); await w.close();
  return h.name;
}
function updateCard() {
  return `<div class="card" id="updateCard"><h2 style="margin-top:0">Update KAM</h2><p>This is KAM <b>${esc(APP.version)}</b> (${esc(APP.date)}).</p>
  ${appHosted() ? `<p>You opened KAM from a web address, so reloading the page always gives you the newest version.</p><div class="row"><button id="reloadApp" title="Load the page again">Reload this page</button></div>`
  : `<p>Look for a newer version on GitHub and save it over your KAM file. Your data folder is not touched, and nothing from it is sent anywhere – KAM only downloads the new app file, and only when you press the button.</p>
  <div class="row"><button class="primary" id="updateCheck" title="Ask GitHub whether there is a newer version">Check for a new version</button></div><div id="updateOut" class="small" style="margin-top:8px"></div>`}</div>`;
}
function bindUpdate() {
  if ($("reloadApp")) $("reloadApp").onclick = () => location.reload();
  if (!$("updateCheck")) return;
  $("updateCheck").onclick = async () => {
    const out = $("updateOut"); out.textContent = "Looking for a new version…";
    try {
      const latest = await fetchLatestApp();
      if (!isNewer(latest.version, APP.version)) { out.innerHTML = `✓ You have the newest version (KAM ${esc(APP.version)}).`; return; }
      out.innerHTML = `<div class="banner warn">KAM <b>${esc(latest.version)}</b> (${esc(latest.date)}) is available – you have ${esc(APP.version)}. Press the button, choose the file you open KAM from, and confirm the browser's question. Your data folder stays as it is.</div>
        <div class="row"><button class="primary" id="updateInstall" title="Choose your KAM file and save the new version over it">Choose my KAM file and update</button></div>`;
      $("updateInstall").onclick = async () => {
        try { const name = await installApp(latest); out.innerHTML = `✓ Saved KAM ${esc(latest.version)} into <b>${esc(name)}</b>. <button id="updateReload" title="Load the new version now">Reload now</button> (or open that file again).`; $("updateReload").onclick = () => location.reload(); }
        catch (e) { out.innerHTML = e && e.name === "AbortError" ? "Cancelled – nothing was changed." : `<span class="bad">${esc(e && e.message || e)}</span>`; }
      };
    } catch (e) { out.innerHTML = `<span class="bad">Could not check for a new version: ${esc(e && e.message || e)}. Are you online?</span>`; }
  };
}

/* ---------------------------------------------------------------- the UAP fund statement (1.11): upload the PDF, totals by month, check against the savings, update the fund */
function uapView() {
  const u = view.uap; if (!u) return null;
  const months = uapMonths(u.st), rec = uapReconcile(db, months);
  return { u, months, rec };
}
const uapDiff = d => ({ v: d === 0 ? `<span class="muted">✓</span>` : nn(d), c: "n diff " + (d === 0 ? "" : "bad"), t: d === 0 ? "Matches" : "Difference" });
function uapSection() {
  const v = uapView();
  const head = `<h2>UAP statement – upload the PDF</h2>
  <div class="card" id="uapCard"><p class="small">Upload the fund's statement as a PDF (a text PDF downloaded from UAP, not a scan). KAM adds up the deposits, interest and withdrawals <b>by month</b>, checks the deposits against the savings recorded for the members, and can then fill in the fund statements – so the interest to be shared is the fund's own figure. Nothing is saved until you press <b>Update fund statements</b>. The PDF itself is not kept.</p>
  <div class="row noprint"><label class="btn primary" for="uapFile" title="Choose the UAP statement PDF">Upload UAP statement (PDF)</label><input type="file" id="uapFile" accept=".pdf,application/pdf" style="display:none">${v ? `<button id="uapClear" title="Remove the uploaded statement from the screen">Clear</button>` : ""}</div>
  <div id="uapMsg" class="small muted"></div>`;
  if (!v) return head + `</div>`;
  const { u, rec } = v, tot = k => rec.reduce((s, m) => s + (m[k] || 0), 0);
  const lines = u.st.rows.length, warn = u.st.warnings.map(w => `<div class="banner warn">${esc(w)}</div>`).join("");
  const rows = rec.map(m => {
    const same = !m.fund || (m.fund.deposits === Math.round(m.deposits) && m.fund.withdrawals === Math.round(m.withdrawals) && m.fund.interest === Math.round(m.interest));
    return tr([`<span style="white-space:nowrap">${esc(m.month)}</span>${m.fund ? "" : ` <span class="pill" title="No fund statement for this month yet">new</span>`}`, N(m.deposits), N(m.recordedSavings), uapDiff(m.depositDiff), N(m.interest), m.interestInKam === null ? { v: "–", c: "n muted" } : N(m.interestInKam), N(m.withdrawals), N(m.recordedWithdrawals), uapDiff(m.withdrawalDiff),
      { v: m.closing === null ? "–" : nn(m.closing), c: "n" }, m.check === null ? "" : { v: m.check === 0 ? `<span title="Opening + deposits + interest − withdrawals = closing balance">✓</span>` : `<span class="bad" title="The lines read do not add up to the balance on the statement by ${nn(m.check)} – check the lines below">⚠ ${nn(m.check)}</span>`, c: "n" },
      `<label title="Write this month's deposits, interest and withdrawals into the fund statement"><input type="checkbox" data-uapm="${esc(m.month)}" ${u.ticked.has(m.month) ? "checked" : ""}> update${same ? ` <span class="muted small">(same)</span>` : ""}</label>`]);
  });
  const totals = tr(["Total", N(tot("deposits")), N(tot("recordedSavings")), uapDiff(tot("depositDiff")), N(tot("interest")), N(rec.reduce((s, m) => s + (m.interestInKam || 0), 0)), N(tot("withdrawals")), N(tot("recordedWithdrawals")), uapDiff(tot("withdrawalDiff")), "", "", ""], "tot");
  const detail = rec.map(m => {
    const kinds = Object.entries(UAP_KINDS).map(([k, l]) => ({ k, l }));
    const lineRows = m.rows.map(r => { const i = u.st.rows.indexOf(r); return tr([esc(r.date), esc(r.desc) || `<span class="muted">(no description)</span>`, N(r.amount), r.credit ? "in" : "out", `<select data-uapkind="${i}" title="What this line is">${kinds.map(o => `<option value="${o.k}" ${o.k === r.kind ? "selected" : ""}>${o.l}</option>`).join("")}</select>`]); });
    const side = (title, list, f) => list.length ? `<p class="small"><b>${title}</b>: ${list.map(f).join(" · ")}</p>` : "";
    return `<details data-uapd="${esc(m.month)}" ${view.uapOpen && view.uapOpen.has(m.month) ? "open" : ""}><summary>${esc(m.month)} – the ${m.rows.length} line${m.rows.length === 1 ? "" : "s"} read and the deposit check${m.depositDiff ? ` <span class="pill bad">difference ${nn(m.depositDiff)}</span>` : ` <span class="pill">matches</span>`}</summary>
      ${tbl(["Date", "Description", ["Amount", "n"], "", "Counted as"], lineRows)}
      ${side("Deposits on the statement with no savings payment of the same amount in KAM", m.onlyStatement, r => `${esc(r.date)} ${nn(r.amount)}`)}
      ${side("Savings recorded in KAM with no deposit of the same amount on the statement", m.onlyKam, t => `${esc(t.date)} ${esc(mName(t.member))} ${nn(t.amount)}`)}
      <p class="muted small">A single deposit that covers several members will show on both sides – compare the totals above.</p></details>`;
  }).join("");
  return head + `${warn}<p class="small"><b>${esc(u.name)}</b> – ${lines} line${lines === 1 ? "" : "s"} read${u.st.opening !== null ? `, opening balance ${money(u.st.opening)}` : ""}${u.st.closing !== null ? `, closing balance ${money(u.st.closing)}` : ""}.</p>
  ${tbl(["Month", ["Deposits (statement)", "n"], ["Savings recorded", "n"], ["Difference", "n"], ["Interest (statement)", "n"], ["Interest in KAM", "n"], ["Withdrawals (statement)", "n"], ["Withdrawals recorded", "n"], ["Difference", "n"], ["Balance at month end", "n"], ["Adds up", "n"], ""], [...rows, totals], "uapTable")}
  <p class="muted small">Difference = statement − what KAM holds. Open a month below to see its lines, correct what a line is counted as, and see which payments are only on one side. <b>Interest in KAM</b> is what the fund statements hold now; updating makes it the statement's figure, and it is then shared among the members by their balances.</p>
  <div class="row noprint"><button class="primary" id="uapApply" title="Write the ticked months into the fund statements">Update fund statements</button><span class="muted small">${u.ticked.size} month${u.ticked.size === 1 ? "" : "s"} ticked</span></div>
  ${detail}</div>`;
}
async function loadUapFile(file) {
  const msg = $("uapMsg"); if (msg) msg.textContent = "Reading the statement…";
  try {
    const st = await readStatementPdf(new Uint8Array(await file.arrayBuffer())), ms = uapReconcile(db, uapMonths(st));
    view.uap = { name: file.name, st, ticked: new Set(ms.filter(m => !m.fund || m.fund.deposits !== Math.round(m.deposits) || m.fund.withdrawals !== Math.round(m.withdrawals) || m.fund.interest !== Math.round(m.interest)).map(m => m.month)) };
    view.uapOpen = new Set(); render();
  } catch (e) { if (msg) { msg.className = "small bad"; msg.textContent = e.message || String(e); } }
}
function bindWork() {
  document.querySelectorAll("[data-addto]").forEach(el => el.onclick = () => {
    const type = el.dataset.addto, kind = el.dataset.kind, ref = el.dataset.ref, y = view.year, pre = type === "milestone" ? { due: todayISO() } : { progress: 0, status: "todo", start: todayISO(), order: db.tasks.length + 1 };
    if (ref) pre[kind] = `[[${ref}]]`; openEditor(type, null, pre);
  });
  document.querySelectorAll("[data-mdone]").forEach(el => el.onclick = () => guarded(async () => { const n = findNote(el.dataset.mdone); if (!n) return; await saveNote(n, { done: n.props.done ? REMOVE : todayISO() }); refreshDb(); render(); status(n.props.done ? "Milestone reopened." : "Milestone marked done."); }));
  document.querySelectorAll("[data-tdone]").forEach(el => el.onclick = () => guarded(async () => { const n = findNote(el.dataset.tdone); if (!n) return; const done = taskDone({ status: n.props.status, progress: n.props.progress });
    await saveNote(n, done ? { status: "doing", progress: Math.min(num(n.props.progress), 90) } : { status: "done", progress: 100 }); refreshDb(); render(); status(done ? "Action item reopened." : "Action item marked done."); }));
  document.querySelectorAll("[data-wstatus]").forEach(el => el.onchange = () => guarded(async () => { const n = findNote(el.dataset.wstatus); if (!n) return; await saveNote(n, { status: el.value }); refreshDb(); render(); status("Status changed."); }));
}
function bindReveal() {
  document.querySelectorAll("[data-reveal]").forEach(el => el.onclick = () => { const k = el.dataset.reveal; view.reveal.has(k) ? view.reveal.delete(k) : view.reveal.add(k); render(); });
  document.querySelectorAll("[data-reveal-all]").forEach(el => el.onclick = () => { const s = el.dataset.revealAll; if (view.revealAll.has(s)) { view.revealAll.delete(s); for (const k of [...view.reveal]) if (k.startsWith(s + ":")) view.reveal.delete(k); } else view.revealAll.add(s); render(); });
  if ($("stmtHistMonth")) $("stmtHistMonth").onchange = e => { view.stmtHist = e.target.value; render(); };
  document.querySelectorAll("[data-stmtlog]").forEach(el => el.addEventListener("click", () => guarded(async () => {
    const m = memberByCode(el.dataset.stmtlog), ch = el.dataset.ch, mk = repMonthKey(); if (!m) return;
    await createNote("update", { date: todayISO(), title: `Statement – ${ch} – ${m.name} (${m.code}) – ${MONTHS_LONG[view.month - 1]} ${view.year}`, kind: "statement", member: m.code, channel: ch, month: mk }, `The ${MONTHS_LONG[view.month - 1]} ${view.year} statement for ${m.name} (${m.code}) was opened for sending by ${ch}.`);
    refreshDb(); render();
  })));
}
function bindUap() {
  if ($("uapFile")) $("uapFile").onchange = e => { const f = e.target.files[0]; if (f) loadUapFile(f); };
  if ($("uapClear")) $("uapClear").onclick = () => { view.uap = null; render(); };
  document.querySelectorAll("[data-uapm]").forEach(el => el.onchange = () => { el.checked ? view.uap.ticked.add(el.dataset.uapm) : view.uap.ticked.delete(el.dataset.uapm); render(); });
  document.querySelectorAll("[data-uapd]").forEach(el => {
    const mark = open => { view.uapOpen = view.uapOpen || new Set(); open ? view.uapOpen.add(el.dataset.uapd) : view.uapOpen.delete(el.dataset.uapd); };
    el.ontoggle = () => mark(el.open);                                   /* the click flips it just after this runs, so also note it at click time */
    const s = el.querySelector("summary"); if (s) s.addEventListener("click", () => mark(!el.open));
  });
  document.querySelectorAll("[data-uapkind]").forEach(el => el.onchange = () => { view.uap.st.rows[Number(el.dataset.uapkind)].kind = el.value; render(); });
  if ($("uapApply")) $("uapApply").onclick = () => guarded(async () => {
    const { rec } = uapView(), todo = rec.filter(m => view.uap.ticked.has(m.month));
    if (!todo.length) { status("Tick the months to update first.", "warn"); return; }
    let made = 0, changed = 0, skipped = 0;
    for (const m of todo) {
      if (!okToChangeClosed(m.month)) { skipped++; continue; }
      const props = { deposits: Math.round(m.deposits), withdrawals: Math.round(m.withdrawals), interest: Math.round(m.interest), source: `UAP statement ${view.uap.name}` };
      if (m.fund) { await saveNote(m.fund.note, props); changed++; } else { await createNote("fund", { month: m.month, ...props }); made++; }
    }
    refreshDb(); view.uapOpen = view.uapOpen || new Set(); render();
    status(`Fund statements updated: ${made} new, ${changed} changed${skipped ? `, ${skipped} left alone (closed month)` : ""}. The interest is now shared among the members by their balances.`);
  });
}

/* ---------------------------------------------------------------- test mode (as in Horizons): after an update, try what's new step by step */
const testKey = (v, i) => `kam-test-${v}-${i}`;
const lsGet = k => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const testState = (v, i) => lsGet(testKey(v, i));            /* "ok" | "no" | "skip" | "" */
const testSteps = v => (APP.tries || {})[v] || [];
const testOfferOn = () => lsGet("kam-test-offer") !== "off";
const testProgress = v => { const st = testSteps(v); return { done: st.filter((_, i) => testState(v, i)).length, total: st.length, problems: st.filter((_, i) => testState(v, i) === "no").length }; };
/* called once the data is open: notices an update and offers the test line */
function noticeUpdate() {
  const seen = lsGet("kam-seen-version"); lsSet("kam-seen-version", APP.version);
  if (seen && seen !== APP.version && testSteps(APP.version).length) lsSet("kam-test-pending", APP.version);
}
function testLine() {
  if (!db || store.demo || !testOfferOn() || lsGet("kam-test-pending") !== APP.version) return "";
  const p = testProgress(APP.version); if (p.done >= p.total) return "";
  return `<div class="banner noprint" id="testLine"><b>KAM ${APP.version} is here</b> – ${p.total - p.done} new thing${p.total - p.done > 1 ? "s" : ""} to test.
  <button class="primary" id="testStart" title="A small panel guides you through each new thing, one step at a time">Test them</button> <button id="testWhatsNew" title="Read what changed">What's new</button> <button class="lnk" id="testLater" title="Hide this line – test later under Settings › Test mode">Not now</button></div>`;
}
const tst = { v: "", i: -1 };
function startTest(v) {
  tst.v = v; const st = testSteps(v); tst.i = Math.max(0, st.findIndex((_, i) => !testState(v, i)));
  if (st.every((_, i) => testState(v, i))) tst.i = 0;
  showTestStep();
}
function showTestStep() {
  const st = testSteps(tst.v), s = st[tst.i]; let p = $("testPanel");
  if (!p) { p = document.createElement("div"); p.id = "testPanel"; document.body.appendChild(p); }
  if (!s) {
    const pr = testProgress(tst.v);
    p.innerHTML = `<b>Thank you!</b> <p style="margin:6px 0 10px">You tried ${pr.done} of ${pr.total} new things in KAM ${esc(tst.v)}${pr.problems ? ` – ${pr.problems} didn't work. Send the comments from AppDev when you're ready.` : "."}</p><div class="row" style="margin:0"><button class="primary" id="tClose2" title="Close the panel">Close</button></div>`;
    $("tClose2").onclick = closeTest; if (tst.v === APP.version) lsSet("kam-test-pending", ""); if (view.tab !== "appdev") render(); return;   /* AppDev keeps the comment ✗ Doesn't just filled in */
  }
  const state = testState(tst.v, tst.i);
  p.innerHTML = `<div class="small muted">Test what's new in KAM ${esc(tst.v)} · step ${tst.i + 1} of ${st.length}${state ? ` · <span class="tag ${state === "ok" ? "ok" : state === "no" ? "bad" : "muted"}">${state === "ok" ? "works" : state === "no" ? "doesn't" : "skipped"}</span>` : ""}</div>
  <p style="margin:6px 0 10px"><b>${esc(s.text)}</b></p>
  <div class="row" style="margin:0">${s.show ? `<button id="tShow" title="Point out where this is">Show me</button>` : ""}<button class="primary" id="tOk" title="It works – tick it off">✓ Works</button><button id="tNo" title="It doesn't work – write a comment to the developer">✗ Doesn't</button><button id="tSkip" title="Skip this one for now">Skip</button><button class="lnk" id="tStop" style="margin-left:auto" title="Close – carry on later under Settings › Test mode">Close</button></div>`;
  if ($("tShow")) $("tShow").onclick = () => showMe(s.show, s.tab);
  $("tOk").onclick = () => { lsSet(testKey(tst.v, tst.i), "ok"); tst.i++; showTestStep(); };
  $("tSkip").onclick = () => { lsSet(testKey(tst.v, tst.i), "skip"); tst.i++; showTestStep(); };
  $("tStop").onclick = closeTest;
  $("tNo").onclick = () => { lsSet(testKey(tst.v, tst.i), "no"); testProblem(tst.v, s); tst.i++; showTestStep(); };
}
function closeTest() { const p = $("testPanel"); if (p) p.remove(); tst.i = -1; if (view.tab === "about" || view.tab === "settings") render(); }
/* ✗ Doesn't: an AppDev comment with the version and the step filled in (or the text copied when AppDev is off) */
function testProblem(v, s) {
  const page = (TABS.find(t => t[0] === s.tab) || [])[1] || "";
  const text = `KAM ${v} – while testing: "${s.text}"\nWhat happened: `;
  if (!appdevOn()) { try { navigator.clipboard.writeText(text); } catch {} status("Copied – paste it into an email to the developer and say what happened.", "warn"); return; }
  go("appdev");
  $("devTitle").value = `Test ${v}: ${s.text}`.slice(0, 90); $("devKind").value = "Problem"; if (page) $("devPage").value = page;
  $("devText").value = text; $("devText").focus(); $("devText").setSelectionRange(text.length, text.length);
  status("Write what happened and press Save comment. The test panel carries on with the next step.", "warn");
}
function testModeCard() {
  const vs = (APP.versions || []).filter(x => testSteps(x.v).length);
  return `<div class="card" id="testModeCard"><h2 style="margin-top:0">Test mode</h2><p>After an update, KAM offers to guide you through what's new, one step at a time – each step says what to do and what you should see. ✗ Doesn't writes a comment to the developer.</p>
  <div class="row"><label><input type="checkbox" id="testOffer" ${testOfferOn() ? "checked" : ""}> Offer to test after an update</label></div>
  ${vs.length ? tbl(["Version", "Tried", ""], vs.map(x => { const p = testProgress(x.v); return tr([`KAM ${esc(x.v)} – ${esc(x.title)}`, `${p.done} of ${p.total}${p.problems ? ` <span class="tag bad">${p.problems} didn't work</span>` : ""}`, `<button class="lnk" data-test="${esc(x.v)}" title="Go through this version's steps">${p.done ? "Test again" : "Test"}</button>`]); })) : ""}</div>`;
}
function whatsNewHtml() {
  const mark = st => st === "ok" ? `<span class="tag ok" title="Works">✓</span>` : st === "no" ? `<span class="tag bad" title="Didn't work">✗</span>` : st === "skip" ? `<span class="tag" title="Skipped">–</span>` : `<span class="tag muted" title="Not tried yet">·</span>`;
  return (APP.versions || []).map(x => `<div class="card md wn"><h3 style="margin-top:0">KAM ${esc(x.v)} – ${esc(x.title)} <span class="muted small">· ${esc(x.date)}</span></h3>${mdToHtml(x.body)}
  ${testSteps(x.v).length ? `<p><b>Try:</b> <button class="lnk noprint" data-test="${esc(x.v)}" title="Go through these steps with the test panel">Test these</button></p><ul class="trylist">${testSteps(x.v).map((t, i) => `<li>${mark(testState(x.v, i))} ${esc(t.text)}</li>`).join("")}</ul>` : ""}</div>`).join("");
}

/* point at something: open its page if needed, outline it for a few seconds */
function showMe(sel, tab) {
  if (tab && tab !== view.tab) { view.tab = tab; view.loan = ""; view.receiptsKind = "all"; render(); }
  const el = document.querySelector(sel); if (!el) { status("That isn't on this page right now.", "warn"); return; }
  el.classList.add("tourhl"); el.scrollIntoView({ block: "center", behavior: "smooth" }); setTimeout(() => el.classList.remove("tourhl"), 3000);
}

/* ---------------------------------------------------------------- Help: the ? in the corner (as in Horizons) */
const HELP = {
  home: { title: "Home", about: "The group at a glance for the reporting month: what to follow up, the key figures, the graphs and every member against target.", items: [
    { q: "Change the month the figures report on", a: "Pick the month and year at the top right – every page follows.", show: "#period" },
    { q: "Which data folder am I in, and which version?", a: "The folder is on the right of the top bar (click it to choose another; ⟳ reads it again). The version is under the logo.", show: "#folderChip" },
    { q: "See what needs attention", a: "Follow up lists members behind on savings, overdue loans, a missing fund statement, data problems and more. Each line has a fix link.", show: "#followup" },
    { q: "Show the figures at the monthly meeting", a: "▶ Present plays the financial position as slides. Arrow keys move, Esc stops.", show: "#presentBtn" } ] },
  members: { title: "Members", about: "Everyone in the group. Click a member's pill to see their statement on this page, or several pills to compare them.", items: [
    { q: "See one member's statement", a: "Click their pill. All members brings everyone back.", show: "#mpills" },
    { q: "Compare members", a: "Click more than one pill – their key figures sit side by side, and the charts and tables show only them.", show: "#mpills" },
    { q: "Add a member or change details", a: "+ New member, or Edit in the contacts table. The short name is what the charts and pills show.", show: "[data-new='member']" },
    { q: "See the actual figures", a: "Actual figures in the Statements table show •••••• until you press View on a member's row (Hide covers them again). Show all actuals does the whole table. Targets stay visible.", show: "#revealAll_stt" },
    { q: "Give a member a statement as PDF", a: "Select the member, then Save as PDF and choose Save as PDF in the print window." } ] },
  receipts: { title: "Receipts", about: "Every payment by member and month – the old Receipts sheet, added up from the payments recorded.", items: [
    { q: "Record a payment", a: "+ Payment: member, date, kind and amount. Afterwards you can send the member a receipt.", show: "[data-pay]" },
    { q: "Enter a whole month at once", a: "Monthly round – one table for every member's payments in a month.", show: "[data-round]" },
    { q: "See only one member", a: "Click their pill; the group totals hide until you pick All members again.", show: "#mpills" },
    { q: "Open or fold the members' rows", a: "Click a member's line, or Expand all / Collapse all.", show: "#rcToggle" },
    { q: "Correct or delete a payment", a: "Open Payments at the bottom of the page and press Edit on the payment. A closed month asks first.", show: "#rcPayments" },
    { q: "Close a month", a: "Once a month's payments and fund statement are checked, close it. Later changes ask first and are flagged in History.", show: "#closeMonth" } ] },
  interest: { title: "Fund & interest", about: "The fund month by month and how its interest is shared among the members.", items: [
    { q: "Upload the UAP statement (PDF)", a: "Upload UAP statement (PDF) adds up the deposits, interest and withdrawals by month, checks the deposits against the members' savings and shows every difference. Untick any month you don't want, then Update fund statements – the interest is then shared among the members. The PDF is not kept.", show: "#uapCard" },
    { q: "Enter the fund statement", a: "+ Fund statement each month: deposits, withdrawals and interest from the statement – or let the PDF upload above fill it in.", show: "[data-new='fund']" },
    { q: "Correct a fund statement", a: "Press Edit at the end of its row.", show: "[data-edit]" },
    { q: "Why is a member's interest different from the workbook?", a: "The workbook's formulas credited more than the fund earned. The app shares exactly what the fund earned, by balance at the start of each month." } ] },
  loans: { title: "Loans", about: "Loans, repayments, interest on the declining balance, and the printable loan application.", items: [
    { q: "Start a loan request", a: "+ Loan request – fill in member, guarantor, amount and purpose; add the payout date when it is paid.", show: "[data-new='loan']" },
    { q: "Record a repayment", a: "Open the loan and press + Repayment, or use + Payment with kind Loan repayment." },
    { q: "Correct a loan or one of its payments", a: "Press Edit at the end of the loan's row, or open the loan and press Edit on a payment.", show: "[data-edit]" },
    { q: "Print the application form", a: "Open the loan › Loan application form › Print." } ] },
  expenses: { title: "Expenses", about: "Approved funding sources and the expenses paid from them, with the running balance.", items: [
    { q: "Record an expense", a: "+ Expense – link it to the project or activity.", show: "[data-paykind='expense']" },
    { q: "Correct an expense or a funding source", a: "Press Edit at the end of its row.", show: "[data-edit]" } ] },
  projects: { title: "Projects", about: "The year's projects and activities, with their owner, milestones and action items, on a year timeline. Independent of Plans; a project can be linked to a plan.", items: [
    { q: "Add a project", a: "+ Project – a title, an owner, dates and a status. Pick the year in the top bar.", show: "[data-new='project']" },
    { q: "Break a project into steps", a: "On the project, + Milestone (a date to reach) and + Action item (a job with an owner and due date). Mark done when finished; the project's progress follows.", show: "[data-addto='task']" },
    { q: "See who is responsible for what", a: "The list under the timeline groups every open milestone and action item by the person responsible. Overdue ones also appear in Follow up on Home.", show: "#responsibilities" },
    { q: "Change a status quickly", a: "Use the status list on the project's card.", show: "[data-wstatus]" } ] },
  meetings: { title: "Meetings", about: "The meeting calendar, the standing agenda, the committee and the meeting notes.", items: [
    { q: "Set the year's meeting days", a: "At the start of the year choose the rule (e.g. third Friday or last Friday), the time and place. KAM works out the 12 dates.", show: "#meetCal" },
    { q: "Move or cancel one meeting", a: "In the calendar table pick another date for the month, or press Cancel. Reset puts it back.", show: "[data-mcmove]" },
    { q: "Remind the members", a: "The next meeting is also in the monthly update and in each personal statement. Email the members or WhatsApp, then Mark reminder as sent.", show: "#meetRemind" },
    { q: "Prepare a meeting", a: "+ Meeting creates the note with the standing agenda.", show: "[data-newmeeting]" } ] },
  investments: { title: "Investments", about: "Shares and other assets the SACCO has invested in – with gain or loss, income, costs and ROI.", items: [
    { q: "Add a stock", a: "+ Stock: the symbol, number of shares, buy price and date. For a share priced in dollars, put the exchange rate to UGX.", show: "[data-newinv='stock']" },
    { q: "Update share prices", a: "Update prices online fetches international shares (needs a free key under Settings). For Uganda shares use Paste prices, or + Price on the stock.", show: "#fetchPrices" },
    { q: "Add land, a farm or another asset", a: "+ Asset: cost, value now and the date it was valued. Record rent, harvest income or costs with + Income or cost.", show: "[data-newinv='land']" },
    { q: "See the return", a: "The ROI table compares each investment's gain plus net income with its cost, per year, against the target you set. Press Reviewed today after each review.", show: "#invRoi" },
    { q: "The standard steps", a: "How we manage an investment: before buying, monthly, quarterly, yearly and when selling.", show: "#invSop" } ] },
  plans: { title: "Plans", about: "The year's plans – investment, technology, treasury, welfare and more – with an owner, a goal, milestones, action items and a year timeline. Independent of Projects.", items: [
    { q: "Add a plan for the year", a: "+ Plan: title, year, owner, goal and dates. Pick the year in the top bar to see another year's plans.", show: "[data-new='plan']" },
    { q: "Follow a plan through", a: "On the plan, + Milestone and + Action item. Each has a person responsible and a due date; Mark done when finished. Progress is worked out from them.", show: "[data-addto='milestone']" },
    { q: "See who is responsible for what", a: "The list under the timeline shows every open item by the person responsible. Overdue items also appear in Follow up on Home.", show: "#responsibilities" } ] },
  updates: { title: "Updates", about: "The monthly update to the members by email and WhatsApp, and each member's own statement.", items: [
    { q: "Send the monthly update", a: "Copy the update, open the email (everyone in BCC), paste, send. Then post the short version on WhatsApp and Mark as sent.", show: "#copyMail" },
    { q: "Send each member their own statement", a: "Under Personal statements, press Email (opens Gmail or your mail program) or WhatsApp for each member and press Send there. Each statement shows only that member's own figures. Then Mark statements as sent.", show: "#stmts" },
    { q: "See who was sent a statement", a: "Statement history lists each time Email or WhatsApp was pressed: the member, how, and for which month. Filter it by month. KAM only sees that the message was opened – press Send there.", show: "#stmtHistory" },
    { q: "Send the update as a PDF", a: "Save as PDF, choose Save as PDF in the print window, and attach the file to the email.", show: "#pdfUpdate" } ] },
  yearend: { title: "Year-end", about: "The dividend calculation and share-out list, and the cash count.", items: [
    { q: "Share out at year-end", a: "Choose the year and the amount to share; each member gets a share by their savings. Print it for signing and save it as the year's record.", show: "#divYear" },
    { q: "Count the cash", a: "Enter the number of each banknote; the total adds up.", show: "#ccSave" } ] },
  history: { title: "History", about: "Every change saved – who, what and when. It travels with the data folder.", items: [
    { q: "Find a change", a: "Search for a name or a word, or pick a month.", show: "#histQ" } ] },
  appdev: { title: "AppDev", about: "For the admin: how KAM is built, the data model, and comments for the developer.", items: [
    { q: "Report a problem or an idea", a: "Write it under Comments, then Send to the developer.", show: "#devNew" } ] },
  settings: { title: "Settings", about: "The data folder, how amounts are shown, backups, the Excel export, the handover, updating KAM and the checks.", items: [
    { q: "Make a backup", a: "Download backup – keep the zip somewhere safe.", show: "#backupBtn" },
    { q: "Get everything into Excel", a: "Export to Excel – one file with every member, payment and total.", show: "#exportXlsx" },
    { q: "Hand over to next year's admin", a: "Download handover zip and send it to them.", show: "#handover" },
    { q: "Show amounts with or without the currency", a: "How amounts are shown.", show: "#amountMode" },
    { q: "Bring back something deleted", a: "Deleted notes are listed here with Restore (only when there are any)." },
    { q: "Update KAM to a newer version", a: "Update KAM – check GitHub for a newer version, then choose the KAM file you open and confirm. Your data folder is not touched.", show: "#updateCard" },
    { q: "Test what's new in a version", a: "Test mode – go through a version's new things step by step, or switch off the offer after updates.", show: "#testModeCard" } ] },
  about: { title: "About", about: "What KAM is, how it is built, the workbook analysis, what is waiting to be built and what's new.", items: [
    { q: "Where did my Excel sheet go?", a: "From the spreadsheet to KAM lists every sheet of the old workbook and the page that replaces it – click a page to open it. Help › Where did my sheet go? shows the same list from any page.", show: "#sheetMap" },
    { q: "Take the tour again", a: "Start the tour – it runs on made-up data.", show: "[data-tour]" },
    { q: "See what changed in each version", a: "What's new – each version with its Try steps and your ticks; Test these goes through them.", show: "#whatsNew" } ] },
};
const helpText = it => `${it.q} ${it.a}`.toLowerCase();
function openHelp(q = "", sheets = false) {
  const c = $("helpCard"), tab = HELP[view.tab] ? view.tab : "home", h = HELP[tab], Q = q.trim().toLowerCase();
  const item = (it, t) => `<details class="hlp-it"><summary>${esc(it.q)}${t !== tab ? ` <span class="muted small">– ${esc(HELP[t].title)}</span>` : ""}</summary><p>${esc(it.a)}</p>${it.show ? `<button class="lnk" data-hshow="${esc(it.show)}" data-htab="${t}" title="Point out where this is">Show me</button>` : ""}</details>`;
  const found = Q ? Object.entries(HELP).flatMap(([t, x]) => x.items.filter(it => helpText(it).includes(Q) || x.title.toLowerCase().includes(Q)).map(it => item(it, t))) : null;
  c.innerHTML = `<div class="row" style="margin-top:0"><b>Help – ${esc(h.title)}</b><button class="lnk" id="hlpClose" style="margin-left:auto" title="Close help (Esc)">Close</button></div>
  <input type="search" id="hlpQ" placeholder="Search help – e.g. loan, backup, PDF" value="${esc(q)}" title="Search every page's help" style="width:100%">
  ${sheets ? `<p><b>Where did my sheet go?</b> Every sheet of the old workbook and the page that replaces it. <button class="lnk" id="hlpBack" title="Back to this page's help">Back</button></p>${sheetMapHtml("", true)}`
    : found ? ([...found, ...SHEETS.filter(x => (x.sheet + " " + x.how).toLowerCase().includes(Q)).map(x => `<details class="hlp-it"><summary>Workbook: ${esc(x.sheet)} <span class="muted small">– ${esc(tabName(x.tab))}</span></summary><p>${esc(x.how)}</p><button class="lnk" data-sheettab="${x.tab}" title="Open ${esc(tabName(x.tab))}">Open ${esc(tabName(x.tab))}</button></details>`)].join("") || '<p class="muted">Nothing found – try another word, or take the tour.</p>') : `<p>${esc(h.about)}</p>${h.items.map(it => item(it, tab)).join("")}`}
  <p class="small" style="margin-bottom:0"><button class="lnk" id="hlpTour" title="The guided tour on made-up data">The tour</button> · <button class="lnk" id="hlpSheets" title="Every sheet of the old Excel workbook and the page that replaces it">Where did my sheet go?</button> · <button class="lnk" id="hlpNew" title="What changed in each version">What's new</button>${appdevOn() ? ` · <button class="lnk" id="hlpDev" title="Write to the developer">Ask the developer</button>` : ""}</p>`;
  c.hidden = false; $("helpPill").setAttribute("aria-expanded", "true");
  $("hlpClose").onclick = closeHelp;
  $("hlpQ").oninput = e => { const v = e.target.value, pos = e.target.selectionStart; openHelp(v); $("hlpQ").focus(); try { $("hlpQ").setSelectionRange(pos, pos); } catch {} };
  c.querySelectorAll("[data-hshow]").forEach(b => b.onclick = () => { closeHelp(); showMe(b.dataset.hshow, b.dataset.htab); });
  $("hlpTour").onclick = () => { closeHelp(); guarded(startTour); };
  $("hlpSheets").onclick = () => openHelp("", true);
  if ($("hlpBack")) $("hlpBack").onclick = () => openHelp();
  wireSheetMap(c, closeHelp);
  $("hlpNew").onclick = () => { closeHelp(); go("about"); setTimeout(() => { const w = [...document.querySelectorAll("#main h2")].find(x => x.textContent === "What's new"); if (w) w.scrollIntoView(); }, 50); };
  if ($("hlpDev")) $("hlpDev").onclick = () => { closeHelp(); go("appdev"); };
}
function closeHelp() { const c = $("helpCard"); if (c) c.hidden = true; if ($("helpPill")) $("helpPill").setAttribute("aria-expanded", "false"); }
