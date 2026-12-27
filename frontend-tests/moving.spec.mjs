/** Moving between views and cases, on a slow network too, and on a small screen. */

import { catchUp, due, expect, PASSWORD, signIn, test, view } from "./family.mjs";

const picker = (page) => page.getByLabel("選擇 Case");

/** Answers about these cases wait until they are let go. */
async function hold(page, caseId) {
  let letGo;
  const free = new Promise((done) => (letGo = done));
  await page.route(`**/session?case=${caseId}`, async (route) => {
    await free;
    await route.continue().catch(() => {});
  });
  return letGo;
}

test("Back closes what is open, and then goes to the view before", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  await view(page, "紀錄").click();
  await view(page, "今天").click();
  await page.getByRole("button", { name: /^散步/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(view(page, "今天")).toHaveAttribute("aria-current", "page");
  await page.goBack();
  await expect(view(page, "紀錄")).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(view(page, "紀錄")).toHaveAttribute("aria-current", "page");
});

test("a dialog gives the keyboard back to what opened it", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  const task = page.getByRole("button", { name: /^散步/ });
  await task.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(task).toBeFocused();
});

test("of two cases chosen in a row the last one stays, whichever comes first", async ({ page, family }) => {
  const { case_id: second } = await family.sibling("leo");
  const { case_id: third } = await family.sibling("mia");
  await signIn(page, family.people.Parent.username);
  await expect(picker(page)).toHaveValue(String(third));
  const letGo = await hold(page, second);
  await picker(page).selectOption(String(second));
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await picker(page).selectOption(String(family.caseId));
  await expect(picker(page)).toHaveValue(String(family.caseId));
  letGo();
  await page.waitForTimeout(300);
  await expect(picker(page)).toHaveValue(String(family.caseId));
  await expect(page.locator("main")).not.toHaveClass(/is-slow/);
});

test("Forward right after Back stays, and leaves both steps as they were", async ({ page, family }) => {
  const { case_id: second } = await family.sibling("leo");
  await signIn(page, family.people.Parent.username);
  await picker(page).selectOption(String(family.caseId));
  await expect(page.locator(".hero")).toContainText("小安");
  const letGo = await hold(page, second);
  await page.goBack();
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await page.goForward();
  await expect(page.locator("main")).not.toHaveClass(/is-slow/);
  letGo();
  await page.waitForTimeout(300);
  await expect(picker(page)).toHaveValue(String(family.caseId));
  await page.goBack();
  await expect(picker(page)).toHaveValue(String(second));
  await page.goForward();
  await expect(picker(page)).toHaveValue(String(family.caseId));
});

test("a dialog closed while a case is on its way does not call it off", async ({ page, family }) => {
  await family.sibling("leo");
  await signIn(page, family.people.Parent.username);
  const letGo = await hold(page, family.caseId);
  await picker(page).selectOption(String(family.caseId));
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await page.locator(".account").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  letGo();
  await expect(page.locator(".hero")).toContainText("小安");
});

test("a case that does not come leaves the page as it was", async ({ page, family }) => {
  const { case_id: second } = await family.sibling("leo");
  await signIn(page, family.people.Parent.username);
  await page.route(`**/session?case=${family.caseId}`, (route) => route.abort());
  await picker(page).selectOption(String(family.caseId));
  await expect(page.locator("#toast")).not.toBeEmpty();
  await expect(picker(page)).toHaveValue(String(second));
});

test("an answer that comes after signing out is nobody's", async ({ page, family }) => {
  await family.assign("只有本人看得到");
  await signIn(page, family.people.Student.username);
  const letGo = await hold(page, family.caseId);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.getByRole("button", { name: "小安的帳號" }).click();
  await page.getByRole("button", { name: "登出" }).click();
  await expect(page.getByLabel("帳號")).toBeVisible();
  letGo();
  await page.waitForTimeout(300);
  await expect(page.getByLabel("帳號")).toBeVisible();
  await expect(page.getByText("只有本人看得到")).toHaveCount(0);
});

for (const [username, views] of [
  ["student001", ["今天", "紀錄", "夥伴"]],
  ["expert001", ["總覽", "今天", "紀錄", "狀態"]],
  ["admin001", []],
]) {
  test(`${username} sees nothing cut off on a small phone`, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, viewport: { width: 320, height: 640 }, hasTouch: true });
    const problems = [];
    page.on("pageerror", (error) => problems.push(error.message));
    await signIn(page, username, PASSWORD);
    for (const name of [null, ...views]) {
      if (name) await view(page, name).click();
      const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (over > 0) problems.push(`${name}: ${over}px`);
    }
    expect(problems).toEqual([]);
    await page.close();
  });
}

test("Back does not lead to a view of whoever was signed in before", async ({ page, family }) => {
  await signIn(page, family.people.Expert.username);
  await view(page, "狀態").click();
  await view(page, "紀錄").click();
  await page.evaluate(() => fetch("/auth/logout", { method: "POST" }));
  await catchUp(page);
  await expect(page.getByLabel("帳號")).toBeVisible();
  await page.getByLabel("帳號").fill(family.people.Student.username);
  await page.getByLabel("密碼", { exact: true }).fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.locator(".page h1")).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { name: /最近的狀態/ })).toHaveCount(0);
  await expect(view(page, "今天")).toHaveAttribute("aria-current", "page");
});

test("Back and a reload come to where the page was left", async ({ page, family }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  for (const name of ["leo", "mia", "ben", "zoe", "kai"]) await family.sibling(name);
  await signIn(page, family.people.Expert.username);
  const last = page.locator(".case-card").last();
  await last.scrollIntoViewIfNeeded();
  const left = await page.evaluate(() => scrollY);
  expect(left).toBeGreaterThan(100);
  await last.press("Enter");
  await expect(view(page, "今天")).toHaveAttribute("aria-current", "page");
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator("main")).toBeFocused();
  await page.evaluate(() => scrollTo(0, 60));
  await page.waitForTimeout(300);
  await page.goBack();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(left);
  await page.goForward();
  await expect(view(page, "今天")).toHaveAttribute("aria-current", "page");
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(60);
  await page.goBack();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(left);
  await page.reload();
  await expect(last).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(left);
});

test("closing the notifications leaves the page where it was scrolled to", async ({ page, family }) => {
  await page.setViewportSize({ width: 1024, height: 500 });
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: /^通知/ }).click();
  await page.evaluate(() => scrollTo(0, 150));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", { name: "通知" })).toHaveCount(0);
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => scrollY)).toBe(150);
});

test("a list that was open stays open when one more task comes", async ({ page, family }) => {
  for (const name of ["一", "二", "三"]) await family.assign(`散步${name}`, due(3));
  await signIn(page, family.people.Student.username);
  const third = page.getByRole("button", { name: /^散步三/ });
  await third.focus();
  await family.assign("散步四", due(3));
  await catchUp(page);
  await expect(page.getByRole("button", { name: /^散步四/ })).toBeVisible();
  await expect(third).toBeFocused();
});

test("words without a space and long names break no page on a small phone", async ({ page, family }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await family.sibling("leo");
  await family.admin.ask("PATCH", `/admin/users/${family.people.Expert.user_id}`, { display_name: "Expert".repeat(9) });
  await family.student.ask("PUT", `/cases/${family.caseId}/moods`, {
    mood: "sad", note: "a".repeat(80), entry_date: due(0).slice(0, 10),
  });
  await signIn(page, family.people.Expert.username);
  await page.locator(".case-card", { hasText: "小安" }).click();
  const over = (selector) =>
    page.locator(selector).evaluate((element) => element.scrollWidth - element.clientWidth);
  await view(page, "狀態").click();
  await expect(page.getByText("a".repeat(80))).toBeVisible();
  expect(await over("html")).toBe(0);
  const nav = await page.getByRole("navigation").boundingBox();
  expect(nav.x).toBeGreaterThanOrEqual(0);
  expect(nav.x + nav.width).toBeLessThanOrEqual(320);
  await view(page, "今天").click();
  await page.getByRole("button", { name: "指派任務" }).click();
  await page.getByRole("button", { name: "每週重複" }).click();
  expect(await over("dialog")).toBe(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1024, height: 640 });
  expect(await over("html")).toBe(0);
});
