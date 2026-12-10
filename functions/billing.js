// Spendly billing logic, kept free of Firebase triggers so it can be unit-tested (see billing.test.js).
const crypto = require("crypto");

const PAID_STATUSES = ["active", "trialing", "past_due"];
const UID_RE = /^[A-Za-z0-9]{10,128}$/;

/**
 * Verify Paddle's webhook signature.
 * Header format: "ts=1671552777;h1=eb4d0dc8..." (more than one h1 can be present while a secret is rotated).
 * Signed payload: `${ts}:${rawBody}`, HMAC-SHA256 with the endpoint's secret key, hex encoded.
 */
function verifyPaddleSignature(header, rawBody, secret, { toleranceSec = 60, now = Date.now() } = {}){
  if(!header || !secret || rawBody == null) return false;
  const parts = String(header).split(";").map(p => p.split("="));
  const ts = (parts.find(([k]) => k === "ts") || [])[1];
  const sigs = parts.filter(([k]) => k === "h1").map(([, v]) => v);
  if(!ts || !sigs.length || !/^\d+$/.test(ts)) return false;
  if(Math.abs(now / 1000 - Number(ts)) > toleranceSec) return false;
  const body = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody);
  const expected = crypto.createHmac("sha256", secret).update(`${ts}:${body}`, "utf8").digest("hex");
  return sigs.some(s => s.length === expected.length && crypto.timingSafeEqual(Buffer.from(s), Buffer.from(expected)));
}

/** Turn a Paddle subscription entity into the users/{uid}/billing/status document. */
function statusFromSubscription(sub, { env, eventAt }){
  const paid = PAID_STATUSES.includes(sub.status);
  const sc = sub.scheduled_change;
  const item = (sub.items || [])[0] || {};
  const price = item.price || {};
  return {
    plan: paid ? "pro" : "free",
    status: sub.status,
    subscriptionId: sub.id,
    customerId: sub.customer_id,
    priceId: price.id || null,
    interval: (price.billing_cycle && price.billing_cycle.interval) || (sub.billing_cycle && sub.billing_cycle.interval) || null,
    renewsAt: sub.next_billed_at || null,
    cancelAt: sc && sc.action === "cancel" ? sc.effective_at : null,
    env,
    eventAt
  };
}

/**
 * Decide whether an incoming status should replace the current one.
 * - Ignore events older than the one already applied for the same subscription (Paddle can deliver out of order).
 * - Don't let a lapsed old subscription overwrite a different subscription that is currently paid.
 */
function shouldApply(current, next){
  if(!current) return true;
  if(current.subscriptionId === next.subscriptionId) return !current.eventAt || current.eventAt <= next.eventAt;
  if(PAID_STATUSES.includes(current.status) && !PAID_STATUSES.includes(next.status)) return false;
  return true;
}

/**
 * Apply one Paddle webhook event.
 * deps: { getUidForCustomer(customerId), userExists(uid), transact(uid, customerId, (current) => next|null) , env, log }
 * Returns a short string describing what happened (for logs and tests).
 */
async function handlePaddleEvent(evt, deps){
  const type = evt && evt.event_type;
  if(!type || !type.startsWith("subscription.")) return "ignored:" + type;
  const sub = evt.data || {};
  if(!sub.id || !sub.customer_id || !sub.status) return "ignored:incomplete";

  let uid = sub.custom_data && sub.custom_data.uid;
  if(!uid) uid = await deps.getUidForCustomer(sub.customer_id);
  if(!uid || !UID_RE.test(uid)) return "ignored:no-uid";
  if(!(await deps.userExists(uid))) return "ignored:unknown-user";

  const next = statusFromSubscription(sub, { env: deps.env, eventAt: evt.occurred_at || new Date().toISOString() });
  let applied = false;
  await deps.transact(uid, sub.customer_id, current => {
    if(!shouldApply(current, next)) return null;
    applied = true;
    return next;
  });
  return applied ? `applied:${uid}:${next.plan}:${next.status}` : "skipped:stale";
}

module.exports = { verifyPaddleSignature, statusFromSubscription, shouldApply, handlePaddleEvent, PAID_STATUSES };
