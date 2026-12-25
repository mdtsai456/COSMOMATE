const PAGES = ["intro", "login", "app"];

const marked = (element, name) => `[${name}="${element.getAttribute(name)}"]`;

/** What names an element: its id, or its data- attribute within its task or board. */
function addressOf(element) {
  if (!element?.closest("#app")) return "";
  if (element.id) return `#${element.id}`;
  const own = element.getAttributeNames().find((name) => name.startsWith("data-"));
  if (!own) return "";
  const task = element.closest("[data-task-id]");
  const board = element.closest("[data-board]");
  const within = task ? marked(task, "data-task-id") : board ? marked(board, "data-board") : "";
  return `${within} ${marked(element, own)}`;
}

/**
 * Runs `draw`, which replaces elements, and hands the keyboard back to the one that had it.
 * A field of text also gets its caret back, so typing goes on where it was.
 */
export function keepingFocus(draw) {
  const held = document.activeElement;
  const address = addressOf(held);
  // Only a field of text has a caret. Every other element answers null or nothing.
  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = held ?? {};
  draw();
  const again = address && document.querySelector(address);
  if (!again) return;
  again.focus({ preventScroll: true });
  if (typeof selectionStart !== "number") return;
  again.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
  again.scrollTop = scrollTop;
}

/** Replaces the whole page. Each page has its own background, set by a class on the body. */
export function showPage(page, html) {
  PAGES.forEach((name) => document.body.classList.toggle(`${name}-active`, name === page));
  document.getElementById("app").innerHTML = html;
}
