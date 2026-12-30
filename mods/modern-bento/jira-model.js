// Jira's answers as lists for the pages. No imports, so Node can test it.

const OPEN = "statusCategory != Done";
/** What is asked of Jira. Fixed text: nothing a person or a ticket says ends up in a query. */
export const TICKETS = {
  assigned: `assignee = currentUser() AND ${OPEN} ORDER BY updated DESC`,
  created: `reporter = currentUser() AND ${OPEN} ORDER BY updated DESC`,
  quiet: `(assignee = currentUser() OR reporter = currentUser()) AND ${OPEN} AND updated < -30d ORDER BY updated ASC`,
};
export const LIST_FIELDS = "summary,description,status,priority,issuetype,updated";

const KEY = /^[A-Z][A-Z0-9_]{0,30}-\d{1,9}$/;
const words = (x) => (typeof x === "string" ? x : typeof x?.name === "string" ? x.name : "");
/** jira.py lets the server print UTC: "2026-01-02 03:04:05 UTC". */
const time = (text) => Date.parse(String(text ?? "").replace(/^(\S+) (\S+) UTC$/, "$1T$2Z")) || 0;

function ticket(i, site) {
  if (!KEY.test(i?.key) || i.browse_url !== `${site}/browse/${i.key}`) return null;
  return {
    key: i.key, project: i.key.slice(0, i.key.lastIndexOf("-")), title: words(i.summary), body: words(i.description),
    status: words(i.status), priority: words(i.priority), type: words(i.issue_type), updated: time(i.updated), url: i.browse_url,
  };
}

/** A list Jira did not send is left out, so that the last one stays. */
export function readTickets(answer, names = Object.keys(TICKETS)) {
  const out = {};
  names.forEach((name, n) => {
    const list = answer?.ok ? answer.lists?.[n] : null;
    if (!Array.isArray(list?.issues)) return;
    const items = list.issues.map((i) => ticket(i, answer.site)).filter(Boolean);
    out[name] = { items, total: items.length, loaded: items.length, more: list.more === true };
  });
  return out;
}

/** A comment's time, in one of the forms the server writes. */
function moment(text) {
  const m = /^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d)(?:\.\d+)? ?(?:UTC|Z|([+-])(\d\d):?(\d\d))?$/.exec(String(text ?? ""));
  if (!m) return null;
  return Date.parse(`${m[1]}T${m[2]}Z`) - (m[3] ? (m[3] === "-" ? -1 : 1) * (Number(m[4]) * 60 + Number(m[5])) * 60_000 : 0);
}

/** One ticket's text and its newest 20 comments, oldest first. */
export function readIssue(answer) {
  const { description, comments } = answer?.issue ?? {};
  const entries = (Array.isArray(comments) ? comments : []).filter((c) => words(c?.body).trim())
    .map((c) => ({ who: words(c.author?.display_name) || words(c.author) || "Someone", at: moment(c.created), text: words(c.body) }));
  return { text: words(description), entries: entries.sort((a, b) => (a.at ?? 0) - (b.at ?? 0)).slice(-20) };
}

const SAYS = {
  none: "Jira is not connected. It uses the mcp-atlassian server from your OpenCode settings; the README shows the entry.",
  settings: "Your OpenCode settings cannot be read, so Jira could not be loaded.",
  off: "The Atlassian server is switched off in your OpenCode settings.",
  command: "The Atlassian server in your OpenCode settings has no command.",
  auth: "Jira refused the token in your OpenCode settings. It may have expired.",
  time: "Jira did not answer in time.",
};

/** What went wrong, in a sentence for the person, or null. Takes jira.py's answer, or the error of not running it. */
export function jiraProblem(answer) {
  if (answer instanceof Error) {
    if (/not found|no such file|os error 2/i.test(answer.message)) return "Jira needs python3, which is not installed.";
    return `Jira could not be read: ${answer.message.split("\n")[0].slice(0, 200)}`;
  }
  if (!answer?.problem) return answer?.ok ? null : "Jira could not be read: it gave no answer.";
  if (answer.problem === "program") return `The Atlassian server could not be started: ${answer.detail} was not found.`;
  const why = SAYS[answer.problem] ?? answer.detail ?? "";
  if (answer.ok) return `Jira did not send everything: ${why}`;
  return SAYS[answer.problem] ?? `Jira could not be read: ${why || "it gave no reason"}`;
}
