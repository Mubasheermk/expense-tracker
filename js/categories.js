/* Spendly · Custom categories and budgets.
   Classic script: shares global scope with the other js/ files; load order is set in index.html. */

/* ---------------- Custom categories ---------------- */
const QUICK_ICONS = ["🏠","🐶","🎁","💼","☕","🍷","🏋️","🎮","👶","🚌","💇","🧹","🛠️","📱","🌱","🧾","⛽","🎓","💝","🏦"];
const CAT_COLORS = ["#e84393","#0984e3","#00b894","#fdcb6e","#6c5ce7","#e17055","#00cec9","#d63031","#a29bfe","#2d3436"];
function renderCatManager(){
  $("catCustomList").innerHTML = customCats.length
    ? customCats.map((c,i) => `<div class="rec"><div class="ic" style="background:${c.color}22">${esc(c.icon)}</div>
        <div class="info"><div class="t">${esc(c.name)}</div><div class="m"><span class="swatch" style="background:${c.color}"></span>${c.color}</div></div>
        <button type="button" data-cdel="${i}" title="Remove category">🗑️</button></div>`).join("")
    : `<div class="empty" style="padding:14px 0">No custom categories yet.</div>`;
  $("catCount").textContent = `${customCats.length}/20`;
}
function openCats(){
  $("catIcon").value = "🏷️"; $("catName").value = "";
  $("catColor").value = CAT_COLORS[customCats.length % CAT_COLORS.length];
  $("quickIcons").innerHTML = QUICK_ICONS.map(i => `<button type="button" data-qi="${i}">${i}</button>`).join("");
  renderCatManager(); $("catModal").hidden = false; setTimeout(() => $("catName").focus(), 50);
}
const closeCats = () => { $("catModal").hidden = true; };
const saveCats = list => catsRef.set({ custom:list, updatedAt:TS() }).catch(err => toast("Error: " + err.message));
$("closeCats").addEventListener("click", closeCats);
$("doneCats").addEventListener("click", closeCats);
$("catModal").addEventListener("click", e => {
  if(e.target.id === "catModal") return closeCats();
  const qi = e.target.closest("[data-qi]"); if(qi){ $("catIcon").value = qi.dataset.qi; return; }
  const del = e.target.closest("[data-cdel]"); if(!del) return;
  const c = customCats[+del.dataset.cdel];
  if(!confirm(`Remove the "${c.name}" category? Existing expenses keep the name but show as Other.`)) return;
  saveCats(customCats.filter((_,i) => i !== +del.dataset.cdel)); toast(`🗑️ Removed ${c.name}`);
});
$("catForm").addEventListener("submit", e => {
  e.preventDefault();
  const name = $("catName").value.trim().replace(/\s+/g, " ");
  const icon = ([...($("catIcon").value.trim())].slice(0, 2).join("")) || "🏷️";
  const color = /^#[0-9a-f]{6}$/i.test($("catColor").value) ? $("catColor").value : "#778ca3";
  if(!/^[\p{L}\p{N} &'-]{1,20}$/u.test(name)) return toast("Use 1–20 letters, numbers, spaces, & ' or -");
  if(CATEGORIES.some(c => c.name.toLowerCase() === name.toLowerCase())) return toast("That category already exists");
  if(customCats.length >= 20) return toast("You can add up to 20 categories");
  saveCats([...customCats, { name, icon, color }]);
  selectedCat = name; toast(`✅ Added ${icon} ${name}`);
  $("catName").value = ""; $("catColor").value = CAT_COLORS[(customCats.length + 1) % CAT_COLORS.length];
});

/* ---------------- Budgets ---------------- */
const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
// Spending per category (and in total) for the calendar month containing `when`
function monthSpend(when = new Date()){
  const r = periodRange("month", when); const by = {}; let total = 0;
  expenses.filter(e => inRange(e, r)).forEach(e => { by[e.category] = (by[e.category]||0) + e.amount; total += e.amount; });
  return { by, total };
}
// Rollover: what's left (or overspent) in earlier months carries into this one.
// Counts every month since rollover was switched on for that budget, up to 12 months back, using today's limit.
function carryOver(key, when = new Date()){
  const since = rollover[key], limit = budgets[key];
  if(!since || !(limit > 0)) return 0;
  let carry = 0;
  for(let i = 12; i >= 1; i--){
    const m = new Date(when.getFullYear(), when.getMonth() - i, 1);
    if(monthKey(m) < since) continue;
    const { by, total } = monthSpend(m);
    carry += limit - (key === "_total" ? total : (by[key] || 0));
  }
  return Math.round(carry * 100) / 100;
}
// This month's limit including anything rolled over
const effectiveLimit = key => (budgets[key] > 0 ? budgets[key] + carryOver(key) : 0);

function budgetRow(name, icon, spent, limit, color, isTotal, carry = 0){
  const pct = limit > 0 ? spent / limit * 100 : (spent > 0 ? 100 : 0);
  const cls = pct >= 100 ? "over" : pct >= 80 ? "warn" : "ok";
  const barColor = cls === "over" ? "linear-gradient(90deg,#ff6b6b,#e74c3c)" : cls === "warn" ? "linear-gradient(90deg,#feca57,#ff9f43)" : `linear-gradient(90deg,${color}aa,${color})`;
  const left = limit - spent;
  const note = cls === "over" ? `${fmt(-left)} over budget` : cls === "warn" ? `${Math.round(pct)}% used · ${fmt(left)} left` : `${fmt(left)} left`;
  const ro = carry ? ` <span class="ro-note ${carry > 0 ? "down-t" : "up-t"}" title="Rolled over from earlier months">↪ ${carry > 0 ? "+" : "−"}${fmt(Math.abs(carry))} rolled over</span>` : "";
  return `<div class="bud ${isTotal?"total":""}">
    <div class="bud-top"><span class="nm">${icon} ${esc(name)}</span><span class="vals"><b>${fmt(spent)}</b> of ${fmt(limit)}</span></div>
    <div class="bar"><i style="width:${Math.min(pct,100)}%;background:${barColor}"></i></div>
    <div class="bud-note ${cls}-t">${note}${ro}</div></div>`;
}
function renderBudgets(){
  const now = new Date();
  $("budgetMonth").textContent = `· ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  const keys = Object.keys(budgets).filter(k => budgets[k] > 0);
  const safe = safeToSpendHTML();
  if(!keys.length){ $("budgetList").innerHTML = safe + `<div class="empty">No budgets yet.<br>Click <b>Edit budgets</b> to set monthly limits.</div>`; return; }
  const { by, total } = monthSpend();
  let html = safe;
  if(budgets._total > 0) html += budgetRow("All spending", "💰", total, effectiveLimit("_total"), "#8854d0", true, carryOver("_total"));
  CATEGORIES.filter(c => budgets[c.name] > 0)
    .map(c => ({ c, spent: by[c.name] || 0, lim: effectiveLimit(c.name) }))
    .sort((a, b) => (b.lim > 0 ? b.spent / b.lim : 9) - (a.lim > 0 ? a.spent / a.lim : 9))
    .forEach(({ c, spent, lim }) => html += budgetRow(c.name, c.icon, spent, lim, c.color, false, carryOver(c.name)));
  $("budgetList").innerHTML = html;
}
function budgetAlert(category){ setTimeout(() => budgetAlertNow(category), 2300); }   // after the toast and local snapshot
function budgetAlertNow(category){
  const { by, total } = monthSpend(); const msgs = [];
  const check = (label, spent, key) => { if(!(budgets[key] > 0)) return; const limit = effectiveLimit(key);
    const p = limit > 0 ? spent/limit*100 : 100;
    if(p >= 100) msgs.push(`🚨 ${label} is over budget (${limit > 0 ? Math.round(p) + "%" : "nothing left"})`); else if(p >= 80) msgs.push(`⚠️ ${label} is at ${Math.round(p)}% of budget`); };
  check(category, by[category]||0, category);
  check("Total", total, "_total");
  if(msgs.length) toast(msgs[0]);
}

/* ---------------- Safe to spend today ---------------- */
// (money left this month − bills still due this month) ÷ days left, worked out from the start of today
function safeToSpend(now = new Date()){
  const today = startOfDay(now), todayK = toKey(today);
  const y = today.getFullYear(), m = today.getMonth();
  const daysLeft = daysIn(y, m) - today.getDate() + 1;                          // including today
  const { total } = monthSpend(today);
  const spentToday = sum(expenses.filter(e => e.date === todayK));
  const monthEndDays = daysIn(y, m) - today.getDate();
  const bills = sum(upcomingItems(monthEndDays).filter(i => i.rule.type !== "income" && i.date >= todayK).map(i => i.rule));
  let pool, basis;
  if(budgets._total > 0){ pool = effectiveLimit("_total"); basis = "budget"; }
  else {
    const r = periodRange("month", today);
    const earned = sum(incomes.filter(e => inRange(e, r)));
    if(!(earned > 0)) return null;
    pool = earned; basis = "income";
  }
  const leftStart = pool - (total - spentToday) - bills;                       // what was available this morning
  const daily = leftStart / daysLeft;
  return { basis, pool, spent: total, spentToday, bills, daysLeft, daily, leftToday: daily - spentToday, leftMonth: pool - total - bills };
}
function safeToSpendHTML(){
  const s = safeToSpend();
  if(!s) return `<div class="safe muted-safe">💡 Set a <b>total monthly budget</b> (or add this month's income) to see how much is <b>safe to spend today</b>.</div>`;
  const how = `${fmt(s.pool)} ${s.basis === "budget" ? "budget" : "income"} − ${fmt(s.spent - s.spentToday)} spent before today − ${fmt(s.bills)} bills still due, over ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}`;
  if(s.daily <= 0) return `<div class="safe over" title="${esc(how)}"><div class="safe-l">🛑 Safe to spend today</div><div class="safe-v">${fmt(0)}</div>
    <div class="safe-s">You're ${fmt(-s.leftMonth)} over for ${MONTHS[new Date().getMonth()]} once upcoming bills are paid.</div></div>`;
  const cls = s.leftToday < 0 ? "warn" : "ok";
  const sub = s.spentToday > 0
    ? (s.leftToday >= 0 ? `${fmt(s.spentToday)} spent today · <b>${fmt(s.leftToday)}</b> left` : `${fmt(s.spentToday)} spent today · ${fmt(-s.leftToday)} over today's amount`)
    : `per day for the next ${s.daysLeft} day${s.daysLeft === 1 ? "" : "s"}`;
  return `<div class="safe ${cls}" title="${esc(how)}"><div class="safe-l">${cls === "ok" ? "🟢" : "🟠"} Safe to spend today</div>
    <div class="safe-v">${fmt(s.daily)}</div><div class="safe-s">${sub}${s.bills ? ` · after ${fmt(s.bills)} in bills` : ""}</div></div>`;
}

function openBudgets(){
  const field = (key, label, extra="") => `<div class="row ${extra}"><label for="b_${esc(key)}">${label}</label>
    <input id="b_${esc(key)}" data-key="${esc(key)}" type="number" min="0" step="1" placeholder="No budget" value="${budgets[key] > 0 ? budgets[key] : ""}" />
    <label class="ro-toggle" title="Unspent money carries into next month; overspending is taken out of it">
      <input type="checkbox" data-ro="${esc(key)}" ${rollover[key] ? "checked" : ""}/> Roll over</label></div>`;
  $("budgetInputs").innerHTML = field("_total", "💰 Total monthly budget", "full") + CATEGORIES.map(c => field(c.name, `${c.icon} ${c.name}`)).join("");
  $("budgetModal").hidden = false;
}
const closeBudgets = () => { $("budgetModal").hidden = true; };
$("editBudgetsBtn").addEventListener("click", openBudgets);
$("closeBudget").addEventListener("click", closeBudgets);
$("cancelBudget").addEventListener("click", closeBudgets);
$("budgetModal").addEventListener("click", e => { if(e.target.id === "budgetModal") closeBudgets(); });
$("budgetForm").addEventListener("submit", e => {
  e.preventDefault();
  const limits = {}, ro = {}, thisMonth = monthKey(new Date());
  $("budgetInputs").querySelectorAll("input[data-key]").forEach(i => { const v = Math.round(parseFloat(i.value)*100)/100; if(v > 0) limits[i.dataset.key] = v; });
  // Keep the original start month for budgets that were already rolling over; new ones start counting this month
  $("budgetInputs").querySelectorAll("input[data-ro]").forEach(c => { const k = c.dataset.ro; if(c.checked && limits[k]) ro[k] = rollover[k] || thisMonth; });
  budgetRef.set({ limits, rollover:ro, updatedAt:TS() }).catch(err => toast("Error: " + err.message));
  closeBudgets(); toast("🎯 Budgets saved");
});
