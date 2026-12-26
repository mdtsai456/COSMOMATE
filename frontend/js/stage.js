/**
 * The scene before the dashboard: the moon at night. It opens with the name, and `is-login` moves
 * the moon down for the login form, with four characters who look over its edge.
 */

const character = (name, eye, mouth = "") => `
  <div class="char char--${name}">
    <div class="char__face">
      <span class="eye eye--${eye}"><span class="pupil"></span></span>
      <span class="eye eye--${eye}"><span class="pupil"></span></span>
      ${mouth && `<span class="mouth mouth--${mouth}"></span>`}
    </div>
  </div>`;

/** Also written into the page when it is built, so the first screen needs no script. */
export const stage = (kind = "") => `
  <main class="stage ${kind}">
    <div class="sky" aria-hidden="true"></div>
    <div class="art" aria-hidden="true">
      <div class="crew">
        ${character("purple", "ball")}
        ${character("black", "ball")}
        ${character("orange", "dot", "smile")}
        ${character("yellow", "dot", "flat")}
      </div>
    </div>
    <div class="stage-moon" aria-hidden="true">
      <img src="/img/moon.webp" alt="" width="720" height="720" fetchpriority="high" />
    </div>
    <div class="brand">
      <h1><svg class="logo" role="img" aria-label="COSMOMATE"><use href="#logo" /></svg></h1>
      <p>共育星球</p>
      <button type="button" class="enter" id="intro-login">登入</button>
    </div>
    <div class="login" id="login-slot"></div>
  </main>`;

export const loginForm = () => `
  <form class="login-form" id="login-form">
    <h2>歡迎回來</h2>
    <p>登入後繼續今天的任務</p>
    <label class="field">
      <span>帳號</span>
      <input type="text" name="username" autocomplete="username" autocapitalize="none"
        spellcheck="false" required />
    </label>
    <div class="field">
      <label for="login-password">密碼</label>
      <input type="password" id="login-password" name="password" autocomplete="current-password" required />
      <button type="button" class="toggle-pw" id="toggle-pw" aria-label="顯示密碼" aria-pressed="false">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          <path class="toggle-pw__slash" d="M4 4l16 16" />
        </svg>
      </button>
    </div>
    <p class="error" id="login-error" role="alert"></p>
    <button type="submit" class="btn btn--wide">登入</button>
  </form>`;
