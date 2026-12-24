import { submitOnce } from "./api.js";
import { escapeHtml } from "./html.js";

/** How long the offer stays once nothing points at it and the keyboard is elsewhere. */
const SHOWN_MS = 8000;

/** Outside the page that is drawn again and again, so that it is read out and stays put. */
const notice = document.getElementById("notice");
let timer;

function withdraw() {
  clearTimeout(timer);
  notice.replaceChildren();
}

function countDown() {
  clearTimeout(timer);
  timer = setTimeout(withdraw, SHOWN_MS);
}

notice.addEventListener("pointerenter", () => clearTimeout(timer));
notice.addEventListener("focusin", () => clearTimeout(timer));
notice.addEventListener("pointerleave", countDown);
notice.addEventListener("focusout", countDown);
window.addEventListener("session-end", withdraw);

/** Says what was just done, for a few seconds, with a button that takes it back. */
export function offerUndo(message, undo) {
  notice.innerHTML = `<span>${escapeHtml(message)}</span><button type="button">復原</button>`;
  const button = notice.querySelector("button");
  button.addEventListener("click", () =>
    submitOnce(button, async () => {
      await undo();
      withdraw();
    })
  );
  countDown();
}
