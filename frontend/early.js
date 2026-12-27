/**
 * Runs before the page is drawn. Someone who is signed in never sees the opening scene, and what
 * their page shows is asked for while the rest of this file is still arriving.
 */
import { firstCase, SIGNED_IN_KEY, sessionPath } from "./js/kept.js";

// Earlier versions kept the login and a copy of the page where any script could read them.
for (const old of ["pcp_token", "pcp_page"]) localStorage.removeItem(old);

// Only says that somebody signed in. The login itself is in a cookie that no script can read.
if (localStorage.getItem(SIGNED_IN_KEY)) {
  document.documentElement.classList.add("is-signed-in");
  const path = sessionPath(firstCase());
  const answer = fetch(path);
  // Whoever takes the answer hears of a failure. Until then it is nobody's.
  answer.catch(() => {});
  globalThis.early = { path, answer };
}
