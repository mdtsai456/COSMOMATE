import { api, setError } from "./api.js";
import { startLoginMotion } from "./login-motion.js";
import { showPage } from "./page.js";
import { saveToken } from "./state.js";

/** Shows the login form, and calls `onLogin` once the user is signed in. */
export function renderLogin(onLogin) {
  showPage("login", `
    <main class="shell">
      <section class="art" aria-hidden="true">
        <div class="crew" id="crew">
          <div class="char char--purple" data-char="purple">
            <div class="char__body"></div>
            <div class="char__face" data-face>
              <div class="eye eye--ball" data-eye data-max="5"><span class="pupil"></span></div>
              <div class="eye eye--ball" data-eye data-max="5"><span class="pupil"></span></div>
            </div>
          </div>
          <div class="char char--black" data-char="black">
            <div class="char__body"></div>
            <div class="char__face" data-face>
              <div class="eye eye--ball eye--tall" data-eye data-max="4.5"><span class="pupil"></span></div>
              <div class="eye eye--ball eye--tall" data-eye data-max="4.5"><span class="pupil"></span></div>
            </div>
          </div>
          <div class="char char--orange" data-char="orange">
            <div class="char__body"></div>
            <div class="char__face" data-face>
              <div class="eye eye--dot" data-eye data-max="5"><span class="pupil"></span></div>
              <div class="eye eye--dot" data-eye data-max="5"><span class="pupil"></span></div>
              <div class="mouth mouth--smile"></div>
            </div>
          </div>
          <div class="char char--yellow" data-char="yellow">
            <div class="char__body"></div>
            <div class="char__face" data-face>
              <div class="eye eye--dot" data-eye data-max="4.5"><span class="pupil"></span></div>
              <div class="eye eye--dot" data-eye data-max="4.5"><span class="pupil"></span></div>
              <div class="mouth mouth--wavy" data-mouth></div>
            </div>
          </div>
        </div>
      </section>

      <section class="panel">
        <form class="form" id="loginForm" autocomplete="on">
          <h1 class="form__title">Welcome back!</h1>
          <p class="form__subtitle">Please enter your details</p>

          <label class="field" data-field="username">
            <span class="field__label">Username</span>
            <div class="field__control">
              <input type="text" id="username" name="username" placeholder="expert001" autocomplete="username" value="expert001" required />
            </div>
          </label>

          <label class="field" data-field="password">
            <span class="field__label">Password</span>
            <div class="field__control">
              <input type="password" id="password" name="password" placeholder="••••••••" autocomplete="current-password" value="password123" required />
              <button type="button" class="toggle-pw" id="togglePw" aria-label="顯示密碼" aria-pressed="false">
                <svg class="icon-eye" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
                <svg class="icon-eye-off" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" hidden>
                  <path d="M3 3l18 18" />
                  <path d="M10.6 10.6a3 3 0 0 0 4.2 4.2" />
                  <path d="M9.9 5.1A11 11 0 0 1 12 5c6.5 0 10 7 10 7a18 18 0 0 1-3.1 4.1" />
                  <path d="M6.1 6.1A18 18 0 0 0 2 12s3.5 7 10 7a10.6 10.6 0 0 0 4.4-1" />
                </svg>
              </button>
            </div>
          </label>

          <div class="form__row">
            <label class="remember">
              <input type="checkbox" name="remember" />
              <span>Remember for 30 days</span>
            </label>
          </div>

          <p class="form-error" data-error></p>
          <button type="submit" class="btn btn--primary">Log In</button>
          <p class="hint">示範：expert001／parent001／student001／admin001<br />密碼：password123</p>
        </form>
      </section>
    </main>
  `);

  startLoginMotion();
  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    setError("");
    const form = e.target;
    const button = form.querySelector("[type=submit]");
    button.textContent = "Logging in…";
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
      button.textContent = "Log In";
      button.disabled = false;
    }
  });
}
