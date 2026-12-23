import { state } from "./state.js";

/** Announces that the user is no longer signed in; app.js then shows the login form. */
export function endSession(message = "") {
  window.dispatchEvent(new CustomEvent("session-end", { detail: message }));
}

/** Calls the API as the signed-in user. An expired login ends the session. */
export async function api(path, { method = "GET", body } = {}) {
  const { token } = state;
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(path, { method, headers, body: body && JSON.stringify(body) });
  if (resp.status === 401 && token && token === state.token) {
    const expired = "登入已失效，請重新登入";
    endSession(expired);
    throw new Error(expired);
  }
  if (resp.status === 204) return null;
  const data = await resp.json().catch(() => null);
  if (!resp.ok) throw new Error(errorMessage(data?.detail, resp.status));
  return data;
}

function errorMessage(detail, status) {
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join("; ");
  return detail || `請求失敗 (${status})`;
}

export function setError(message) {
  state.error = message;
  const el = document.querySelector("[data-error]");
  if (el) el.textContent = message;
}

/** Run a button's request, ignoring further clicks until it settles. */
export async function submitOnce(button, request) {
  if (button.disabled) return;
  button.disabled = true;
  setError("");
  try {
    await request();
  } catch (err) {
    setError(err.message);
  } finally {
    button.disabled = false;
  }
}
