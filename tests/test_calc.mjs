// Tests for the calculations (app/src/calc.js) on the demo data and on small hand-made cases.
// Run:  node tests/test_calc.mjs
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPdf } from "./uap_fixture.mjs";
import { spawnSync as run } from "node:child_process";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const ctx = { module: {}, console, Blob, File, DOMException, TextEncoder, TextDecoder, DecompressionStream, Uint8Array, setTimeout, clearTimeout, Promise };
vm.createContext(ctx);
for (const f of ["store.js", "calc.js", "uap.js"]) vm.runInContext(fs.readFileSync(path.join(ROOT, "app/src", f), "utf8"), ctx, { filename: f });
vm.runInContext("this.parseNote = parseNote; this.serializeNote = serializeNote; this.makeZip = makeZip;", ctx);
const C = ctx.module.exports;
let fails = 0;
const check = (cond, msg) => { console.log((cond ? "ok   " : "FAIL ") + msg); if (!cond) fails++; };

function load(dir) {
  const notes = [];
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".md")) { const n = ctx.parseNote(fs.readFileSync(p, "utf8")); notes.push({ ...n, name: e.name.replace(/\.md$/, ""), type: String(n.props.type || "note") }); } } };
  walk(dir); return notes;
}
const demoDir = path.join(ROOT, "dist", "KAM demo data");
if (!fs.existsSync(demoDir)) {   // the demo data is built, not committed: make it when it is missing
  const r = spawnSync("python3", [path.join(ROOT, "tools", "build_sample_data.py")], { stdio: "inherit" });
  if (r.status !== 0) { console.log("FAIL could not build the demo data (python3 tools/build_sample_data.py)"); process.exit(1); }
}
const notes = load(demoDir);
const settings = notes.find(n => n.type === "settings").props;
const db = C.buildDb(notes, settings);
check(db.members.length === 10, `10 demo members (got ${db.members.length})`);
check(db.tx.length > 150, `demo transactions read (${db.tx.length})`);

// interest always adds up to what the fund earned
const alloc = C.allocateInterest(db);
let all = true;
for (const f of db.fund) if (f.interest && !f.opening) { const s = [...(alloc.byMonth.get(f.month) || new Map()).values()].reduce((a, b) => a + b, 0); if (!alloc.unshared.has(f.month) && s !== Math.round(f.interest)) all = false; }
check(all, "every month's interest shares add up exactly to the fund's interest");
check(C.checks(db, alloc).filter(c => c.level === "err").length === 0, "no errors in the demo data checks");

// hand-made: two members, start-of-month rule
const mk = (type, props) => ({ type, props, name: props.title || props.code || type });
const small = C.buildDb([
  mk("member", { code: "A", title: "A" }), mk("member", { code: "B", title: "B" }),
  mk("transaction", { date: "2025-01-01", member: "A", kind: "savings", amount: 300 }),
  mk("transaction", { date: "2025-01-15", member: "B", kind: "savings", amount: 100 }),
  mk("transaction", { date: "2025-02-01", member: "B", kind: "savings", amount: 200 }),
  mk("fund", { month: "2025-01", interest: 50 }), mk("fund", { month: "2025-02", interest: 100 }), mk("fund", { month: "2025-03", interest: 101 }),
], {});
const a2 = C.allocateInterest(small);
check(a2.unshared.get("2025-01") === 50, "January interest unshared: nobody had a balance on 1 January");
check(a2.byMonth.get("2025-02").get("A") === 75 && a2.byMonth.get("2025-02").get("B") === 25, "February split 300:100 → 75 / 25");
const m3 = a2.byMonth.get("2025-03");
check(m3.get("A") + m3.get("B") === 101, "March shares add up to 101 with rounding");
check(m3.get("A") === 54 && m3.get("B") === 47, `March split 375:325 → 54 / 47 (got ${m3.get("A")} / ${m3.get("B")})`);

// loans: declining balance
const sch = C.loanSchedule(1000000, 0.05, 4, "2025-01");
check(sch.length === 4 && sch[0].interest === 50000 && sch[3].closing === 0, "4-month plan: 5% of the full amount first month, ends at zero");
check(sch.reduce((s, r) => s + r.interest, 0) === 125000, "total interest on 1,000,000 over 4 months = 125,000");
const ldb = C.buildDb([mk("member", { code: "A", title: "A" }), mk("loan", { code: "L1", member: "A", amount: 1000, rate: 0.05, months: 4, paid_out: "2025-01-10" }),
  mk("transaction", { date: "2025-03-01", member: "A", kind: "loan_repayment", amount: 400, loan: "L1" })], {});
const st = C.loanState(ldb, ldb.loans[0], "2025-06");
check(st.outstanding === 600 && st.overdue, "loan: 600 outstanding and overdue after 4 months");
check(st.interestCharged === 50 + 50 + 30 + 30 + 30, `loan interest on declining balance = 190 (got ${st.interestCharged})`);

// member table logic (Group Dashboard)
const row = C.memberRow(small, small.members[1], 2025, 3);
check(row.yearSavings === 300 && row.paidMonths === 2 && row.risk === "Watch", "member row: B paid 2 of 3 months → Watch");

// words and dividends
check(C.inWords(950000) === "nine hundred and fifty thousand", "950,000 in words");
const div = C.dividendSplit(small, 2025, 1000);
check(div.reduce((s, r) => s + r.dividend, 0) === 1000, "dividends add up to the pool");

// YAML round trip and zip
const t = ctx.serializeNote({ type: "member", title: "A: B", list: ["x", "y"] }, ["type", "title", "list"], "Body");
const back = ctx.parseNote(t);
check(back.props.title === "A: B" && back.props.list.length === 2 && back.body === "Body", "note round trip keeps properties and body");
const zip = ctx.makeZip([{ name: "a.txt", data: new TextEncoder().encode("hello") }]);
check(zip.size === 30 + 5 + 5 + 46 + 5 + 22, "zip has the expected size");

// a negative start-of-month balance is counted as 0 and reported
{
  const nb = (type, props) => ({ type, props, keys: [], body: "", name: props.code || type });
  const mem = code => nb("member", { code, name: code, status: "active" });
  const pay = (member, kind, amount, date) => nb("transaction", { member, kind, amount, date });
  const fundNote = nb("fund", { month: "2026-03", interest: 100 });
  const tiny = C.buildDb([mem("K001"), mem("K002"), pay("K001", "savings", 100, "2026-01-05"), pay("K001", "withdrawal", 300, "2026-02-05"), pay("K002", "savings", 100, "2026-01-05"), fundNote], { loan_rate: 0.05 });
  const a2 = C.allocateInterest(tiny);
  check(a2.negative.has("2026-03") && a2.negative.get("2026-03").includes("K001"), "negative balance is noticed");
  check(C.checks(tiny, a2).some(x => x.level === "warn" && /negative savings balance/.test(x.text)), "checks warn about a negative balance");
  check([...a2.byMonth.get("2026-03").values()].reduce((s, v) => s + v, 0) === 100, "interest still adds up with a negative balance");
}
// a member's personal statement: brought forward, saved this year, total, interest, fund value
{
  const nb = (type, props) => ({ type, props, keys: [], body: "", name: props.code || type });
  const pay = (kind, amount, date) => nb("transaction", { member: "K001", kind, amount, date });
  const db3 = C.buildDb([nb("member", { code: "K001", name: "K001", status: "active" }), pay("savings", 100, "2025-12-10"), pay("savings", 50, "2026-01-10"), pay("savings", 30, "2026-02-10"), nb("fund", { month: "2026-03", interest: 40 })], { loan_rate: 0.05 });
  const sf = C.statementFigures(db3, C.allocateInterest(db3), "K001", 2026, 3);
  check(sf.broughtForward === 100 && sf.savedYear === 80 && sf.totalSaved === 180, "statement: 100 brought forward + 80 saved = 180 total");
  check(sf.interestMonth === 40 && sf.interestYear === 40 && sf.fundValue === 220, "statement: interest 40 and fund value 220");
  let okAll = true;
  for (const m of db.members) { const f = C.statementFigures(db, alloc, m.code, 2026, 10); if (f.fundValue !== f.totalSaved + [...alloc.byMonth].filter(([k]) => k <= "2026-10").reduce((a, [, s]) => a + (s.get(m.code) || 0), 0)) okAll = false; }
  check(okAll, "statement: fund value = total saved + all interest shared, for every demo member");
}
// a rate prints cleanly (0.07 * 100 is 7.000000000000001)
check(C.pctText(0.05) === "5" && C.pctText(0.07) === "7" && C.pctText(0.035) === "3.5", "loan rate shows as 5, 7 and 3.5 per cent");
// text in a property survives a save and a read, line breaks included
for (const v of ["line one\nline two", 'a "quote"', "C:\\temp\\", "back\\nslash-n", "plain", "12:30", "- dash", "#hash"]) {
  const back = ctx.parseNote(ctx.serializeNote({ k: v }, ["k"], "")).props.k;
  check(back === v, `property text round trip: ${JSON.stringify(v)}`);
}

/* ---- reading a fund statement (UAP) from a PDF – made-up statements, three ways of writing the same PDF */
{
  const variants = [["plain", buildPdf("plain")], ["hex codes + ToUnicode", buildPdf("hex")], ["ASCII85 + Flate", buildPdf("a85")]];
  const q = run("which", ["qpdf"]); if (q.status === 0) { fs.writeFileSync("/tmp/kam-uap-a.pdf", buildPdf("plain")); const r = run("qpdf", ["--object-streams=generate", "/tmp/kam-uap-a.pdf", "/tmp/kam-uap-b.pdf"]); if (r.status === 0) variants.push(["object streams (qpdf)", fs.readFileSync("/tmp/kam-uap-b.pdf")]); }
  for (const [name, buf] of variants) {
    const st = await C.readStatementPdf(new Uint8Array(buf)), ms = C.uapMonths(st);
    const sep = ms.find(m => m.month === "2026-09"), oct = ms.find(m => m.month === "2026-10");
    check(st.rows.length === 6 && st.opening === 1000000, `statement (${name}): 6 lines read, opening balance 1,000,000`);
    check(sep && sep.deposits === 2500000 && sep.interest === 52000 && sep.withdrawals === 0, `statement (${name}): September = deposits 2,500,000, interest 52,000`);
    check(oct && oct.deposits === 800000 && oct.interest === 48000 && oct.withdrawals === 500000, `statement (${name}): October = deposits 800,000, interest 48,000, withdrawals 500,000`);
    check(ms.every(m => m.check === 0) && st.warnings.length === 0, `statement (${name}): the statement adds up month by month, no warnings`);
  }
  let err = ""; try { await C.readStatementPdf(new TextEncoder().encode("hello")); } catch (e) { err = e.message; } check(/not a PDF/.test(err), "a file that is not a PDF is refused in plain words");
  /* reconciliation against the members' savings */
  const mk = (code, date, amount, kind = "savings") => ({ type: "transaction", name: code + date, props: { date, member: code, kind, amount } });
  const notes = [{ type: "member", name: "K001", props: { code: "K001", title: "Test One" } }, { type: "member", name: "K002", props: { code: "K002", title: "Test Two" } },
    mk("K001", "2026-09-03", 1500000), mk("K002", "2026-09-09", 900000), mk("K001", "2026-10-12", 800000),
    { type: "fund", name: "f", props: { month: "2026-09", deposits: 2500000, withdrawals: 0, interest: 50000 } }];
  const rec = C.uapReconcile(C.buildDb(notes, {}), C.uapMonths(C.parseStatement(await C.pdfLines(new Uint8Array(buildPdf("plain"))))));
  const rs = rec.find(m => m.month === "2026-09"), ro = rec.find(m => m.month === "2026-10");
  check(rs.recordedSavings === 2400000 && rs.depositDiff === 100000, "reconciliation: September deposits 2,500,000 vs savings recorded 2,400,000 → difference 100,000");
  check(rs.onlyStatement.length === 1 && rs.onlyStatement[0].amount === 1000000 && rs.onlyKam.length === 1 && rs.onlyKam[0].amount === 900000, "reconciliation: shows the 1,000,000 only on the statement and the 900,000 only in KAM");
  check(ro.depositDiff === 0, "reconciliation: October deposits match the savings recorded");
  check(rs.interestInKam === 50000 && rs.interestDiff === 2000 && ro.interestInKam === null, "reconciliation: statement interest vs the interest held in KAM");
  check(ro.withdrawalDiff === 500000, "reconciliation: a withdrawal on the statement that is not recorded in KAM shows as a difference");
}


/* ---- plans and projects: years, progress, overdue, who is responsible (1.13) */
{
  const nn = (type, name, props) => ({ type, name, props });
  const notes = [nn("member", "K001", { code: "K001", title: "Test One" }), nn("member", "K002", { code: "K002", title: "Test Two" }),
    nn("plan", "Plan A", { title: "Plan A", year: 2026, owner: "[[K001]]", status: "active" }), nn("plan", "Old plan", { title: "Old plan" }),
    nn("project", "P1 Pump", { code: "P1", title: "Pump", owner: "[[K002]]", start: "2026-03-01", end: "2027-02-28", plan: "[[Plan A]]", progress: 10 }), nn("project", "P2 Well", { code: "P2", title: "Well", start: "2025-01-01", end: "2025-06-30", status: "active", progress: 40 }),
    nn("milestone", "M1", { title: "M1", project: "[[P1 Pump]]", due: "2026-06-01", owner: "[[K002]]", done: "2026-05-30" }), nn("milestone", "M2", { title: "M2", project: "[[P1 Pump]]", due: "2026-07-01", owner: "[[K002]]" }),
    nn("task", "T1", { title: "T1", project: "[[P1 Pump]]", owner: "[[K001]]", progress: 50, end: "2026-12-10", status: "doing" }), nn("task", "T2", { title: "T2", plan: "[[Plan A]]", owner: "[[K001]]", progress: 100, end: "2026-05-01", status: "done" }), nn("task", "T3", { title: "T3", owner: "[[K002]]", progress: 0, end: "2026-09-01" })];
  const db = C.buildDb(notes, {}), P1 = db.projects.find(p => p.code === "P1"), P2 = db.projects.find(p => p.code === "P2"), A = db.plans.find(p => p.title === "Plan A");
  check(C.workProgress(db, "project", P1) === 50, "progress of a project = the average of its milestones and action items ((100 + 0 + 50) ÷ 3, rounded → 50)");
  check(C.workProgress(db, "plan", A) === 100, "a plan with one finished action item is 100%");
  check(C.workProgress(db, "project", P2) === 40, "a project with no tasks or milestones keeps the progress typed on it");
  check(C.inYear(P1, 2026) && C.inYear(P1, 2027) && !C.inYear(P1, 2028) && !C.inYear(P2, 2026) && C.inYear(P2, 2025), "a project is in every year its dates reach into");
  check(C.inYear(A, 2026) && !C.inYear(A, 2027) && C.undated(db.plans.find(p => p.title === "Old plan")), "a plan belongs to its year; a plan with no year is undated");
  check(C.dueState("2026-06-01", false, "2026-06-10") === "overdue" && C.dueState("2026-06-20", false, "2026-06-10") === "soon" && C.dueState("2026-09-20", false, "2026-06-10") === "open" && C.dueState("2026-01-01", true, "2026-06-10") === "done", "due states: overdue, soon (14 days), open, done");
  check(C.workOverdue(P2, "2026-12-18") && !C.workOverdue(P1, "2026-12-18"), "a project past its end date and not done is overdue");
  const r = C.responsibilities(db, 2026, "2026-12-18"), titles = r.map(x => x.title);
  check(!titles.includes("M1") && !titles.includes("T2") && titles.includes("M2") && titles.includes("T1") && titles.includes("T3"), "responsibilities list open items only");
  check(r.filter(x => x.owner === "K002").length >= 3 && r.find(x => x.title === "M2").state === "overdue", "responsibilities are grouped by owner and show overdue");
  const rp = C.responsibilities(db, 2026, "2026-12-18", "plan"), rj = C.responsibilities(db, 2026, "2026-12-18", "project");
  check(rp.every(x => x.type === "Plan" || /Plan A/.test(x.parent)) && !rp.some(x => x.title === "T3") && rj.some(x => x.title === "T3") && !rj.some(x => x.type === "Plan"), "the Plans list holds plan items, the Projects list holds project items and loose items");
}


/* ---- meeting calendar and investments (1.14) */
{
  check(C.nthWeekdayISO(2027, 1, 5, 3) === "2027-01-15" && C.nthWeekdayISO(2027, 1, 5, "last") === "2027-01-29" && C.nthWeekdayISO(2027, 2, 5, 3) === "2027-02-19" && C.nthWeekdayISO(2028, 2, 5, "last") === "2028-02-25", "third and last Friday of a month are found (Jan, Feb 2027; Feb 2028)");
  const plan = { year: 2027, when: "third", weekday: "Friday", time: "14:00", place: "Kamuli", moved: ["2027-03=2027-03-26"], skipped: ["2027-08"] }, d = C.meetingDates(plan);
  check(d.length === 12 && d[0].date === "2027-01-15" && d[11].date === "2027-12-17", "a year's calendar has 12 dates from the rule");
  check(d[2].date === "2027-03-26" && d[2].moved && d[2].base === "2027-03-19" && d[7].skipped && d[0].time === "14:00", "a month can be moved or cancelled; time and place carry over");
  check(C.meetingDates({ year: 2027, when: "fixed day", day: 31 })[1].date === "2027-02-28", "a fixed day beyond the month's end falls on its last day");
  check(C.ruleText(plan) === "the third Friday of every month" && C.longDate("2027-01-15") === "Fri 15 Jan 2027", "the rule and a date read in plain words");
  const db0 = C.buildDb([{ type: "meetingplan", name: "p26", props: { year: 2026, when: "last", weekday: "Friday" } }, { type: "meetingplan", name: "p27", props: plan }], {});
  check(C.nextMeeting(db0, "2026-12-22").date === "2026-12-25" && C.nextMeeting(db0, "2026-12-26").date === "2027-01-15" && C.nextMeeting(db0, "2027-07-20").date === "2027-09-17", "the next meeting runs across years and skips a cancelled month");
  /* stocks and assets */
  const nn = (type, name, props) => ({ type, name, props });
  const notes = [nn("investment", "ABC", { title: "ABC Bank", kind: "stock", symbol: "ABC", shares: 100, buy_price: 1000, price: 1200, bought: "2026-01-01", target_roi: 10 }),
    nn("investment", "US", { title: "US Tech", kind: "stock", symbol: "UST", shares: 10, buy_price: 50, price: 60, fx: 3700, bought: "2025-06-01" }),
    nn("investment", "Plot", { title: "Plot 7", kind: "land", cost: 5000000, value: 6000000, bought: "2024-12-22" }),
    nn("investment", "Maize", { title: "Maize farm", kind: "farm", cost: 2000000, value: 2000000, bought: "2026-01-01", status: "sold", sold_for: 2500000, sold_date: "2026-12-01" }),
    nn("invflow", "f1", { date: "2026-06-01", title: "Dividend", investment: "[[ABC]]", kind: "income", amount: 5000 }), nn("invflow", "f2", { date: "2026-06-02", title: "Fee", investment: "[[ABC]]", kind: "cost", amount: 1000 }),
    nn("invflow", "f3", { date: "2026-03-01", title: "Rent", investment: "[[Plot]]", kind: "income", amount: 300000 }),
    nn("quote", "q1", { date: "2026-02-10", investment: "[[ABC]]", price: 900 }), nn("quote", "q2", { date: "2026-03-15", investment: "[[ABC]]", price: 1100 }), nn("quote", "q3", { date: "2026-03-30", investment: "[[ABC]]", price: 1050 })];
  const db = C.buildDb(notes, {}), row = n => C.invRow(db, db.investments.find(i => i.note.name === n), "2026-12-22");
  const a = row("ABC"), u = row("US"), p = row("Plot"), f = row("Maize");
  check(a.cost === 100000 && a.value === 120000 && a.gain === 20000 && a.income === 5000 && a.costs === 1000 && a.total === 24000 && Math.abs(a.roi - 0.24) < 1e-9, "stock: cost 100,000, value 120,000, gain 20,000 plus net income 4,000 → ROI 24%");
  check(u.cost === 1850000 && u.value === 2220000 && u.gain === 370000, "an international stock is valued in shillings through its exchange rate (10 × 50 × 3,700; now 10 × 60 × 3,700)");
  check(p.cost === 5000000 && p.value === 6000000 && p.income === 300000 && Math.abs(p.roi - 0.26) < 1e-9 && p.annual !== null && p.annual > 0.1, "land: ROI counts the rise in value and the rent; an annual rate is shown after a year");
  check(f.sold && f.value === 2500000 && f.gain === 500000, "a sold asset uses what it sold for");
  check(a.perYear !== null && a.onTarget === true, "the yearly rate is compared with the target ROI");
  const s = C.monthEndPrices(db, db.investments.find(i => i.note.name === "ABC"), 2026), ch = C.monthChanges(s);
  check(s.ends[0] === 1000 && s.ends[1] === 900 && s.ends[2] === 1050 && s.ends[11] === 1050 && s.prev === null, "month-end prices carry the last known price forward (Jan = buy price, Feb 900, Mar 1,050)");
  check(Math.abs(ch[1] + 0.1) < 1e-9 && Math.abs(ch[2] - (1050 - 900) / 900) < 1e-9 && ch[3] === 0 && ch[0] === null, "monthly ups and downs: Feb −10%, Mar +16.7%, then flat");
  const pl = C.parsePriceList("ABC 1,250\nUS Tech\t61.5\nUST, 62\nNothing here\nZZZ 12", db.investments.filter(C.isStock));
  check(pl.matched.length === 3 && pl.matched[0].price === 1250 && pl.matched[1].price === 61.5 && pl.matched[2].inv.symbol === "UST" && pl.unknown.length === 2, "a pasted price list matches by symbol or name and reports the lines it could not match");
  check(C.parseQuoteResponse("twelvedata", { price: "171.25" }).price === 171.25 && /key/i.test(C.parseQuoteResponse("twelvedata", { code: 401, message: "Wrong API key", status: "error" }).error), "Twelve Data answers are read, and errors passed on in words");
  check(C.parseQuoteResponse("alphavantage", { "Global Quote": { "05. price": "99.10", "07. latest trading day": "2026-12-18" } }).date === "2026-12-18" && C.parseQuoteResponse("alphavantage", { Note: "limit reached" }).error === "limit reached", "Alpha Vantage answers are read, and the daily limit message is passed on");
}

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
