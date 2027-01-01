// The choices of the setup: which agents, Jira and Slack on or off, and what each shows.
// No imports from Herdr, so Node can test it.

/** Whether a service is on: a saved choice wins over what was found on this computer.
 *  Null while it was not checked yet. */
export function serviceOn(name, saved, found) {
  return saved?.[name] ?? (found ? Boolean(found[name]) : null);
}

/** The agent chosen for a role, as { key, name, installed }. A saved one is shown even when it is gone.
 *  Otherwise Claude Code for C.A.T and OpenCode for workers when installed, else the first installed. */
export function chosenAgent(role, saved, known = []) {
  const pick = (key) => {
    const found = known.find((a) => a?.key === key);
    return found ? { key: found.key, name: found.name ?? found.key, installed: found.installed === true } : { key, name: key, installed: false };
  };
  const want = saved?.[role];
  if (typeof want === "string" && want) return pick(want);
  const first = role === "lead" ? "claude" : "opencode";
  const installed = (key) => known.some((a) => a?.key === key && a.installed === true);
  if (installed(first)) return pick(first);
  const other = known.find((a) => a?.installed === true);
  return other ? pick(other.key) : null;
}

/** Whether the setup opens by itself: no notes folder, and it was not closed before. */
export const isFirst = (harness, saved) => !harness?.folder && saved?.closed !== true;

/** A pasted site address as its origin ("https://team.atlassian.net"), or null for anything else:
 *  plain http, a user name or password in it, another scheme or nonsense. */
export function siteAddress(text) {
  let t = String(text ?? "").trim();
  if (!t) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):\/\//i.exec(t);
  if (scheme) {
    if (scheme[1].toLowerCase() !== "https") return null;
  } else {
    if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return null; // javascript:, mailto:, and the like
    t = `https://${t}`;
  }
  let url;
  try { url = new URL(t); } catch { return null; }
  if (url.username || url.password) return null;
  if (!/^[a-z0-9.-]+$/i.test(url.hostname) || !url.hostname.includes(".") || /\.\.|^-|-$/.test(url.hostname)) return null;
  return url.origin;
}

/** The JSON for a draft file of a service, made from what the person typed.
 *  Values are trimmed, words are split at commas, and an empty token is left out. */
export function draftOf(service, fields = {}) {
  const text = (v) => String(v ?? "").trim();
  const token = text(fields.token);
  if (service === "jira") {
    const url = siteAddress(fields.url) ?? "";
    return { url, username: text(fields.username), ...(token ? { token } : {}) };
  }
  const words = text(fields.words).split(",").map((w) => w.trim()).filter(Boolean);
  return { ...(token ? { token } : {}), watch: { keywords: words } };
}

/** What each page shows for the services now. A service not checked yet counts as on. */
export function shownFor({ jira, slack, words, sending } = {}) {
  const j = jira !== false, s = slack !== false, w = words !== false;
  const filters = ["all", "plan", "question"];
  if (j) filters.push("jira");
  if (s) filters.push("slack");
  if (s && w) filters.push("watched");
  if (j || s || sending === true) filters.push("draft");
  filters.push("waiting", "done");
  return {
    filters,
    sources: j ? ["github", "jira"] : ["github"],
    sprint: j,
    confluence: j,
  };
}


/** What to do with the Board's sprint card for a Jira state: only a change is applied.
 *  A missing last value counts as on (as it was in 1.0.0); an unknown state does nothing. */
export function sprintStep(jira, last) {
  if (jira === null || jira === undefined) return { apply: false };
  const on = jira === true;
  const was = last === undefined ? true : last === true;
  return on === was ? { apply: false } : { apply: true, on };
}

/** An Inbox filter that disappears becomes "all"; an Issues source that disappears becomes GitHub. */
export const filterWhenOff = (filter, filters) => (filters.includes(filter) ? filter : "all");
export const sourceWhenOff = (source, sources) => (sources.includes(source) ? source : "github");

/** Whether a service is off: only a known No is off; unknown (null) or on is not. */
export const isOff = (services, name) => services?.[name] === false;

/** The sentence beside a card of a service that is off. */
export const offSentence = (service) => `${service === "jira" ? "Jira" : "Slack"} is off. Turn it on in Setup to send this.`;


/** Whether any unanswered comment or reply card is in the Inbox, so the To send filter stays. */
export const sendingIn = (items) => (items ?? []).some((i) => i.kind === "comment" || i.kind === "reply");

/** The buttons of a text to send whose service is off: never Send again; It arrived stays while sending is unclear. */
export const draftButtonsOff = (item) => (item?.sending ? ["arrived"] : ["dismiss"]);

/** The same for an investigation's page: only It arrived while sending is unclear, else none. */
export const pageButtonsOff = (item) => (item?.sending ? ["arrived"] : []);
