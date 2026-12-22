/* KAM – the meeting calendar (1.14). At the start of the year the members decide when to meet each month – for example the third Friday or the last
   Friday. That rule is kept once per year (a "meetingplan" note); the 12 dates are worked out from it (calc.js: meetingDates). Any month can be moved or
   cancelled. The next meeting goes into the monthly update, the personal statements and Follow up, and has its own reminder. */

const nextMeetingLine = () => {
  const n = nextMeeting(db, todayISO()); if (!n) return "";
  return `${longDate(n.date)}${n.time ? " at " + n.time : ""}${n.place ? ", " + n.place : ""}`;
};
function meetingReminder() {
  const n = nextMeeting(db, todayISO()); if (!n) return null;
  const name = db.settings.sacco_name || "SACCO", when = `${longDate(n.date)}${n.time ? " at " + n.time : ""}${n.place ? ", " + n.place : ""}`;
  const ag = asList(db.settings.agenda).map((a, i) => `${i + 1}. ${String(a).split("|")[0].trim()}`).join("\n");
  const subject = `${name} – meeting on ${longDate(n.date)}`;
  const text = `Dear members,\n\nThis is a reminder that our next meeting is on ${when}.\n\n${ag ? "Standing agenda:\n" + ag + "\n\n" : ""}Please come ready to give your savings and share your views.\n\nThank you.`;
  const wa = `*${name} – meeting reminder*\nOur next meeting: ${when}.${ag ? "\n\nAgenda:\n" + ag : ""}`;
  const emails = activeMembers(db).map(m => m.email).filter(Boolean), acct = String(db.settings.mail_account || "").trim(), enc = encodeURIComponent;
  const mail = acct ? `https://mail.google.com/mail/?view=cm&fs=1&authuser=${enc(acct)}&bcc=${enc(emails.join(","))}&su=${enc(subject)}&body=${enc(text)}` : `mailto:?bcc=${enc(emails.join(","))}&subject=${enc(subject)}&body=${enc(text)}`;
  return { n, when, subject, text, wa, mail, gmail: !!acct, waHref: `https://wa.me/?text=${enc(wa)}` };
}
function yearGrid(dates, y) {
  const today = todayISO(), mark = new Map(dates.map(d => [d.date, d]));
  return `<div class="yearcal">${Array.from({ length: 12 }, (_, i) => {
    const m = i + 1, lead = (new Date(Date.UTC(y, i, 1)).getUTCDay() + 6) % 7, n = daysIn(y, m), cells = [];
    for (let k = 0; k < lead; k++) cells.push("<td></td>");
    for (let d = 1; d <= n; d++) { const iso = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, mk = mark.get(iso);
      cells.push(`<td class="${mk ? (mk.skipped ? "mskip" : "mday") : ""}${iso === today ? " mtoday" : ""}" ${mk ? `title="${esc(longDate(iso))}${mk.skipped ? " – cancelled" : " – meeting"}"` : ""}>${d}</td>`); }
    const rows = []; for (let k = 0; k < cells.length; k += 7) rows.push(`<tr>${cells.slice(k, k + 7).join("")}${"<td></td>".repeat(Math.max(0, k + 7 - cells.length))}</tr>`);
    return `<div class="monthcal"><b>${MONTHS_LONG[i]}</b><table><tr>${["M", "T", "W", "T", "F", "S", "S"].map(x => `<th>${x}</th>`).join("")}</tr>${rows.join("")}</table></div>`;
  }).join("")}</div>`;
}
function meetingCalendarSection() {
  const y = view.year, plan = db.meetingplans.find(p => Number(p.year) === y), today = todayISO();
  if (!plan) {
    const prev = db.meetingplans.slice().reverse().find(p => Number(p.year) < y);
    return `<h2 id="meetCal">Meeting calendar ${y}</h2><div class="card"><p>No meeting days are set for ${y}. At the start of the year the members decide when to meet each month – for example the third Friday or the last Friday.</p>
    <div class="row noprint"><button class="primary" id="mcSetup" title="Choose the meeting rule for ${y}">Set up the ${y} calendar</button>${prev ? `<button id="mcCopy" title="Start from ${prev.year}'s rule, time and place">Copy ${prev.year}'s rule</button>` : ""}</div></div>`;
  }
  const dates = meetingDates(plan), held = d => db.meetings.find(m => String(m.date) === d.date);
  const rows = dates.map((d, i) => {
    const m = held(d), diff = daysBetween(today, d.date);
    const st = d.skipped ? `<span class="muted">cancelled</span>` : m ? `<span class="ok">✓ held${String(m.note.body || "").trim() ? ", minutes kept" : ""}</span>` : diff < -45 ? `<span class="muted">no meeting note</span>` : diff < 0 ? `<span class="warn">no meeting recorded</span>` : diff === 0 ? `<b class="ok">today</b>` : `in ${diff} day${diff === 1 ? "" : "s"}`;
    return tr([MONTHS_LONG[i], `<b>${esc(longDate(d.date))}</b>${d.moved ? ` <span class="pill" title="Moved from ${esc(longDate(d.base))}">moved</span>` : ""}`, esc([d.time, d.place].filter(Boolean).join(" · ")), st,
      `<span class="noprint"><input type="date" data-mcmove="${d.month}" value="${esc(d.date)}" title="Move this month's meeting to another day"> ${d.moved ? `<button class="lnk" data-mcreset="${d.month}" title="Back to ${esc(longDate(d.base))}">Reset</button> · ` : ""}<button class="lnk" data-mcskip="${d.month}" title="${d.skipped ? "Hold this month's meeting after all" : "No meeting this month"}">${d.skipped ? "Restore" : "Cancel"}</button>${m ? ` · <button class="lnk" data-edit="${esc(m.note.path)}">Open minutes</button>` : !d.skipped ? ` · <button class="lnk" data-newmeeting="1" data-date="${esc(d.date)}" title="Create the meeting with its agenda">+ Meeting</button>` : ""}</span>`], d.skipped ? "dim" : "");
  });
  const r = meetingReminder(), upcoming = r && r.n.plan === plan;
  return `<h2 id="meetCal">Meeting calendar ${y}</h2>
  <div class="card"><div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><span>We meet <b>${esc(ruleText(plan))}</b>${plan.time ? ` at <b>${esc(plan.time)}</b>` : ""}${plan.place ? `, <b>${esc(plan.place)}</b>` : ""}. <span class="muted small">Decided at the start of ${y}.</span></span><span style="margin-left:auto"></span><button class="lnk noprint" data-edit="${esc(plan.note.path)}" title="Change the rule, time or place for ${y}">Change the rule</button></div></div>
  ${yearGrid(dates, y)}
  ${tbl(["Month", "Meeting day", "Time and place", "Status", ""], rows)}
  ${r ? `<div class="card" id="meetRemind"><h3 style="margin:0 0 4px">Next meeting: ${esc(r.when)}</h3><p class="small muted" style="margin:0 0 8px">Send the members a reminder. KAM opens the message; press Send in ${r.gmail ? "Gmail" : "your mail program"} or WhatsApp.</p>
    <div class="row noprint"><a class="btn" href="${r.mail}" ${r.gmail ? 'target="_blank" rel="noopener"' : ""} title="Opens an email to all members in BCC">Email the members</a><a class="btn" href="${r.waHref}" target="_blank" rel="noopener" title="Opens WhatsApp – choose the group chat">WhatsApp</a><button id="mcRemSent" title="Save a record that the reminder was sent">Mark reminder as sent</button></div></div>` : ""}`;
}
function bindCalendar() {
  const plan = db.meetingplans.find(p => Number(p.year) === view.year);
  if ($("mcSetup")) $("mcSetup").onclick = () => openEditor("meetingplan", null, { year: view.year, when: "third", weekday: "Friday", time: "14:00" });
  if ($("mcCopy")) $("mcCopy").onclick = () => { const p = db.meetingplans.slice().reverse().find(x => Number(x.year) < view.year); openEditor("meetingplan", null, { year: view.year, when: p.when, weekday: p.weekday, day: p.day, time: p.time, place: p.place }); };
  const setList = async (key, list) => { await saveNote(plan.note, { [key]: list.length ? list : REMOVE }); refreshDb(); render(); };
  document.querySelectorAll("[data-mcmove]").forEach(el => el.onchange = () => guarded(async () => {
    const month = el.dataset.mcmove, base = meetingDates(plan).find(d => d.month === month).base, rest = asList(plan.moved).filter(s => !String(s).startsWith(month + "="));
    await setList("moved", el.value && el.value !== base ? [...rest, `${month}=${el.value}`] : rest); status("Meeting moved.");
  }));
  document.querySelectorAll("[data-mcreset]").forEach(el => el.onclick = () => guarded(async () => { await setList("moved", asList(plan.moved).filter(s => !String(s).startsWith(el.dataset.mcreset + "="))); status("Back to the usual day."); }));
  document.querySelectorAll("[data-mcskip]").forEach(el => el.onclick = () => guarded(async () => { const m = el.dataset.mcskip, l = asList(plan.skipped).map(String); await setList("skipped", l.includes(m) ? l.filter(x => x !== m) : [...l, m]); }));
  if ($("mcRemSent")) $("mcRemSent").onclick = () => guarded(async () => {
    const r = meetingReminder(); if (!r) return;
    await createNote("update", { date: todayISO(), title: `Meeting reminder – ${longDate(r.n.date)}`, kind: "meeting", recipients: activeMembers(db).map(m => m.code) }, r.text);
    refreshDb(); render(); status("Reminder recorded under Updates › Sent.");
  });
}
