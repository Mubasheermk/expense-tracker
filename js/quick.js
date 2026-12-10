/* Spendly · Type-it quick entry ("12.50 coffee starbucks yesterday") and keyboard shortcuts.
   Classic script: shares global scope with the other js/ files; load order is set in index.html. */

/* ---------------- Parser ---------------- */
const QK_DOW = ["sunday","monday","tuesday","wednesday","thursday","friday","saturday"];
const QK_MONTHS = ["january","february","march","april","may","june","july","august","september","october","november","december"];
const QK_PAY = [
  [/\b(?:paid\s+)?(?:by|with|via|in)?\s*cash\b/i, "Cash"],
  [/\b(?:paid\s+)?(?:by|with|via|on)?\s*(?:credit\s+card|debit\s+card|card|visa|mastercard|amex)\b/i, "Card"],
  [/\b(?:paid\s+)?(?:by|with|via|on)?\s*(?:venmo|zelle|paypal|cash\s?app|apple\s?pay|google\s?pay)\b/i, "Mobile Pay"],
  [/\b(?:by|via)\s+(?:bank\s+)?transfer\b/i, "Bank Transfer"],
  [/\bdirect\s+deposit\b/i, "Direct Deposit"],
  [/\b(?:by|with)\s+check\b/i, "Check"]
];
const QK_INCOME = /\b(?:income|salary|paycheck|pay\s?check|payroll|got\s+paid|received|refund(?:ed)?|bonus|dividend|interest|freelance|reimburse(?:d|ment)?)\b/i;

// Parse free text into a transaction. Returns { amount, title, date, type, category, payment, note, tags, ok }.
function parseQuick(text, now = new Date()){
  let s = " " + String(text || "").replace(/\s+/g, " ").trim() + " ";
  const today = startOfDay(now);
  let date = null;
  // Try each whole-word match of a pattern; the first one fn() accepts is removed from the text
  const take = (re, fn) => {
    const g = new RegExp("(?<=\\s)(?:" + re.source + ")(?=\\s)", re.flags.replace("g", "") + "g");
    for(const m of s.matchAll(g)){
      if(fn(m) === false) continue;
      s = s.slice(0, m.index) + " " + s.slice(m.index + m[0].length);
      return true;
    }
    return false;
  };

  // Tags stay in the note
  const tags = parseTags(s);
  s = s.replace(/#[\p{L}\p{N}_-]{1,24}/gu, " ");

  // Dates (checked before the amount so "3 days ago" or "11/5" aren't read as amounts)
  take(/(\d{4})-(\d{2})-(\d{2})/, m => { const d = new Date(+m[1], +m[2] - 1, +m[3]); if(isNaN(d) || d.getMonth() !== +m[2] - 1) return false; date = d; });
  date || take(/(?:the\s+)?day\s+before\s+yesterday/i, () => { date = addDays(today, -2); });
  date || take(/(?:yesterday|yday|yest)/i, () => { date = addDays(today, -1); });
  date || take(/(?:today|tonight|this\s+morning)/i, () => { date = today; });
  date || take(/(?:tomorrow|tmrw)/i, () => { date = addDays(today, 1); });
  date || take(/(\d{1,3})\s+days?\s+ago/i, m => { date = addDays(today, -m[1]); });
  date || take(/(?:a|1|one)\s+week\s+ago/i, () => { date = addDays(today, -7); });
  date || take(/(?:last\s+|on\s+)?(sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?:day|nesday|urday|sday)?/i, m => {
    const want = QK_DOW.findIndex(d => d.startsWith(m[1].toLowerCase().slice(0, 3)));
    let back = (today.getDay() - want + 7) % 7;
    if(back === 0 && /last/i.test(m[0])) back = 7;
    date = addDays(today, -back);
  });
  const monthIdx = w => QK_MONTHS.findIndex(x => x.startsWith(w.toLowerCase().slice(0, 3)) && (w.length <= 3 || x.startsWith(w.toLowerCase().replace(/\.$/, ""))));
  const ymd = (y, mo, d) => {
    if(mo < 0 || mo > 11 || d < 1 || d > 31) return false;
    let yy = y == null ? today.getFullYear() : (+y < 100 ? 2000 + +y : +y);
    let dt = new Date(yy, mo, d);
    if(dt.getMonth() !== mo) return false;
    if(y == null && dt > addDays(today, 31)) dt = new Date(yy - 1, mo, d);   // "dec 20" typed in January = last December
    date = dt;
  };
  date || take(/(?:on\s+)?([a-z]{3,9}\.?)\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?/i, m => monthIdx(m[1]) < 0 ? false : ymd(m[3], monthIdx(m[1]), +m[2]));
  date || take(/(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,9}\.?)(?:,?\s+(\d{4}))?/i, m => monthIdx(m[2]) < 0 ? false : ymd(m[3], monthIdx(m[2]), +m[1]));
  date || take(/(?:on\s+)?(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/, m => ymd(m[3], +m[1] - 1, +m[2]));

  // Amount: first number, optional $ and sign; "+" means income
  let amount = null, sign = "";
  take(/([+-]?)\$?\s?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\$?/, m => {
    amount = Math.round(parseFloat(m[2].replace(/,/g, "") + "." + (m[3] || "0")) * 100) / 100;
    sign = m[1];
  });

  // Payment method
  let payment = null;
  for(const [re, p] of QK_PAY) if(take(new RegExp(re.source.replace(/^\\b/, ""), "i"), () => { payment = p; })) break;

  // Income or expense
  let type = sign === "+" ? "income" : "expense";
  if(type === "expense" && QK_INCOME.test(s)) type = "income";
  s = s.replace(/(?<=\s)(?:income|received|spent)(?=\s)/gi, " ");

  // A category named outright ("food", "transport" or one of yours) wins
  const list = type === "income" ? INCOME_CATEGORIES : CATEGORIES;
  let category = null;
  for(const c of list){
    const re = new RegExp("(?<=\\s)" + c.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=\\s)", "i");
    if(re.test(s)){ category = c.name; s = s.replace(re, " "); break; }
  }

  let title = s.replace(/\s+/g, " ").trim()
    .replace(/^(?:(?:spent|paid|for|on|at|from|to)\s+)+/i, "").replace(/(?:\s+(?:for|on|at|from|to))+$/i, "")
    .replace(/^[-–,:;.]+|[-–,:;.]+$/g, "").trim();
  if(!category) category = guessCategory(title || "", type);
  if(!title) title = category;
  title = (title.charAt(0).toUpperCase() + title.slice(1)).slice(0, 80);
  if(payment && !PAY_OPTIONS[type].includes(payment)) payment = null;

  return {
    ok: amount > 0 && amount < 1000000,
    amount, title, type, category, payment,
    date: toKey(date || today),
    note: tags.map(t => "#" + t).join(" "), tags
  };
}

/* ---------------- Quick entry box ---------------- */
function renderQuickPreview(){
  const box = $("qPreview"), v = $("qText").value.trim();
  if(!v){ box.innerHTML = `<span class="qk-hint">Try <b>12.50 coffee starbucks yesterday</b> · <b>+2500 salary</b> · <b>45 gas cash 11/3 #roadtrip</b> · press <kbd>Enter</kbd></span>`; return; }
  const p = parseQuick(v), c = catMap[p.category] || catMap.Other;
  const when = p.date === toKey(new Date()) ? "Today" : parseKey(p.date).toLocaleDateString("en-US", { weekday:"short", month:"short", day:"numeric" });
  box.innerHTML = p.ok
    ? `<span class="qk-chip ${p.type === "income" ? "inc" : ""}"><b>${p.type === "income" ? "+" : ""}${fmt(p.amount)}</b></span>
       <span class="qk-chip">${esc(p.title)}</span>
       <span class="qk-chip" style="border-color:${c.color}">${esc(c.icon)} ${esc(p.category)}</span>
       <span class="qk-chip">📅 ${esc(when)}</span>
       ${p.payment ? `<span class="qk-chip">💳 ${esc(p.payment)}</span>` : ""}
       ${p.tags.map(t => `<span class="qk-chip tag">#${esc(t)}</span>`).join("")}
       <span class="qk-hint">↵ to add</span>`
    : `<span class="qk-hint">Add an amount, e.g. <b>${esc(v)} 12.50</b></span>`;
}
function submitQuick(){
  const p = parseQuick($("qText").value);
  if(!p.ok) return toast("Add an amount, e.g. “12.50 coffee”");
  if(editingId) resetForm();
  setFormType(p.type);
  $("fTitle").value = p.title; $("fAmount").value = p.amount; $("fDate").value = p.date; $("fNote").value = p.note;
  if(p.payment) $("fPay").value = p.payment;
  $("fRepeat").value = "";
  selectedCat = p.category; catTouched = true; renderChips();
  $("expForm").requestSubmit();
  $("qText").value = ""; renderQuickPreview();
}
$("qText").addEventListener("input", renderQuickPreview);
$("qText").addEventListener("keydown", e => {
  if(e.key === "Enter"){ e.preventDefault(); submitQuick(); }
  else if(e.key === "Escape"){ $("qText").value = ""; renderQuickPreview(); $("qText").blur(); }
});
renderQuickPreview();

/* ---------------- Keyboard shortcuts ---------------- */
const SHORTCUTS = [["N", "New transaction (type-it box)"], ["/", "Search transactions"], ["E", "Switch Expense / Income"], ["?", "Show these shortcuts"], ["Esc", "Close dialogs and pop-ups"]];
document.addEventListener("keydown", e => {
  if(e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
  const t = e.target, typing = t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName);
  if(typing || document.body.classList.contains("signed-out")) return;
  if([...document.querySelectorAll(".modal")].some(m => !m.hidden)) return;
  if(e.key === "n" || e.key === "N"){ e.preventDefault(); $("qText").focus(); $("qText").scrollIntoView({ block:"center", behavior:"smooth" }); }
  else if(e.key === "/"){ e.preventDefault(); $("search").focus(); $("search").scrollIntoView({ block:"center", behavior:"smooth" }); }
  else if(e.key === "e" || e.key === "E"){ setFormType(formType === "income" ? "expense" : "income"); }
  else if(e.key === "?"){ e.preventDefault(); toggleShortcuts(); }
});
function toggleShortcuts(){
  const el = $("kbdHelp");
  if(!el.hidden){ el.hidden = true; return; }
  el.innerHTML = `<b>Keyboard shortcuts</b>` + SHORTCUTS.map(([k, d]) => `<div><kbd>${k}</kbd> ${esc(d)}</div>`).join("");
  el.hidden = false;
}
document.addEventListener("click", e => { if(!e.target.closest("#kbdHelp")) $("kbdHelp").hidden = true; });
document.addEventListener("keydown", e => { if(e.key === "Escape") $("kbdHelp").hidden = true; });
