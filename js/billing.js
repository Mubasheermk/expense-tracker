/* Spendly · Pro plan (Paddle Billing).
   Classic script: shares global scope with the other js/ files; load order is set in index.html.

   How it works
   - Paddle (merchant of record) runs the checkout and handles tax, receipts, refunds and cancellations.
   - A Cloud Function (functions/index.js) receives Paddle's webhooks and writes users/{uid}/billing/status.
     Only the server can write that document (see firestore.rules), so the plan can't be faked from the browser.
   - This file reads that document, decides whether the user has Pro, and shows the upgrade dialog.

   Off by default: while BILLING.live is false, everyone gets every feature and no billing UI is shown.
   To try it without affecting anyone else, open the app with ?billing=preview (and ?billing=off to stop). */

const BILLING = {
  live: false,                 // flip to true to launch the paid plan for everyone
  env: "sandbox",              // "sandbox" for testing, "production" when live
  clientToken: "",             // Paddle → Developer tools → Authentication → client-side token (test_… in sandbox)
  prices: { monthly: "", yearly: "" },   // Paddle price IDs (pri_…)
  display: { monthly: "$2.99", yearly: "$24", yearlySave: "save 33%" },
  // Early users: accounts created before launchDate keep Pro free until graceUntil
  launchDate: "2027-01-01",
  graceUntil: "2027-04-01",
  freeGoals: 1,                // goals allowed on the free plan
  functionsRegion: "us-central1",
  sdk: "https://cdn.paddle.com/paddle/v2/paddle.js",
  functionsSdk: "https://www.gstatic.com/firebasejs/13.2.0/firebase-functions-compat.js"
};
const PAID_STATUSES = ["active", "trialing", "past_due"];
const PRO_FEATURES = [
  ["import",  "📥", "Bank statement import", "CSV and Excel files, auto-categorized"],
  ["rules",   "🪄", "Smart category rules",  "Spendly files new transactions for you"],
  ["goals",   "🏁", "Unlimited savings goals", `Free plan: ${BILLING.freeGoals} goal`],
  ["pdf",     "📄", "PDF reports",           "Charts, summaries and category tables"],
  ["flow",    "🔀", "Money flow",            "See where every dollar goes"],
  ["review",  "🎉", "Year in review image",  "Download and share your yearly card"]
];

let billing = null;          // contents of users/{uid}/billing/status (null = never paid)
let billingUser = null;
let billingUnsub = null;
let checkoutPending = false;
let billingInterval = "yearly";

/* ---------------- Preview switch (?billing=preview / ?billing=off) ---------------- */
(function(){
  try{
    const v = new URLSearchParams(location.search).get("billing");
    if(v === "preview") localStorage.setItem("spendly.billingPreview", "1");
    if(v === "off") localStorage.removeItem("spendly.billingPreview");
  }catch(e){}
})();
function billingActive(){
  if(BILLING.live) return true;
  try{ return localStorage.getItem("spendly.billingPreview") === "1"; }catch(e){ return false; }
}

/* ---------------- Plan checks ---------------- */
function paidPro(){ return !!billing && billing.plan === "pro" && PAID_STATUSES.includes(billing.status); }
function graceDays(){
  // Early users: account created before launch → Pro free until graceUntil
  const created = billingUser && billingUser.metadata && billingUser.metadata.creationTime && new Date(billingUser.metadata.creationTime);
  if(!created || isNaN(created) || created >= new Date(BILLING.launchDate + "T00:00:00")) return 0;
  const left = Math.ceil((new Date(BILLING.graceUntil + "T00:00:00") - new Date()) / 86400000);
  return Math.max(left, 0);
}
function isPro(){ return !billingActive() || paidPro() || graceDays() > 0; }
// Use before a Pro feature: returns true if allowed, otherwise opens the upgrade dialog
function requirePro(feature){
  if(isPro()) return true;
  openUpgrade(feature);
  return false;
}

/* ---------------- Live plan status ---------------- */
function startBilling(user){
  stopBilling();
  billingUser = user; billing = null;
  if(billingActive()){
    billingUnsub = db.collection("users").doc(user.uid).collection("billing").doc("status").onSnapshot(snap => {
      const was = paidPro();
      billing = snap.exists ? snap.data() : null;
      if(checkoutPending && paidPro() && !was){ checkoutPending = false; toast("⭐ Welcome to Spendly Pro!"); }
      refreshPlanUI();
    }, err => console.error("Billing status:", err));
  }
  refreshPlanUI();
}
function stopBilling(){
  if(billingUnsub) billingUnsub(); billingUnsub = null;
  billing = null; billingUser = null; checkoutPending = false;
}

// Update everything that depends on the plan
function refreshPlanUI(){
  const on = billingActive(), pro = isPro();
  document.body.classList.toggle("billing-on", on);
  document.body.classList.toggle("is-pro", pro);
  const b = $("planBtn");
  b.hidden = !on || !billingUser;
  b.textContent = paidPro() ? "⭐ Pro" : graceDays() ? "⭐ Pro (free)" : "⭐ Upgrade";
  b.classList.toggle("is-paid", pro);
  if(expensesRef) renderSankey();
  if(!$("proModal").hidden) renderUpgrade();
}

/* ---------------- Upgrade / plan dialog ---------------- */
let upgradeFeature = null;
function openUpgrade(feature){ upgradeFeature = feature || null; renderUpgrade(); $("proModal").hidden = false; }
function closeUpgrade(){ $("proModal").hidden = true; }
const fmtDay = iso => iso ? new Date(iso).toLocaleDateString("en-US", { month:"short", day:"numeric", year:"numeric" }) : "";

function renderUpgrade(){
  const hit = PRO_FEATURES.find(f => f[0] === upgradeFeature);
  const list = PRO_FEATURES.map(([k, ic, name, sub]) =>
    `<li class="${k === upgradeFeature ? "hit" : ""}"><span class="pf-ic">${ic}</span><span><b>${esc(name)}</b><small>${esc(sub)}</small></span></li>`).join("");
  const sandbox = BILLING.env === "sandbox"
    ? `<div class="pro-test">🧪 Test mode: no real charges. Use card <b>4242 4242 4242 4242</b>, any future date, any CVC.</div>` : "";
  let body;
  if(paidPro()){
    const ends = billing.cancelAt
      ? `Cancels on <b>${fmtDay(billing.cancelAt)}</b>. You keep Pro until then.`
      : billing.renewsAt ? `Renews on <b>${fmtDay(billing.renewsAt)}</b> (${billing.interval === "year" ? "yearly" : "monthly"}).` : "";
    const warn = billing.status === "past_due" ? `<div class="pro-warn">⚠️ Your last payment didn't go through. Please update your card.</div>` : "";
    body = `<p class="pro-lead">You're on <b>Spendly Pro</b>. Thank you for supporting Spendly! 💜</p>${warn}
      <p class="modal-note">${ends}</p>
      <ul class="pro-list">${list}</ul>
      <div class="actions"><button class="btn btn-primary" type="button" id="proManage">Manage subscription</button></div>
      <p class="modal-note" style="margin-top:10px">Change plan, update your card, download invoices or cancel, on Paddle's secure page.</p>`;
  }else{
    const grace = graceDays();
    const lead = grace
      ? `<p class="pro-lead">As an early Spendly user you have <b>Pro free for ${grace} more day${grace === 1 ? "" : "s"}</b> (until ${fmtDay(BILLING.graceUntil + "T00:00:00")}). Subscribe any time to keep it afterwards.</p>`
      : hit ? `<p class="pro-lead"><b>${hit[1]} ${esc(hit[2])}</b> is part of <b>Spendly Pro</b>.</p>`
      : `<p class="pro-lead">Get more out of Spendly with <b>Pro</b>.</p>`;
    const ready = BILLING.clientToken && BILLING.prices.monthly && BILLING.prices.yearly;
    body = `${lead}
      <ul class="pro-list">${list}</ul>
      <p class="modal-note">Always free: unlimited transactions, charts, budgets, recurring bills, insights, tips, CSV/Excel export and backups.</p>
      <div class="pro-plans" role="radiogroup" aria-label="Billing period">
        <button type="button" role="radio" data-int="monthly" aria-checked="${billingInterval === "monthly"}" class="${billingInterval === "monthly" ? "on" : ""}">
          <b>${esc(BILLING.display.monthly)}</b><small>per month</small></button>
        <button type="button" role="radio" data-int="yearly" aria-checked="${billingInterval === "yearly"}" class="${billingInterval === "yearly" ? "on" : ""}">
          <b>${esc(BILLING.display.yearly)}</b><small>per year · ${esc(BILLING.display.yearlySave)}</small></button>
      </div>
      ${sandbox}
      <div class="actions"><button class="btn btn-primary" type="button" id="proBuy" ${ready && !checkoutPending ? "" : "disabled"}>
        ${checkoutPending ? "Activating Pro…" : ready ? "Continue to secure checkout" : "Checkout not set up yet"}</button></div>
      <p class="modal-note" style="margin-top:10px">Payments are handled by Paddle. Cancel any time. See our <a href="pricing.html" target="_blank" rel="noopener">pricing</a>,
        <a href="terms.html" target="_blank" rel="noopener">terms</a> and <a href="refunds.html" target="_blank" rel="noopener">refund policy</a>.</p>`;
  }
  $("proBody").innerHTML = body;
}

$("planBtn").addEventListener("click", () => openUpgrade(null));
$("proClose").addEventListener("click", closeUpgrade);
$("proModal").addEventListener("click", async e => {
  if(e.target.id === "proModal") return closeUpgrade();
  const p = e.target.closest("[data-int]");
  if(p){ billingInterval = p.dataset.int; return renderUpgrade(); }
  if(e.target.id === "proBuy") return startCheckout();
  if(e.target.id === "proManage") return openPortal(e.target);
});
document.addEventListener("keydown", e => { if(e.key === "Escape" && !$("proModal").hidden) closeUpgrade(); });

/* ---------------- Paddle checkout ---------------- */
let paddleReady = null;
function loadPaddle(){
  return paddleReady ||= loadScript(BILLING.sdk).then(() => {
    if(BILLING.env === "sandbox") Paddle.Environment.set("sandbox");
    Paddle.Initialize({
      token: BILLING.clientToken,
      eventCallback(ev){
        if(ev.name === "checkout.completed"){
          // Pro switches on when Paddle's webhook reaches our server (usually a few seconds)
          checkoutPending = true; renderUpgrade();
          toast("✅ Payment received — activating Pro…");
        }
      }
    });
  }).catch(err => { paddleReady = null; throw err; });
}
async function startCheckout(){
  if(!billingUser) return;
  const btn = $("proBuy"); btn.disabled = true; btn.textContent = "Opening checkout…";
  try{
    await loadPaddle();
    Paddle.Checkout.open({
      items: [{ priceId: BILLING.prices[billingInterval], quantity: 1 }],
      customer: billingUser.email ? { email: billingUser.email } : undefined,
      customData: { uid: billingUser.uid },     // tells our webhook which Spendly account paid
      settings: { displayMode: "overlay", theme: document.documentElement.dataset.theme === "dark" ? "dark" : "light", allowLogout: false }
    });
    closeUpgrade();
  }catch(err){ console.error(err); toast("Couldn't open checkout: " + err.message); }
  renderUpgrade();
}

/* ---------------- Manage subscription (Paddle customer portal) ---------------- */
let fnReady = null;
async function openPortal(btn){
  btn.disabled = true; btn.textContent = "Opening…";
  // Open the tab right away so pop-up blockers allow it, then point it at the portal
  const win = window.open("", "_blank");
  try{
    await (fnReady ||= loadScript(BILLING.functionsSdk).catch(err => { fnReady = null; throw err; }));
    const call = firebase.app().functions(BILLING.functionsRegion).httpsCallable("billingPortal");
    const { data } = await call({});
    if(win) win.location = data.url; else location.href = data.url;
  }catch(err){
    if(win) win.close();
    console.error(err); toast("Couldn't open the subscription page: " + err.message);
  }
  btn.disabled = false; btn.textContent = "Manage subscription";
}

/* ---------------- Locked preview for Pro cards ---------------- */
function proLockHTML(feature, text){
  const f = PRO_FEATURES.find(x => x[0] === feature);
  return `<div class="pro-lock"><div class="pro-lock-ic">${f ? f[1] : "⭐"}</div>
    <div><b>${esc(f ? f[2] : "Pro feature")}</b> is part of Spendly Pro.</div>
    <div class="sub-h">${esc(text || (f ? f[3] : ""))}</div>
    <button class="mini-btn" type="button" data-upgrade="${esc(feature)}">⭐ See Pro</button></div>`;
}
document.addEventListener("click", e => { const b = e.target.closest("[data-upgrade]"); if(b) openUpgrade(b.dataset.upgrade); });
