/** What arrives while the page is closed. The browser is told of a push as if a push service had. */

import { expect, signIn, test } from "./family.mjs";

test("a push shows the latest news, and a press on it opens the task", async ({ page, context, baseURL, family }) => {
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await signIn(page, family.people.Student.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await family.assign("散步");
  const devtools = await context.newCDPSession(page);
  const registered = new Promise((done) =>
    devtools.on("ServiceWorker.workerRegistrationUpdated", ({ registrations: [found] }) => found && done(found))
  );
  await devtools.send("ServiceWorker.enable");
  const { registrationId } = await registered;
  // Asked for its notifications while it is about to show one, Chrome loses that one for good. So
  // the worker says when it is shown, and only then is it asked.
  const [worker] = context.serviceWorkers();
  await worker.evaluate(() => {
    const { registration } = self;
    const show = registration.showNotification.bind(registration);
    self.shown = new Promise((done, fail) => {
      registration.showNotification = (...news) => {
        const showing = show(...news);
        showing.then(done, fail);
        return showing;
      };
    });
  });
  await devtools.send("ServiceWorker.deliverPushMessage", { origin: baseURL, registrationId, data: "" });

  const { id, ...words } = await worker.evaluate(async () => {
    await self.shown;
    const [news] = await self.registration.getNotifications();
    return { title: news.title, body: news.body, id: news.data.notification_id };
  });
  expect(words).toEqual({ title: "陳專家指派了新任務", body: "「散步」" });

  await page.goto("about:blank");
  await page.goto(`/#news=${id}`);
  await expect(page.getByRole("dialog", { name: "散步" })).toBeVisible();
});

/** A browser whose push service is made up, with a subscription made with this key, if any. */
const pretend = (page, key) =>
  page.addInitScript((madeWith) => {
    const bytes = (text) =>
      Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0)).buffer;
    let made = null;
    let count = 0;
    const make = (applicationServerKey) => (made = {
      endpoint: `https://fcm.googleapis.com/fcm/send/${(count += 1)}`,
      options: { applicationServerKey: bytes(applicationServerKey) },
      unsubscribe: async () => ((made = null), true),
    });
    if (madeWith) make(madeWith);
    PushManager.prototype.getSubscription = async () => made;
    PushManager.prototype.subscribe = async ({ applicationServerKey }) => make(applicationServerKey);
  }, key);

test("reminders the server was not told of are not shown as on", async ({ page, context, baseURL, family }) => {
  await context.grantPermissions(["notifications"], { origin: baseURL });
  await pretend(page);
  await signIn(page, family.people.Parent.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.route("**/push/subscription", (route) => route.abort());
  await page.getByRole("button", { name: "林媽媽的帳號" }).click();
  const knob = page.getByRole("switch");
  await knob.click();
  await expect(page.getByRole("dialog")).toContainText("無法連線");
  await expect(knob).toHaveAttribute("aria-checked", "false");
  await page.unroute("**/push/subscription");
  await knob.click();
  await expect(knob).toHaveAttribute("aria-checked", "true");
});

for (const [name, isOld, endpoint] of [["another key is made anew", true, 2], ["the key of now is kept", false, 1]]) {
  test(`a subscription made with ${name}`, async ({ page, context, baseURL, family }) => {
    await context.grantPermissions(["notifications"], { origin: baseURL });
    const { key } = await family.parent.ask("GET", "/push/key");
    await pretend(page, isOld ? `${key.slice(0, -4)}AAAA` : key);
    // The worker is there from the first visit on, and only then is there a subscription.
    await page.goto("/");
    await page.evaluate(() => navigator.serviceWorker.ready);
    const told = page.waitForRequest((r) => r.url().endsWith("/push/subscription") && r.method() === "PUT");
    await signIn(page, family.people.Parent.username);
    expect((await told).postDataJSON().endpoint).toBe(`https://fcm.googleapis.com/fcm/send/${endpoint}`);
  });
}
