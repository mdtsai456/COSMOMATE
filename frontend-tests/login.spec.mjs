/** Coming in, staying in and going out. */

import { catchUp, expect, PASSWORD, signIn, test } from "./family.mjs";

test("a wrong password is answered in the form, and the right one opens the page", async ({ page, family }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "登入" }).first().click();
  await expect(page.getByLabel("帳號")).toBeFocused();
  await page.getByLabel("帳號").fill(family.people.Student.username);
  await page.getByLabel("密碼", { exact: true }).fill("not-the-password");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert").filter({ hasText: "密碼" })).toBeVisible();

  await page.getByLabel("密碼", { exact: true }).fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("還沒有任務");
});

test("a login outlives a reload, and no script can read it", async ({ page, context, family }) => {
  await signIn(page, family.people.Student.username);
  await page.reload();
  await expect(page.getByRole("button", { name: "小安的帳號" })).toBeVisible();

  const [cookie] = await context.cookies();
  expect(cookie).toMatchObject({ name: "session", httpOnly: true, sameSite: "Strict" });
  const readable = await page.evaluate(() => JSON.stringify({ ...localStorage }) + document.cookie);
  expect(readable).not.toContain(cookie.value);
});

test("signing out leaves nothing of the user on the page, nor behind Back", async ({ page, family }) => {
  await family.assign("只有本人看得到");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "小安的帳號" }).click();
  await page.getByRole("button", { name: "登出" }).click();
  await expect(page.getByLabel("帳號")).toBeVisible();
  await page.goBack().catch(() => {});
  await expect(page.getByText("只有本人看得到")).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "登入" }).first()).toBeVisible();
});

test("an account that is disabled is shown out by itself", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  await family.admin.ask("PATCH", `/admin/users/${family.people.Student.user_id}`, { is_active: false });
  await catchUp(page);
  await expect(page.getByLabel("帳號")).toBeVisible();
});

test("a password is changed by its owner, who stays signed in", async ({ page, family }) => {
  const { username } = family.people.Parent;
  await signIn(page, username);
  await page.getByRole("button", { name: "林媽媽的帳號" }).click();
  await page.getByRole("button", { name: "更改密碼" }).click();
  await page.getByLabel("目前的密碼").fill(PASSWORD);
  await page.getByLabel("新密碼", { exact: false }).first().fill("a-new-password");
  await page.getByLabel("再輸入一次新密碼").fill("another-password");
  await page.getByRole("button", { name: "更改密碼" }).last().click();
  await expect(page.getByRole("alert").filter({ hasText: "不同" })).toBeVisible();
  await page.getByLabel("再輸入一次新密碼").fill("a-new-password");
  await page.getByRole("button", { name: "更改密碼" }).last().click();
  await expect(page.getByText("密碼已更改")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "林媽媽的帳號" })).toBeVisible();
});

test("without a network the page says so, and tries again when asked to", async ({ browser, baseURL, family }) => {
  const page = await browser.newPage({ baseURL, serviceWorkers: "block" });
  await signIn(page, family.people.Student.username);
  await page.route("**/session*", (route) => route.abort());
  await page.reload();
  await expect(page.getByText("暫時無法連線")).toBeVisible();
  await page.unroute("**/session*");
  await page.getByRole("button", { name: "重試" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.close();
});

test("a device that is told of news still is after its user changes the password", async ({ page, context, baseURL, family }) => {
  await context.grantPermissions(["notifications"], { origin: baseURL });
  const { key } = await family.parent.ask("GET", "/push/key");
  await page.addInitScript((madeWith) => {
    PushManager.prototype.getSubscription = async () => ({
      endpoint: "https://fcm.googleapis.com/fcm/send/test",
      options: { applicationServerKey: Uint8Array.from(atob(madeWith), (c) => c.charCodeAt(0)).buffer },
    });
  }, key.replaceAll("-", "+").replaceAll("_", "/"));
  await signIn(page, family.people.Parent.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.getByRole("button", { name: "林媽媽的帳號" }).click();
  await page.getByRole("button", { name: "更改密碼" }).click();
  await page.getByLabel("目前的密碼").fill(PASSWORD);
  await page.getByLabel("新密碼", { exact: false }).first().fill("a-new-password");
  await page.getByLabel("再輸入一次新密碼").fill("a-new-password");
  const told = page.waitForResponse((r) => r.url().endsWith("/push/subscription") && r.request().method() === "PUT");
  await page.getByRole("button", { name: "更改密碼" }).last().click();
  expect((await told).status()).toBe(204);
});

for (const when of ["before", "after"]) {
  test(`a question asked with the old password, refused ${when} the new one is told, ends nothing`, async ({ page, family }) => {
    await signIn(page, family.people.Parent.username);
    await page.getByRole("button", { name: "林媽媽的帳號" }).click();
    await page.getByRole("button", { name: "更改密碼" }).click();
    await page.getByLabel("目前的密碼").fill(PASSWORD);
    await page.getByLabel("新密碼", { exact: false }).first().fill("a-new-password");
    await page.getByLabel("再輸入一次新密碼").fill("a-new-password");
    const gate = () => {
      let open;
      return [new Promise((done) => (open = done)), open];
    };
    const [refusing, refuse] = gate();
    const [telling, tell] = gate();
    await page.route("**/session?*", async (route) => {
      await refusing;
      await route.fulfill({ status: 401, json: { detail: "登入已失效，請重新登入" } });
    }, { times: 1 });
    await page.route("**/me/password", async (route) => {
      const response = await route.fetch();
      await telling;
      await route.fulfill({ response });
    });
    const refused = page.waitForResponse((r) => r.status() === 401);
    await catchUp(page);
    await page.getByRole("button", { name: "更改密碼" }).last().click();
    if (when === "before") {
      refuse();
      await refused;
      tell();
    } else {
      tell();
      await expect(page.getByText("密碼已更改")).toBeVisible();
      refuse();
      await refused;
    }
    await expect(page.getByText("密碼已更改")).toBeVisible();
    await catchUp(page);
    await expect(page.getByRole("button", { name: "林媽媽的帳號" })).toBeVisible();
    await expect(page.getByLabel("帳號", { exact: true })).toHaveCount(0);
  });
}

test("a change of the login before does not stop the next one", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  let letGo;
  const free = new Promise((done) => (letGo = done));
  await page.route("**/complete", async (route) => {
    await free;
    await route.continue().catch(() => {});
  });
  await page.getByRole("button", { name: "完成「散步」" }).click();
  await page.getByRole("button", { name: "小安的帳號" }).click();
  await page.getByRole("button", { name: "登出" }).click();
  const form = page.locator("#login-form");
  await form.locator("[name=username]").fill(family.people.Student.username);
  await form.locator("[name=password]").fill(PASSWORD);
  await page.keyboard.press("Enter");
  await expect(page.locator(".page h1")).toBeVisible();
  letGo();
});

for (const [what, answered] of [["level", true], ["failure", false]]) {
  test(`nobody is told of a ${what} of the login before`, async ({ page, family }) => {
    for (const n of [1, 2, 3, 4]) {
      await family.student.ask("POST", `/tasks/${await family.assign(`第 ${n} 個`)}/complete`);
    }
    await family.assign("散步");
    await signIn(page, family.people.Student.username);
    let letGo;
    const free = new Promise((done) => (letGo = done));
    await page.route("**/complete", async (route) => {
      const response = await route.fetch();
      await free;
      await (answered ? route.fulfill({ response }) : route.abort());
    });
    await page.getByRole("button", { name: "完成「散步」" }).click();
    await page.getByRole("button", { name: "小安的帳號" }).click();
    await page.getByRole("button", { name: "登出" }).click();
    const form = page.locator("#login-form");
    await form.locator("[name=username]").fill(family.people.Parent.username);
    await form.locator("[name=password]").fill(PASSWORD);
    await page.keyboard.press("Enter");
    await expect(page.locator(".page h1")).toBeVisible();
    letGo();
    await page.waitForTimeout(500);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator("#toast")).toBeEmpty();
  });
}
