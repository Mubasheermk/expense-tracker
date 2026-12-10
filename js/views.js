/* Spendly · Saved views: name a set of Transactions filters and reopen it in one click.
   Classic script: shares global scope with the other js/ files; load order is set in index.html.
   Stored in users/{uid}/settings/views as { views:[{ name, q, cat, range, from, to }] } (max 20). */

let activeView = "";   // name of the view currently applied ("" when the filters were changed by hand)
let applyingView = false;

const currentFilters = () => ({
  q: $("search").value.trim(), cat: $("catFilter").value, range: $("dateRange").value,
  from: $("dateRange").value === "custom" ? $("dFrom").value : "", to: $("dateRange").value === "custom" ? $("dTo").value : ""
});
const hasFilters = f => !!(f.q || f.cat || f.range);
function describeView(v){
  const parts = [];
  if(v.q) parts.push(`“${v.q}”`);
  if(v.cat) parts.push(v.cat === "__income" ? "income" : v.cat === "__expense" ? "expenses" : v.cat);
  if(v.range) parts.push(v.range === "custom" ? `${v.from || "…"} – ${v.to || "…"}` : $("dateRange").querySelector(`option[value="${v.range}"]`)?.textContent || v.range);
  return parts.join(" · ");
}

function renderViews(){
  const sel = $("viewSel"); if(!sel) return;
  const opts = [`<option value="">⭐ Views${savedViews.length ? ` (${savedViews.length})` : ""}</option>`];
  savedViews.forEach((v, i) => opts.push(`<option value="v${i}" title="${esc(describeView(v))}">${esc(v.name)}</option>`));
  opts.push(`<option value="__save">＋ Save current filters…</option>`);
  if(activeView) opts.push(`<option value="__del">🗑️ Delete “${esc(activeView)}”</option>`);
  sel.innerHTML = opts.join("");
  const idx = savedViews.findIndex(v => v.name === activeView);
  sel.value = idx >= 0 ? "v" + idx : "";
}

function applyView(v){
  applyingView = true;
  $("search").value = v.q || "";
  $("catFilter").value = v.cat && [...$("catFilter").options].some(o => o.value === v.cat) ? v.cat : "";
  $("dateRange").value = v.range || "";
  $("dateCustom").hidden = v.range !== "custom";
  $("dFrom").value = v.from || ""; $("dTo").value = v.to || "";
  renderList(); renderCalendar();
  applyingView = false;
  activeView = v.name; renderViews();
}

function saveViews(list){
  if(!viewsRef) return;
  viewsRef.set({ views:list, updatedAt:TS() }).catch(err => toast("Error: " + err.message));
}

$("viewSel").addEventListener("change", () => {
  const val = $("viewSel").value;
  if(val.startsWith("v")){ const v = savedViews[+val.slice(1)]; if(v){ applyView(v); toast(`⭐ ${v.name}`); } return; }
  if(val === "__save"){
    const f = currentFilters();
    if(!hasFilters(f)){ renderViews(); return toast("Set a search, category or date range first, then save it as a view"); }
    let name = (prompt(`Name this view (${describeView(f)}):`, activeView || "") || "").trim().slice(0, 40);
    if(!name){ renderViews(); return; }
    const list = savedViews.filter(v => v.name.toLowerCase() !== name.toLowerCase());
    if(list.length >= 20){ renderViews(); return toast("You can save up to 20 views"); }
    list.push({ name, ...f });
    activeView = name; savedViews = list; renderViews();
    saveViews(list); toast(`⭐ Saved view “${name}”`);
    return;
  }
  if(val === "__del"){
    const name = activeView;
    if(confirm(`Delete the saved view “${name}”? Your transactions aren't affected.`)){
      savedViews = savedViews.filter(v => v.name !== name); activeView = "";
      saveViews(savedViews); toast("🗑️ View deleted");
    }
    renderViews();
  }
});

// Changing any filter by hand means a saved view is no longer the one showing
function filtersChanged(){ if(!applyingView && activeView){ activeView = ""; renderViews(); } }
["search", "dFrom", "dTo"].forEach(id => $(id).addEventListener("input", filtersChanged));
["catFilter", "dateRange", "dFrom", "dTo"].forEach(id => $(id).addEventListener("change", filtersChanged));
$("listSummary").addEventListener("click", e => { if(e.target.id === "clearFilters") filtersChanged(); });
renderViews();
