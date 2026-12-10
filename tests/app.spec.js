// Spendly browser tests. Each test opens the app with a fresh mock Firebase (tests/mock-firebase.js),
// which signs in a test user and seeds sample data relative to today.
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const os = require("os");
const path = require("path");

const APP = "file://" + path.resolve(__dirname, "..", "index.html");
const MOCK = fs.readFileSync(path.join(__dirname, "mock-firebase.js"), "utf8");
// Optional: serve CDN libraries from a local node_modules folder when there's no internet
const LOCAL_CDN = process.env.LOCAL_CDN;

const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const daysAgo = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const us = d => `${String(d.getMonth() + 1).padStart(2, "0")}/${String(d.getDate()).padStart(2, "0")}/${d.getFullYear()}`;
const store = page => page.evaluate(() => window.__store);

async function openApp(page){
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.addInitScript(MOCK);
  // Record every toast message, since a later toast can replace an earlier one on screen
  await page.addInitScript(() => document.addEventListener("DOMContentLoaded", () => {
    window.__toasts = [];
    const t = document.getElementById("toast");
    new MutationObserver(() => { const x = t.textContent.trim(); if(x && window.__toasts[window.__toasts.length - 1] !== x) window.__toasts.push(x); })
      .observe(t, { childList:true, characterData:true, subtree:true });
  }));
  await page.route(/gstatic\.com|fonts\.googleapis\.com|fonts\.gstatic\.com/, r => r.fulfill({ body:"", contentType:"text/javascript" }));
  if(LOCAL_CDN){
    const map = { "chart.umd": "chart.js/dist/chart.umd.js", "xlsx.full": "xlsx/dist/xlsx.full.min.js", "autotable": "jspdf-autotable/dist/jspdf.plugin.autotable.min.js", "jspdf.umd": "jspdf/dist/jspdf.umd.min.js" };
    await page.route(/cdnjs\.cloudflare\.com/, r => { const u = r.request().url(); const k = Object.keys(map).find(k => u.includes(k));
      return k ? r.fulfill({ body: fs.readFileSync(path.join(LOCAL_CDN, map[k])), contentType:"text/javascript" }) : r.abort(); });
  }
  await page.goto(APP);
  await expect(page.locator("#dbStatus")).toContainText("Synced");
  return errors;
}
// Fail the test if the page threw any JavaScript error
const noErrors = errors => expect(errors, "JavaScript errors on the page").toEqual([]);
// Wait until some toast message (past or present) contains the text
const sawToast = (page, text) => expect.poll(() => page.evaluate(() => window.__toasts.join("\n")), { timeout:8000 }).toContain(text);

test.describe("Spendly", () => {

  test("loads signed in with data and no errors @phone", async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.locator("body")).not.toHaveClass(/signed-out/);
    await expect(page.locator("#list .item").first()).toBeVisible();
    await expect(page.locator("#tipBanner")).toBeVisible();
    // No sideways scrolling on small screens
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    noErrors(errors);
  });

  test("adds an expense with a note and #tags, filters by tag", async ({ page }) => {
    const errors = await openApp(page);
    await page.fill("#fTitle", "Team lunch");
    await page.fill("#fAmount", "48.5");
    await page.fill("#fNote", "Kickoff #Work #team");
    await page.click("#submitBtn");
    const doc = Object.values(await store(page)).find(v => v.title === "Team lunch");
    expect(doc).toMatchObject({ amount:48.5, category:"Food", tags:["work", "team"] });
    await page.click('.tag[data-tag="team"]');
    await expect(page.locator("#search")).toHaveValue("#team");
    await expect(page.locator("#list .title")).toHaveText(["Team lunch"]);
    noErrors(errors);
  });

  test("income shows in cash flow, money flow and charts", async ({ page }) => {
    const errors = await openApp(page);
    await page.click('#typeSeg button[data-type="income"]');
    await expect(page.locator("#submitBtn")).toHaveText("Add Income");
    await page.fill("#fTitle", "Paycheck");
    await page.fill("#fAmount", "3000");
    await page.click("#submitBtn");
    await expect(page.locator(".cf .cv").first()).toHaveText("$3,000.00");
    await expect(page.locator("#flowSub")).toContainText("$3,000.00 in");
    await expect(page.locator("#sankey")).toContainText("Saved");
    await page.click('#tabs .tab[data-p="month"]');
    expect(await page.evaluate(() => barChart.data.datasets.map(d => d.label))).toEqual(["Spent", "Income"]);
    noErrors(errors);
  });

  test("recurring rules backfill missed dates once (deterministic IDs)", async ({ page }) => {
    const errors = await openApp(page);
    const s = await store(page);
    const rent = Object.keys(s).filter(k => k.startsWith("users/u1/expenses/rec_r1_"));
    expect(rent.length).toBe(3);                                         // rule started 3 months ago
    expect(s["users/u1/recurring/r1"].nextDate > key(new Date())).toBeTruthy();
    // Running the catch-up again must not duplicate
    await page.evaluate(() => processRecurring());
    expect(Object.keys(await store(page)).filter(k => k.startsWith("users/u1/expenses/rec_r1_")).length).toBe(3);
    noErrors(errors);
  });

  test("budgets: edit limits and warn near the limit", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#editBudgetsBtn");
    await page.fill("#b_Health", "50");
    await page.click('#budgetForm button[type="submit"]');
    expect((await store(page))["users/u1/settings/budgets"].limits.Health).toBe(50);
    await page.click('#catChips .chip[data-c="Health"]');
    await page.fill("#fTitle", "Pharmacy");
    await page.fill("#fAmount", "45");
    await page.click("#submitBtn");
    await sawToast(page, "Health is at 90% of budget");
    noErrors(errors);
  });

  test("custom categories can be added and removed", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#manageCatsBtn");
    await page.click('[data-qi="🐶"]');
    await page.fill("#catName", "Pets");
    await page.click('#catForm button[type="submit"]');
    await expect(page.locator("#catCustomList .t")).toHaveText(["Pets"]);
    await page.click("#doneCats");
    await expect(page.locator('#catChips .chip[data-c="Pets"]')).toHaveClass(/active/);
    await expect(page.locator('#catFilter option[value="Pets"]')).toHaveCount(1);
    noErrors(errors);
  });

  test("savings goals: create, add money, withdraw", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#newGoalBtn");
    await page.fill("#gName", "Trip");
    await page.fill("#gTarget", "1000");
    await page.fill("#gStart", "100");
    await page.click("#goalSave");
    const id = () => page.evaluate(() => Object.keys(window.__store).find(k => window.__store[k].name === "Trip").split("/").pop());
    const gid = await id();
    await page.click(`[data-gfund="${gid}"]`);
    await page.fill("#fundAmt", "250");
    await page.click("#fundSave");
    await page.click(`[data-gwd="${gid}"]`);
    await page.fill("#fundAmt", "9999");                                 // more than saved → clamps to zero
    await page.click("#fundSave");
    expect((await store(page))[`users/u1/goals/${gid}`].saved).toBe(0);
    noErrors(errors);
  });

  test("imports a bank CSV with duplicates, transfers and bad rows flagged", async ({ page }) => {
    const errors = await openApp(page);
    const gasDay = new Date(new Date().getFullYear(), new Date().getMonth(), 4);   // matches seeded "Gas" expense
    const csv = ["Posting Date,Description,Amount",
      `${us(daysAgo(1))},STARBUCKS #1234 VIENNA VA,-6.45`,
      `${us(daysAgo(2))},PAYROLL ACME CORP DIRECT DEP,"2,500.00"`,
      `${us(daysAgo(3))},UBER *TRIP,(18.30)`,
      `${us(gasDay)},Gas,-60.00`,
      `${us(daysAgo(5))},ONLINE TRANSFER TO SAVINGS,-500.00`,
      `not a date,BROKEN,abc`].join("\n");
    const file = path.join(os.tmpdir(), `bank-${Date.now()}.csv`); fs.writeFileSync(file, csv);
    await page.click("#importBtn");
    await page.setInputFiles("#impFile", file);
    await expect(page.locator("#impSummary")).toContainText("3 selected");
    await expect(page.locator("#impSummary")).toContainText("1 already in Spendly");
    await expect(page.locator("#impSummary")).toContainText("1 card payments/transfers");
    await expect(page.locator("#impSummary")).toContainText("1 unreadable");
    await page.click("#impGo");
    const imported = Object.entries(await store(page)).filter(([k]) => k.includes("/imp_")).map(([, v]) => v);
    expect(imported.map(v => v.category).sort()).toEqual(["Food", "Salary", "Transport"]);
    expect(imported.find(v => v.category === "Salary")).toMatchObject({ amount:2500, type:"income" });
    // Re-importing the same file finds everything already there
    await page.click("#impDone"); await page.click("#importBtn"); await page.setInputFiles("#impFile", file);
    await expect(page.locator("#impSummary")).toContainText("0 selected");
    noErrors(errors);
  });

  test("imports an Excel statement with debit/credit columns", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#importBtn");
    await page.setInputFiles("#impFile", path.join(__dirname, "fixtures", "stmt.xlsx"));
    await expect(page.locator("#impAmtMode")).toHaveValue("split");
    const cats = await page.$$eval("#impTable tbody tr", trs => trs.map(tr => tr.querySelectorAll("td")[3].querySelector("select").value));
    expect(cats).toEqual(["Bills", "Investments", "Health"]);
    noErrors(errors);
  });

  test("exports CSV, Excel and PDF", async ({ page }) => {
    const errors = await openApp(page);
    for(const fmt of ["csv", "xlsx", "pdf"]){
      await page.click("#exportBtn");
      await page.selectOption("#exportRange", "all");
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click(`#exportMenu button[data-fmt="${fmt}"]`)]);
      expect(dl.suggestedFilename()).toMatch(new RegExp(`^spendly-expenses-\\d{4}-\\d{2}-\\d{2}\\.${fmt}$`));
      const file = await dl.path(); expect(fs.statSync(file).size).toBeGreaterThan(500);
      if(fmt === "csv") expect(fs.readFileSync(file, "utf8")).toContain("Date,Type,Description,Category,Payment,Note,Tags,Amount (USD)");
    }
    noErrors(errors);
  });

  test("backup and restore (merge and replace)", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#exportBtn");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#backupBtn")]);
    const file = await dl.path();
    const backup = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(backup.app).toBe("spendly");
    const count = () => page.evaluate(() => Object.keys(window.__store).filter(k => k.startsWith("users/u1/expenses/")).length);
    const before = await count();
    await page.evaluate(() => { delete window.__store["users/u1/expenses/e1"]; window.__store["users/u1/expenses/stray"] = { title:"Stray", amount:1, date:"2026-01-01", category:"Other", payment:"Card" }; window.__emit(); });
    await page.click("#importBtn"); await page.setInputFiles("#impFile", { name:"spendly-backup.json", mimeType:"application/json", buffer:fs.readFileSync(file) });
    await page.click("#rstGo");
    await expect(page.locator("#impDoneMsg")).toContainText("Restored");
    expect(await count()).toBe(before + 1);                               // merge keeps the stray
    await page.click("#impDone"); await page.click("#importBtn"); await page.setInputFiles("#impFile", { name:"spendly-backup.json", mimeType:"application/json", buffer:fs.readFileSync(file) });
    await page.check('input[name="rstMode"][value="replace"]');
    page.once("dialog", d => d.accept());
    await page.click("#rstGo");
    await expect(page.locator("#impDoneMsg")).toContainText("Restored");
    expect(await count()).toBe(before);                                   // replace removes it
    noErrors(errors);
  });

  test("bulk edit offers a smart rule that then applies while typing", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#selectBtn");
    await page.check('.pick[data-pick="u1x"]');
    await page.check('.pick[data-pick="u2x"]');
    await expect(page.locator("#bulkCount")).toHaveText("2 selected");
    await page.selectOption("#bulkCat", "Food");
    await sawToast(page, "Always file “uber eats” as Food");
    await page.evaluate(() => document.querySelector("#toast .t-act").click());
    expect((await store(page))["users/u1/settings/rules"].rules[0]).toMatchObject({ match:"uber eats", category:"Food" });
    await page.fill("#fTitle", "Uber Eats - pizza");
    await expect(page.locator("#ruleHint")).toContainText("Food");
    noErrors(errors);
  });

  test("calendar click filters transactions to that day", async ({ page }) => {
    const errors = await openApp(page);
    const day = page.locator("#cal .day .da").first();
    const k = await day.evaluate(el => el.parentElement.dataset.day);
    await day.click();
    await expect(page.locator("#dateRange")).toHaveValue("custom");
    await expect(page.locator("#listSummary")).toContainText("Clear filters");
    const dates = await page.evaluate(() => allRecords.filter(matchesFilter).map(e => e.date));
    expect(dates.length).toBeGreaterThan(0);
    expect(new Set(dates)).toEqual(new Set([k]));
    noErrors(errors);
  });

  test("upcoming bills and reminders notify once", async ({ page }) => {
    const errors = await openApp(page);
    await page.evaluate(k => {
      window.__notes = [];
      window.Notification = class { constructor(t, o){ window.__notes.push(t); } static permission = "granted"; static requestPermission(){ return Promise.resolve("granted"); } };
      window.__store["users/u1/recurring/gym"] = { title:"Gym", amount:12, category:"Health", payment:"Card", frequency:"weekly", anchorDay:1, startDate:k, nextDate:k, active:true };
      window.__emit();
    }, key(daysAgo(-1)));
    await expect(page.locator(".up .ut").first()).toContainText("Gym");
    await page.click("#remindBtn");
    await page.check("#remindOn");
    await page.selectOption("#remindDays", "3");
    await page.click("#remindSave");
    await expect.poll(() => page.evaluate(() => window.__notes.length)).toBe(1);
    await page.evaluate(() => checkReminders());
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__notes.length)).toBe(1);
    noErrors(errors);
  });

  test("tip banner: browse, hide for today, bring back", async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.locator("#tipCount")).toContainText("1 of");
    await page.click("#tipNext");
    await expect(page.locator("#tipCount")).toContainText("2 of");
    await page.click("#tipClose");
    await expect(page.locator("#tipBanner")).toBeHidden();
    await expect(page.locator("#tipShow")).toBeVisible();
    await page.click("#tipShow");
    await expect(page.locator("#tipBanner")).toBeVisible();
    noErrors(errors);
  });

  test("help tips open on click and close with Escape @phone", async ({ page }) => {
    const errors = await openApp(page);
    const btn = page.locator('h2[data-help="budgets"] .help-btn');
    await btn.click();
    await expect(page.locator("#helpPop")).toBeVisible();
    await expect(page.locator("#helpPop b")).toHaveText("Monthly budgets");
    await page.keyboard.press("Escape");
    await expect(page.locator("#helpPop")).toBeHidden();
    noErrors(errors);
  });

  test("year in review summarizes the year and makes a share image @phone", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#reviewBtn");
    await expect(page.locator("#reviewModal")).toBeVisible();
    await expect(page.locator("#revTitle")).toContainText(String(new Date().getFullYear()));
    await expect(page.locator(".rv-tile").first()).toContainText("Spent");
    await expect(page.locator(".rv-cat").first()).toBeVisible();
    await expect(page.locator(".rv-hl li")).not.toHaveCount(0);
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#revDownload")]);
    expect(dl.suggestedFilename()).toBe(`spendly-${new Date().getFullYear()}-review.png`);
    const png = fs.readFileSync(await dl.path());
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(png.length).toBeGreaterThan(20000);
    noErrors(errors);
  });

  test("dark mode toggles and is remembered", async ({ page }) => {
    const errors = await openApp(page);
    const theme = () => page.evaluate(() => document.documentElement.dataset.theme);
    const start = await theme();
    await page.click("#themeBtn");
    expect(await theme()).not.toBe(start);
    expect(await page.evaluate(() => localStorage.getItem("spendly-theme"))).toBe(await theme());
    await page.reload();
    await expect(page.locator("#dbStatus")).toContainText("Synced");
    expect(await theme()).not.toBe(start);
    noErrors(errors);
  });

  /* ---------------- Spendly Pro (billing) ---------------- */
  test("billing is off by default: no upgrade button and every feature works", async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.locator("#planBtn")).toBeHidden();
    await expect(page.locator(".pro-tag").first()).toBeHidden();
    await page.click("#importBtn");
    await expect(page.locator("#importModal")).toBeVisible();
    await expect(page.locator("#proModal")).toBeHidden();
    noErrors(errors);
  });

  // Open the app in billing preview mode (?billing=preview), as a free user unless a status doc is seeded
  async function openPreview(page, status){
    await page.addInitScript(() => localStorage.setItem("spendly.billingPreview", "1"));
    if(status) await page.addInitScript(s => { const t = setInterval(() => { if(window.__store){ window.__store["users/u1/billing/status"] = s; clearInterval(t); } }, 1); }, status);
    return openApp(page);
  }

  test("free plan: Pro features open the upgrade dialog @phone", async ({ page }) => {
    const errors = await openPreview(page);
    await expect(page.locator("#planBtn")).toHaveText("⭐ Upgrade");
    await expect(page.locator("#importBtn .pro-tag")).toBeVisible();
    // Import
    await page.click("#importBtn");
    await expect(page.locator("#proModal")).toBeVisible();
    await expect(page.locator("#importModal")).toBeHidden();
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("Bank statement import");
    await expect(page.locator("#proBuy")).toBeDisabled();   // no Paddle keys configured in the repo yet
    await page.click("#proClose");
    // Money flow is locked, with a button that opens the dialog
    await expect(page.locator("#sankey .pro-lock")).toBeVisible();
    await page.click("#sankey [data-upgrade]");
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("Money flow");
    await page.keyboard.press("Escape");
    await expect(page.locator("#proModal")).toBeHidden();
    // A second goal (seed already has two)
    await page.click("#newGoalBtn");
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("savings goals");
    await expect(page.locator("#goalModal")).toBeHidden();
    noErrors(errors);
  });

  test("free plan: PDF, rules and year-in-review image are Pro; CSV stays free", async ({ page }) => {
    const errors = await openPreview(page);
    await page.click("#exportBtn");
    await page.click('#exportMenu [data-fmt="pdf"]');
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("PDF reports");
    await page.click("#proClose");
    await page.click("#exportBtn");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click('#exportMenu [data-fmt="csv"]')]);
    expect(dl.suggestedFilename()).toMatch(/\.csv$/);
    await page.click("#rulesBtn");
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("Smart category rules");
    await page.click("#proClose");
    await page.click("#reviewBtn");
    await page.click("#revDownload");
    await expect(page.locator("#proBody .pro-list li.hit")).toContainText("Year in review");
    noErrors(errors);
  });

  test("checkout opens Paddle with the account's ID, and Pro switches on when the server confirms", async ({ page }) => {
    // Stand-in for Paddle.js that records what the app asks for
    await page.route(/cdn\.paddle\.com/, r => r.fulfill({ contentType:"text/javascript", body:
      "window.__paddle={};window.Paddle={Environment:{set:e=>__paddle.env=e},Initialize:o=>__paddle.init=o,Checkout:{open:o=>__paddle.open=o}};" }));
    const errors = await openPreview(page);
    await page.evaluate(() => { BILLING.clientToken = "test_abc"; BILLING.prices = { monthly:"pri_m", yearly:"pri_y" }; });
    await page.click("#planBtn");
    await page.click('#proBody [data-int="monthly"]');
    await page.click("#proBuy");
    await expect.poll(() => page.evaluate(() => window.__paddle && window.__paddle.open)).toBeTruthy();
    const p = await page.evaluate(() => window.__paddle);
    expect(p.env).toBe("sandbox");
    expect(p.init.token).toBe("test_abc");
    expect(p.open.items).toEqual([{ priceId:"pri_m", quantity:1 }]);
    expect(p.open.customData).toEqual({ uid:"u1" });
    // Paddle reports success; the webhook then writes the status doc
    await page.evaluate(() => window.__paddle.init.eventCallback({ name:"checkout.completed" }));
    await sawToast(page, "activating Pro");
    await page.evaluate(() => { window.__store["users/u1/billing/status"] = { plan:"pro", status:"active", interval:"month", renewsAt:"2099-01-01T00:00:00Z", customerId:"ctm_1", subscriptionId:"sub_1" }; window.__emit(); });
    await sawToast(page, "Welcome to Spendly Pro");
    await expect(page.locator("#planBtn")).toHaveText("⭐ Pro");
    await expect(page.locator("#sankey svg")).toBeVisible();
    noErrors(errors);
  });

  test("Pro plan: features unlocked and the dialog shows the subscription", async ({ page }) => {
    const errors = await openPreview(page, { plan:"pro", status:"active", interval:"year", renewsAt:"2099-03-01T00:00:00Z", cancelAt:null, customerId:"ctm_1", subscriptionId:"sub_1" });
    await expect(page.locator("#planBtn")).toHaveText("⭐ Pro");
    await expect(page.locator("#importBtn .pro-tag")).toBeHidden();
    await expect(page.locator("#sankey svg")).toBeVisible();
    await page.click("#importBtn");
    await expect(page.locator("#importModal")).toBeVisible();
    await page.click("#impClose");
    await page.click("#planBtn");
    await expect(page.locator("#proBody")).toContainText("Renews on");
    await expect(page.locator("#proManage")).toBeVisible();
    // Cancelled subscription keeps Pro until the end date, then the server marks it free
    await page.evaluate(() => { const s = window.__store["users/u1/billing/status"]; s.cancelAt = "2099-03-01T00:00:00Z"; window.__emit(); });
    await expect(page.locator("#proBody")).toContainText("Cancels on");
    await page.evaluate(() => { Object.assign(window.__store["users/u1/billing/status"], { plan:"free", status:"canceled" }); window.__emit(); });
    await expect(page.locator("#planBtn")).toHaveText("⭐ Upgrade");
    await expect(page.locator("#sankey .pro-lock")).toBeVisible();
    noErrors(errors);
  });

  test("early users get Pro free until the grace date", async ({ page }) => {
    const errors = await openPreview(page);
    await page.evaluate(() => { billingUser.metadata = { creationTime: "Tue, 01 Jun 2021 00:00:00 GMT" }; BILLING.graceUntil = "2099-01-01"; refreshPlanUI(); });
    await expect(page.locator("#planBtn")).toHaveText("⭐ Pro (free)");
    await expect(page.locator("#sankey svg")).toBeVisible();
    await page.click("#planBtn");
    await expect(page.locator("#proBody")).toContainText("early Spendly user");
    noErrors(errors);
  });

  /* ---------------- Type-it quick entry ---------------- */
  test("type-it parser reads amount, date, category, payment, type and tags", async ({ page }) => {
    const errors = await openApp(page);
    const r = await page.evaluate(() => {
      const now = new Date(2026, 10, 18);   // Wed Nov 18 2026
      const p = t => { const x = parseQuick(t, now); return [x.ok, x.amount, x.title, x.category, x.date, x.type, x.payment, x.tags.join(",")]; };
      return {
        a: p("12.50 coffee starbucks yesterday"),
        b: p("+2500 salary"),
        c: p("45 gas cash 11/3 #roadtrip #Fun"),
        d: p("dinner at Joe's $64.20 last friday by card"),
        e: p("uber 18 3 days ago"),
        f: p("1,250 rent nov 1"),
        g: p("netflix 15.49 on dec 20"),
        h: p("refund amazon 30"),
        i: p("lunch"),
        j: p("9.99 Entertainment movie 2026-11-02"),
        k: p("groceries 82 venmo monday")
      };
    });
    expect(r.a).toEqual([true, 12.5, "Coffee starbucks", "Food", "2026-11-17", "expense", null, ""]);
    expect(r.b).toEqual([true, 2500, "Salary", "Salary", "2026-11-18", "income", null, ""]);
    expect(r.c).toEqual([true, 45, "Gas", "Transport", "2026-11-03", "expense", "Cash", "roadtrip,fun"]);
    expect(r.d).toEqual([true, 64.2, "Dinner at Joe's", "Food", "2026-11-13", "expense", "Card", ""]);
    expect(r.e).toEqual([true, 18, "Uber", "Transport", "2026-11-15", "expense", null, ""]);
    expect(r.f).toEqual([true, 1250, "Rent", "Bills", "2026-11-01", "expense", null, ""]);
    expect(r.g.slice(0, 5)).toEqual([true, 15.49, "Netflix", "Entertainment", "2025-12-20"]);   // a future month means last year
    expect(r.h.slice(0, 6)).toEqual([true, 30, "Refund amazon", "Refunds", "2026-11-18", "income"]);
    expect(r.i[0]).toBe(false);
    expect(r.j.slice(0, 5)).toEqual([true, 9.99, "Movie", "Entertainment", "2026-11-02"]);
    expect(r.k.slice(0, 7)).toEqual([true, 82, "Groceries", "Food", "2026-11-16", "expense", "Mobile Pay"]);
    noErrors(errors);
  });

  test("type-it box adds a transaction on Enter, and shortcuts work @phone", async ({ page }) => {
    const errors = await openApp(page);
    await page.fill("#qText", "7.25 latte cafe yesterday #treat");
    await expect(page.locator("#qPreview")).toContainText("$7.25");
    await expect(page.locator("#qPreview")).toContainText("Food");
    await page.press("#qText", "Enter");
    await sawToast(page, "Expense added");
    const yday = key(daysAgo(1));
    await expect.poll(async () => Object.values(await store(page)).some(d => d.title === "Latte cafe" && d.amount === 7.25 && d.date === yday && d.category === "Food" && (d.tags || []).includes("treat"))).toBe(true);
    await expect(page.locator("#qText")).toHaveValue("");
    // +amount → income
    await page.fill("#qText", "+300 freelance");
    await page.press("#qText", "Enter");
    await sawToast(page, "Income added");
    // Shortcuts (not while typing)
    await page.locator("body").click({ position:{ x:5, y:5 } });
    await page.keyboard.press("/");
    await expect(page.locator("#search")).toBeFocused();
    await page.locator("body").click({ position:{ x:5, y:5 } });
    await page.keyboard.press("n");
    await expect(page.locator("#qText")).toBeFocused();
    await page.locator("body").click({ position:{ x:5, y:5 } });
    await page.keyboard.press("?");
    await expect(page.locator("#kbdHelp")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator("#kbdHelp")).toBeHidden();
    noErrors(errors);
  });

  /* ---------------- Budget rollover + safe to spend ---------------- */
  test("budget rollover carries unspent money forward and is saved from the dialog", async ({ page }) => {
    const errors = await openApp(page);
    const mk = off => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + off); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
    // Food $300/month, rolling over since 2 months ago: last month spent $120 (→ +180), the month before nothing (→ +300)
    await page.evaluate(since => { window.__store["users/u1/settings/budgets"] = { limits:{ _total:900, Food:300 }, rollover:{ Food: since } }; window.__emit(); }, mk(-2));
    const food = page.locator(".bud", { hasText:"Food" });
    await expect(food).toContainText("↪ +$480.00 rolled over");
    await expect(food).toContainText("of $780.00");
    // Turn rollover on for the total in the dialog; Food keeps its original start month
    await page.click("#editBudgetsBtn");
    await expect(page.locator('input[data-ro="Food"]')).toBeChecked();
    await page.check('input[data-ro="_total"]');
    await page.click('#budgetForm button[type="submit"]');
    await expect.poll(async () => (await store(page))["users/u1/settings/budgets"].rollover).toEqual({ Food: mk(-2), _total: mk(0) });
    noErrors(errors);
  });

  test("safe to spend today divides what's left after bills by the days left @phone", async ({ page }) => {
    const errors = await openApp(page);
    // Seed data is over the $900 total budget (rent), so nothing is safe to spend
    await expect(page.locator(".safe")).toContainText("Safe to spend today");
    await expect(page.locator(".safe .safe-v")).toHaveText("$0.00");
    // A big budget: the number on screen matches the formula
    await page.evaluate(() => { window.__store["users/u1/settings/budgets"] = { limits:{ _total:20000 } }; window.__emit(); });
    await expect(page.locator(".safe.ok, .safe.warn")).toBeVisible();
    const expected = await page.evaluate(() => {
      const s = safeToSpend(), today = new Date(), dl = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate() - today.getDate() + 1;
      const ok = Math.abs(s.daily - (20000 - (s.spent - s.spentToday) - s.bills) / dl) < 0.005 && s.daysLeft === dl;
      return ok ? fmt(s.daily) : "formula mismatch";
    });
    await expect(page.locator(".safe .safe-v")).toHaveText(expected);
    // No budget and no income: a hint instead
    await page.evaluate(() => { delete window.__store["users/u1/settings/budgets"]; window.__emit(); });
    await expect(page.locator(".safe.muted-safe")).toContainText("total monthly budget");
    noErrors(errors);
  });

  /* ---------------- Saved views ---------------- */
  test("saved views store filters and reapply them in one click", async ({ page }) => {
    const errors = await openApp(page);
    await page.selectOption("#catFilter", "Food");
    await page.selectOption("#dateRange", "this-month");
    page.once("dialog", d => d.accept("Food this month"));
    await page.selectOption("#viewSel", "__save");
    await sawToast(page, "Saved view");
    await expect.poll(async () => ((await store(page))["users/u1/settings/views"] || {}).views)
      .toEqual([{ name:"Food this month", q:"", cat:"Food", range:"this-month", from:"", to:"" }]);
    // Clear, then reopen the view
    await page.click("#clearFilters");
    await expect(page.locator("#catFilter")).toHaveValue("");
    await page.selectOption("#viewSel", { label:"Food this month" });
    await expect(page.locator("#catFilter")).toHaveValue("Food");
    await expect(page.locator("#dateRange")).toHaveValue("this-month");
    await expect(page.locator("#listSummary")).toContainText("Showing");
    // Delete it
    page.once("dialog", d => d.accept());
    await page.selectOption("#viewSel", "__del");
    await expect.poll(async () => (await store(page))["users/u1/settings/views"].views).toEqual([]);
    // Saving with no filters explains what to do
    await page.click("#clearFilters");
    await page.selectOption("#viewSel", "__save");
    await sawToast(page, "Set a search");
    noErrors(errors);
  });

  /* ---------------- Admin view ---------------- */
  test("admin view: hidden for normal users, totals only for the admin", async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.locator("#adminBtn")).toBeHidden();
    // Every user gets a small profile doc (start date + last visit, no name or email)
    await expect.poll(async () => Object.keys((await store(page))["users/u1"] || {}).sort()).toEqual(["lastSeen", "since"]);
    // A second user with some data
    await page.evaluate(() => {
      const st = window.__store, today = new Date(), k = d => d.toISOString().slice(0, 10);
      st["users/u2"] = { since: k(today), lastSeen: today.toISOString() };
      st["users/u2/expenses/a"] = { title:"Rent", amount:1000, date:k(today), category:"Bills", payment:"Card" };
      st["users/u2/expenses/b"] = { title:"Pay", amount:3000, date:k(today), category:"Salary", payment:"Direct Deposit", type:"income" };
      st["users/u2/billing/status"] = { plan:"pro", status:"active" };
      ADMIN_UIDS.push("u1"); showAdminButton({ uid:"u1" });
    });
    await page.click("#adminBtn");
    const body = page.locator("#adminBody");
    await expect(body.locator(".adm-tile").first()).toContainText("Users");
    const totals = await page.evaluate(() => {
      const tx = Object.entries(window.__store).filter(([k]) => /^users\/[^/]+\/expenses\/[^/]+$/.test(k)).map(([, v]) => v);
      return { n: tx.length, spent: fmt(tx.filter(t => t.type !== "income").reduce((s, t) => s + t.amount, 0)) };
    });
    const tile = label => body.locator(".adm-tile").filter({ has: page.locator(".adm-l", { hasText: new RegExp("^" + label + "$") }) });
    await expect(tile("Users").locator(".adm-v")).toHaveText("2");
    await expect(tile("Transactions").locator(".adm-v")).toHaveText(totals.n.toLocaleString());
    await expect(tile("Spending tracked").locator(".adm-v")).toHaveText(totals.spent);
    await expect(tile("Pro subscribers").locator(".adm-v")).toHaveText("1");
    await expect(tile("Per user")).toContainText("2 users with data");
    await expect(body).not.toContainText("mubbaseer");      // no names
    await page.keyboard.press("Escape");
    await expect(page.locator("#adminModal")).toBeHidden();
    noErrors(errors);
  });
});
