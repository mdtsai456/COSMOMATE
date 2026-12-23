const PAGES = ["intro", "login", "app"];

/** Replaces the whole page. Each page has its own background, set by a class on the body. */
export function showPage(page, html) {
  PAGES.forEach((name) => document.body.classList.toggle(`${name}-active`, name === page));
  document.getElementById("app").innerHTML = html;
}
