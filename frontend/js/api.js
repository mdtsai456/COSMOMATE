import { state } from "./state.js";

/** Announces that the user is no longer signed in; app.js then shows the login form. */
export function endSession(message = "") {
  window.dispatchEvent(new CustomEvent("session-end", { detail: message }));
}

/** The answer to what early.js asked for before this script was here. It is good for one use, by the same login. */
function takeEarly(path) {
  const { early } = globalThis;
  if (early?.path !== path || early.token !== state.token) return undefined;
  delete globalThis.early;
  return early.answer;
}

/** Calls the API as the signed-in user. An expired login ends the session. */
export async function api(path, { method = "GET", body } = {}) {
  const { token } = state;
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const asked =
    takeEarly(path) ?? fetch(path, { method, headers, body: body && JSON.stringify(body) });
  const resp = await asked.catch(() => {
    throw new Error("無法連線，請檢查網路後再試一次");
  });
  if (resp.status === 401 && token && token === state.token) {
    const expired = "登入已失效，請重新登入";
    endSession(expired);
    throw new Error(expired);
  }
  if (resp.status === 204) return null;
  const data = await resp.json().catch(() => null);
  if (!resp.ok) {
    const refusal = new Error(errorMessage(data?.detail, resp.status));
    throw Object.assign(refusal, { status: resp.status });
  }
  return data;
}

/** The server explains a refusal in words; a list means a field failed validation. */
function errorMessage(detail, status) {
  if (typeof detail === "string") return detail;
  return Array.isArray(detail) ? "請檢查輸入的內容" : `請求失敗（${status}）`;
}

const TOAST_MS = 6000;
let toastTimer;

/**
 * Shows a message where the user is looking. What was asked from `within` an open dialog is
 * answered in that dialog, and a login in its form: there the message stays until the next try.
 * Everything else floats over the page, and leaves by itself.
 */
export function setError(message, within) {
  const toast = document.getElementById("toast");
  const slot =
    within?.closest("dialog[open]")?.querySelector("[data-error]") ??
    document.querySelector("#app [data-error]") ??
    toast;
  slot.textContent = message;
  if (slot !== toast) return;
  clearTimeout(toastTimer);
  if (message) toastTimer = setTimeout(() => toast.replaceChildren(), TOAST_MS);
}

/**
 * Run a button's request, ignoring further clicks until it settles. What fails after the user
 * signed out is told to nobody: the login form is on screen then.
 */
export async function submitOnce(button, request) {
  if (button.disabled) return;
  const { user } = state;
  button.disabled = true;
  setError("", button);
  try {
    await request();
  } catch (err) {
    if (state.user === user) setError(err.message, button);
  } finally {
    button.disabled = false;
  }
}
