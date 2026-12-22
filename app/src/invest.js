/* KAM – Investments (1.14). Shares the SACCO buys (prices kept month by month, updated online or by hand) and other assets such as land and farms
   (cost, value, income, costs). Every investment shows its gain or loss and its ROI. Independent of Projects, Plans and Meetings. */

const SOP_STEPS = [
  ["Before buying", ["Write down the purpose, the amount and the share of the fund it will use.", "Members decide at a meeting; record the date in <i>Approved at the meeting on</i>.", "Check the seller or broker, the fees and the papers (share certificate, title deed, agreement). Note the main risks and how the SACCO would get out.", "Add it here: cost including fees, date, the member responsible and a <i>target return per year</i>."]],
  ["Every month", ["Stocks: update the price (online, pasted or typed). Assets: note anything that changed.", "Record income received (dividends, rent, harvest sales) and costs paid (fees, tax, upkeep, wages) with <i>+ Income or cost</i>."]],
  ["Every three months", ["Open the ROI table: is the yearly return on target? Is it better than the fund's own interest?", "Decide: hold, add or sell. Write the decision in the investment's notes and press <i>Reviewed today</i>."]],
  ["Every year", ["Revalue land, farms and property (a valuer's figure or recent sales nearby) and enter the value with its date.", "Report each investment's value, income and ROI to the members at the year-end meeting. Check documents and insurance."]],
  ["When selling", ["Members approve the sale at a meeting. Enter the sale date and what it sold for, set the status to <i>sold</i>, and bank the money into the fund."]]];

const fmtPct = (v, d = 1) => v === null || v === undefined || isNaN(v) ? "–" : `${(v * 100).toFixed(d)}%`;
const pctCell = (v, d = 1) => ({ v: v === null || v === undefined || isNaN(v) ? "–" : `<span class="${v > 0.0005 ? "ok" : v < -0.0005 ? "bad" : ""}">${v > 0 ? "+" : ""}${fmtPct(v, d)}</span>`, c: "n" });
const gainCell = v => ({ v: `<span class="${v > 0 ? "ok" : v < 0 ? "bad" : ""}">${v > 0 ? "+" : ""}${nn(v)}</span>`, c: "n" });
function sparkline(vals) {
  const pts = vals.map((v, i) => [i, v]).filter(p => p[1] !== null); if (pts.length < 2) return `<span class="muted small">–</span>`;
  const lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1])), sp = hi - lo || 1;
  const d = pts.map(([i, v], k) => `${k ? "L" : "M"}${(i * 9 + 2).toFixed(1)},${(22 - (v - lo) / sp * 18).toFixed(1)}`).join(" "), up = pts.at(-1)[1] >= pts[0][1];
  return `<svg width="${12 * 9 + 4}" height="26" viewBox="0 0 ${12 * 9 + 4} 26" role="img" aria-label="Price through the year"><path d="${d}" fill="none" stroke="var(${up ? "--ok" : "--bad"})" stroke-width="1.8"/></svg>`;
}
const invRef = i => esc(i.title || i.note.name);
const invOwner = i => { const c = i.owner ? db.memberCode(i.owner) : ""; return c ? memberCell(c) : `<span class="muted">nobody yet</span>`; };

async function recordPrice(inv, price, date, source) {
  const ex = db.quotes.find(q => refIs(q.investment, inv) && String(q.date) === date);
  if (ex) await saveNote(ex.note, { price, source }); else await createNote("quote", { date, title: inv.title || inv.note.name, investment: `[[${inv.note.name}]]`, price, source });
  if (!inv.price_date || String(inv.price_date) <= date) await saveNote(inv.note, { price, price_date: date });
}
const delay = ms => new Promise(r => setTimeout(r, ms));
async function fetchOnlinePrices() {
  const provider = String(db.settings.quote_provider || "").trim().toLowerCase(), key = String(db.settings.quote_key || "").trim(), out = $("fetchMsg");
  if (!provider || !key) throw new Error("Choose the quote service and enter its free key under Settings › Edit settings first.");
  const list = db.investments.filter(i => isStock(i) && i.symbol && !/sold/i.test(i.status || "") && /international/i.test(i.market || "International"));
  if (!list.length) throw new Error("No international stock with a symbol to update. Uganda shares are updated by Paste prices or by hand.");
  const gap = provider === "alphavantage" ? 13000 : 8000; let ok = 0; const bad = [];
  for (const [k, inv] of list.entries()) {
    if (out) out.textContent = `Fetching ${inv.symbol} (${k + 1} of ${list.length})…`;
    try {
      const url = provider === "alphavantage" ? `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${encodeURIComponent(inv.symbol)}&apikey=${encodeURIComponent(key)}` : `https://api.twelvedata.com/price?symbol=${encodeURIComponent(inv.symbol)}&apikey=${encodeURIComponent(key)}`;
      const r = parseQuoteResponse(provider, await (await fetch(url, { cache: "no-store" })).json());
      if (r.error) throw new Error(r.error);
      await recordPrice(inv, r.price, /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : todayISO(), "online"); ok++;
    } catch (e) { bad.push(`${inv.symbol}: ${e.message && e.message !== "Failed to fetch" ? e.message : "could not reach the quote service – check the internet connection"}`); }
    if (k < list.length - 1) await delay(gap);
  }
  refreshDb(); render();
  status(`Prices updated for ${ok} of ${list.length} stock${list.length === 1 ? "" : "s"}.${bad.length ? " " + bad.join(" · ") : ""}`, bad.length ? "warn" : undefined);
}

function pageInvestments() {
  const today = todayISO(), y = view.year, all = db.investments.map(i => invRow(db, i, today)), hold = all.filter(r => !r.sold), sold = all.filter(r => r.sold);
  const stocks = hold.filter(r => isStock(r.inv)), assets = hold.filter(r => !isStock(r.inv)), sum = (l, k) => l.reduce((s, r) => s + r[k], 0);
  const k = (l, v, t, cls = "") => `<div class="kpi" title="${esc(t)}"><span>${esc(l)}</span><b class="${cls}">${v}</b></div>`;
  const tc = sum(hold, "cost"), tr_ = sum(hold, "total");
  const provider = String(db.settings.quote_provider || "").trim(), hasKey = provider && String(db.settings.quote_key || "").trim();
  const flows = db.invflows.filter(f => String(f.date).slice(0, 4) === String(y));
  const stockTable = stocks.length ? tbl(["Stock", ["Shares", "n"], ["Buy price", "n"], ["Price now", "n"], ["Cost", "n"], ["Value now", "n"], ["Gain / loss", "n"], ["%", "n"], "Responsible", ""], stocks.map(r => { const i = r.inv, late = i.price_date && daysBetween(String(i.price_date), today) > 30;
    return tr([`<b>${invRef(i)}</b> <span class="muted small">${esc(i.symbol || "")} · ${esc(i.market || "")}</span>`, N(i.shares), { v: `${nn(i.buy_price)}${i.currency && i.currency !== "UGX" ? ` <span class="muted small">${esc(i.currency)}</span>` : ""}`, c: "n" },
      { v: `${nn(i.price || i.buy_price)}${i.price_date ? `<br><span class="small ${late ? "warn" : "muted"}" title="${late ? "More than 30 days old – update it" : "Date of this price"}">${esc(i.price_date)}</span>` : ""}`, c: "n" }, N(r.cost), N(r.value), gainCell(r.gain), pctCell(r.gainPct), invOwner(i),
      `<span class="noprint"><button class="lnk" data-addprice="${esc(i.note.name)}" title="Type in today's price">+ Price</button> · <button class="lnk" data-edit="${esc(i.note.path)}">Edit</button></span>`]); })) : `<p class="muted">No stocks yet – press + Stock.</p>`;
  const monthly = stocks.length ? tbl(["Stock", ...MONTHS.map(m => [m, "n"]), ["Year", "n"], "Trend"], stocks.map(r => { const s = monthEndPrices(db, r.inv, y), ch = monthChanges(s), first = s.ends.find(v => v !== null), last = [...s.ends].reverse().find(v => v !== null), base = s.prev || first;
    return tr([`<b>${invRef(r.inv)}</b>`, ...ch.map(v => pctCell(v)), pctCell(base && last ? (last - base) / base : null), sparkline(s.ends)]); })) : "";
  const assetTable = assets.length ? tbl(["Asset", "Kind", "Bought", ["Cost", "n"], ["Value now", "n"], "Valued on", ["Gain / loss", "n"], ["%", "n"], "Responsible", ""], assets.map(r => { const i = r.inv, old = daysBetween(String(i.valued || i.bought || today), today) > 365;
    return tr([`<b>${invRef(i)}</b>${i.location ? ` <span class="muted small">${esc(i.location)}</span>` : ""}`, esc(i.kind || ""), esc(i.bought || ""), N(r.cost), N(r.value), `<span class="${old ? "warn" : ""}" title="${old ? "Not valued for over a year – revalue it" : ""}">${esc(i.valued || "not valued")}</span>`, gainCell(r.gain), pctCell(r.gainPct), invOwner(i), `<span class="noprint"><button class="lnk" data-edit="${esc(i.note.path)}">Edit</button></span>`]); })) : `<p class="muted">No land, farms or other assets yet – press + Asset.</p>`;
  const roi = all.length ? tbl(["Investment", ["Held", "n"], ["Cost", "n"], ["Value / sold for", "n"], ["Income", "n"], ["Costs", "n"], ["Total return", "n"], ["ROI", "n"], ["Per year", "n"], ["Target", "n"], "On target?", "Reviewed", ""], all.map(r => { const i = r.inv, yrs = r.days / 365, rev = i.reviewed || "", stale = !r.sold && (!rev || daysBetween(String(rev), today) > 90);
    const rate = r.annual ?? r.perYear;
    return tr([`<b>${invRef(i)}</b>${r.sold ? ` <span class="pill">sold</span>` : ""}`, { v: r.days ? (yrs >= 1 ? `${yrs.toFixed(1)} yr` : `${Math.round(r.days / 30)} mo`) : "–", c: "n" }, N(r.cost), N(r.value), N(r.income), N(r.costs), gainCell(r.total), pctCell(r.roi), pctCell(rate), { v: r.target ? fmtPct(r.target, 0) : "–", c: "n" },
      r.onTarget === null ? `<span class="muted">–</span>` : r.onTarget ? `<span class="ok">✓ yes</span>` : `<span class="bad">below target</span>`, `<span class="${stale ? "warn" : "muted"}">${rev ? esc(rev) : "never"}</span>`,
      r.sold ? "" : `<span class="noprint"><button class="lnk" data-invreviewed="${esc(i.note.path)}" title="Record that you reviewed this investment today">Reviewed today</button></span>`]); }))
    + `<p class="muted small">ROI = (value now − cost + income − costs) ÷ cost. <b>Per year</b> turns it into a yearly rate (compounded once held a year). It is compared with the <i>target return per year</i> set on the investment.</p>` : `<p class="muted">Nothing to compare yet.</p>`;
  const flowTable = flows.length ? tbl(["Date", "Investment", "What", "Kind", ["Amount", "n"], ""], flows.slice().reverse().map(f => { const inv = db.investments.find(i => refIs(f.investment, i)); return tr([esc(f.date), inv ? invRef(inv) : "", esc(f.title), f.kind === "income" ? `<span class="ok">income</span>` : "cost", N(f.amount), `<button class="lnk noprint" data-edit="${esc(f.note.path)}">Edit</button>`]); })) : `<p class="muted">No income or costs recorded for ${y}.</p>`;
  return `<h1>Investments</h1><p class="muted small">Shares and other assets the SACCO has invested in, with their gain or loss and ROI. Independent of the fund, Projects and Plans.</p>
  <div class="row noprint"><button class="primary" data-newinv="stock" title="Add shares the SACCO has bought">+ Stock</button><button data-newinv="land" title="Add land, a farm, property or another asset">+ Asset</button><button data-newinv-flow="1" title="Record rent, a dividend, harvest income or a cost">+ Income or cost</button>
    <button id="fetchPrices" title="${hasKey ? "Fetch the latest price of each international stock" : "Set the quote service and key in Settings first"}">Update prices online</button><button id="pasteToggle" title="Paste a price list, e.g. for Uganda shares">Paste prices</button></div>
  <div id="fetchMsg" class="small muted"></div>
  <div class="kpis">${k("Invested", money(tc), "Cost of what the SACCO still holds")}${k("Value now", money(sum(hold, "value")), "Stocks at their latest price; assets at their latest value")}${k("Gain / loss", `${sum(hold, "gain") > 0 ? "+" : ""}${nn(sum(hold, "gain"))}`, "Value now − cost", sum(hold, "gain") < 0 ? "bad" : "ok")}${k("Net income", money(sum(all, "net")), "Income received − costs paid, all time")}${k("Total return", tc ? fmtPct(tr_ / tc) : "–", "(Gain + net income) ÷ cost of what is held", tr_ < 0 ? "bad" : "ok")}</div>
  <div id="pastePrices" class="card" style="display:none"><h3 style="margin:0 0 4px">Paste prices</h3><p class="small muted">One line per stock: the symbol or name, then the price – for example <code>ABC 1,250</code>. KAM matches the lines and shows what it found before saving.</p>
    <textarea id="pasteText" rows="5" style="width:100%" placeholder="ABC 1,250&#10;XYZ 310.5"></textarea><div class="row"><label class="small">Price date <input type="date" id="pasteDate" value="${today}"></label><button id="pasteRead">Read the list</button></div><div id="pasteOut"></div></div>
  <h2 id="invStocks">Stocks</h2>${stockTable}
  ${stocks.length ? `<h2>Month by month ${y}</h2><p class="muted small">Change in the price from the end of the previous month. Prices carry forward until a new one is recorded.</p>${monthly}` : ""}
  <h2 id="invAssets">Land, farms and other assets</h2>${assetTable}
  <h2 id="invRoi">Return on investment</h2>${roi}
  <h2>Income and costs ${y}</h2>${flowTable}
  <details id="invSop" class="card" style="margin-top:14px"><summary><b>How we manage an investment</b> – standard steps</summary>${SOP_STEPS.map(([h, l]) => `<h3 style="margin:10px 0 2px">${h}</h3><ul>${l.map(x => `<li>${x}</li>`).join("")}</ul>`).join("")}</details>
  ${sold.length ? `<p class="muted small">${sold.length} sold investment${sold.length === 1 ? "" : "s"} shown in the ROI table.</p>` : ""}
  <p class="muted small">Online prices come from a free quote service (set under Settings) and are only fetched when you press Update prices online. They are not investment advice.</p>`;
}
function bindInvest() {
  const newInv = kind => openEditor("investment", null, isStockKind(kind) ? { kind: "stock", status: "holding", market: "International", currency: "USD", fx: 3700, bought: todayISO() } : { kind, status: "holding", currency: "UGX", fx: 1, bought: todayISO() });
  const isStockKind = k => k === "stock";
  document.querySelectorAll("[data-newinv]").forEach(el => el.onclick = () => newInv(el.dataset.newinv));
  document.querySelectorAll("[data-newinv-flow]").forEach(el => el.onclick = () => openEditor("invflow", null, { date: todayISO(), kind: "income" }));
  document.querySelectorAll("[data-addprice]").forEach(el => el.onclick = () => { const inv = db.investments.find(i => i.note.name === el.dataset.addprice); if (inv) openEditor("quote", null, { date: todayISO(), investment: `[[${inv.note.name}]]`, title: inv.title || inv.note.name, price: inv.price || inv.buy_price, source: "manual" }); });
  document.querySelectorAll("[data-invreviewed]").forEach(el => el.onclick = () => guarded(async () => { const n = findNote(el.dataset.invreviewed); if (n) { await saveNote(n, { reviewed: todayISO() }); refreshDb(); render(); status("Marked as reviewed today."); } }));
  if ($("fetchPrices")) $("fetchPrices").onclick = () => guarded(fetchOnlinePrices);
  if ($("pasteToggle")) $("pasteToggle").onclick = () => { const p = $("pastePrices"); p.style.display = p.style.display === "none" ? "" : "none"; };
  if ($("pasteRead")) $("pasteRead").onclick = () => {
    const r = parsePriceList($("pasteText").value, db.investments.filter(i => isStock(i) && !/sold/i.test(i.status || ""))), out = $("pasteOut"), date = $("pasteDate").value || todayISO();
    out.innerHTML = `${r.matched.length ? tbl(["Stock", ["Old price", "n"], ["New price", "n"]], r.matched.map(m => tr([invRef(m.inv), N(m.inv.price || m.inv.buy_price), N(m.price)]))) + `<div class="row"><button class="primary" id="pasteSave">Save ${r.matched.length} price${r.matched.length === 1 ? "" : "s"} for ${esc(date)}</button></div>` : `<p class="warn">No lines matched a stock. Use each stock's symbol or name.</p>`}
      ${r.unknown.length ? `<p class="small warn">Not matched: ${r.unknown.map(esc).join(" · ")}</p>` : ""}`;
    if ($("pasteSave")) $("pasteSave").onclick = () => guarded(async () => { for (const m of r.matched) await recordPrice(m.inv, m.price, date, "pasted"); refreshDb(); render(); status(`Saved ${r.matched.length} price${r.matched.length === 1 ? "" : "s"}.`); });
  };
}
