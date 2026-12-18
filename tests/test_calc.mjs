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

console.log(fails ? `${fails} FAILED` : "ALL PASSED");
process.exit(fails ? 1 : 0);
