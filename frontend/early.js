/**
 * Runs before the page is drawn. Someone who is signed in never sees the opening scene, and what
 * their page shows is asked for while the rest of this file is still arriving.
 */
// Earlier versions kept the login and a copy of the page where any script could read them.
for (const old of ["pcp_token", "pcp_page"]) localStorage.removeItem(old);

// Only says that somebody signed in. The login itself is in a cookie that no script can read.
if (localStorage.getItem("pcp_signed_in")) {
  document.documentElement.classList.add("is-signed-in");
  // The same case as `open` in js/store.js asks for, or the answer would be of no use.
  const caseId = history.state?.caseId ?? (Number(localStorage.getItem("pcp_case")) || null);
  const path = `/session?case=${caseId ?? ""}`;
  const answer = fetch(path);
  // Whoever takes the answer hears of a failure. Until then it is nobody's.
  answer.catch(() => {});
  globalThis.early = { path, answer };
}
