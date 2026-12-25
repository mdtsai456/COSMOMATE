/**
 * Runs before the page is drawn. Someone who is signed in never sees the opening scene, and what
 * their page shows is asked for while the rest of this file is still arriving.
 */
const token = localStorage.getItem("pcp_token");
if (token) {
  document.documentElement.classList.add("is-signed-in");
  // The same case as `lastPlace` in js/place.js tells, or the answer would be of no use.
  const { caseId } = history.state ?? { caseId: Number(localStorage.getItem("pcp_case")) || null };
  const path = `/session?case=${caseId ?? ""}`;
  const answer = fetch(path, { headers: { Authorization: `Bearer ${token}` } });
  // Whoever takes the answer hears of a failure. Until then it is nobody's.
  answer.catch(() => {});
  globalThis.early = { token, path, answer };
}
