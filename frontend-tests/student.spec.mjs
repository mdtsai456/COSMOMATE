/** What a student does: finish tasks, and write how the day was. */

import { catchUp, due, expect, signIn, test, view } from "./family.mjs";

const headline = (page) => page.getByRole("heading", { level: 1 });

test("the page opens with what is to do today, which is not what was left undone before", async ({ page, family }) => {
  await family.assign("今天的事");
  for (const n of [1, 2, 3, 4]) await family.assign(`以前的事 ${n}`, due(-n));
  await signIn(page, family.people.Student.username);
  await expect(headline(page)).toHaveText("今天還有 1 個任務");
  await expect(page.getByText("今天的事")).toBeInViewport();
  await expect(page.getByText("以前的事 1")).toHaveCount(0);

  await page.getByRole("button", { name: /之前還沒做的/ }).click();
  await expect(page.getByText("以前的事 1")).toBeVisible();
});

test("a task is finished with one press, keeps its place and the keyboard, and can be taken back", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "完成「散步」" }).press("Enter");
  await expect(headline(page)).toHaveText("今天的任務都完成了！");
  const undo = page.getByRole("button", { name: "復原「散步」" });
  await expect(undo).toBeFocused();
  await expect(undo).toBeEnabled();
  await undo.press("Enter");
  await expect(headline(page)).toHaveText("今天還有 1 個任務");
});

test("a task that could not be finished is open again, and the page says why", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await page.route("**/complete", (route) => route.abort());
  await page.getByRole("button", { name: "完成「散步」" }).click();
  await expect(page.locator("#toast")).not.toBeEmpty();
  await expect(page.getByRole("button", { name: "完成「散步」" })).toBeVisible();
});

test("without a network a task does not stay finished", async ({ page, context, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await context.setOffline(true);
  await page.getByRole("button", { name: "完成「散步」" }).click();
  await expect(page.locator("#toast")).not.toBeEmpty();
  await expect(page.getByRole("button", { name: "完成「散步」" })).toBeEnabled();
  await expect(headline(page)).toHaveText("今天還有 1 個任務");
});

test("a double press finishes a task once", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "完成「散步」" }).dblclick();
  await expect(page.getByRole("button", { name: "復原「散步」" })).toBeEnabled();
  const { tasks: [task] } = await family.student.ask("GET", "/session");
  expect(task.is_done).toBe(1);
});

test("the last level is reached only once", async ({ page, family }) => {
  test.slow();
  for (let n = 0; n < 149; n += 1) {
    await family.student.ask("POST", `/tasks/${await family.assign(`${n}`, null)}/complete`);
  }
  await family.assign("第 150 個");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "完成「第 150 個」" }).click();
  await expect(page.getByRole("button", { name: "復原「第 150 個」" })).toBeEnabled();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the fifth task brings a new companion", async ({ page, family }) => {
  for (const n of [1, 2, 3, 4]) {
    const id = await family.assign(`任務 ${n}`);
    await family.student.ask("POST", `/tasks/${id}/complete`);
  }
  await family.assign("第五個");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "完成「第五個」" }).click();
  await expect(page.getByRole("dialog", { name: "升上 Level 2" })).toBeVisible();
  await page.getByRole("button", { name: "太好了" }).click();
  await view(page, "夥伴").click();
  await expect(headline(page)).toHaveText("認識了 2 位夥伴");
});

test("a mood is kept as soon as it is picked, and its words when asked to", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: "平靜" }).click();
  await expect(page.getByText("已儲存")).toBeVisible();
  await page.getByLabel("一句話").fill("今天天氣很好");
  await expect(page.getByText("尚未儲存")).toBeVisible();
  await page.getByRole("button", { name: "儲存這句話" }).click();
  await expect(page.getByText("已儲存")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("一句話")).toHaveValue("今天天氣很好");
  await expect(page.getByRole("button", { name: "平靜", exact: true })).toHaveAttribute("aria-pressed", "true");
});

test("a note written elsewhere is shown, and stays when another mood is picked", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  const path = `/cases/${family.caseId}/moods`;
  await family.student.ask("PUT", path, { mood: "calm", note: "手機寫的", entry_date: due(0).slice(0, 10) });
  await catchUp(page);
  await expect(page.getByLabel("一句話")).toHaveValue("手機寫的");
  await page.getByRole("button", { name: "開心", exact: true }).click();
  await expect(page.getByRole("button", { name: "開心", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect
    .poll(async () => (await family.student.ask("GET", "/session")).moods)
    .toMatchObject([{ mood: "happy", note: "手機寫的" }]);
});

test("a note half written is there again after looking at another day or view", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  const note = page.getByLabel("一句話");
  const week = page.getByRole("group", { name: "最近七天的心情" }).getByRole("button");
  await note.fill("寫到一半");
  await week.nth(5).click();
  await expect(note).toHaveValue("");
  await week.last().click();
  await expect(note).toHaveValue("寫到一半");
  await view(page, "紀錄").click();
  await view(page, "今天").click();
  await expect(note).toHaveValue("寫到一半");
});

test("of two moods picked in a row the last one is kept", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  await page.route("**/moods", async (route) => {
    await new Promise((done) => setTimeout(done, 400));
    await route.continue();
  });
  await page.getByRole("button", { name: "生氣", exact: true }).click();
  await page.getByRole("button", { name: "開心", exact: true }).click();
  // It shows at once, and is said to be saved only when it is.
  await expect(page.getByRole("button", { name: "開心", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("儲存中…")).toBeVisible();
  await expect(page.getByText("已儲存")).toBeVisible();
  const { moods: [mood] } = await family.student.ask("GET", "/session");
  expect(mood.mood).toBe("happy");
});

test("the words are saved with the mood that was picked, also while that is on its way", async ({ page, family }) => {
  await family.student.ask("PUT", `/cases/${family.caseId}/moods`, {
    mood: "calm", note: "", entry_date: due(0).slice(0, 10),
  });
  await signIn(page, family.people.Student.username);
  await page.route("**/moods", async (route) => {
    await new Promise((done) => setTimeout(done, 800));
    await route.continue();
  });
  await page.getByLabel("一句話").fill("今天天氣很好");
  const happy = page.getByRole("button", { name: "開心", exact: true });
  await happy.click();
  // It is marked as not to be pressed, which stops no finger.
  await page.getByRole("button", { name: "儲存這句話" }).dispatchEvent("click");
  await expect(happy).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("已儲存")).toBeVisible();
  const { moods } = await family.student.ask("GET", "/session");
  expect(moods).toMatchObject([{ mood: "happy", note: "今天天氣很好" }]);
});

test("a mood that could not be saved does not stay picked", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  await page.route("**/moods", (route) => route.abort());
  const happy = page.getByRole("button", { name: "開心", exact: true });
  await happy.click();
  await expect(page.locator(".mood-card .error")).not.toBeEmpty();
  await expect(happy).toHaveAttribute("aria-pressed", "false");
});

test("today is another day after midnight, also when it was chosen", async ({ page, family }) => {
  const at = (days, time) => new Date(`${due(days, time).replace(" ", "T")}:00+08:00`);
  await page.clock.install({ time: at(0, "23:50") });
  await signIn(page, family.people.Student.username);
  await page.getByRole("group", { name: "最近七天的心情" }).getByRole("button").last().click();
  await page.clock.setFixedTime(at(1, "08:00"));
  await catchUp(page);
  await expect(page.getByRole("heading", { name: "今天的心情" })).toBeVisible();
});

test("a day that was left out can be written later", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  const week = page.getByRole("group", { name: "最近七天的心情" });
  await week.getByRole("button").nth(4).click();
  await page.getByRole("button", { name: "難過", exact: true }).click();
  await expect(week.getByRole("button", { name: /難過/ })).toHaveCount(1);
  await expect(week.getByRole("button").last()).toHaveAttribute("aria-label", /沒有紀錄/);
});

test("news from others comes in without disturbing what is being written", async ({ page, family }) => {
  await signIn(page, family.people.Student.username);
  const note = page.getByLabel("一句話");
  await note.fill("寫到一半");
  await note.press("ArrowLeft");
  await family.assign("剛剛指派的");
  await catchUp(page);
  await expect(page.getByText("剛剛指派的")).toBeVisible();
  await expect(note).toBeFocused();
  await page.keyboard.type("，");
  await expect(note).toHaveValue("寫到一，半");
});

test("students read comments and do not write any, and what others wrote is only text", async ({ page, family }) => {
  const id = await family.assign("散步");
  const content = `<img src=x onerror="document.title='壞了'">`;
  await family.expert.ask("POST", `/tasks/${id}/comments`, { content });
  await signIn(page, family.people.Student.username);
  await expect(page.getByText("1 則新留言")).toBeVisible();
  await page.getByRole("button", { name: /^散步/ }).click();
  const dialog = page.getByRole("dialog", { name: "散步" });
  await expect(dialog.getByText(content)).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveCount(0);
  await expect(page).not.toHaveTitle("壞了");
  await page.keyboard.press("Escape");
  await expect(page.getByText("1 則留言")).toBeVisible();
});

test("what went wrong is said above an open dialog", async ({ page, context, family }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await page.getByRole("button", { name: /^散步/ }).click();
  await context.setOffline(true);
  await page.getByRole("dialog").getByRole("button", { name: "完成「散步」" }).click();
  const toast = page.locator("#toast");
  await expect(toast).toContainText("無法連線");
  // What a dialog makes inert is not hit by a press, so this looks at the layers instead.
  expect(await toast.evaluate((el) => el.matches(":popover-open"))).toBe(true);
  await expect(toast).toBeInViewport();
});

test("the tab tells which view it shows, and how much is new", async ({ page, family }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("CosmoMate 共育星球");
  await family.assign("散步");
  await signIn(page, family.people.Student.username);
  await expect(page).toHaveTitle("(1) 今天・CosmoMate");
  await view(page, "紀錄").click();
  await expect(page).toHaveTitle("(1) 紀錄・CosmoMate");
  await page.getByRole("button", { name: /^通知/ }).click();
  await page.getByRole("button", { name: "全部已讀" }).click();
  await expect(page).toHaveTitle("紀錄・CosmoMate");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "小安的帳號" }).click();
  await page.getByRole("button", { name: "登出" }).click();
  await expect(page).toHaveTitle("CosmoMate 共育星球");
});
