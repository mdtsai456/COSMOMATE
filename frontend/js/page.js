const PAGES = ["stage", "app"];

const marked = (element, name) => `[${name}="${element.getAttribute(name)}"]`;

/**
 * What names an element: its id, its name within its form, or its data- attributes within its
 * task or board. It takes all of them to tell the buttons under the comments of a thread apart.
 */
function addressOf(element) {
  if (!element?.closest("#app")) return "";
  if (element.id) return `#${element.id}`;
  if (element.form && element.name) {
    const form = addressOf(element.form);
    return form && `${form} [name="${element.name}"]`;
  }
  const own = element.getAttributeNames().filter((name) => name.startsWith("data-"));
  if (!own.length) return "";
  const task = element.closest("[data-task-id]");
  const board = element.closest("[data-board]");
  const within = task ? marked(task, "data-task-id") : board ? marked(board, "data-board") : "";
  return `${within} ${own.map((name) => marked(element, name)).join("")}`;
}

/**
 * What the user changed in the fields of the page's forms, for each field that has an address.
 * A field left as it was drawn is drawn again from what is known now.
 */
function typed() {
  const forms = [...document.querySelectorAll("#app form")];
  const fields = forms.flatMap((form) => [...form.elements]);
  const changed = fields.filter((field) => field.name && field.value !== field.defaultValue);
  return changed.map((field) => [addressOf(field), field.value]).filter(([address]) => address);
}

/** Whether a form on the page holds something that was typed and not sent. */
export const hasTyped = () => typed().length > 0;

/**
 * Runs `draw`, which replaces elements, and gives the user back what they had: what was typed
 * into a form and not sent, the keyboard for the element that had it, and for a field of text
 * its caret, so typing goes on where it was.
 */
export function keepingInput(draw) {
  const held = document.activeElement;
  const address = addressOf(held);
  // Only a field of text has a caret. Every other element answers null or nothing.
  const { selectionStart, selectionEnd, selectionDirection, scrollTop } = held ?? {};
  const fields = typed();
  draw();
  for (const [field, value] of fields) {
    const there = document.querySelector(field);
    if (there) there.value = value;
  }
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
  document.documentElement?.classList.remove("is-signed-in");
  document.getElementById("app").innerHTML = html;
}
