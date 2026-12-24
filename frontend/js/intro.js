import { showPage } from "./page.js";

const ZOOM_MS = 1000;

export function renderIntro(onLoginClick) {
  showPage("intro", `
    <main class="stage is-intro" aria-label="CosmoMate 開場頁">
      <div class="stars stars-far" aria-hidden="true"></div>
      <div class="stars stars-near" aria-hidden="true"></div>
      <div class="hero">
        <img class="planet" src="/img/intro-planet.webp" alt="" width="1120" height="1120" />
        <div class="hero-brand">
          <h1><img class="hero-logo" src="/img/intro-logo.webp" alt="COSMOMATE" width="870" height="144" /></h1>
          <p class="tagline">共育星球</p>
          <button type="button" class="login-btn" id="intro-login">登入</button>
        </div>
      </div>
      <div class="intro-veil" aria-hidden="true"></div>
    </main>
  `);
  document.getElementById("intro-login").addEventListener("click", onLoginClick);

  const next = random(20260813);
  placeStars(document.querySelector(".stars-far"), 160, 1, 2.2, "star-far", next);
  placeStars(document.querySelector(".stars-near"), 70, 2, 3.6, "star-near", next);
  playIntro();
}

function playIntro() {
  const stage = document.querySelector(".stage");
  const veil = document.querySelector(".intro-veil");
  const finish = () => {
    stage.classList.add("is-zoom", "is-ready");
    veil.remove();
  };
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    finish();
    return;
  }
  // Two frames, so the starting position is painted before the transition begins.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      veil.classList.add("is-clear");
      stage.classList.add("is-zoom");
    })
  );
  setTimeout(finish, ZOOM_MS);
}

/** Repeatable random numbers, so the sky looks the same on every visit. */
function random(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function placeStars(layer, count, minSize, maxSize, className, next) {
  const stars = Array.from({ length: count }, () => {
    const size = minSize + next() * (maxSize - minSize);
    const star = document.createElement("span");
    star.className = `star ${className}`;
    star.style.cssText = `width:${size}px;height:${size}px;left:${next() * 100}%;top:${next() * 100}%`;
    return star;
  });
  layer.append(...stars);
}
