/** What the browser keeps between visits. Shared with early.js, so it stays small. */

export const SIGNED_IN_KEY = "pcp_signed_in";
export const CASE_KEY = "pcp_case";

/** The case to begin with: where this tab was, or else the one looked at last. */
export const firstCase = () => history.state?.caseId ?? (Number(localStorage.getItem(CASE_KEY)) || null);

export const sessionPath = (caseId) => `/session?case=${caseId ?? ""}`;
