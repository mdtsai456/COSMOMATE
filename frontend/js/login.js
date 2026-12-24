import { api, setError } from "./api.js";
import { startLoginMotion } from "./login-motion.js";
import { showPage } from "./page.js";
import { saveToken } from "./state.js";

const character = (name, eye, mouth = "") => `
  <div class="char char--${name}">
    <div class="char__face">
      <span class="eye eye--${eye}"><span class="pupil"></span></span>
      <span class="eye eye--${eye}"><span class="pupil"></span></span>
      ${mouth && `<span class="mouth mouth--${mouth}"></span>`}
    </div>
  </div>`;

/** Shows the login form, and calls `onLogin` once the user is signed in. */
export function renderLogin(onLogin) {
  showPage("login", `
    <main class="shell">
      <section class="art" aria-hidden="true">
        <div class="crew">
          ${character("purple", "ball")}
          ${character("black", "ball")}
          ${character("orange", "dot", "smile")}
          ${character("yellow", "dot", "flat")}
        </div>
      </section>

      <section class="panel">
        <form class="login-form" id="login-form">
          <h1>歡迎回來</h1>
          <p class="login-lead">登入後繼續今天的任務</p>

          <label class="field">
            <span>帳號</span>
            <input type="text" name="username" autocomplete="username" autocapitalize="none"
              spellcheck="false" required />
          </label>

          <div class="field">
            <label for="login-password">密碼</label>
            <input type="password" id="login-password" name="password" autocomplete="current-password" required />
            <button type="button" class="toggle-pw" id="toggle-pw" aria-label="顯示密碼" aria-pressed="false">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
                <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                <circle cx="12" cy="12" r="3" />
                <path class="toggle-pw__slash" d="M4 4l16 16" />
              </svg>
            </button>
          </div>

          <p class="error" role="alert" data-error></p>
          <button type="submit" class="btn btn--wide">登入</button>
        </form>
      </section>
    </main>
  `);

  startLoginMotion();
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    setError("");
    const form = e.target;
    const button = form.querySelector("[type=submit]");
    button.textContent = "登入中…";
    button.disabled = true;
    try {
      const { access_token } = await api("/auth/login", {
        method: "POST",
        body: { username: form.username.value.trim(), password: form.password.value },
      });
      saveToken(access_token);
      await onLogin();
    } catch (err) {
      setError(err.message);
      button.textContent = "登入";
      button.disabled = false;
    }
  });
}
