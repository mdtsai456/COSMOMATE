/**
 * The characters beside the login form watch the pointer, lean in to read the username,
 * and look away while a password is typed. CSS eases every move and does the blinking.
 */

/** How far each character shifts when it leans in. */
const LEAN = {
  purple: { x: 28, skew: -10, stretch: 1.08, faceX: 6, faceY: 2 },
  black: { x: 4, skew: 0, stretch: 1, faceX: 4, faceY: 0 },
  orange: { x: 0, skew: 2, stretch: 1, faceX: 6, faceY: 0 },
  yellow: { x: 0, skew: 2, stretch: 1, faceX: 6, faceY: 0 },
};
const UPRIGHT = { x: 0, skew: 0, stretch: 1, faceX: 0, faceY: 0 };
const PUPIL_REACH = 5;

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value));

export function startLoginMotion() {
  const art = document.querySelector(".art");
  const crew = art.querySelector(".crew");
  const { username, password } = document.getElementById("login-form").elements;
  const toggle = document.getElementById("toggle-pw");
  const leaving = new AbortController();
  const listen = (target, type, handler) =>
    target.addEventListener(type, handler, { signal: leaving.signal });

  const characters = Object.keys(LEAN).map((name) => {
    const body = crew.querySelector(`.char--${name}`);
    const face = body.querySelector(".char__face");
    return { name, body, face, eyes: [...face.querySelectorAll(".eye")] };
  });

  let pointer = { x: innerWidth * 0.35, y: innerHeight * 0.45 };
  let frame = 0;

  /** "lean" while the username is read, "hide" while a hidden password is typed. */
  function mode() {
    const typing = document.activeElement;
    if (typing === password) return password.type === "password" ? "hide" : "";
    if (typing === username) return "lean";
    return password.value && password.type === "password" ? "lean" : "";
  }

  function draw() {
    frame = 0;
    if (!art.isConnected) {
      leaving.abort();
      return;
    }
    const now = mode();
    art.dataset.mode = now;
    // Looking away means looking at the far top corner, wherever the pointer is.
    const target = now === "hide" ? { x: -innerWidth, y: -innerHeight } : pointer;
    const origin = crew.getBoundingClientRect();

    // Positions come from the layout, which the transforms written below never change.
    const moves = characters.map(({ name, body, face, eyes }) => {
      const dx = target.x - (origin.left + body.offsetLeft + body.offsetWidth / 2);
      const dy = target.y - (origin.top + body.offsetTop + body.offsetHeight / 3);
      const lean = now === "lean" ? LEAN[name] : UPRIGHT;
      const eyeLeft = origin.left + body.offsetLeft + face.offsetLeft;
      const eyeTop = origin.top + body.offsetTop + face.offsetTop;
      return {
        body: `translateX(${lean.x}px) skewX(${clamp(-dx / 120, 6) + lean.skew}deg) scaleY(${lean.stretch})`,
        face: `translate(${clamp(dx / 20, 15) + lean.faceX}px, ${clamp(dy / 30, 10) + lean.faceY}px)`,
        pupils: eyes.map((eye) => {
          const ex = target.x - (eyeLeft + eye.offsetLeft + eye.offsetWidth / 2);
          const ey = target.y - (eyeTop + eye.offsetTop + eye.offsetHeight / 2);
          const reach = Math.min(Math.hypot(ex, ey) / 14, PUPIL_REACH);
          const angle = Math.atan2(ey, ex);
          return `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach}px)`;
        }),
      };
    });

    characters.forEach(({ body, face, eyes }, i) => {
      body.style.transform = moves[i].body;
      face.style.transform = moves[i].face;
      eyes.forEach((eye, j) => {
        eye.firstElementChild.style.transform = moves[i].pupils[j];
      });
    });
  }

  const redraw = () => {
    frame ||= requestAnimationFrame(draw);
  };

  listen(toggle, "click", () => {
    const show = password.type === "password";
    password.type = show ? "text" : "password";
    toggle.setAttribute("aria-pressed", show);
    toggle.setAttribute("aria-label", show ? "隱藏密碼" : "顯示密碼");
    redraw();
  });

  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
    for (const type of ["pointermove", "pointerdown"]) {
      listen(document, type, (e) => {
        pointer = { x: e.clientX, y: e.clientY };
        redraw();
      });
    }
    for (const type of ["focusin", "focusout", "input"]) listen(art.parentElement, type, redraw);
    listen(window, "resize", redraw);
    redraw();
  }
}
