/** What experts, parents and administrators do. */

import { catchUp, due, expect, PASSWORD, signIn, test, view } from "./family.mjs";

const headline = (page) => page.getByRole("heading", { level: 1 });
const open = (page, student = "小安") => page.getByRole("button", { name: student }).first().click();

test("the cases that need someone come first, and say why", async ({ page, family }) => {
  await family.assign("沒做的事", due(-1));
  await family.sibling("leo");
  await signIn(page, family.people.Expert.username);
  const cases = page.locator(".case-card");
  await expect(cases).toHaveCount(2);
  await expect(cases.first()).toContainText("逾期 1 個");
  await cases.first().click();
  await expect(headline(page)).toContainText("小安");
  await expect(page.getByText("沒做的事")).toBeVisible();
});

test("a single task is assigned, changed and deleted by whoever assigned it", async ({ page, family }) => {
  await signIn(page, family.people.Expert.username);
  await open(page);
  await page.getByRole("button", { name: "指派任務" }).click();
  await page.getByLabel("標題").fill("讀一本書");
  await page.getByRole("button", { name: "指派", exact: true }).click();
  await expect(page.getByText("已指派「讀一本書」")).toBeVisible();

  await page.getByRole("button", { name: /^讀一本書/ }).click();
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByLabel("標題").fill("讀兩本書");
  await page.getByRole("button", { name: "儲存" }).click();
  const dialog = page.getByRole("dialog", { name: "讀兩本書" });
  await dialog.getByRole("button", { name: "刪除" }).click();
  await page.getByRole("button", { name: "刪除任務" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("讀兩本書")).toHaveCount(0);
});

test("a plan falls on the chosen weekdays and time, and can end as a whole", async ({ page, family }) => {
  await signIn(page, family.people.Expert.username);
  await open(page);
  await page.getByRole("button", { name: "指派任務" }).click();
  await page.getByLabel("標題").fill("慢跑");
  await page.getByRole("button", { name: "每週重複" }).click();
  for (const day of ["星期一", "星期三"]) await page.getByRole("button", { name: day }).click();
  await page.getByLabel("開始日期").fill(due(1).slice(0, 10));
  await page.getByLabel("每次幾點前完成").fill("07:30");
  await page.getByLabel("持續幾週").fill("3");
  await page.getByLabel("每次多久").fill("20 分鐘");
  await expect(page.getByText(/^共 3 次：.+07:30 截止/)).toBeVisible();
  await page.getByRole("button", { name: "指派", exact: true }).click();
  await expect(page.getByText("已指派「慢跑」，共 3 次")).toBeVisible();

  await page.getByRole("button", { name: /^慢跑/ }).first().click();
  await page.getByRole("button", { name: "刪除" }).click();
  await page.getByRole("button", { name: "刪除剩下的 3 次" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("慢跑", { exact: true })).toHaveCount(0);
});

test("a comment is told to the others, answered, and read by being opened", async ({ page, family }) => {
  const id = await family.assign("散步");
  await family.expert.ask("POST", `/tasks/${id}/comments`, { content: "走了多久？" });
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: /^通知，\d+ 則未讀/ }).click();
  await page.getByRole("button", { name: /陳專家有新留言/ }).click();
  const dialog = page.getByRole("dialog", { name: "散步" });
  await dialog.getByRole("button", { name: "回覆" }).click();
  await expect(dialog.getByLabel("回覆這則留言")).toBeFocused();
  await dialog.getByLabel("回覆這則留言").fill("半小時");
  await dialog.getByRole("button", { name: "送出" }).click();
  await expect(dialog.locator(".comment .comment")).toContainText("半小時");
  await page.keyboard.press("Escape");
  await expect(page.getByText("2 則留言")).toBeVisible();
});

test("a comment being written survives what others do", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: /^散步/ }).click();
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill("寫到一半");
  await family.assign("新的任務");
  await catchUp(page);
  await expect(page.getByText("新的任務")).toBeAttached();
  await expect(box).toHaveValue("寫到一半");
  await expect(box).toBeFocused();
});

test("a task someone deletes while it is read says so", async ({ page, family }) => {
  const id = await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: /^散步/ }).click();
  await family.expert.ask("DELETE", `/tasks/${id}`);
  await catchUp(page);
  await expect(page.getByText("這個任務已經被刪除了")).toBeVisible();
});

test("the records tell each day, and the status what changed", async ({ page, family }) => {
  await family.assign("沒做的事", due(-1));
  await family.student.ask("PUT", `/cases/${family.caseId}/moods`, {
    mood: "sad", note: "有點累", entry_date: due(-1).slice(0, 10),
  });
  await signIn(page, family.people.Expert.username);
  await view(page, "紀錄").click();
  await expect(page.locator(".record-days > li")).toHaveText(/難過\s*有點累.*沒做的事.*沒有完成/s);
  await view(page, "狀態").click();
  await expect(page.locator(".findings")).toContainText("1 天");
  await expect(page.locator(".findings")).toContainText("完成 0%");
  await page.locator(".notable button").click();
  await expect(page.getByRole("dialog")).toContainText("沒做的事");
});

test("all tasks are deleted only after asking", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Expert.username);
  await view(page, "紀錄").click();
  await page.getByRole("button", { name: "清空任務" }).click();
  await page.getByRole("button", { name: "全部刪除" }).click();
  await expect(page.getByText("還沒有任何紀錄")).toBeVisible();
});

test("an administrator makes an account, resets its password and disables it", async ({ page, browser, baseURL, family }) => {
  await signIn(page, "admin001");
  const username = `${family.people.Expert.username}-2`;
  await page.getByRole("button", { name: "新增帳號" }).click();
  await page.locator("select[name=role]").selectOption("Expert");
  await page.getByLabel("姓名", { exact: true }).fill("新的專家");
  await page.locator("[name=username]").fill(username);
  await page.getByLabel("第一次登入的密碼").fill(PASSWORD);
  await page.getByRole("dialog").getByRole("button", { name: "新增帳號" }).click();
  await expect(page.getByText("已新增 新的專家")).toBeVisible();

  const theirs = await browser.newPage({ baseURL });
  await signIn(theirs, username);
  await expect(headline(theirs)).toHaveText("建立第一個 Case");

  await page.getByLabel("找姓名或帳號").fill(username);
  await page.getByRole("button", { name: username }).click();
  await page.getByRole("switch", { name: "可以登入" }).click();
  await expect(page.getByText("已停用，目前無法登入")).toBeVisible();
  await catchUp(theirs);
  await expect(theirs.getByLabel("帳號")).toBeVisible();
  await theirs.close();
});

test("an expert opens a case for a student and a parent", async ({ page, family }) => {
  const student = await family.add("Student", "小樂", `${family.people.Student.username}-2`);
  await signIn(page, family.people.Expert.username);
  await page.getByRole("button", { name: "新增 Case" }).click();
  await page.locator("[name=student_id]").selectOption(String(student.user_id));
  await page.locator("[name=parent_id]").selectOption(String(family.people.Parent.user_id));
  await page.getByLabel(/Case 名稱/).fill("第二個");
  await page.getByRole("button", { name: "建立 Case" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("選擇 Case").locator("option:checked")).toHaveText("小樂");
});

test("a comment half written is there again after answering or editing", async ({ page, family }) => {
  const id = await family.assign("散步");
  await family.parent.ask("POST", `/tasks/${id}/comments`, { content: "第一則" });
  await signIn(page, family.people.Expert.username);
  await view(page, "今天").click();
  await page.getByRole("button", { name: /散步/ }).first().click();
  const box = page.locator(".thread textarea");
  await box.fill("寫到一半");
  await page.getByRole("button", { name: "回覆" }).click();
  await expect(box).toHaveValue("");
  await page.getByRole("button", { name: "取消" }).click();
  await expect(box).toHaveValue("寫到一半");
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("button", { name: "取消" }).click();
  await expect(box).toHaveValue("寫到一半");
});

test("news of another case opens its task, however slow it is to mark it read", async ({ page, family }) => {
  await family.sibling("bao");
  const id = await family.assign("散步");
  await family.student.ask("POST", `/tasks/${id}/complete`);
  await page.route("**/notifications/read", async (route) => {
    await new Promise((done) => setTimeout(done, 1500));
    await route.continue();
  });
  await signIn(page, family.people.Expert.username);
  await page.getByRole("button", { name: /^通知/ }).click();
  await page.getByRole("button", { name: /完成了任務/ }).click();
  await expect(page.getByRole("dialog", { name: "散步" })).toBeVisible();
});

/** Holds the answers to these requests of one method back, until they are let go. */
async function hold(page, path, method) {
  let letGo;
  const free = new Promise((done) => (letGo = done));
  await page.route(path, async (route) => {
    if (route.request().method() === method) await free;
    await route.continue().catch(() => {});
  });
  return letGo;
}

for (const [name, viewName, button] of [
  ["清空所有任務？", "紀錄", ".section-head .is-danger"],
  ["指派任務", "今天", ".hero .btn"],
  ["散步", "今天", ".task-open"],
  [/（.）$/, "今天", ".cal-day:enabled"],
]) {
  test(`a dialog about one case does not become one about another: ${name}`, async ({ page, family }) => {
    const { case_id: other } = await family.sibling("bao");
    const id = await family.assign("散步");
    await family.parent.ask("POST", `/tasks/${id}/comments`, { content: "嗨" });
    await signIn(page, family.people.Expert.username);
    await open(page);
    // While reading the comment is on its way, no other case can be shown.
    const answer = await hold(page, "**/tasks/*/comments/read", "POST");
    const reading = page.waitForRequest("**/tasks/*/comments/read");
    await page.getByRole("button", { name: /^散步/ }).first().click();
    await reading;
    await page.keyboard.press("Escape");
    await view(page, viewName).click();
    // At once: a moment later the page takes no more presses until the other case is there.
    await page.evaluate(([to, selector]) => {
      const picker = document.querySelector("select[aria-label='選擇 Case']");
      picker.value = to;
      picker.dispatchEvent(new Event("change", { bubbles: true }));
      document.querySelector(selector).click();
    }, [String(other), button]);
    await expect(page.getByRole("dialog", { name })).toBeVisible();
    answer();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByLabel("選擇 Case")).toHaveValue(String(other));
  });
}

test("a case that was made closes its dialog, also when it cannot be shown", async ({ page, family }) => {
  const student = await family.add("Student", "小樂", `${family.people.Student.username}-2`);
  await signIn(page, family.people.Expert.username);
  await page.getByRole("button", { name: "新增 Case" }).click();
  await page.locator("[name=student_id]").selectOption(String(student.user_id));
  await page.locator("[name=parent_id]").selectOption(String(family.people.Parent.user_id));
  await page.route("**/session?*", (route) => route.abort());
  await page.getByRole("button", { name: "建立 Case" }).click();
  await expect(page.locator("#toast")).toContainText("無法連線");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.unroute("**/session?*");
  await catchUp(page);
  await expect(page.locator(".case-card")).toHaveCount(2);
});

test("a case that is chosen while something is being saved is shown after that", async ({ page, family }) => {
  await family.sibling("bao");
  await family.student.ask("POST", `/tasks/${await family.assign("散步")}/complete`);
  await signIn(page, family.people.Expert.username);
  const letGo = await hold(page, "**/notifications/read", "POST");
  await page.getByRole("button", { name: /^通知/ }).click();
  await page.getByRole("button", { name: "全部已讀" }).click();
  await page.locator(".case-card", { hasText: "小安" }).click();
  await page.waitForTimeout(500);
  letGo();
  await expect(page.locator("h1")).toContainText("小安");
  await expect(view(page, "今天")).toHaveAttribute("aria-current", "page");
});

test("what was sent and closed leaves the dialog opened after it alone", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  const letGo = await hold(page, "**/assignments", "POST");
  await page.getByRole("button", { name: "指派任務" }).click();
  await page.getByLabel("標題").fill("跑步");
  const asked = page.waitForRequest("**/assignments");
  await page.getByRole("button", { name: "指派", exact: true }).click();
  await asked;
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^散步/ }).click();
  await page.getByRole("dialog").getByRole("textbox").fill("寫到一半");
  letGo();
  await expect(page.locator("#toast")).toContainText("已指派");
  await expect(page.getByRole("dialog", { name: "散步" }).getByRole("textbox")).toHaveValue("寫到一半");
});

test("what is written while a comment is sent stays", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: /^散步/ }).click();
  const letGo = await hold(page, "**/tasks/*/comments", "POST");
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill("第一則");
  const asked = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/comments"));
  await page.getByRole("button", { name: "送出" }).click();
  await asked;
  await box.fill("第二則");
  letGo();
  await expect(page.locator(".comment-text")).toHaveText("第一則");
  await expect(page.getByRole("button", { name: "送出" })).toBeEnabled();
  await expect(box).toHaveValue("第二則");
  await page.getByRole("button", { name: "送出" }).click();
  await expect(page.locator(".comment-text")).toHaveCount(2);
  await expect(box).toHaveValue("");
});

test("what is written on while the task is opened for editing stays, too", async ({ page, family }) => {
  await family.assign("散步");
  await signIn(page, family.people.Expert.username);
  await open(page);
  await page.getByRole("button", { name: /^散步/ }).click();
  const letGo = await hold(page, "**/tasks/*/comments", "POST");
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill("第一則");
  const asked = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/comments"));
  await page.getByRole("button", { name: "送出" }).click();
  await asked;
  await page.getByRole("button", { name: "編輯" }).click();
  await page.getByRole("button", { name: "取消" }).click();
  await box.fill("第二則");
  letGo();
  await expect(page.locator(".comment-text")).toHaveText("第一則");
  await page.waitForTimeout(200);
  await expect(box).toHaveValue("第二則");
});

test("a case that comes late leaves the dialog opened meanwhile, and Back closes it", async ({ page, family }) => {
  await family.sibling("bao");
  await signIn(page, family.people.Parent.username);
  await expect(page.locator("h1")).toContainText("bao");
  const letGo = await hold(page, `**/session?case=${family.caseId}`, "GET");
  const picker = page.getByLabel("選擇 Case");
  await picker.selectOption(String(family.caseId));
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await page.getByRole("button", { name: "林媽媽的帳號" }).click();
  await page.getByRole("button", { name: "更改密碼" }).click();
  await page.getByLabel("目前的密碼").fill("half");
  letGo();
  await expect(page.locator("h1")).toContainText("小安");
  await expect(page.getByLabel("目前的密碼")).toHaveValue("half");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator("h1")).toContainText("小安");
  await page.goBack();
  await expect(page.locator("h1")).toContainText("bao");
});

test("choosing the case that is here again ends the waiting for another", async ({ page, family }) => {
  const { case_id: here } = await family.sibling("bao");
  await signIn(page, family.people.Parent.username);
  const letGo = await hold(page, `**/session?case=${family.caseId}`, "GET");
  const picker = page.getByLabel("選擇 Case");
  await picker.selectOption(String(family.caseId));
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await picker.selectOption(String(here));
  await expect(page.locator("main")).not.toHaveClass(/is-slow/);
  letGo();
  await page.waitForTimeout(300);
  await expect(page.locator("h1")).toContainText("bao");
  await expect(picker).toHaveValue(String(here));
});

test("the page waits for the last of two cases, also when the first fails before it", async ({ page, family }) => {
  await family.sibling("bao");
  const { case_id: last } = await family.sibling("cai");
  const { case_id: here } = await family.sibling("dan");
  await signIn(page, family.people.Parent.username);
  const picker = page.getByLabel("選擇 Case");
  await expect(picker).toHaveValue(String(here));
  let fail;
  const failing = new Promise((done) => (fail = done));
  await page.route(`**/session?case=${family.caseId}`, async (route) => {
    await failing;
    await route.abort();
  });
  const letGo = await hold(page, `**/session?case=${last}`, "GET");
  await picker.selectOption(String(family.caseId));
  await picker.selectOption(String(last));
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  fail();
  await page.waitForTimeout(300);
  await expect(page.locator("main")).toHaveClass(/is-slow/);
  await expect(page.locator("#toast")).toBeEmpty();
  letGo();
  await expect(page.locator("h1")).toContainText("cai");
  await expect(page.locator("main")).not.toHaveClass(/is-slow/);
});

test("a task that is half filled in is there again after closing, until it is assigned", async ({ page, family }) => {
  await signIn(page, family.people.Parent.username);
  const assign = page.getByRole("button", { name: "指派任務" });
  await assign.click();
  await page.getByLabel("標題").fill("散步");
  await page.getByLabel("內容（選填）").fill("繞公園一圈");
  await page.getByLabel("截止時間（選填）").fill(due(1).replace(" ", "T"));
  await page.getByRole("button", { name: "每週重複" }).click();
  await page.getByLabel("每次多久").fill("20 分鐘");
  await page.getByRole("button", { name: "只做一次" }).click();
  await expect(page.getByLabel("截止時間（選填）")).toHaveValue(due(1).replace(" ", "T"));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await assign.click();
  await expect(page.getByLabel("標題")).toHaveValue("散步");
  await expect(page.getByLabel("內容（選填）")).toHaveValue("繞公園一圈");
  await page.getByRole("button", { name: "每週重複" }).click();
  await expect(page.getByLabel("每次多久")).toHaveValue("20 分鐘");
  await page.getByRole("button", { name: "只做一次" }).click();
  await page.getByRole("button", { name: "指派", exact: true }).click();
  await expect(page.getByText("已指派「散步」")).toBeVisible();

  await assign.click();
  await expect(page.getByLabel("標題")).toHaveValue("");
  await expect(page.getByLabel("截止時間（選填）")).toHaveValue("");
});

test("a plan that is half filled in begins today, whichever day that is by then, unless another was chosen", async ({ page, family }) => {
  await signIn(page, family.people.Parent.username);
  const assign = page.getByRole("button", { name: "指派任務" });
  const start = page.getByLabel("開始日期");
  await page.clock.setFixedTime(new Date("2027-03-01T12:00:00+08:00"));
  await assign.click();
  await page.getByLabel("標題").fill("散步");
  await page.getByRole("button", { name: "每週重複" }).click();
  await page.getByLabel("每次多久").fill("20 分鐘");
  await expect(start).toHaveValue("2027-03-01");
  await page.keyboard.press("Escape");

  await page.clock.setFixedTime(new Date("2027-03-03T12:00:00+08:00"));
  await assign.click();
  await expect(page.getByLabel("每次多久")).toHaveValue("20 分鐘");
  await expect(start).toHaveValue("2027-03-03");
  await start.fill("2027-03-08");
  await page.keyboard.press("Escape");

  await page.clock.setFixedTime(new Date("2027-03-04T12:00:00+08:00"));
  await assign.click();
  await expect(start).toHaveValue("2027-03-08");
  const sent = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/assignments"));
  await page.getByRole("button", { name: "指派", exact: true }).click();
  expect((await sent).postDataJSON().tasks[0].deadline).toBe("2027-03-08T18:00");
});

test("a task that is half filled in is about one case alone", async ({ page, family }) => {
  const { case_id: other } = await family.sibling("bao");
  await signIn(page, family.people.Parent.username);
  const assign = page.getByRole("button", { name: "指派任務" });
  await assign.click();
  await page.getByLabel("標題").fill("給 bao 的");
  await page.keyboard.press("Escape");
  await page.getByLabel("選擇 Case").selectOption(String(family.caseId));
  await expect(headline(page)).toContainText("小安");
  await assign.click();
  await expect(page.getByLabel("標題")).toHaveValue("");
  await page.keyboard.press("Escape");
  await page.getByLabel("選擇 Case").selectOption(String(other));
  await expect(headline(page)).toContainText("bao");
  await assign.click();
  await expect(page.getByLabel("標題")).toHaveValue("給 bao 的");
});

test("a comment and an answer half written are there again after closing the task", async ({ page, family }) => {
  const id = await family.assign("散步");
  await family.expert.ask("POST", `/tasks/${id}/comments`, { content: "走了多久？" });
  await signIn(page, family.people.Parent.username);
  const task = page.getByRole("button", { name: /^散步/ });
  const box = page.getByRole("dialog").getByRole("textbox");
  await task.click();
  await box.fill("今天下雨");
  await page.keyboard.press("Escape");
  await task.click();
  await expect(box).toHaveValue("今天下雨");

  await page.getByRole("button", { name: "回覆" }).click();
  await box.fill("半小時");
  await page.keyboard.press("Escape");
  await task.click();
  await expect(page.getByLabel("回覆這則留言")).toHaveValue("半小時");
  await page.getByRole("button", { name: "送出" }).click();
  await expect(page.locator(".comment .comment")).toContainText("半小時");
  await expect(box).toHaveValue("今天下雨");
  await page.getByRole("button", { name: "送出" }).click();
  await expect(page.locator(".comment-text")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await task.click();
  await expect(box).toHaveValue("");
});

test("an answer that was called off is gone, and the comment is there again", async ({ page, family }) => {
  const id = await family.assign("散步");
  await family.expert.ask("POST", `/tasks/${id}/comments`, { content: "走了多久？" });
  await signIn(page, family.people.Parent.username);
  const task = page.getByRole("button", { name: /^散步/ });
  const box = page.getByRole("dialog").getByRole("textbox");
  await task.click();
  await page.getByRole("button", { name: "回覆" }).click();
  await box.fill("半");
  await page.getByRole("button", { name: "取消" }).click();
  await box.fill("今天下雨");
  await page.keyboard.press("Escape");
  await task.click();
  await expect(page.getByLabel("回覆這則留言")).toHaveCount(0);
  await expect(box).toHaveValue("今天下雨");
  await page.getByRole("button", { name: "回覆" }).click();
  await expect(page.getByLabel("回覆這則留言")).toHaveValue("");
});

test("what is on its way is not sent again from a form opened anew", async ({ page, family }) => {
  await signIn(page, family.people.Parent.username);
  const assign = page.getByRole("button", { name: "指派任務" });
  const send = page.getByRole("button", { name: "指派", exact: true });
  const letGo = await hold(page, "**/assignments", "POST");
  await assign.click();
  await page.getByLabel("標題").fill("散步");
  await send.click();
  await page.keyboard.press("Escape");
  await assign.click();
  await expect(page.getByLabel("標題")).toHaveValue("散步");
  await expect(send).toBeDisabled();
  letGo();
  await expect(page.getByLabel("標題")).toHaveValue("");
  await expect(send).toBeEnabled();
  await page.keyboard.press("Escape");

  const letGoOfComment = await hold(page, "**/comments", "POST");
  await page.getByRole("button", { name: /^散步/ }).click();
  const box = page.getByRole("dialog").getByRole("textbox");
  await box.fill("今天下雨");
  await page.getByRole("button", { name: "送出" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^散步/ }).click();
  await expect(box).toHaveValue("今天下雨");
  await expect(page.getByRole("button", { name: "送出" })).toBeDisabled();
  letGoOfComment();
  await expect(page.locator(".comment-text")).toHaveText(["今天下雨"]);
  await expect(box).toHaveValue("");
});

test("what could not be sent can be sent from a form opened anew", async ({ page, family }) => {
  await signIn(page, family.people.Parent.username);
  let fail;
  const failing = new Promise((done) => (fail = done));
  await page.route("**/assignments", async (route) => {
    await failing;
    await route.abort();
  }, { times: 1 });
  const assign = page.getByRole("button", { name: "指派任務" });
  const send = page.getByRole("button", { name: "指派", exact: true });
  await assign.click();
  await page.getByLabel("標題").fill("散步");
  await send.click();
  await page.keyboard.press("Escape");
  await assign.click();
  await expect(send).toBeDisabled();
  fail();
  await expect(send).toBeEnabled();
  await expect(page.getByLabel("標題")).toHaveValue("散步");
  await send.click();
  await expect(page.getByText("已指派「散步」")).toBeVisible();
});

test("a deadline changed elsewhere stays when only the title is changed here", async ({ page, family }) => {
  const id = await family.assign("散步", due(1));
  await signIn(page, family.people.Expert.username);
  await open(page);
  await page.getByRole("button", { name: /^散步/ }).click();
  await page.getByRole("button", { name: "編輯" }).click();
  await family.expert.ask("PATCH", `/tasks/${id}`, { deadline: due(3) });
  await catchUp(page);
  await expect(page.getByLabel("截止時間")).toHaveValue(due(3).replace(" ", "T"));
  await page.getByLabel("標題").fill("散步半小時");
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.getByRole("dialog", { name: "散步半小時" })).toBeVisible();
  const { tasks: [task] } = await family.expert.ask("GET", `/session?case=${family.caseId}`);
  expect(task).toMatchObject({ title: "散步半小時", deadline: due(3) });
});

test("a time that is over is pointed out, and can still be meant", async ({ page, family }) => {
  await signIn(page, family.people.Parent.username);
  await page.getByRole("button", { name: "指派任務" }).click();
  await page.getByLabel("標題").fill("補登的");
  const time = page.getByLabel("截止時間（選填）");
  const late = page.getByText("這個時間已經過了");
  await time.fill(due(1).replace(" ", "T"));
  await expect(late).toHaveCount(0);
  await time.fill(due(-1).replace(" ", "T"));
  await expect(late).toBeVisible();
  await page.getByRole("button", { name: "每週重複" }).click();
  await page.getByLabel("開始日期").fill(due(-7).slice(0, 10));
  await page.getByLabel("持續幾週").fill("2");
  // Today's is not over at any hour this may run.
  await page.getByLabel("每次幾點前完成").fill("23:59");
  await expect(page.getByText("其中 3 次的時間已經過了")).toBeVisible();
  await page.getByLabel("開始日期").fill(due(1).slice(0, 10));
  await expect(page.getByText("的時間已經過了")).toHaveCount(0);
  await page.getByRole("button", { name: "只做一次" }).click();
  await page.getByRole("button", { name: "指派", exact: true }).click();
  await expect(page.getByText("已指派「補登的」")).toBeVisible();

  await page.getByRole("button", { name: /^補登的/ }).click();
  await page.getByRole("button", { name: "編輯" }).click();
  await expect(late).toBeVisible();
  await page.getByLabel("截止時間").fill(due(1).replace(" ", "T"));
  await expect(late).toHaveCount(0);
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.locator(".due").first()).toContainText("明天 18:00");
});

test("what is overdue for more than a week asks for no attention", async ({ page, family }) => {
  const today = due(0).slice(0, 10);
  await family.student.ask("PUT", `/cases/${family.caseId}/moods`, { mood: "calm", entry_date: today });
  await family.assign("很久以前的", due(-9));
  await signIn(page, family.people.Expert.username);
  await expect(headline(page)).toHaveText("每位學生都一切如常");
  await family.assign("前天的", due(-2));
  await catchUp(page);
  await expect(page.locator(".case-card")).toContainText("近七天逾期 1 個");
  await open(page);
  await expect(page.getByText("很久以前的")).toBeVisible();
});

test("an administrator hands a case to another expert, who takes over its tasks", async ({ page, browser, baseURL, family }) => {
  const { Expert: before } = family.people;
  const after = await family.add("Expert", "王專家", `${before.username}-new`);
  await family.assign("散步");
  await family.admin.ask("PATCH", `/admin/users/${before.user_id}`, { is_active: false });
  await signIn(page, "admin001");
  const row = page.getByRole("button", { name: "專家 陳專家（已停用）" }).first();
  await row.click();
  await page.getByLabel(/^專家/).selectOption(String(after.user_id));
  await catchUp(page);
  await expect(page.getByLabel(/^專家/)).toHaveValue(String(after.user_id));
  await page.getByRole("button", { name: "儲存" }).click();
  await expect(page.locator("#toast")).toContainText("已交給 王專家");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "專家 王專家" }).first()).toBeVisible();

  const theirs = await browser.newPage({ baseURL });
  await signIn(theirs, after.username);
  await open(theirs);
  await theirs.getByRole("button", { name: /^散步/ }).click();
  await theirs.getByRole("button", { name: "編輯" }).click();
  await theirs.getByLabel("標題").fill("散步半小時");
  await theirs.getByRole("button", { name: "儲存" }).click();
  await expect(theirs.getByRole("dialog", { name: "散步半小時" })).toBeVisible();
  await theirs.close();
});
