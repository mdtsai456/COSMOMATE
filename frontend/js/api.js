import { state } from "./state.js";

/** Announces that the user is no longer signed in; app.js then shows the login form. */
export function endSession(message = "") {
  window.dispatchEvent(new CustomEvent("session-end", { detail: message }));
}

/** Calls the API as the signed-in user. An expired login ends the session. */
export async function api(path, { method = "GET", body } = {}) {
  const { token } = state;
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;

  const resp = await fetch(path, { method, headers, body: body && JSON.stringify(body) }).catch(
    () => {
      throw new Error("無法連線，請檢查網路後再試一次");
    }
  );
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

/** The server explains a refusal in words; a list means a field failed validation. */
function errorMessage(detail, status) {
  if (typeof detail === "string") return detail;
  return Array.isArray(detail) ? "請檢查輸入的內容" : `請求失敗（${status}）`;
}

/** Shows a message where the user is looking: in the open dialog, or else on the page. */
export function setError(message) {
  state.error = message;
  const slot =
    document.querySelector("dialog[open] [data-error]") ?? document.querySelector("[data-error]");
  if (slot) slot.textContent = message;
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
