// Spendly Cloud Functions (needs the Firebase Blaze plan).
//   paddleWebhook  – Paddle calls this when a subscription starts, renews, changes or ends.
//                    It updates users/{uid}/billing/status, which the app reads to unlock Pro.
//   billingPortal  – the app calls this to get a signed-in link to Paddle's "manage subscription" page.
//
// Secrets (set once with the Firebase CLI, never committed):
//   firebase functions:secrets:set PADDLE_WEBHOOK_SECRET   (Paddle → Notifications → your destination → secret key)
//   firebase functions:secrets:set PADDLE_API_KEY          (Paddle → Developer tools → Authentication → API key)
// Parameter: PADDLE_ENV = "sandbox" or "production" (asked on first deploy, stored in functions/.env.<project>)
const { onRequest, onCall, HttpsError } = require("firebase-functions/v2/https");
const { setGlobalOptions, logger } = require("firebase-functions/v2");
const { defineSecret, defineString } = require("firebase-functions/params");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const { verifyPaddleSignature, handlePaddleEvent } = require("./billing");

initializeApp();
const db = getFirestore();
setGlobalOptions({ region: "us-central1", maxInstances: 5 });

const PADDLE_WEBHOOK_SECRET = defineSecret("PADDLE_WEBHOOK_SECRET");
const PADDLE_API_KEY = defineSecret("PADDLE_API_KEY");
const PADDLE_ENV = defineString("PADDLE_ENV", { default: "sandbox", description: "sandbox or production" });
const apiBase = () => PADDLE_ENV.value() === "production" ? "https://api.paddle.com" : "https://sandbox-api.paddle.com";

exports.paddleWebhook = onRequest({ secrets: [PADDLE_WEBHOOK_SECRET], cors: false }, async (req, res) => {
  if(req.method !== "POST") return res.status(405).send("Method not allowed");
  if(!verifyPaddleSignature(req.get("Paddle-Signature"), req.rawBody, PADDLE_WEBHOOK_SECRET.value())){
    logger.warn("Rejected webhook: bad signature");
    return res.status(401).send("Invalid signature");
  }
  let evt;
  try{ evt = JSON.parse(req.rawBody.toString("utf8")); }catch(e){ return res.status(400).send("Bad JSON"); }

  try{
    const result = await handlePaddleEvent(evt, {
      env: PADDLE_ENV.value(),
      async getUidForCustomer(customerId){
        const snap = await db.doc(`billingCustomers/${customerId}`).get();
        return snap.exists ? snap.data().uid : null;
      },
      async userExists(uid){
        try{ await getAuth().getUser(uid); return true; }catch(e){ return false; }
      },
      transact(uid, customerId, decide){
        const ref = db.doc(`users/${uid}/billing/status`);
        return db.runTransaction(async t => {
          const cur = await t.get(ref);
          const next = decide(cur.exists ? cur.data() : null);
          if(!next) return;
          t.set(ref, { ...next, updatedAt: FieldValue.serverTimestamp() });
          t.set(db.doc(`billingCustomers/${customerId}`), { uid }, { merge: true });
        });
      }
    });
    logger.info("Paddle event", { id: evt.event_id, type: evt.event_type, result });
    res.status(200).send("ok");
  }catch(err){
    logger.error("Webhook failed", err);
    res.status(500).send("error");   // Paddle retries failed deliveries
  }
});

exports.billingPortal = onCall({ secrets: [PADDLE_API_KEY] }, async request => {
  if(!request.auth) throw new HttpsError("unauthenticated", "Please sign in first.");
  const snap = await db.doc(`users/${request.auth.uid}/billing/status`).get();
  const st = snap.exists ? snap.data() : null;
  if(!st || !st.customerId) throw new HttpsError("failed-precondition", "No subscription found for this account.");
  const resp = await fetch(`${apiBase()}/customers/${encodeURIComponent(st.customerId)}/portal-sessions`, {
    method: "POST",
    headers: { "Authorization": `Bearer ${PADDLE_API_KEY.value()}`, "Content-Type": "application/json" },
    body: JSON.stringify(st.subscriptionId ? { subscription_ids: [st.subscriptionId] } : {})
  });
  if(!resp.ok){
    logger.error("Portal session failed", { status: resp.status, body: await resp.text() });
    throw new HttpsError("internal", "Couldn't open the subscription page. Please try again.");
  }
  const { data } = await resp.json();
  const subLinks = (data.urls.subscriptions || [])[0];
  return { url: subLinks ? subLinks.view_subscription : data.urls.general.overview };
});
