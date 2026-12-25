import { api, setError } from "./api.js";
import { startLoginMotion } from "./login-motion.js";
import { showPage } from "./page.js";
import { loginForm, stage } from "./stage.js";
import { saveToken } from "./state.js";

/** The opening scene, which the page was delivered with. Its button leads on to the login form. */
export function startIntro(onLogin) {
  document.getElementById("intro-login").addEventListener("click", () => {
    openLogin(onLogin);
    document.getElementById("login-form").elements.username.focus({ preventScroll: true });
  });
}

/** Shows the login form at once, as after signing out. */
export function renderLogin(onLogin) {
  showPage("stage", stage());
  openLogin(onLogin);
}

/** Calls `onLogin` once the user is signed in. */
function openLogin(onLogin) {
  document.getElementById("login-slot").innerHTML = loginForm();
  document.querySelector(".stage").classList.add("is-login");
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
