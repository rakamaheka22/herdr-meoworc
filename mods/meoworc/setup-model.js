// The choices of the setup: which agents, Jira and Slack on or off, and what each shows.
// No imports from Herdr, so Node can test it.

import { jiraProblem } from "./jira-model.js";
import { slackProblem } from "./slack-model.js";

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
    // Only what was typed: a draft without an address, name or key keeps the saved one.
    const url = siteAddress(fields.url), username = text(fields.username);
    return { ...(url ? { url } : {}), ...(username ? { username } : {}), ...(token ? { token } : {}) };
  }
  const words = text(fields.words).split(",").map((w) => w.trim()).filter(Boolean);
  return { ...(token ? { token } : {}), ...(words.length ? { watch: { keywords: words } } : {}) };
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


const listed = (items) => (items.length === 1 ? items[0] : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** What a Yes service still lacks when it has no source yet, or null. */
export function missingFor(service, fields = {}) {
  const text = (v) => String(v ?? "").trim();
  if (service === "jira") {
    const lacks = [];
    if (!siteAddress(fields.url)) lacks.push("the site address");
    if (!text(fields.username)) lacks.push("the email");
    if (!text(fields.token)) lacks.push("the API token");
    return lacks.length ? `Jira needs ${listed(lacks)}.` : null;
  }
  return text(fields.token) ? null : "Slack needs its user token.";
}

/** Whether the person typed anything into a service's fields. */
export function typedFields(service, fields = {}) {
  const text = (v) => String(v ?? "").trim();
  return service === "jira"
    ? Boolean(text(fields.url) || text(fields.username) || text(fields.token))
    : Boolean(text(fields.token) || text(fields.words));
}

/** The folder shown when the dialog opens again: locked only while it is still there. */
export const folderChoice = (harnessFolder, exists) => (harnessFolder && exists === true ? { folder: harnessFolder, locked: true } : { folder: harnessFolder ?? null, locked: false });

/** What a Yes service still needs before Finish may go on, or null. `source`: where it gets its key already. */
export function setupMissing({ jira = {}, slack = {} }) {
  for (const [service, part] of [["jira", jira], ["slack", slack]]) {
    if (!part.on || part.source) continue;
    const missing = missingFor(service, part.fields);
    if (missing) return { at: service, problem: missing };
  }
  return null;
}

/** Finishes the setup, in order: for each service on Yes with typed fields a draft is written from the
 *  fields as they are now and kept; for one on No its draft is dropped; then the folder is made;
 *  then the choices are saved. Stops at the first failure, names its step, and saves no choices. */
export async function finishSteps({ folder, agents = {}, jira = {}, slack = {} }, io) {
  const fail = (problem, at) => ({ problem, at });
  const sentence = (service, answer, e) => {
    if (e) return e.message || "That did not work.";
    if (answer && answer.ok === false) return service === "jira" ? jiraProblem(answer) : slackProblem(answer);
    return "That did not work.";
  };
  for (const [service, part] of [["jira", jira], ["slack", slack]]) {
    try {
      if (part.on) {
        if (typedFields(service, part.fields)) {
          const made = await io.draft(service);
          if (made?.ok === false) return fail(sentence(service, made), service);
          await io.write(made.path, JSON.stringify(draftOf(service, part.fields)));
          const kept = await io.keep(service);
          if (kept?.ok === false) return fail(sentence(service, kept), service);
        }
      } else {
        const dropped = await io.drop();
        if (dropped?.ok === false) return fail(sentence(service, dropped), service);
      }
    } catch (e) {
      return fail(sentence(service, null, e), service);
    }
  }
  let made;
  try { made = await io.makeFolder(folder.vault, folder.name); } catch (e) { return fail(e.message || "The folder could not be made.", "folder"); }
  if (made?.ok === false) return fail(made.problem || "The folder could not be made.", "folder");
  try {
    await io.saveChoices({ lead: agents.lead ?? null, worker: agents.worker ?? null, jira: jira.on === true, slack: slack.on === true, closed: true });
  } catch (e) {
    return fail(e.message || "The choices could not be saved.", "agents");
  }
  try { await io.noteAgents?.(made.folder ?? ""); } catch { /* C.A.T writes it again before it starts */ }
  return { problem: null, at: null };
}
