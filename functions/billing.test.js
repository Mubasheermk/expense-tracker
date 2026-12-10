// Unit tests for the billing webhook logic: node --test (run from the functions folder)
const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const { verifyPaddleSignature, statusFromSubscription, shouldApply, handlePaddleEvent } = require("./billing");

const SECRET = "pdl_ntfset_test_secret";
const sign = (body, ts = Math.floor(Date.now() / 1000), secret = SECRET) =>
  `ts=${ts};h1=${crypto.createHmac("sha256", secret).update(`${ts}:${body}`).digest("hex")}`;

test("accepts a valid signature", () => {
  const body = JSON.stringify({ hello: "world" });
  assert.ok(verifyPaddleSignature(sign(body), Buffer.from(body), SECRET));
});
test("accepts when one of several h1 values matches (secret rotation)", () => {
  const body = "{}"; const ts = Math.floor(Date.now() / 1000);
  const good = sign(body, ts).split(";")[1];
  assert.ok(verifyPaddleSignature(`ts=${ts};h1=deadbeef;${good}`, body, SECRET));
});
test("rejects a tampered body, wrong secret, old timestamp and junk headers", () => {
  const body = '{"a":1}';
  assert.equal(verifyPaddleSignature(sign(body), '{"a":2}', SECRET), false);
  assert.equal(verifyPaddleSignature(sign(body, undefined, "other"), body, SECRET), false);
  assert.equal(verifyPaddleSignature(sign(body, Math.floor(Date.now() / 1000) - 3600), body, SECRET), false);
  assert.equal(verifyPaddleSignature("nonsense", body, SECRET), false);
  assert.equal(verifyPaddleSignature(undefined, body, SECRET), false);
  assert.equal(verifyPaddleSignature(sign(body), body, ""), false);
});

const sub = (over = {}) => ({
  id: "sub_01", customer_id: "ctm_01", status: "active", custom_data: { uid: "user1234567890" },
  next_billed_at: "2027-02-01T00:00:00Z", scheduled_change: null,
  items: [{ price: { id: "pri_month", billing_cycle: { interval: "month", frequency: 1 } } }], ...over
});

test("maps a subscription to the status document", () => {
  const s = statusFromSubscription(sub({ scheduled_change: { action: "cancel", effective_at: "2027-02-01T00:00:00Z" } }), { env: "sandbox", eventAt: "t1" });
  assert.deepEqual(s, { plan: "pro", status: "active", subscriptionId: "sub_01", customerId: "ctm_01", priceId: "pri_month",
    interval: "month", renewsAt: "2027-02-01T00:00:00Z", cancelAt: "2027-02-01T00:00:00Z", env: "sandbox", eventAt: "t1" });
  assert.equal(statusFromSubscription(sub({ status: "canceled" }), { env: "sandbox", eventAt: "t" }).plan, "free");
  assert.equal(statusFromSubscription(sub({ status: "past_due" }), { env: "sandbox", eventAt: "t" }).plan, "pro");
  assert.equal(statusFromSubscription(sub({ status: "paused" }), { env: "sandbox", eventAt: "t" }).plan, "free");
});

test("ignores out-of-order events and stale old subscriptions", () => {
  const cur = { subscriptionId: "sub_01", status: "active", eventAt: "2027-01-02T00:00:00Z" };
  assert.equal(shouldApply(cur, { subscriptionId: "sub_01", status: "canceled", eventAt: "2027-01-01T00:00:00Z" }), false);
  assert.equal(shouldApply(cur, { subscriptionId: "sub_01", status: "canceled", eventAt: "2027-01-03T00:00:00Z" }), true);
  assert.equal(shouldApply(cur, { subscriptionId: "sub_OLD", status: "canceled", eventAt: "2027-01-05T00:00:00Z" }), false);
  assert.equal(shouldApply(cur, { subscriptionId: "sub_NEW", status: "active", eventAt: "2027-01-05T00:00:00Z" }), true);
  assert.equal(shouldApply(null, { subscriptionId: "sub_01", status: "active", eventAt: "x" }), true);
});

// A tiny in-memory stand-in for Firestore and Auth
function fakeDeps(users = ["user1234567890"]){
  const docs = {}, customers = {};
  return {
    docs, customers, env: "sandbox",
    getUidForCustomer: async id => customers[id] || null,
    userExists: async uid => users.includes(uid),
    transact: async (uid, customerId, decide) => {
      const next = decide(docs[uid] || null);
      if(next){ docs[uid] = next; customers[customerId] = uid; }
    }
  };
}
const evt = (type, data, at) => ({ event_id: "evt_" + at, event_type: type, occurred_at: at, data });

test("full lifecycle: created → canceled at period end → canceled", async () => {
  const d = fakeDeps();
  assert.match(await handlePaddleEvent(evt("subscription.created", sub(), "2027-01-01T00:00:00Z"), d), /^applied:.*:pro:active$/);
  assert.equal(d.docs.user1234567890.plan, "pro");
  await handlePaddleEvent(evt("subscription.updated", sub({ scheduled_change: { action: "cancel", effective_at: "2027-02-01T00:00:00Z" } }), "2027-01-10T00:00:00Z"), d);
  assert.equal(d.docs.user1234567890.plan, "pro");
  assert.equal(d.docs.user1234567890.cancelAt, "2027-02-01T00:00:00Z");
  // Later events can omit custom_data: the customer → uid lookup fills in
  await handlePaddleEvent(evt("subscription.canceled", sub({ status: "canceled", custom_data: null }), "2027-02-01T00:00:01Z"), d);
  assert.equal(d.docs.user1234567890.plan, "free");
  // A late, older event doesn't turn Pro back on
  assert.equal(await handlePaddleEvent(evt("subscription.updated", sub(), "2027-01-15T00:00:00Z"), d), "skipped:stale");
  assert.equal(d.docs.user1234567890.plan, "free");
});

test("ignores non-subscription events, unknown users and bad uids", async () => {
  const d = fakeDeps();
  assert.equal(await handlePaddleEvent(evt("transaction.completed", {}, "t"), d), "ignored:transaction.completed");
  assert.equal(await handlePaddleEvent(evt("subscription.created", sub({ custom_data: { uid: "nobodyAtAll123" } }), "t"), d), "ignored:unknown-user");
  assert.equal(await handlePaddleEvent(evt("subscription.created", sub({ custom_data: { uid: "../../etc" } }), "t"), d), "ignored:no-uid");
  assert.equal(await handlePaddleEvent(evt("subscription.created", sub({ custom_data: null, customer_id: "ctm_new" }), "t"), d), "ignored:no-uid");
  assert.deepEqual(d.docs, {});
});
