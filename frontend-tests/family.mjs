/** People for a test: an expert, a parent and a student of their own, in a case of their own. */

import { readFileSync } from "node:fs";
import { expect, test as base } from "@playwright/test";

const seed = readFileSync(new URL("../backend/app/seed.py", import.meta.url), "utf8");
export const PASSWORD = seed.match(/SEED_PASSWORD = "(.+)"/)[1];

let made = 0;

/** Someone who talks to the server without a page. */
async function client(playwright, baseURL, username) {
  const request = await playwright.request.newContext({ baseURL });
  const ask = async (method, path, data) => {
    const answer = await request.fetch(path, { method, data });
    if (!answer.ok()) throw new Error(`${method} ${path}: ${answer.status()} ${await answer.text()}`);
    return answer.status() === 204 ? null : answer.json();
  };
  await ask("POST", "/auth/login", { username, password: PASSWORD });
  return { ask, end: () => request.dispose() };
}

/** A day so many from today, in Taiwan, as a deadline at six in the evening or another time. */
export const due = (days, time = "18:00") => {
  const day = new Date(Date.now() + days * 86_400_000);
  return `${day.toLocaleDateString("sv", { timeZone: "Asia/Taipei" })} ${time}`;
};

export const test = base.extend({
  family: async ({ playwright, baseURL }, use, { workerIndex }) => {
    const admin = await client(playwright, baseURL, "admin001");
    const id = `w${workerIndex}n${(made += 1)}`;
    const add = (role, display_name, username = `${role.toLowerCase()}-${id}`) =>
      admin.ask("POST", "/admin/users", { username, role, display_name, password: PASSWORD });
    const people = {
      Expert: await add("Expert", "陳專家"),
      Parent: await add("Parent", "林媽媽"),
      Student: await add("Student", "小安"),
    };
    const expert = await client(playwright, baseURL, people.Expert.username);
    const parent = await client(playwright, baseURL, people.Parent.username);
    const student = await client(playwright, baseURL, people.Student.username);
    const newCase = ({ user_id: student_id }) =>
      expert.ask("POST", "/cases", { student_id, parent_id: people.Parent.user_id });
    const { case_id: caseId } = await newCase(people.Student);
    /** Another child of the same parent, with the same expert. */
    const sibling = async (name) => newCase(await add("Student", name, `${name}-${id}`));
    const assign = async (title, deadline = due(0, "23:59")) => {
      const { tasks } = await expert.ask("POST", `/cases/${caseId}/assignments`, {
        tasks: [{ title, content: "", deadline }], recurring: null,
      });
      return tasks[0].task_id;
    };
    await use({ admin, expert, parent, student, people, caseId, add, sibling, assign });
    for (const one of [admin, expert, parent, student]) await one.end();
  },
});

/** Signs in through the form, and waits for the page behind it. */
export async function signIn(page, username, password = PASSWORD) {
  await page.goto("/");
  await page.getByRole("button", { name: "登入" }).first().click();
  await page.getByLabel("帳號").fill(username);
  await page.getByLabel("密碼", { exact: true }).fill(password);
  await page.keyboard.press("Enter");
  await expect(page.locator(".page h1")).toBeVisible();
}

export const view = (page, name) =>
  page.getByRole("navigation", { name: "檢視" }).getByRole("button", { name });

/** Has the page ask for news now, and not within the next seconds. */
export const catchUp = (page) =>
  page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

export { expect };
