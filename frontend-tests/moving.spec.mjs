/** Moving between views and cases, on a slow network too, and on a small screen. */

import { catchUp, expect, PASSWORD, signIn, test, view } from "./family.mjs";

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
