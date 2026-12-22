/* KAM – AppDev, the health check (Follow up) and the onboarding tour. Declarations only; main.js runs the start code. */

/* ---------------------------------------------------------------- settings switches */
const appdevOn = () => !db || String(db.settings.appdev ?? "on").toLowerCase() !== "off";
const devEmail = () => (db && db.settings.dev_email) || "";
const devnotes = () => notesOf("devnote").map(n => ({ ...n.props, note: n })).sort((a, b) => String(b.date).localeCompare(String(a.date)));
const DEV_KINDS = ["Idea", "Problem", "Question", "Other"], DEV_STATUS = ["new", "sent", "done"];

/* ---------------------------------------------------------------- Follow up: what needs attention (calculated every time) */
function followUps() {
  const out = [], add = (group, text, act, level = "warn") => out.push({ group, text, act, level });
  const y = view.year, mIdx = view.month, rep = repMonthKey(), now = new Date(), thisMonth = monthKey(now.getFullYear(), now.getMonth() + 1);
  for (const m of activeMembers(db)) {
    const r = memberRow(db, m, y, mIdx);
    if (r.risk === "At Risk" && r.gap > 0) add("Members", `${m.name} is behind on savings: ${r.insight} (${r.paidMonths} of ${mIdx} months paid).`, `member:${m.code}`);
    if (!kindSum(db, m.code, "membership", y)) add("Members", `${m.name} has not paid the membership fee for ${y}.`, `member:${m.code}`);
  }
  const noMail = activeMembers(db).filter(m => !m.email);
  if (noMail.length > 3) add("Members", `${noMail.length} members have no email address – they won't get the updates: ${noMail.map(m => m.name).join(", ")}.`, "go:members", "info");
  else for (const m of noMail) add("Members", `${m.name} has no email address – they won't get the updates.`, `edit:${m.note.path}`, "info");
  for (const m of db.members.filter(m => /prospective/i.test(m.status || ""))) add("Members", `${m.name} is listed as prospective – confirm whether they are a member.`, `edit:${m.note.path}`, "info");
  for (const l of db.loans) {
    const s = loanState(db, l, rep);
    if (s.status === "requested" || l.status === "requested") add("Loans", `Loan request ${l.code} from ${mName(l.member)} is waiting for a decision.`, `loan:${l.code}`);
    if (s.overdue) add("Loans", `Loan ${l.code} (${mName(l.member)}) is overdue: ${money(s.outstanding)} outstanding, due ${s.dueMonth}.`, `loan:${l.code}`, "bad");
    if (s.interestDue > 0) add("Loans", `Loan ${l.code} (${mName(l.member)}): ${money(s.interestDue)} interest charged but not recorded as paid.`, `loan:${l.code}`);
  }
  const lastFull = addMonths(thisMonth, -1), lastFund = db.fund.filter(f => !f.opening).at(-1);
  if (db.fund.length && (!lastFund || lastFund.month < lastFull)) add("Fund", `The fund statement for ${lastFull} is not entered yet${lastFund ? ` (the last is ${lastFund.month})` : ""}.`, "new:fund");
  for (const c of checks(db, alloc)) if (c.level !== "info") add("Data", c.text, "go:interest", c.level === "err" ? "bad" : "warn");
  for (const e of store.errors) add("Data", `The note ${e.path} could not be read: ${e.why}`, "go:settings", "bad");
  for (const m of db.meetings) if (String(m.date) < todayISO() && !String(m.note.body || "").trim()) add("Admin", `The meeting on ${m.date} has no minutes.`, `edit:${m.note.path}`, "info");
  if (appdevOn()) { const n = devnotes().filter(d => (d.status || "new") === "new").length; if (n) add("Admin", `${n} AppDev comment${n > 1 ? "s are" : " is"} not yet sent to the developer.`, "go:appdev", "info"); }
  const lastM = addMonths(thisMonth, -1);
  if (now.getDate() >= 10 && db.tx.some(t => t.month === lastM) && !closedMonths().has(lastM)) add("Admin", `${MONTHS_LONG[Number(lastM.slice(5)) - 1]} isn't closed yet – check its payments and fund statement, then close it on Receipts.`, "go:receipts", "info");
  if (!store.demo && backupAge() > 31) add("Admin", db.settings.last_backup ? `The last backup is ${backupAge()} days old – download a new one under Settings.` : "No backup has been made yet – download one under Settings.", "go:settings", "warn");
  /* plans and projects: follow up what is late (1.13) */
  const today = todayISO(), who = o => { const c = o ? db.memberCode(o) : ""; return c ? mName(c) : "nobody yet"; };
  for (const [kind, list, tab] of [["Plan", db.plans, "plans"], ["Project", db.projects, "projects"]]) for (const p of list.filter(p => inYear(p, y) || workOverdue(p, today))) {
    const { tasks, milestones } = workParts(db, kind.toLowerCase(), p), g = kind + "s";
    if (workOverdue(p, today)) add(g, `${kind} "${p.title}" is past its end date (${p.end}) and is not done – responsible: ${who(p.owner)}.`, `edit:${p.note.path}`, "bad");
    for (const m of milestones) if (dueState(m.due, !!m.done, today) === "overdue") add(g, `Milestone "${m.title}" of "${p.title}" was due ${m.due} – responsible: ${who(m.owner)}.`, `edit:${m.note.path}`, "bad");
    for (const t of tasks) if (dueState(t.end, taskDone(t), today) === "overdue") add(g, `Action item "${t.title}" of "${p.title}" was due ${t.end} – responsible: ${who(t.owner)}.`, `edit:${t.note.path}`, "bad");
    if (!/^(done|dropped)$/i.test(p.status || "") && inYear(p, y) && !p.owner) add(g, `${kind} "${p.title}" has nobody responsible – give it an owner.`, `edit:${p.note.path}`, "info");
    if (/^active$/i.test(p.status || "") && !tasks.length && !milestones.length) add(g, `${kind} "${p.title}" is active but has no milestones or action items yet.`, `go:${tab}`, "info");
  }
  for (const t of db.tasks.filter(t => !db.projects.some(p => refIs(t.project, p)) && !db.plans.some(p => refIs(t.plan, p)))) if (dueState(t.end, taskDone(t), today) === "overdue") add("Projects", `Action item "${t.title}" was due ${t.end} – responsible: ${who(t.owner)}.`, `edit:${t.note.path}`, "bad");
  /* the meeting calendar and investments (1.14) */
  const nm = nextMeeting(db, today);
  if (nm) { const dd = daysBetween(today, nm.date); if (dd <= 14) add("Meetings", `Next meeting: ${longDate(nm.date)}${nm.time ? " at " + nm.time : ""} – ${dd === 0 ? "today" : `in ${dd} day${dd === 1 ? "" : "s"}`}. Send the members the reminder.`, "go:meetings", dd <= 7 ? "warn" : "info"); }
  if (!db.meetingplans.some(p => Number(p.year) === now.getFullYear())) add("Meetings", `No meeting calendar for ${now.getFullYear()} yet – set the meeting days decided at the start of the year.`, "go:meetings", now.getMonth() < 2 ? "warn" : "info");
  for (const i of db.investments.filter(i => !/sold/i.test(i.status || ""))) {
    const r = invRow(db, i, today), name = i.title || i.note.name;
    if (isStock(i) && i.price_date && daysBetween(String(i.price_date), today) > 30) add("Investments", `The price of ${name} was last updated on ${i.price_date} – update it.`, "go:investments", "info");
    if (!isStock(i) && daysBetween(String(i.valued || i.bought || today), today) > 365) add("Investments", `${name} has not been valued for over a year – revalue it.`, `edit:${i.note.path}`, "info");
    if (daysBetween(String(i.reviewed || i.bought || today), today) > 90) add("Investments", `${name} has not been reviewed for over 3 months – check its ROI and press Reviewed today.`, "go:investments", "info");
    if (r.onTarget === false) add("Investments", `${name} is below its target return (${fmtPct(r.annual ?? r.perYear)} a year against ${fmtPct(r.target, 0)}).`, "go:investments", "warn");
    if (!i.owner) add("Investments", `${name} has nobody responsible – give it an owner.`, `edit:${i.note.path}`, "info");
  }
  if (now.getMonth() === 11) add("Admin", `It's December: do the year-end (Year-end) and download the handover zip (Settings) for the next admin.`, "go:yearend", "info");
  return out;
}
function followUpSection() {
  const f = followUps();
  if (!f.length) return `<div id="followup" class="card"><b>Follow up</b> – nothing to follow up. ✓</div>`;
  const groups = [...new Set(f.map(x => x.group))];
  return `<div id="followup" class="card"><h2 style="margin-top:0">Follow up (${f.length})</h2>${groups.map(g => `<h3>${g}</h3><ul>${f.filter(x => x.group === g).map(x =>
    `<li class="${x.level === "bad" ? "bad" : ""}">${esc(x.text)} <button class="lnk noprint" data-act="${esc(x.act)}" title="Go there to fix it">fix</button></li>`).join("")}</ul>`).join("")}</div>`;
}

/* ---------------------------------------------------------------- AppDev */
function pageAppdev() {
  const notes = devnotes(), unsent = notes.filter(d => (d.status || "new") === "new");
  return `<h1>AppDev</h1>
  <p>For the admin: how KAM's data and pages are built, and a way to send ideas, problems and questions to the developer. Switch this page off under Settings if you don't need it.</p>
  <div class="card"><h2 style="margin-top:0">Comments for the developer</h2>
  <div class="form"><label for="devTitle">Subject</label><input id="devTitle" title="A short subject" placeholder="e.g. The monthly round should remember last month">
  <label for="devKind">Kind</label><select id="devKind" title="What kind of comment">${DEV_KINDS.map(k => `<option>${k}</option>`).join("")}</select>
  <label for="devPage">About the page</label><select id="devPage" title="Which page it is about"><option value="">– general –</option>${TABS.map(([id, l]) => `<option value="${l}">${l}</option>`).join("")}</select>
  <label for="devText">Comment</label><textarea id="devText" title="Write the comment – as much detail as helps"></textarea></div>
  <div class="row"><button class="primary" id="devNew" title="Save the comment in the data folder">Save comment</button></div>
  <h3>Comments (${notes.length}, ${unsent.length} not sent)</h3>
  ${notes.length ? tbl(["Date", "Kind", "Page", "Subject", "Status", ""], notes.map(d => tr([esc(d.date), esc(d.kind), esc(d.page), esc(d.title), `<span class="tag ${d.status === "done" ? "ok" : d.status === "sent" ? "muted" : "warn"}">${esc(d.status || "new")}</span>`, `<button class="lnk" data-edit="${esc(d.note.path)}" title="Open the comment">Open</button>`]))) : `<p class="muted">No comments yet.</p>`}
  <div class="row"><button class="primary" id="devSend" ${unsent.length ? "" : "disabled"} title="${devEmail() ? "Opens an email to the developer with the comments not yet sent" : "Add the developer's email under Settings first"}">Send to the developer (${unsent.length})</button>
  <button id="devCopy" ${unsent.length ? "" : "disabled"} title="Copy the comments as text – paste them into an email if the button above doesn't work">Copy the comments</button>
  ${devEmail() ? "" : `<span class="warn small">No developer email in Settings yet.</span>`}</div><div id="devAfter"></div></div>
  <h2>How KAM is built</h2><div class="card md">${mdToHtml(APP.structure)}</div>
  <h2>The data model</h2><div class="card md">${mdToHtml(APP.datamodel)}</div>`;
}
function devMailText(list) {
  return [`KAM AppDev – ${list.length} comment${list.length > 1 ? "s" : ""} from ${db.settings.admin ? mName(db.settings.admin) : "the admin"}`, `KAM ${APP.version} · ${db.settings.sacco_name || ""} · ${todayISO()}`, "",
    ...list.map((d, i) => `${i + 1}. [${d.kind || "Comment"}${d.page ? " · " + d.page : ""}] ${d.title}\n   ${d.date}\n   ${String(d.note.body || "").replace(/\n/g, "\n   ")}`), ""].join("\n");
}

/* ---------------------------------------------------------------- the onboarding tour (runs on the demo data) */
/* ---------------------------------------------------------------- From the spreadsheet: every workbook sheet and where it lives in KAM
   One list for the tour, Help (Where did my sheet go?) and About. Sheet names are the workbook's own. */
const SHEETS = [
  { sheet: "Receipts", tab: "receipts", how: "The core ledger. Each payment is one note; the member-by-month table is built from them. The Monthly round enters a whole collection at once." },
  { sheet: "STT", tab: "members", how: "Each member's statement – click their pill on Members. Also in the monthly update." },
  { sheet: "Group Dashboard", tab: "home", how: "Key figures, Follow up, the year and quarter graphs, monthly interest and every member against target. Objectives and projects are on Projects." },
  { sheet: "Individuals Dashboard", tab: "members", how: "Members: pick a member's pill instead of the member picker. Contacts and time zones are at the bottom." },
  { sheet: "Loan Application", tab: "loans", how: "+ New loan is the application; its approval, payout and repayment plan follow on the loan." },
  { sheet: "EXP LOAN", tab: "loans", how: "Borrowing, repayment and what is outstanding per member – calculated from the loans and their repayments." },
  { sheet: "Expenses", tab: "expenses", how: "Funding sources and expenses, each linked to a project. Welfare payouts are expenses too." },
  { sheet: "Monthly Meeting", tab: "meetings", how: "The standing agenda and the committee, the year's meeting calendar (e.g. third Friday), and each meeting as a note with its minutes." },
  { sheet: "Project Tracker", tab: "projects", how: "Projects for the year with an owner, status, milestones, action items and a year timeline; progress comes from the tasks." },
  { sheet: "Investment Plan, Tech Plan, Sacco Secretary, Treasury Plan, Database Plan, Welfare Plan", tab: "plans", how: "Each plan has a year, an owner, a goal, milestones and action items, and its own timeline; the notes stay as free text." },
  { sheet: "Dividend Cal for EOY 2021 and Requests & Share - Dec2021 (hidden)", tab: "yearend", how: "The dividend calculation and the share-out list." },
  { sheet: "Dividends Calc (hidden)", tab: "yearend", how: "The old 2021 dividends – kept as history; this year's dividends are calculated on Year-end." },
  { sheet: "Sheet3 – cash count (hidden)", tab: "yearend", how: "The cash count by banknote." },
  { sheet: "Interest earned (row on Receipts)", tab: "interest", how: "Upload the UAP statement PDF (or enter the fund statement each month); KAM checks the deposits against the savings and shares the interest among the members – nothing typed per member." },
  { sheet: "The five graphs", tab: "home", how: "Year, quarter and monthly interest on Home; contributions and savings against targets on Members – all drawn from the payments." },
];
const tabName = t => (TABS.find(x => x[0] === t) || [t, t])[1];
function sheetMapHtml(id = "", compact = false) {
  if (compact) return SHEETS.map(x => `<div class="hlp-it" style="padding:6px 0;border-bottom:1px solid var(--line, #ddd)"><b>${esc(x.sheet)}</b> → <button class="lnk" data-sheettab="${x.tab}" title="Open ${esc(tabName(x.tab))}">${esc(tabName(x.tab))}</button><div class="small muted">${esc(x.how)}</div></div>`).join("");
  return `<div class="tablewrap"${id ? ` id="${id}"` : ""}><table><thead><tr><th>In the workbook</th><th>In KAM</th><th>How</th></tr></thead><tbody>${SHEETS.map(x =>
    `<tr><td><b>${esc(x.sheet)}</b></td><td><button class="lnk" data-sheettab="${x.tab}" title="Open ${esc(tabName(x.tab))}">${esc(tabName(x.tab))}</button></td><td>${esc(x.how)}</td></tr>`).join("")}</tbody></table></div>`;
}
function wireSheetMap(root, before = () => {}) { root.querySelectorAll("[data-sheettab]").forEach(b => b.onclick = () => { before(); go(b.dataset.sheettab); }); }

const TOUR = [
  { ch: "Coming from the spreadsheet", tab: "home", sel: ".kpis", title: "Every sheet has a home", text: "KAM replaces the Excel workbook. Each step of this tour says which sheet it replaces (the line under the text). The biggest change: you only record what happened – payments, the fund statement, loans – and every total, statement and graph is calculated from that. Nothing is typed into a total, so nothing can drift. Help › Where did my sheet go? lists every sheet." },
  { ch: "Finding your way", tab: "home", sel: "#tabs", xl: "All the sheet tabs at the bottom of the workbook", title: "The menu", text: "The menu on the left holds every page, grouped: Money, Group, Reporting and Housekeeping. Narrow menu at the bottom shrinks it to icons." },
  { ch: "Finding your way", tab: "home", sel: "#folderChip", xl: "The workbook file itself – now a folder of small notes, one per payment, loan or member", title: "Data folder and version", text: "As in Horizons: the data folder is on the right of the top bar – click it to choose another, ⟳ reads it again. The version of the app is under the logo." },
  { ch: "Finding your way", tab: "home", sel: "#period", xl: "The month you picked on Group Dashboard", title: "Reporting month", text: "Pick the month to report on. The dashboards, statements and targets all follow it." },
  { ch: "Finding your way", tab: "home", sel: ".kpis", xl: "Group Dashboard – the KPIs at the top", title: "Key figures", text: "Every number is added up from the payments recorded – nothing is typed into a total." },
  { ch: "Finding your way", tab: "home", sel: "#helpPill", title: "Help", text: "The ? in the corner (or F1) explains the page you're on, with Show me – and searches the help for every page." },
  { ch: "Finding your way", tab: "home", sel: "#followup", xl: "New – the workbook had nothing like it; the risk flag on Group Dashboard came closest", title: "Follow up", text: "What needs attention: members behind on savings, overdue loans, a missing fund statement, data problems. Fix one and it disappears." },
  { ch: "Finding your way", tab: "members", sel: "#mpills", xl: "Individuals Dashboard and STT (the member statement)", title: "Members", text: "Click a member's pill to see their statement right here, or several pills to compare them. All members shows everyone: contacts, statements and the committee." },
  { ch: "Recording money", tab: "receipts", sel: "[data-pay]", xl: "Receipts – typing into a member's rows for the month", title: "Record a payment", text: "One payment at a time: member, date, kind (savings, membership, welfare, penalty, loan repayment…) and amount." },
  { ch: "Recording money", tab: "receipts", sel: "[data-round]", xl: "Receipts – filling in a month's column for everyone", title: "Monthly round", text: "Enter every member's payments for a month in one table – the quickest way after each collection." },
  { ch: "Recording money", tab: "receipts", sel: ".tablewrap", xl: "Receipts – the same layout, built from the payments", title: "The ledger", text: "The Receipts sheet as you know it: each member by month, the receipt summary, the fund and cash at hand. Pick a member's pill to see only them." },
  { ch: "Recording money", tab: "receipts", sel: "#rcToggle", xl: "Receipts – scrolling past each member's 8 rows", title: "Fold the members", text: "Each member folds to one line with their year's key numbers – click it to open, or Expand all / Collapse all." },
  { ch: "Recording money", tab: "receipts", sel: "#closeMonth", xl: "New – in the workbook anyone could change last month's numbers", title: "Close the month", text: "Once a month's payments and fund statement are checked against the statements, close it. Later changes ask first and show in History." },
  { ch: "Finding your way", tab: "home", sel: "#revealAll_home", xl: "Anyone opening the workbook could see every figure", title: "Actual figures are hidden", text: "On Home and on Members › Statements the actual figures show •••••• until you press View on a member's row (Hide covers them again). Targets stay visible." },
  { ch: "Loans and the fund", tab: "updates", sel: "#stmtHistory", xl: "Telling members their balances by hand – nothing recorded who was told", title: "Statement history", text: "Each time you press Email or WhatsApp on a personal statement, KAM records who it was for, how, and for which month." },
  { ch: "Loans and the fund", tab: "interest", sel: "#uapCard", xl: "The UAP deposits and interest rows on Receipts, typed in by hand", title: "Upload the UAP statement", text: "Upload the fund's PDF statement: KAM adds it up by month, checks the deposits against the members' savings, shows every difference, and fills in the fund statements – so the interest shared is the fund's own figure." },
  { ch: "Loans and the fund", tab: "interest", sel: "[data-new='fund']", xl: "The Interest earned row on Receipts", title: "The fund statement", text: "Each month, enter the fund's deposits and interest from its statement. The interest is then shared among the members automatically." },
  { ch: "Loans and the fund", tab: "interest", sel: ".card", xl: "Interest earned per member – now calculated, not typed", title: "How interest is shared", text: "By each member's balance at the start of the month. The shares always add up exactly to what the fund earned." },
  { ch: "Loans and the fund", tab: "loans", sel: "[data-new='loan']", xl: "Loan Application and EXP LOAN", title: "Loans", text: "A loan request, its approval and payout; repayments are payments linked to the loan. Open a loan for its repayment plan and the printable application form." },
  { ch: "Plans and projects", tab: "plans", sel: "#planGantt", xl: "Investment Plan, Tech Plan, Treasury Plan and the other plan sheets", title: "Plans for the year", text: "Each plan has a year, an owner, a goal, milestones and action items. The timeline shows the year at a glance. Change the year in the top bar." },
  { ch: "Plans and projects", tab: "projects", sel: "#responsibilities", xl: "Project Tracker", title: "Who is responsible for what", text: "Projects work the same way and are managed separately from plans (link a project to a plan if you like). This list shows every open milestone and action item by the person responsible, so follow-up is easy." },
  { ch: "Plans and projects", tab: "meetings", sel: "#meetCal", xl: "Monthly Meeting – the dates were agreed at the start of the year and kept by hand", title: "Meeting calendar", text: "Set the year's meeting rule once (for example the third Friday). KAM works out the 12 dates, lets you move or cancel a month, and puts the next meeting in the monthly update, the statements and Follow up." },
  { ch: "Plans and projects", tab: "investments", sel: "#invRoi", xl: "New – the workbook had no investment tracking", title: "Investments", text: "Stocks and assets such as land and farms, with gain or loss, income, costs and ROI. Prices can be updated online or pasted; the steps for managing an investment are at the bottom of the page." },
  { ch: "Reporting and year-end", tab: "home", sel: "#presentBtn", xl: "Showing Group Dashboard at the meeting", title: "▶ Present", text: "At the monthly meeting, play the financial position as slides – arrow keys to move, Esc to stop." },
  { ch: "Reporting and year-end", tab: "updates", sel: "#copyMail", xl: "Copying STT figures into emails and WhatsApp", title: "The monthly update", text: "Copy the update, open the email with every member in BCC, paste – and post the short version in the WhatsApp group. Save as PDF makes a document to attach. Below it, each member gets their own statement by email or WhatsApp." },
  { ch: "Reporting and year-end", tab: "yearend", sel: "#divYear", xl: "The hidden sheets Dividend Cal, Requests & Share and Sheet3 (cash count)", title: "Year-end", text: "The dividend calculation and share-out list, and the cash count." },
  { ch: "Reporting and year-end", tab: "history", sel: "#histQ", xl: "New – the workbook didn't record who changed what", title: "History", text: "Every change saved – who, what and when – kept in the data folder." },
  { ch: "Reporting and year-end", tab: "settings", sel: "#testModeCard", title: "Test mode", text: "Update KAM (also in Settings) saves a newer version of the app over your file. After each update, KAM offers to guide you through what's new step by step. ✗ Doesn't writes a comment to the developer." },
  { ch: "Reporting and year-end", tab: "settings", sel: "#backupBtn", xl: "Saving a copy of the workbook – Export to Excel gives you one again", title: "Backup and Excel", text: "Download a backup now and then (Follow up reminds you). Export to Excel gives everything as a spreadsheet, if ever needed." },
  { ch: "Reporting and year-end", tab: "appdev", sel: "#devNew", title: "AppDev", text: "Ideas or problems with the app? Write them here and send them to the developer.", when: () => appdevOn() },
  { ch: "Reporting and year-end", tab: "settings", sel: "#handover", xl: "Passing the workbook on to the next admin", title: "The handover", text: "At the end of your year, download the handover zip and send it to the next admin. That's the tour – press Finish, then Leave the demo to work in your own data." },
];
const tour = { i: -1 };
const tourSteps = () => TOUR.filter(s => !s.when || s.when());
async function startTour() {
  try { localStorage.setItem("kam-tour-seen", "1"); } catch {}
  if (!store.demo) await startDemo();
  view.sel = []; view.rcOpen = null; tour.i = 0; showTourStep();
}
function showTourStep() {
  document.querySelectorAll(".tourhl").forEach(e => e.classList.remove("tourhl"));
  const st = tourSteps(), s = st[tour.i]; let p = $("tourPanel");
  if (!s) { if (p) p.remove(); tour.i = -1; return; }
  if (view.tab !== s.tab) { view.tab = s.tab; view.loan = ""; view.receiptsKind = "all"; render(); }
  const el = document.querySelector(s.sel);
  if (el) { el.classList.add("tourhl"); el.scrollIntoView({ block: "center", behavior: "smooth" }); }
  if (!p) { p = document.createElement("div"); p.id = "tourPanel"; document.body.appendChild(p); }
  const chs = [...new Set(st.map(x => x.ch))];
  p.innerHTML = `<div class="small muted">Getting started · ${chs.indexOf(s.ch) + 1}/${chs.length} ${esc(s.ch)} · step ${tour.i + 1} of ${st.length}</div><h3 style="margin:4px 0">${esc(s.title)}</h3><p style="margin:4px 0 ${s.xl ? 6 : 10}px">${esc(s.text)}</p>${s.xl ? `<p class="small tourxl" style="margin:0 0 10px">📊 <b>In the workbook:</b> ${esc(s.xl)}</p>` : ""}
  <div class="row" style="margin:0"><button id="tBack" ${tour.i ? "" : "disabled"} title="The step before">Back</button><button class="primary" id="tNext" title="The next step">${tour.i === st.length - 1 ? "Finish" : "Next"}</button><button class="lnk" id="tClose" style="margin-left:auto" title="Stop the tour – start it again from About or Settings">Close</button></div>`;
  $("tBack").onclick = () => { tour.i--; showTourStep(); };
  $("tNext").onclick = () => { tour.i++; showTourStep(); };
  $("tClose").onclick = () => { tour.i = st.length; showTourStep(); };
}
