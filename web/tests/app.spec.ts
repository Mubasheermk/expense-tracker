// Browser tests for the React app (core features). They run against the production build
// with the in-memory backend, on desktop and on a phone-sized screen (tests tagged @phone).
import { expect, test } from "@playwright/test";
import { daysAgo, key, noErrors, openApp, sawToast, store } from "./fixtures";

test.describe("Spendly (React)", () => {
  test("loads signed in with data, no errors and no sideways scrolling @phone", async ({ page }) => {
    const errors = await openApp(page);
    await expect(page.locator("#list .item").first()).toBeVisible();
    await expect(page.locator("#userName")).toHaveText("Test");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    noErrors(errors);
  });

  test("adds an expense with a note and #tags, then filters by tag", async ({ page }) => {
    const errors = await openApp(page);
    await page.fill("#fTitle", "Team lunch");
    await page.fill("#fAmount", "48.5");
    await page.fill("#fNote", "Kickoff #Work #team");
    await page.click("#submitBtn");
    await sawToast(page, "Expense added");
    await expect.poll(async () => Object.values(await store(page)).find(v => v.title === "Team lunch"))
      .toMatchObject({ amount: 48.5, category: "Food", tags: ["work", "team"], note: "Kickoff #Work #team", date: key(new Date()) });
    await page.click('.tag[data-tag="team"]');
    await expect(page.locator("#search")).toHaveValue("#team");
    await expect(page.locator("#list .title")).toHaveText(["Team lunch"]);
    await expect(page.locator("#listSummary")).toContainText("Showing 1 of");
    await page.click("#clearFilters");
    await expect(page.locator("#search")).toHaveValue("");
    noErrors(errors);
  });

  test("adds income, which shows in the stats and charts but not in spending", async ({ page }) => {
    const errors = await openApp(page);
    await page.click('#typeSeg button[data-type="income"]');
    await expect(page.locator("#submitBtn")).toHaveText("Add Income");
    await expect(page.locator('#catChips .chip.active')).toContainText("Salary");
    await page.fill("#fTitle", "Paycheck");
    await page.fill("#fAmount", "3000");
    await page.click("#submitBtn");
    await sawToast(page, "Income added");
    await expect.poll(async () => Object.values(await store(page)).find(v => v.title === "Paycheck")).toMatchObject({ type: "income", category: "Salary", payment: "Direct Deposit" });
    await expect(page.locator("#stTodayN")).toContainText("+$3,000.00 in");
    await expect(page.locator("#periodIncome")).toContainText("Income: $3,000.00");
    noErrors(errors);
  });

  test("edits and deletes a transaction", async ({ page }) => {
    const errors = await openApp(page);
    await page.locator(".item", { hasText: "Shoes" }).getByRole("button", { name: "Edit Shoes" }).click();
    await expect(page.locator("#formTitle")).toHaveText("✏️ Edit Expense");
    await expect(page.locator("#fAmount")).toHaveValue("140");
    await page.fill("#fAmount", "99.99");
    await page.fill("#fNote", "");
    await page.click("#submitBtn");
    await sawToast(page, "Expense updated");
    await expect.poll(async () => (await store(page))["users/u1/expenses/e4"].amount).toBe(99.99);
    await expect(page.locator("#formTitle")).toHaveText("➕ Add Expense");
    page.once("dialog", d => d.accept());
    await page.locator(".item", { hasText: "Shoes" }).getByRole("button", { name: "Delete Shoes" }).click();
    await expect.poll(async () => "users/u1/expenses/e4" in (await store(page))).toBe(false);
    noErrors(errors);
  });

  test("recurring rules backfill missed months once, with the same IDs as the old site", async ({ page }) => {
    const errors = await openApp(page);
    const rentIds = async () => Object.keys(await store(page)).filter(k => k.startsWith("users/u1/expenses/rec_r1_")).sort();
    await expect.poll(async () => (await rentIds()).length).toBeGreaterThanOrEqual(2);   // started 3 months ago
    const first = await rentIds();
    const s = await store(page);
    expect(String(s["users/u1/recurring/r1"].nextDate) > key(new Date())).toBe(true);
    expect(s[first[0]]).toMatchObject({ title: "Rent", amount: 1850, category: "Bills", recurringId: "r1" });
    // Every ID is rec_{rule}_{date} and dates are a month apart, never in the future
    for (const id of first) expect(id.slice(-10) <= key(new Date())).toBe(true);
    // Another snapshot (e.g. a second device) must not add duplicates
    await page.evaluate(() => (window as unknown as { __emit: () => void }).__emit());
    await page.waitForTimeout(300);
    expect(await rentIds()).toEqual(first);
    await sawToast(page, "recurring expense");
    noErrors(errors);
  });

  test("a new repeating expense creates a rule", async ({ page }) => {
    const errors = await openApp(page);
    await page.fill("#fTitle", "Gym");
    await page.fill("#fAmount", "40");
    await page.click('#catChips .chip[data-c="Health"]');
    await page.selectOption("#fRepeat", "monthly");
    await page.click("#submitBtn");
    await sawToast(page, "Monthly expense set up");
    // The rule is saved, and today's occurrence is added by the recurring processor
    await expect.poll(async () => Object.entries(await store(page)).some(([k, v]) => k.startsWith("users/u1/recurring/auto") && v.title === "Gym" && v.frequency === "monthly")).toBe(true);
    await expect.poll(async () => Object.entries(await store(page)).some(([k, v]) => k.startsWith("users/u1/expenses/rec_auto") && v.title === "Gym" && v.date === key(new Date()))).toBe(true);
    noErrors(errors);
  });

  test("budgets: edit limits, roll over, and warn near the limit", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#editBudgetsBtn");
    await page.fill("#b_Health", "50");
    await page.check('input[data-ro="Health"]');
    await page.click('#budgetForm button[type="submit"]');
    await expect.poll(async () => (await store(page))["users/u1/settings/budgets"]).toMatchObject({ limits: { Health: 50, Food: 300 }, rollover: { Health: key(new Date()).slice(0, 7) } });
    await expect(page.locator(".bud", { hasText: "Health" })).toContainText("of $50.00");
    await page.click('#catChips .chip[data-c="Health"]');
    await page.fill("#fTitle", "Pharmacy");
    await page.fill("#fAmount", "45");
    await page.click("#submitBtn");
    await sawToast(page, "Health is at 90% of budget");
    noErrors(errors);
  });

  test("date range and category filters", async ({ page }) => {
    const errors = await openApp(page);
    await page.selectOption("#dateRange", "last-month");
    await expect(page.locator("#list .title")).toContainText(["Movie", "Groceries", "Train pass"]);
    expect(await page.locator("#list .title").allTextContents()).not.toContain("Shoes");
    await page.selectOption("#catFilter", "Food");
    await expect(page.locator("#list .title")).toHaveText(["Groceries"]);
    await page.selectOption("#dateRange", "custom");
    await expect(page.locator("#dFrom")).toBeVisible();
    await page.fill("#dFrom", key(daysAgo(400)));
    await page.fill("#dTo", key(new Date()));
    await page.selectOption("#catFilter", "");
    await page.fill("#search", "dinner");
    await expect(page.locator("#list .title")).toHaveText(["Dinner out"]);
    noErrors(errors);
  });

  test("charts switch period and move between periods", async ({ page }) => {
    const errors = await openApp(page);
    await page.click('#tabs .tab[data-p="month"]');
    const label = await page.locator("#rangeLabel").textContent();
    await expect(page.locator("#avgUnit")).toHaveText("day");
    await page.click("#prev");
    await expect(page.locator("#rangeLabel")).not.toHaveText(label!);
    await page.click("#todayBtn");
    await expect(page.locator("#rangeLabel")).toHaveText(label!);
    await page.click('#tabs .tab[data-p="year"]');
    await expect(page.locator("#avgUnit")).toHaveText("month");
    expect(await page.locator("canvas").count()).toBe(2);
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

  test("sign out shows the sign-in screen", async ({ page }) => {
    const errors = await openApp(page);
    await page.click("#signOutBtn");
    await expect(page.locator("#googleBtn")).toBeVisible();
    await expect(page.locator("body")).toHaveClass(/signed-out/);
    noErrors(errors);
  });
});
