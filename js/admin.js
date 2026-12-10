/* Spendly · Admin view: totals across all users, visible only to the admin account.
   Classic script: shares global scope with the other js/ files; load order is set in index.html.

   Security: the button only hides the dialog from others. What actually protects the data is
   firestore.rules, which let only the UIDs in isAdmin() read other users' profile documents and
   (through collection-group queries) their transactions. The dialog shows totals only, never
   anyone's individual transactions, names or emails. */

// Your Firebase user ID (Firebase console → Authentication → Users → "User UID").
// Must match the UID in isAdmin() in firestore.rules.
const ADMIN_UIDS = [];

/* ---------------- Profile heartbeat (every user) ---------------- */
// users/{uid}: { since: "YYYY-MM-DD" (account created), lastSeen: timestamp } — no name or email.
// Written at most once a day per device, so it costs almost nothing.
function touchProfile(user){
  try{
    const k = "spendly-seen-" + user.uid, today = toKey(new Date());
    if(localStorage.getItem(k) === today) return;
    const created = user.metadata && user.metadata.creationTime ? new Date(user.metadata.creationTime) : new Date();
    db.collection("users").doc(user.uid).set({ since: toKey(isNaN(created) ? new Date() : created), lastSeen: TS() }, { merge:true })
      .then(() => { try{ localStorage.setItem(k, today); }catch(e){} })
      .catch(err => console.warn("Profile update skipped:", err.code || err.message));
  }catch(e){ console.warn(e); }
}

/* ---------------- Admin dialog ---------------- */
const isAdminUser = user => !!user && ADMIN_UIDS.includes(user.uid);
function showAdminButton(user){ $("adminBtn").hidden = !isAdminUser(user); }

const tsDate = v => v && typeof v.toDate === "function" ? v.toDate() : v ? new Date(v) : null;
function adminStatsFrom(profiles, tx, billing, now = new Date()){
  const today = startOfDay(now), dAgo = n => addDays(today, -n), k30 = toKey(dAgo(30));
  const users = profiles.length;
  const seen = p => tsDate(p.lastSeen);
  const active7 = profiles.filter(p => seen(p) && seen(p) >= dAgo(7)).length;
  const active30 = profiles.filter(p => seen(p) && seen(p) >= dAgo(30)).length;
  const new30 = profiles.filter(p => p.since && p.since >= k30).length;
  // Sign-ups per month, last 6 months
  const months = [];
  for(let i = 5; i >= 0; i--){ const m = new Date(today.getFullYear(), today.getMonth() - i, 1); months.push({ key: monthKey(m), label: MONTHS[m.getMonth()], n: 0 }); }
  profiles.forEach(p => { const mm = months.find(x => p.since && p.since.startsWith(x.key)); if(mm) mm.n++; });
  // Transactions, by owner (path users/{uid}/expenses/{id})
  const owners = new Set(tx.map(t => t.uid));
  const spend = tx.filter(t => t.type !== "income"), inc = tx.filter(t => t.type === "income");
  const byCat = {};
  spend.forEach(t => { byCat[t.category] = (byCat[t.category] || 0) + (Number(t.amount) || 0); });
  const topCats = Object.entries(byCat).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const total = a => a.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const pro = billing.filter(b => b.plan === "pro" && ["active", "trialing", "past_due"].includes(b.status)).length;
  return {
    users, active7, active30, new30, months,
    tx: tx.length, tx30: tx.filter(t => t.date >= k30).length, withData: owners.size,
    spent: total(spend), earned: total(inc), perUser: owners.size ? tx.length / owners.size : 0,
    topCats, pro
  };
}

async function loadAdminStats(){
  const ownerOf = d => d.ref && d.ref.parent && d.ref.parent.parent ? d.ref.parent.parent.id : "?";
  const [profiles, tx, bill] = await Promise.all([
    db.collection("users").get(),
    db.collectionGroup("expenses").get(),
    db.collectionGroup("billing").get().catch(() => ({ docs: [] }))      // only exists once Pro is set up
  ]);
  return adminStatsFrom(
    profiles.docs.map(d => d.data()),
    tx.docs.map(d => ({ uid: ownerOf(d), ...d.data() })),
    bill.docs.map(d => d.data())
  );
}

function renderAdmin(s){
  const tile = (label, value, sub) => `<div class="adm-tile"><div class="adm-l">${label}</div><div class="adm-v">${value}</div>${sub ? `<div class="adm-s">${sub}</div>` : ""}</div>`;
  const maxM = Math.max(1, ...s.months.map(m => m.n));
  const maxC = Math.max(1, ...s.topCats.map(c => c[1]));
  $("adminBody").innerHTML = `
    <div class="adm-grid">
      ${tile("Users", s.users.toLocaleString(), `${s.new30} new in 30 days`)}
      ${tile("Active", s.active7.toLocaleString(), `last 7 days · ${s.active30} in 30 days`)}
      ${tile("Transactions", s.tx.toLocaleString(), `${s.tx30.toLocaleString()} dated in the last 30 days`)}
      ${tile("Per user", s.perUser.toFixed(1), `${s.withData} user${s.withData === 1 ? "" : "s"} with data`)}
      ${tile("Spending tracked", fmt(s.spent), "")}
      ${tile("Income tracked", fmt(s.earned), "")}
      ${tile("Pro subscribers", s.pro.toLocaleString(), s.users ? `${(s.pro / s.users * 100).toFixed(1)}% of users` : "")}
    </div>
    <div class="adm-sec"><h3>Sign-ups by month</h3>
      <div class="adm-bars">${s.months.map(m => `<div class="adm-bar"><i style="height:${Math.round(m.n / maxM * 100)}%"></i><b>${m.n}</b><span>${m.label}</span></div>`).join("")}</div></div>
    <div class="adm-sec"><h3>Top spending categories (all users)</h3>
      ${s.topCats.length ? s.topCats.map(([c, v]) => { const cc = catMap[c] || { icon:"🏷️", color:"#778ca3" };
        return `<div class="adm-cat"><span>${esc(cc.icon)} ${esc(c)}</span><div class="adm-track"><i style="width:${Math.round(v / maxC * 100)}%;background:${cc.color}"></i></div><b>${fmt(v)}</b></div>`; }).join("")
        : `<div class="empty">No transactions yet.</div>`}</div>
    <p class="modal-note" style="margin-top:12px">Totals only. Users are counted once they've opened the app since the admin view was added.
      Loading this reads every transaction document (free quota: 50,000 reads a day).</p>`;
}

async function openAdmin(){
  $("adminModal").hidden = false;
  $("adminBody").innerHTML = `<div class="empty">Loading totals…</div>`;
  try{ renderAdmin(await loadAdminStats()); }
  catch(err){
    console.error(err);
    $("adminBody").innerHTML = `<div class="empty">⚠️ ${esc(err.code === "permission-denied"
      ? "Permission denied. Add your UID to isAdmin() in firestore.rules and publish the rules."
      : err.message)}</div>`;
  }
}
$("adminBtn").addEventListener("click", openAdmin);
$("adminClose").addEventListener("click", () => { $("adminModal").hidden = true; });
$("adminRefresh").addEventListener("click", openAdmin);
$("adminModal").addEventListener("click", e => { if(e.target.id === "adminModal") $("adminModal").hidden = true; });
document.addEventListener("keydown", e => { if(e.key === "Escape") $("adminModal").hidden = true; });
