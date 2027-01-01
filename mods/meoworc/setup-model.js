// The choices of the setup: which agents, Jira and Slack on or off, and what each shows.
// No imports from Herdr, so Node can test it.

import { isFull } from "./platform-model.js";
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
  // Herdr's shared() returns null for a key that is missing: null and undefined both count as on.
  const was = last == null ? true : last === true;
  return on === was ? { apply: false } : { apply: true, on };
}

/** Which Board card shows for Jira: the sprint card when Jira is on, the Inbox card when Jira is known off.
 *  `sprint`: the last applied Jira on/off (meoworc.sprint). `cards`: whether the Inbox card has ever been
 *  placed (meoworc.board-cards). A 1.1.0 install already saved sprint=false (or true) without ever placing the
 *  new card, so the first time `cards` is missing both cards are placed once; after that only a change of Jira
 *  applies. Unknown Jira never touches them. */
export function boardCardStep(jira, sprint, cards) {
  if (jira === null || jira === undefined) return { apply: false };
  const on = jira === true;
  if (sprintStep(jira, sprint).apply) return { apply: true, on };
  return cards === true ? { apply: false } : { apply: true, on };
}

/** An Inbox filter that disappears becomes "all"; an Issues source that disappears becomes GitHub. */
export const filterWhenOff = (filter, filters) => (filters.includes(filter) ? filter : "all");
export const sourceWhenOff = (source, sources) => (sources.includes(source) ? source : "github");

/** Where the setup's feedback goes when a service is off: a new public issue on GitHub, made by the person. */
export const FEEDBACK_URL = "https://github.com/rakamaheka22/herdr-meoworc/issues/new";
export const FEEDBACK_TEXT_MAX = 1000; // characters (code points) of what the person writes; an emoji counts as one
// Characters of the whole address GitHub is opened with. On Windows Herdr hands it to ShellExecuteW
// (gpui-pre-windows/src/platform.rs), which starts the browser through CreateProcessW: its command line
// holds 32,767 characters, so this fits with room. Browsers take far longer addresses, and GitHub the prefill.
export const FEEDBACK_URL_MAX = 6000;
export const FEEDBACK_EMPTY = "Write what you use first.";
export const FEEDBACK_TOO_LONG = "That text is too long to open on GitHub. Shorten it and try again.";
export const FEEDBACK_FAILED = "The browser could not be opened. Your text is still here, so you can try again.";

/** The issue's title for a service that is off. */
export const feedbackTitle = (service) => `Feedback: another service than ${service === "slack" ? "Slack" : "Jira"}`;

/** The address that opens a new issue with what the person wrote for a service they do not use, then the
 *  version of Meoworc and the system. Nothing else goes in, and everything is encoded, so text cannot add a
 *  parameter. Gives { url }, or { problem } with a sentence: empty, too long. */
export function feedbackUrl({ service, text, version, system } = {}) {
  // A half emoji from an older value is made whole, so encoding can never throw.
  const words = String(text ?? "").toWellFormed().trim();
  if (!words) return { problem: FEEDBACK_EMPTY };
  if ([...words].length > FEEDBACK_TEXT_MAX) return { problem: FEEDBACK_TOO_LONG };
  const os = ["macos", "windows", "linux"].includes(system) ? system : "unknown";
  const body = `${words}\n\nMeoworc ${String(version ?? "")} on ${os}`;
  const encode = (t) => encodeURIComponent(t).replaceAll("'", "%27"); // a quote too, as a quote
  const url = `${FEEDBACK_URL}?title=${encode(feedbackTitle(service))}&body=${encode(body)}`;
  if (url.length > FEEDBACK_URL_MAX) return { problem: FEEDBACK_TOO_LONG };
  return { url };
}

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

/** What a Yes service still needs before Finish may go on, or null. `source`: where it gets its key
 *  already; `own`: the person chose a key of its own instead, so the old source fills no gaps. */
export function setupMissing({ jira = {}, slack = {} }) {
  for (const [service, part] of [["jira", jira], ["slack", slack]]) {
    if (!part.on) continue;
    if (part.source && !part.own) continue;
    const missing = missingFor(service, part.fields);
    if (missing) return { at: service, problem: missing };
  }
  return null;
}

/** What Test still needs, or null: the whole fields for a new key or one that replaces an outside
 *  source; a saved key of its own fills the gaps of a draft. */
export function testMissing(service, part = {}) {
  if (part.source === "own" && !part.own) {
    const text = (v) => String(v ?? "").trim();
    if (service === "jira" && text(part.fields?.url) && !siteAddress(part.fields.url)) return "Jira needs the site address.";
    return null;
  }
  return missingFor(service, part.fields);
}

/** Finishes the setup, in order: for each service on Yes with typed fields a draft is written from the
 *  fields as they are now and kept; for one on No its draft is dropped; then the folder is made;
 *  then the choices are saved. Stops at the first failure, names its step, and saves no choices. */
const FAILED = { jira: "Jira's key could not be saved. Try again.", slack: "Slack's key could not be saved. Try again.", folder: "The folder could not be made.", agents: "The choices could not be saved." };

export async function finishSteps({ folder, agents = {}, jira = {}, slack = {} }, io) {
  const fail = (problem, at) => ({ problem, at });
  // A raw error's text may hold anything, even a typed key: only a script's own answer is repeated.
  const sentence = (service, answer) => (answer && answer.ok === false ? (service === "jira" ? jiraProblem(answer) : slackProblem(answer)) : FAILED[service] ?? "That did not work.");
  for (const [service, part] of [["jira", jira], ["slack", slack]]) {
    try {
      if (part.on === true) {
        if (typedFields(service, part.fields)) {
          const made = await io.draft(service);
          if (made?.ok === false) return fail(sentence(service, made), service);
          await io.write(made.path, JSON.stringify(draftOf(service, part.fields)));
          const kept = await io.keep(service);
          if (kept?.ok === false) return fail(sentence(service, kept), service);
        } else {
          // Yes with nothing typed saves no key: a draft left by a Test goes too, and a saved key stays.
          const dropped = await io.drop();
          if (dropped?.ok === false) return fail(sentence(service, dropped), service);
        }
      } else if (part.on === false) {
        const dropped = await io.drop();
        if (dropped?.ok === false) return fail(sentence(service, dropped), service);
      }
      // unknown (null or undefined): nothing is written, dropped or saved for it
    } catch {
      return fail(sentence(service, null), service);
    }
  }
  let made;
  try { made = await io.makeFolder(folder.vault, folder.name); } catch { return fail(FAILED.folder, "folder"); }
  if (made?.ok === false) return fail(made.problem || FAILED.folder, "folder");
  try {
    const choices = { lead: agents.lead ?? null, worker: agents.worker ?? null };
    if (typeof jira.on === "boolean") choices.jira = jira.on;
    if (typeof slack.on === "boolean") choices.slack = slack.on;
    choices.closed = true;
    await io.saveChoices(choices);
  } catch {
    return fail(FAILED.agents, "agents");
  }
  try { await io.noteAgents?.(made.folder ?? ""); } catch { /* C.A.T writes it again before it starts */ }
  return { problem: null, at: null };
}


/** The three things the person may ask C.A.T first: [label, text]. Only fills the box; nothing is sent. */
export const EXAMPLES = [
  ["Get to know a project", "Get to know my project in ~/code/shop: how to run and test it"],
  ["Fix a bug", "Fix this bug in ~/code/shop: "],
  ["Build something", "Build this in ~/code/shop: "],
];

export const FIRST_START = "The first time, your agent may ask in its terminal whether to trust this folder, or to sign in. Answer it there.";
export const INSTALL = "Install an agent first, such as Claude Code, then open C.A.T from the top bar.";

/** What comes after Finish: the starting screen after the first setup only; install when there is no
 *  agent to start; otherwise close (a later change just saves). `hadFolder` is from when the dialog opened. */
export function endsWith(hadFolder, agent) {
  if (hadFolder) return "close";
  return agent ? "start" : "install";
}

/** Saves what the person wrote as the first message to C.A.T, before C.A.T opens; an empty box
 *  only opens it. When saving fails the message is not sent and the reason comes back. */
export async function sendStart(text, io) {
  const words = String(text ?? "").trim();
  if (words) {
    try { await io.ask(words); } catch (e) { return { sent: false, problem: e.message || "The message could not be saved." }; }
  }
  return { sent: true, problem: null };
}


/** The sentence when a Test gave no answer from the script: never a raw error, which may hold a key. */
export const testFailed = (service) => `${service === "jira" ? "Jira" : "Slack"} could not be checked. Try again.`;

/** The setup runs one thing at a time: one activity, and whether it was closed or finished.
 *  "test" and "finish" start only when idle; "cancel" is refused while Finish runs;
 *  "close" (Escape, the window closing) is never refused and waits for what runs. */
export function setupStep(state, action) {
  const s = { activity: null, closed: false, finished: false, ...state };
  if (action === "test" || action === "finish") return s.closed || s.finished || s.activity ? null : { ...s, activity: action };
  if (action === "end") return { ...s, activity: null };
  if (action === "done") return { ...s, activity: null, finished: true };
  if (action === "cancel") return s.activity === "finish" ? null : { ...s, closed: true };
  if (action === "close") return { ...s, closed: true };
  return s;
}

/** Closing writes the choices as they are now, with closed set; it never writes an older copy. */
export const closedChoices = (saved) => ({ ...(saved ?? {}), closed: true });

/** The folder Finish makes: a locked current folder as it is (never moved or renamed), or the chosen vault and name. */
export function folderToMake({ folderLocked, currentFolder, vault, name }) {
  const trimmed = String(name ?? "").trim();
  if (folderLocked && typeof currentFolder === "string" && currentFolder) {
    const cut = currentFolder.lastIndexOf("/");
    return cut > 0 ? { vault: currentFolder.slice(0, cut), name: currentFolder.slice(cut + 1) } : { vault: "/", name: currentFolder };
  }
  return { vault, name: trimmed || "Meoworc" };
}

/** What createHarness saves: nothing when this is the folder already set up (its coordinator,
 *  workers and talk state stay), else a fresh harness state with the folder. */
export function harnessChange(current, folder) {
  if (typeof current?.folder === "string" && current.folder === folder) return null;
  return { folder, workers: Array.isArray(current?.workers) ? current.workers : [] };
}

/** After Remove: the service turns off only when no other source is left. */
export const removeStep = (sources, service) => ({ sources, on: sources[service] !== null });


/** Where the folder's list of agents is. An empty or relative folder is refused: never "/.agents". */
export function agentsFile(folder) {
  if (typeof folder !== "string" || !(isFull(folder, "macos") || isFull(folder, "windows")) || folder === "/") throw new Error("The notes folder is not known.");
  return `${folder.replaceAll("\\", "/")}/.agents`;
}

/** The text of the folder's .agents: the workers' default agent first, then the agents found. */
export function agentsText(defaultAgent, known = []) {
  return `Default for workers: ${defaultAgent}\nAgents a plan can use, by name:\n${(known ?? []).filter((a) => a?.installed).map((a) => `- ${a.key} (${a.name})\n`).join("")}`;
}


/** What the top bar does on a start: the setup opens by itself if there is no notes folder and it was
 *  not opened by itself before; that opening is saved as closed right then, so it opens by itself once.
 *  Once saved, Setup in the sidebar footer card (or the Inbox) still opens it. */
export function autoOpen(harness, saved) {
  if (!isFirst(harness, saved)) return null;
  return { open: true, choices: closedChoices(saved) };
}


/** The seed value of a service's No/Yes switch in the setup: a saved choice, else what was found, else false.
 *  It is only for untouched switches; switchState() is the rule for what the switch, the step and Finish
 *  show and save ("on", "off" or null when not known — never assumed off). */
export function defaultOn(service, saved, found) {
  const choice = saved?.[service];
  if (typeof choice === "boolean") return choice;
  return found ? Boolean(found[service]) : false;
}

/** Sets each switch the person has not touched yet from the saved choice or the source.
 *  A switch the person already pressed stays as they left it. */
export function applyFound(switches, saved, found) {
  const out = { ...switches };
  for (const service of ["jira", "slack"]) {
    if (!out[service]?.touched) out[service] = { value: defaultOn(service, saved, found), touched: false };
  }
  return out;
}


/** What close() does now: while a Finish runs it waits for it (Finish settles its own writes and
 *  drafts); otherwise drafts are dropped at once, and again after a running Test ends, so nothing stays. */
export function closePlan(state) {
  if (state?.activity === "finish") return { wait: "finish", dropNow: false, dropAgain: false };
  const test = state?.activity === "test";
  return { wait: test ? "test" : null, dropNow: true, dropAgain: test };
}

/** A Test's answer no longer stands once the fields it was about are edited. */
export const editedTest = (tested, service) => ({ ...tested, [service]: null });

/** What the Agents step knows: the read failed, is still on its way, nobody is installed, or there are agents. */
export function agentsState(known, failed) {
  if (failed) return "error";
  if (known === null || known === undefined) return "loading";
  return (known ?? []).some((a) => a?.installed) ? "ready" : "none";
}

/** What the closing screen may offer for C.A.T: a start when an agent is installed or the list could
 *  not be read (so "install one first" is not said wrongly), and install only when none is installed. */
export function closingAgent(known, failed, lead) {
  if (failed || known === null || known === undefined) return "unknown"; // could not be read, or still loading
  return (known ?? []).some((a) => a?.installed) ? (lead ?? "agent") : null;
}

/** The small line above a text to send: never "Slack has to load" when its service is off. */
export function draftLine({ kind, ticket, off = false, early = false, canSend: sendable = false } = {}) {
  if (kind === "comment") return `Comment on ${ticket}, in your name`;
  if (off) return "Slack reply";
  if (early) return "Slack has to load once before this can go out.";
  return sendable ? "Slack reply, in your name" : "Slack reply, for you to paste and send";
}


/** The switches when the setup opens: seeded at once from a saved choice or a source already found,
 *  so a 1.0.0 user sees Yes before any await. Unknown is No until the lookup answers. */
export function initialSwitches(saved, found) {
  return applyFound({ jira: { value: false, touched: false }, slack: { value: false, touched: false } }, saved, found);
}

/** The one rule for a service's switch, its step and Finish: "on", "off", or null when it is not known
 *  (the lookup failed or never answered, and the person has not pressed the switch). A touched switch keeps
 *  what the person pressed; otherwise a saved choice wins over what was found. */
export function switchState(switches, saved, found, service) {
  const sw = switches?.[service];
  if (sw?.touched) return sw.value === true ? "on" : "off";
  if (typeof saved?.[service] === "boolean") return saved[service] ? "on" : "off";
  if (found !== undefined && found !== null) return Boolean(found[service]) ? "on" : "off";
  return null;
}

/** What Finish saves for each service, after the first lookup has answered or failed, by the same rule:
 *  true for on, false for off, and null for not known (left out of the saved choices, so it stays unknown
 *  instead of becoming No). */
export function finishSwitches(switches, saved, found) {
  const out = {};
  for (const service of ["jira", "slack"]) {
    const state = switchState(switches, saved, found, service);
    out[service] = state === null ? null : state === "on";
  }
  return out;
}
