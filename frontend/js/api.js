/** Talks to the server. The browser adds the login by itself: no script here can read it. */

/** Which login this is. A request of an earlier one may be refused, and that ends nothing. */
let login = 0;
/** Another login is on its way, so the one of now may end before it is here. */
let isRenewing = false;

/** Announces that the user is no longer signed in; app.jsx then shows the login form. */
export function endSession(message = "") {
  login += 1;
  window.dispatchEvent(new CustomEvent("session-end", { detail: message }));
}

/** What early.js asked for before this script was here. It is good for one use. */
function takeEarly(path) {
  const { early } = globalThis;
  if (early?.path !== path) return undefined;
  delete globalThis.early;
  return early.answer;
}

/** The server explains a refusal in words; a list means a field failed validation. */
async function refusal(answer) {
  const { detail } = (await answer.json().catch(() => null)) ?? {};
  if (typeof detail === "string") return detail;
  return Array.isArray(detail) ? "請檢查輸入的內容" : `請求失敗（${answer.status}）`;
}

/** The server's answer. Whatever is not one worth reading is thrown, in words for the user. */
export async function send(path, { method = "GET", body, headers } = {}) {
  const sentIn = login;
  const renews = path === "/auth/login" || path === "/me/password";
  if (renews) isRenewing = true;
  const asked =
    takeEarly(path) ??
    fetch(path, {
      method,
      headers: body ? { "Content-Type": "application/json", ...headers } : headers,
      body: body && JSON.stringify(body),
    });
  let answer;
  try {
    answer = await asked;
  } catch {
    throw new Error("無法連線，請檢查網路後再試一次");
  } finally {
    if (renews) {
      isRenewing = false;
      if (answer?.ok) login += 1;
    }
  }
  if (answer.ok || answer.status === 304) return answer;
  const message = await refusal(answer);
  // A wrong password is a 401 as well, but nobody is signed in yet to be signed out.
  const isOurs = path !== "/auth/login" && sentIn === login && !isRenewing;
  if (answer.status === 401 && isOurs) endSession("登入已失效，請重新登入");
  throw new Error(message);
}

export async function api(path, options) {
  const answer = await send(path, options);
  return answer.status === 204 ? null : answer.json();
}
