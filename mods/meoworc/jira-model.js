// Jira's answers as lists for the pages. No imports, so Node can test it.

const OPEN = "statusCategory != Done";
/** What is asked of Jira. Fixed text: nothing a person or a ticket says ends up in a query. */
export const TICKETS = {
  assigned: `assignee = currentUser() AND ${OPEN} ORDER BY updated DESC`,
  created: `reporter = currentUser() AND ${OPEN} ORDER BY updated DESC`,
  quiet: `(assignee = currentUser() OR reporter = currentUser()) AND ${OPEN} AND updated < -30d ORDER BY updated ASC`,
};
/** The person's own tickets in every open sprint, finished ones too. readSprint() finds the current one. */
export const SPRINT = "assignee = currentUser() AND sprint in openSprints() ORDER BY updated DESC";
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

/** The names of the sprints that run now. Many a sprint is never closed, so the dates decide; when none fits, the last one that began. */
function running(sprints, now) {
  const open = sprints.filter((s) => s?.state === "active" && words(s)), start = (s) => Date.parse(s.startDate) || 0;
  const fits = open.filter((s) => start(s) && start(s) <= now && now <= (Date.parse(s.endDate) || 0));
  const last = Math.max(...open.map(start).filter((t) => t <= now));
  return new Set((fits.length ? fits : open.filter((s) => start(s) === last)).map((s) => s.name));
}

/** The current sprint: its names, the one with the most tickets first, and its tickets, those in progress first.
 *  Without any sprint's name, all tickets that came. */
export function readSprint(answer, now = Date.now()) {
  const issues = answer?.ok ? answer.lists?.[0]?.issues : null;
  if (!Array.isArray(issues)) return {};
  const of = (i) => (Array.isArray(i?.sprint) ? i.sprint : []), current = running(issues.flatMap(of), now), count = new Map();
  const here = current.size ? issues.filter((i) => of(i).some((s) => current.has(s?.name))) : issues;
  for (const s of here.flatMap(of)) if (current.has(s?.name)) count.set(s.name, (count.get(s.name) ?? 0) + 1);
  const phases = new Map(here.map((i) => [i?.key, { "To Do": "todo", Done: "done" }[i?.status?.category] ?? "doing"]));
  const { list } = readTickets({ ...answer, lists: [{ ...answer.lists[0], issues: here }] }, ["list"]), rank = (i) => ["doing", "todo", "done"].indexOf(i.phase);
  const items = list.items.map((i) => ({ ...i, phase: phases.get(i.key) })).sort((a, b) => rank(a) - rank(b) || b.updated - a.updated);
  return { sprint: { ...list, items, names: [...count].sort((a, b) => b[1] - a[1]).map(([name]) => name) } };
}

/** "Web 2026 Q4 S7" is "Sprint Q4S7". */
export function sprintLabel(name) {
  const m = /\bQ([1-4])\s*S(\d{1,2})\b/i.exec(name);
  if (m) return `Sprint Q${m[1]}S${m[2]}`;
  return !name ? "Current sprint" : /sprint/i.test(name) ? name : `Sprint ${name}`;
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
  "own-settings": "Jira's key file cannot be read. Add the key again in Setup.",
  unreadable: "Jira's key file cannot be read now. Check its permissions.",
  token: "Jira's key file has no token. Add one in Setup.",
  private: "Jira's key file could not be kept private, so it was removed. Add the key again in Setup.",
  draft: "Jira's typed key could not be read. Type it again in Setup.",
  limit: "Jira's limit is reached. Try again in a minute.",
  offline: "There is no connection to Jira.",
  address: "The address for Jira is not allowed.",
  download: "Jira's helper may still be downloading. Try again in a minute.",
};

/** What went wrong, in a sentence for the person, or null. Takes jira.py's answer, or the error of not running it. */
export function jiraProblem(answer) {
  if (answer instanceof Error) {
    if (/Python 3 is not installed/i.test(answer.message)) return "Jira needs Python 3 for Windows, which is not installed. Get it from https://www.python.org/downloads/windows/.";
    if (/not found|no such file|os error 2/i.test(answer.message)) return "Jira needs python3, which is not installed.";
    return `Jira could not be read: ${answer.message.split("\n")[0].slice(0, 200)}`;
  }
  if (!answer?.problem) return answer?.ok ? null : "Jira could not be read: it gave no answer.";
  if (answer.problem === "program") return `The Atlassian server could not be started: ${answer.detail} was not found.`;
  if (answer.problem === "auth" && answer.detail === "own") return "Jira refused the key saved in its own file. It may have expired.";
  if (answer.problem === "time" && answer.detail === "own") return SAYS.download;
  const why = SAYS[answer.problem] ?? answer.detail ?? "";
  if (answer.ok) return `Jira did not send everything: ${why}`;
  return SAYS[answer.problem] ?? `Jira could not be read: ${why || "it gave no reason"}`;
}
