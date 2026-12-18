/* KAM – Plans and Projects (1.13). Two independent sections for managing the year's work: follow up, accountability, implementation.
   Both have: the year (the one in the top bar), an owner, a status, milestones, action items with an owner and due date, a timeline,
   and "who is responsible for what". A project may be linked to a plan (optional) – each also works on its own.
   Plan/project progress comes from its tasks and milestones when it has any (calc.js: workProgress). */

const wStatusPill = s => { const x = String(s || "planned").toLowerCase(); return `<span class="tag ${x === "done" ? "ok" : /hold|blocked/.test(x) ? "warn" : x === "dropped" ? "muted" : ""}">${esc(x)}</span>`; };
const dueTag = (state, due) => state === "overdue" ? `<span class="bad" title="Past its due date and not done">overdue</span>` : state === "soon" ? `<span class="warn" title="Due within 14 days">due soon</span>` : state === "done" ? `<span class="ok">✓ done</span>` : (due ? "" : `<span class="muted small">no date</span>`);
const ownerCell = o => { const c = o ? db.memberCode(o) : ""; return c ? memberCell(c) : `<span class="muted">no owner</span>`; };
const statusSelect = (it, list) => `<select data-wstatus="${esc(it.note.path)}" class="noprint" title="Change the status">${list.map(o => `<option ${String(it.status || "planned").toLowerCase() === o ? "selected" : ""}>${o}</option>`).join("")}</select>`;

function milestoneTable(list) {
  if (!list.length) return `<p class="muted small">No milestones yet.</p>`;
  const today = todayISO();
  return tbl(["", "Milestone", "Responsible", "Due", "Status", ""], list.map(m => { const st = dueState(m.due, !!m.done, today);
    return tr([`<span class="${m.done ? "ok" : st === "overdue" ? "bad" : "warn"}">◆</span>`, esc(m.title), ownerCell(m.owner), esc(m.due || ""), m.done ? `<span class="ok">✓ done ${esc(m.done)}</span>` : dueTag(st, m.due),
      `<button class="lnk noprint" data-mdone="${esc(m.note.path)}" title="${m.done ? "Open this milestone again" : "Mark this milestone as done today"}">${m.done ? "Reopen" : "Mark done"}</button> · <button class="lnk noprint" data-edit="${esc(m.note.path)}" title="Edit this milestone">Edit</button>`], m.done ? "dim" : ""); }));
}
function taskTable(list) {
  if (!list.length) return `<p class="muted small">No action items yet.</p>`;
  const today = todayISO();
  return tbl(["Action item", "Responsible", "Start", "Due", "Progress", "Status", ""], list.map(t => { const done = taskDone(t), st = dueState(t.end, done, today);
    return tr([`${t.phase ? `<span class="muted small">${esc(t.phase)} · </span>` : ""}${esc(t.title)}`, ownerCell(t.owner), esc(t.start || ""), esc(t.end || ""),
      `<progress max="100" value="${done ? 100 : Math.max(0, Math.min(100, num(t.progress)))}"></progress> ${done ? 100 : Math.round(num(t.progress))}%`, done ? `<span class="ok">✓ done</span>` : `${esc(t.status || "todo")} ${dueTag(st, t.end)}`,
      `<button class="lnk noprint" data-tdone="${esc(t.note.path)}" title="${done ? "Open this action item again" : "Mark this action item as done"}">${done ? "Reopen" : "Mark done"}</button> · <button class="lnk noprint" data-edit="${esc(t.note.path)}" title="Edit this action item">Edit</button>`], done ? "dim" : ""); }));
}
/* one plan or project: its owner, status, progress, milestones and action items */
function workCard(kind, it) {
  const today = todayISO(), { tasks, milestones } = workParts(db, kind, it), pr = workProgress(db, kind, it), late = workOverdue(it, today);
  const ref = esc(it.note.name), plan = kind === "project" && it.plan ? db.plans.find(p => refIs(it.plan, p)) : null, linked = kind === "plan" ? db.projects.filter(p => refIs(p.plan, it)) : [];
  const obj = kind === "project" && it.objective ? db.objectives.find(o => o.code === linkName(it.objective)) : null;
  const openT = tasks.filter(t => !taskDone(t)).length, openM = milestones.filter(m => !m.done).length;
  return `<div class="card workcard" id="work_${ref.replace(/[^A-Za-z0-9]/g, "_")}">
  <div class="row" style="align-items:center;gap:10px;flex-wrap:wrap"><h2 style="margin:0">${esc(it.title)}${it.code ? " " + codePill(it.code, "Code") : ""}</h2>${wStatusPill(it.status)}${late ? `<span class="bad small">past its end date</span>` : ""}
    <span style="margin-left:auto"></span>${statusSelect(it, WORK_STATUS)}<button class="lnk noprint" data-edit="${esc(it.note.path)}" title="Edit this ${kind}">Edit</button></div>
  <p class="small" style="margin:6px 0"><progress max="100" value="${pr}"></progress> <b>${pr}%</b> · ${openM} open milestone${openM === 1 ? "" : "s"} · ${openT} open action item${openT === 1 ? "" : "s"}</p>
  <p class="small muted" style="margin:4px 0">Responsible: ${ownerCell(it.owner)}${it.start || it.end ? ` · ${esc(it.start || "…")} → ${esc(it.end || "…")}` : ""}${kind === "project" && it.cost ? ` · Cost ${money(it.cost)}` : ""}${it.committee ? ` · ${esc(it.committee)}` : ""}${obj ? ` · Objective ${esc(obj.code)}` : ""}${plan ? ` · Part of plan <b>${esc(plan.title)}</b>` : ""}</p>
  ${it.goal ? `<p class="small" style="margin:4px 0"><b>Goal:</b> ${esc(it.goal)}</p>` : ""}${it.comment ? `<p class="small muted" style="margin:4px 0">${esc(it.comment)}</p>` : ""}
  <h3 style="margin:10px 0 4px">Milestones</h3>${milestoneTable(milestones)}
  <h3 style="margin:10px 0 4px">Action items</h3>${taskTable(tasks)}
  <div class="row noprint"><button data-addto="milestone" data-kind="${kind}" data-ref="${ref}" title="Add a milestone to this ${kind}">+ Milestone</button><button data-addto="task" data-kind="${kind}" data-ref="${ref}" title="Add an action item to this ${kind}">+ Action item</button></div>
  ${linked.length ? `<p class="small" style="margin:8px 0 0"><b>Projects under this plan:</b> ${linked.map(p => `${projectRef(p)} ${workProgress(db, "project", p)}%`).join(" · ")}</p>` : ""}
  ${it.note.body ? `<details style="margin-top:8px"><summary class="small">Notes</summary><div class="md">${mdToHtml(it.note.body)}</div></details>` : ""}</div>`;
}
const workKpis = (items, kind) => {
  const today = todayISO(), parts = items.map(i => workParts(db, kind, i)), ms = parts.flatMap(p => p.milestones), ts = parts.flatMap(p => p.tasks);
  const k = (l, v, t, cls = "") => `<div class="kpi" title="${esc(t)}"><span>${esc(l)}</span><b class="${cls}">${v}</b></div>`;
  const od = ms.filter(m => dueState(m.due, !!m.done, today) === "overdue").length + ts.filter(t => dueState(t.end, taskDone(t), today) === "overdue").length;
  return `<div class="kpis">${k(`${kind === "plan" ? "Plans" : "Projects"}`, items.length, "In the year shown")}${k("Done", items.filter(workDone).length, "Marked done")}${k("Open milestones", ms.filter(m => !m.done).length, "Not yet done")}${k("Open action items", ts.filter(t => !taskDone(t)).length, "Not yet done")}${k("Overdue", od, "Milestones and action items past their due date", od ? "bad" : "")}</div>`;
};
function respTable(scope) {
  const rows = responsibilities(db, view.year, todayISO(), scope);
  if (!rows.length) return `<p class="muted small">Nothing open for ${view.year}.</p>`;
  return tbl(["Responsible", "What", "Kind", "Part of", "Due", ""], rows.map(r => tr([r.owner ? memberCell(r.owner) : `<span class="muted">no owner</span>`, esc(r.title), esc(r.type), esc(r.parent), esc(r.due), dueTag(r.state, r.due)])));
}
function ganttRows(kind, items) {
  const rows = [];
  for (const it of items) { const { tasks, milestones } = workParts(db, kind, it);
    rows.push({ label: it.title, level: 0, start: it.start, end: it.end, progress: workProgress(db, kind, it), marks: milestones.map(m => ({ date: m.due, done: !!m.done, title: m.title })) });
    for (const t of tasks) rows.push({ label: t.title, level: 1, start: t.start, end: t.end, progress: taskDone(t) ? 100 : num(t.progress), marks: [] }); }
  return rows;
}
const yearHint = kind => `<p class="muted small">Showing ${kind} for <b>${view.year}</b> – change the year in the top bar. ${kind === "plans" ? "Plans and projects are managed separately; a project can be linked to a plan when you want to." : ""}</p>`;

function pagePlans() {
  const y = view.year, list = db.plans.filter(p => inYear(p, y)), und = db.plans.filter(p => undated(p) && !inYear(p, y));
  return `<h1>Plans ${y}</h1>${yearHint("plans")}
  <div class="row noprint"><button class="primary" data-new="plan" title="Add a plan for ${y}">+ Plan</button><button data-addto="milestone" data-kind="plan" data-ref="" title="Add a milestone to a plan">+ Milestone</button><button data-addto="task" data-kind="plan" data-ref="" title="Add an action item to a plan">+ Action item</button></div>
  ${workKpis(list, "plan")}
  <h2>Timeline ${y}</h2><div id="planGantt">${yearGantt(ganttRows("plan", list), y)}</div>
  <h2 id="responsibilities">Who is responsible for what</h2>${respTable("plan")}
  <h2>Plans for ${y}</h2>${list.length ? list.map(p => workCard("plan", p)).join("") : `<p class="muted">No plans for ${y} yet – press + Plan.</p>`}
  ${und.length ? `<h2 id="undatedPlans">Plans with no year yet</h2><p class="muted small">Press Edit and give each a year (and dates) to place it on a year's timeline.</p>${und.map(p => workCard("plan", p)).join("")}` : ""}`;
}
function pageProjects() {
  const y = view.year, list = db.projects.filter(p => inYear(p, y)), und = db.projects.filter(p => undated(p) && !inYear(p, y));
  const loose = db.tasks.filter(t => !db.projects.some(p => refIs(t.project, p)) && !db.plans.some(p => refIs(t.plan, p)) && (!t.end || String(t.end).slice(0, 4) === String(y) || String(t.start).slice(0, 4) === String(y)));
  const looseM = db.milestones.filter(m => !db.projects.some(p => refIs(m.project, p)) && !db.plans.some(p => refIs(m.plan, p)) && (!m.due || String(m.due).slice(0, 4) === String(y)));
  const rows = ganttRows("project", list);
  if (loose.length || looseM.length) { rows.push({ label: "Other action items", level: 0, marks: looseM.map(m => ({ date: m.due, done: !!m.done, title: m.title })) }); for (const t of loose) rows.push({ label: t.title, level: 1, start: t.start, end: t.end, progress: taskDone(t) ? 100 : num(t.progress), marks: [] }); }
  return `<h1>Projects ${y}</h1>${yearHint("projects")}
  <div class="row noprint"><button data-new="project" class="primary" title="Add a project or activity">+ Project</button><button data-addto="milestone" data-kind="project" data-ref="" title="Add a milestone to a project">+ Milestone</button><button data-addto="task" data-kind="project" data-ref="" title="Add an action item to a project">+ Action item</button><button data-new="objective" title="Add an objective">+ Objective</button></div>
  ${workKpis(list, "project")}
  <h2>Timeline ${y}</h2><div id="projGantt">${yearGantt(rows, y)}</div>
  <h2 id="responsibilities">Who is responsible for what</h2>${respTable("project")}
  <h2>Projects and activities for ${y}</h2><p class="muted small">Total cost of these projects: ${money(list.reduce((s, p) => s + num(p.cost), 0))}</p>
  ${list.length ? list.map(p => workCard("project", p)).join("") : `<p class="muted">No projects for ${y} yet – press + Project.</p>`}
  ${loose.length || looseM.length ? `<h2 id="looseItems">Other action items</h2><p class="muted small">Not part of any project or plan.</p>${looseM.length ? milestoneTable(looseM) : ""}${loose.length ? taskTable(loose) : ""}` : ""}
  ${und.length ? `<h2>Projects with no dates yet</h2><p class="muted small">Press Edit and give each a start and end date to place it on a year's timeline.</p>${und.map(p => workCard("project", p)).join("")}` : ""}
  <details style="margin-top:14px"><summary><b>Objectives</b> – what the projects are for</summary>${objectiveTable()}</details>`;
}
