import { api } from "./api.js";
import { startLoginMotion } from "./login-motion.js";
import { loginForm, stage } from "./stage.js";

/** The opening scene, which the page was delivered with. Its button leads on to the login form. */
export function startIntro(onLogin) {
  document.getElementById("intro-login").addEventListener("click", () => {
    openLogin(onLogin);
    document.getElementById("login-form").elements.username.focus({ preventScroll: true });
  });
}

/** Shows the login form at once, as after signing out, with why it is shown if that needs saying. */
export function renderLogin(onLogin, message) {
  document.getElementById("app").innerHTML = stage();
  openLogin(onLogin);
  document.getElementById("login-error").textContent = message;
}

/** Calls `onLogin` once the user is signed in. */
function openLogin(onLogin) {
  document.getElementById("login-slot").innerHTML = loginForm();
  document.querySelector(".stage").classList.add("is-login");
  startLoginMotion();
  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    const button = form.querySelector("[type=submit]");
    // Not `disabled`, which would take the keyboard away from it.
    if (button.ariaDisabled) return;
    const error = document.getElementById("login-error");
    error.textContent = "";
    button.textContent = "登入中…";
    button.ariaDisabled = true;
    try {
      const { username, password } = form;
      await api("/auth/login", {
        method: "POST",
        body: { username: username.value.trim(), password: password.value },
      });
      await onLogin();
    } catch (failure) {
      error.textContent = failure.message;
      button.textContent = "登入";
      button.ariaDisabled = null;
    }
  });
}
