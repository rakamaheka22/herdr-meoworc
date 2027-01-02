import { div } from "gpui-kit";
import { h_flex, Input, InputState, Textarea, TextareaState, v_flex } from "gpui-base";
import { appHome, checking, closeOverlay, exec, home, knownAgents, openOverlay, props, setShared, window, writeTextFile } from "herdr";
import { C } from "./palette.js";
import { shortFolder } from "./model.js";
import { createHarness, folderExists, harness, noteAgents, obsidianVaults, pickVault, setup } from "./harness.js";
import { agentsState, applyFound, chosenAgent, closingAgent, draftOf, endsWith, editedTest, FEEDBACK_FAILED, FEEDBACK_TEXT_MAX, feedbackUrl, finishSteps, finishSwitches, folderChoice, folderToMake, initialSwitches, removeStep, sendStart, setupMissing, setupStep, switchState as serviceChoice, testFailed, testMissing } from "./setup-model.js";
import { findServices, found, tools } from "./services.js";
import { armProblem, gitProblem, hasPython, preparePlatform, pythonLinkLabel, pythonMissingNote, runPython, slash, wslProblem } from "./platform.js";
import { jiraProblem } from "./jira-model.js";
import { slackProblem } from "./slack-model.js";
import { openLink, pill, startSteps, TextBox } from "./ui.js";
import { ask, openCoordinator } from "./coordinator.js";
import { VERSION } from "./version.js";

const STEPS = ["folder", "agents", "jira", "slack"];
const TITLES = { folder: "Folder", agents: "Agents", jira: "Jira", slack: "Slack" };
const TOKEN_URL = "https://id.atlassian.com/manage-profile/security/api-tokens";
const UV_URL = "https://docs.astral.sh/uv/getting-started/installation/";
const PY_URL = "https://www.python.org/downloads/";
const DRAFT_NOT_REMOVED = "The Test's private draft could not be removed.";
// Under the off text of Jira and Slack: what the person uses instead, kept in memory only.
const FEEDBACK = {
  jira: { question: "Do you use something else for your tickets?", placeholder: "Such as Linear, Trello or GitHub Issues" },
  slack: { question: "Do you use something else to talk with your team?", placeholder: "Such as Teams, Discord or Google Chat" },
};
const FEEDBACK_NOTE = "This opens a public issue on GitHub in your browser. Nothing is sent until you submit it there. Do not write keys or private details.";

const keysScript = () => slash(`${appHome()}/mods/meoworc/keys.py`);

/** Runs one keys.py command. Prints no token; a token never goes into a command. */
async function keys(...args) {
  const r = await runPython([keysScript(), ...args], { timeout: 15_000 });
  return JSON.parse(r.stdout);
}
/** Starts removing both drafts at once, synchronously and outside the queues: Herdr gives close() about 250 ms
 *  and then cancels the copy's tasks, so a queued drop behind a running Test would never start. Never throws. */
const dropAtOnce = () => (checking() ? Promise.resolve() : keys("drop").catch(() => {}));

/** A draft older than this is left from a crash or a power loss: a Test takes at most 50 s, so a Setup open in
 *  another copy has written its draft much more recently and keeps it. */
export const SWEEP_SECONDS = 300;

/** At the start: removes leftover drafts (old ones only), silently and without opening Setup. */
export function sweepDrafts() {
  if (checking()) return Promise.resolve();
  return keys("sweep", String(SWEEP_SECONDS)).catch(() => {}); // silent: a failure must not stop anything
}

/** Opens the setup dialog: four steps in one dialog. Drops a draft left by a crash first. */
export const openSetup = () => {
  dropAtOnce();
  return openOverlay({ mod: "meoworc", kind: "dialog", frame: "none", width: 540, height: 600, props: { part: "setup" } });
};

const field = (state) => Input.new(state).h(40).px(14).items_center().rounded(14).bg(C.soft).text_size(13.5).text_color(C.charcoal);
const label = (text) => div().text_size(12).text_color(C.label).child(text);
const note = (text) => div().text_size(12.5).text_color(C.label).child(text);

/** The setup: folder, agents, Jira, Slack, with Back and Next. Keys are only written by Finish or by Test. */
export class Setup {
  constructor(cx) {
    this.step = 0;
    this.error = "";
    this.state = { activity: null, closed: false, finished: false };
    this.active = null; // who owns state.activity: { kind: "test", service, run } or { kind: "finish" }
    this.queues = { jira: Promise.resolve(), slack: Promise.resolve() }; // one per service, on this Setup only
    this.after = null; // "start" | "install" after the first Finish; null before
    this.startError = "";
    this.busySend = false;
    this.hadFolder = Boolean(harness()?.folder); // taken when the dialog opens
    this.currentFolder = harness()?.folder ?? null;
    this.folderLocked = false;
    this.vaults = [];
    this.vault = slash(home());
    this.folderName = InputState.new({ value: "Meoworc", placeholder: "Folder name" });
    this.known = null; // agents Herdr knows; null while loading, or when the read failed
    this.knownError = false;
    this.lead = null;
    this.worker = null;
    this.sources = { jira: found()?.jira ?? null, slack: found()?.slack ?? null };
    // Seeded at once from a saved choice or a source already found (a 1.0.0 user sees Yes). The value is
    // only a seed for untouched switches; switchState() decides what is shown ("on", "off" or not known).
    this.switches = initialSwitches(setup(), found());
    this.loaded = false;
    this.loadPromise = new Promise((resolve) => { this.markLoaded = resolve; });
    this.ownMode = { jira: false, slack: false }; // "Use a key of its own instead" for an outside source
    this.replace = { jira: false, slack: false }; // Replace on a saved key
    this.tested = { jira: null, slack: null }; // { ok, sentence }
    this.testing = { jira: false, slack: false };
    this.testRun = { jira: 0, slack: 0 }; // grows when a running Test's answer no longer counts
    this.draftProblem = { jira: "", slack: "" }; // one sentence when a Test's draft could not be removed
    this.py = true;
    this.git = null;
    this.arm = null;
    this.wsl = null;
    this.jiraUrl = InputState.new({ value: "", placeholder: "team.atlassian.net" });
    this.jiraUser = InputState.new({ value: "", placeholder: "you@example.com" });
    this.jiraToken = InputState.new({ value: "", placeholder: "API token" });
    this.jiraToken.set_masked(true);
    this.slackToken = InputState.new({ value: "", placeholder: "xoxp-…" });
    this.slackToken.set_masked(true);
    this.slackWords = InputState.new({ value: "", placeholder: "Words to watch for, separated by commas" });
    this.feedback = {
      jira: TextareaState.new({ value: "", placeholder: FEEDBACK.jira.placeholder, rows: 3 }),
      slack: TextareaState.new({ value: "", placeholder: FEEDBACK.slack.placeholder, rows: 3 }),
    };
    this.feedbackProblem = { jira: "", slack: "" };
    for (const service of ["jira", "slack"]) {
      this.feedback[service].on("change", (_e, cx) => {
        const state = this.feedback[service], v = state.value();
        // Cut by characters (code points), so an emoji at the limit stays whole.
        if ([...v].length > FEEDBACK_TEXT_MAX) state.set_value([...v].slice(0, FEEDBACK_TEXT_MAX).join(""));
        this.feedbackProblem[service] = "";
        cx.notify();
      });
    }
    this.firstBox = new TextBox("What should C.A.T do first?", (cx) => this.sendFirst(cx));
    for (const [service, state] of [["jira", this.jiraUrl], ["jira", this.jiraUser], ["jira", this.jiraToken], ["slack", this.slackToken], ["slack", this.slackWords]]) {
      state.on("change", (_e, cx) => { this.error = ""; if (this.tested[service]) this.tested = editedTest(this.tested, service); cx.notify(); });
    }
    this.folderName.on("change", (_e, cx) => { this.error = ""; cx.notify(); });
    if (checking()) { this.loaded = true; this.markLoaded(); return; }
    cx.spawn(async (cx) => {
      try {
        await preparePlatform();
        this.git = gitProblem();
        this.arm = armProblem();
        this.wsl = wslProblem();
        this.vaults = await obsidianVaults();
        try { this.known = await knownAgents(); } catch { this.known = null; this.knownError = true; }
        const saved = setup(), knownList = this.known ?? [];
        this.lead = chosenAgent("lead", saved, knownList)?.key ?? null;
        this.worker = chosenAgent("worker", saved, knownList)?.key ?? null;
        if (this.currentFolder) {
          const choice = folderChoice(this.currentFolder, await folderExists(this.currentFolder));
          this.folderLocked = choice.locked;
          if (!choice.locked && this.currentFolder.includes("/")) {
            this.vault = this.currentFolder.slice(0, this.currentFolder.lastIndexOf("/"));
            this.folderName.set_value(this.currentFolder.slice(this.currentFolder.lastIndexOf("/") + 1));
          }
        }
        await findServices();
        this.sources = { jira: found()?.jira ?? null, slack: found()?.slack ?? null };
        this.switches = applyFound(this.switches, setup(), found()); // untouched: saved choice or the source; failed lookup stays unknown
        this.py = await hasPython();
      } finally {
        this.loaded = true;
        this.markLoaded();
        cx.notify();
      }
    });
  }

  clearInputs() {
    for (const state of [this.jiraUrl, this.jiraUser, this.jiraToken, this.slackToken, this.slackWords]) state.set_value("");
    for (const service of ["jira", "slack"]) { this.feedback[service].set_value(""); this.feedbackProblem[service] = ""; }
  }

  /** "macos", "windows", "linux", or "unknown" when there is no window to ask. */
  system() {
    const p = window()?.platform;
    return p === "windows" || p === "linux" || p === "macos" ? p : "unknown";
  }

  /** Opens a new public issue on GitHub with what the person wrote; nothing is posted here. The text stays. */
  openFeedback(service, cx) {
    let r;
    try { r = feedbackUrl({ service, text: this.feedback[service].value(), version: VERSION, system: this.system() }); }
    catch { r = { problem: FEEDBACK_FAILED }; } // a backstop: never a dead button
    this.feedbackProblem[service] = r.problem ?? "";
    if (r.url) {
      try { openLink(r.url, cx); } catch { this.feedbackProblem[service] = FEEDBACK_FAILED; }
    }
    cx.notify();
  }

  /** Below the off text: the question, a text box kept in memory only, and the button that opens GitHub. */
  feedbackBlock(service, cx) {
    const problem = this.feedbackProblem[service];
    return v_flex().id(`${service}-feedback`).flex_none().gap(8).pt(4)
      .child(label(FEEDBACK[service].question))
      .child(Textarea.new(this.feedback[service]).h(84).px(14).py(10).rounded(14).bg(C.soft).text_size(13.5).text_color(C.charcoal))
      .child(note(FEEDBACK_NOTE))
      .child(note(`It adds Meoworc ${VERSION} on ${this.system()}.`))
      .child(h_flex().flex_none().items_center().gap(10)
        .child(pill(`${service}-feedback-open`, "Open on GitHub", { bg: C.soft, fg: C.charcoal, height: 34, onClick: (_e, cx) => this.openFeedback(service, cx) }))
        .when(Boolean(problem), (el) => el.child(div().id(`${service}-feedback-problem`).text_size(12.5).font_medium().child(problem))));
  }

  /** Empties what was typed for one service: its token never stays in an input after it is done with. */
  clearService(service) {
    const states = service === "jira" ? [this.jiraUrl, this.jiraUser, this.jiraToken] : [this.slackToken, this.slackWords];
    for (const state of states) state.set_value("");
  }

  /** Runs `work` after earlier draft work for that service, failed or not. The queue lives on this Setup
   *  (never in module state): a closed copy's pending call may stay pending for ever and is left behind. */
  enqueue(service, work) {
    const next = this.queues[service].then(work, work).catch(() => {});
    this.queues[service] = next;
    return next;
  }

  /** Runs `work` while holding the queues of these services, so nothing else for them runs in between
   *  (Finish writes and keeps a draft; Remove deletes a key and its draft). */
  async exclusive(services, work) {
    const waits = [], releases = [];
    for (const service of services) {
      const pending = this.queues[service];
      let release;
      const hold = new Promise((done) => { release = done; });
      this.queues[service] = pending.then(() => hold, () => hold);
      waits.push(pending);
      releases.push(release);
    }
    try { await Promise.all(waits); return await work(); }
    finally { for (const r of releases) r(); }
  }

  /** Stops every Test still running or waiting: each one ends at its next step and removes only its own draft. */
  cancelTests() {
    for (const service of ["jira", "slack"]) {
      this.testRun[service] = (this.testRun[service] ?? 0) + 1;
      this.testing[service] = false;
    }
    if (this.state.activity === "test") { this.state = setupStep(this.state, "end"); this.active = null; }
  }

  /** Drops both drafts: at once, synchronously and outside the queues (before any await, so close() gets its
   *  drop in before Herdr's 250 ms), then again through the service queues after any cancelled Test has removed
   *  its own, so no draft is left even when a step was waiting. On Cancel the dialog closes at once. */
  cleanUp(close) {
    dropAtOnce();
    this.cancelTests();
    for (const service of ["jira", "slack"]) this.enqueue(service, async () => { await this.dropDraft(service, { quiet: true }); });
    if (close) closeOverlay(props().overlay);
    return Promise.all([this.queues.jira, this.queues.slack]);
  }

  /** Cancel: refused while Finish runs; starts the drop at once and closes the dialog at once, without waiting
   *  for a running Test; the queues drop both drafts again after it. It saves nothing: the top bar already
   *  saved "closed" when it opened the setup by itself, and Setup in the sidebar always opens it again. */
  cancel() {
    const next = setupStep(this.state, "cancel");
    if (!next) return null; // a Finish is running: it settles its own drafts
    this.state = next;
    this.clearInputs();
    this.cleanUp(true);
    return null;
  }

  /** Esc, a click outside, a mod reload or Herdr quitting: close() gets no reason for which one, and needs
   *  none. A running Finish settles its own drafts. Otherwise the drop of both drafts starts at once,
   *  synchronously and outside the queues, also when the dialog was already closed with nothing running (a
   *  cancelled Test may still be leaving its draft); every Test is cancelled and the queues drop again.
   *  "closed" was saved when the top bar opened it. */
  async close() {
    if (this.state.activity === "finish") {
      this.state = setupStep(this.state, "close");
      this.clearInputs();
      await this.exclusive(["jira", "slack"], async () => {}); // let Finish settle its own drafts
      return;
    }
    this.state = setupStep(this.state, "close");
    this.clearInputs();
    this.cleanUp(false); // the drop starts now, before any await; the queued drops go on
  }

  /** True while a Finish is writing and keeping keys. */
  finishing() { return this.state.activity === "finish"; }

  /** True while the other service's Test runs or waits in the queue. */
  otherTesting(service) {
    return this.state.activity === "test" && this.active?.kind === "test" && this.active.service !== service;
  }

  /** Ends the activity only when this owner still holds it. */
  endOwned(activity, service, run) {
    if (this.state.activity !== activity) return false;
    if (activity === "test") {
      if (this.active?.kind !== "test" || this.active.service !== service || this.active.run !== run) return false;
    } else if (activity === "finish" && this.active?.kind !== "finish") return false;
    this.state = setupStep(this.state, "end");
    this.active = null;
    return true;
  }

  ownsTest(service, run) {
    return this.state.activity === "test" && this.active?.kind === "test" && this.active.service === service && this.active.run === run;
  }

  /** The one three-way rule for the switch, the step and Finish: "on", "off", or null when not known. */
  serviceState(service) { return serviceChoice(this.switches, setup(), found(), service); }

  fieldsOf(service) {
    return service === "jira"
      ? { url: this.jiraUrl.value(), username: this.jiraUser.value(), token: this.jiraToken.value() }
      : { token: this.slackToken.value(), words: this.slackWords.value() };
  }

  mode(service) {
    if (this.ownMode[service]) return "fields";
    const source = this.sources[service];
    if (source === "own") return this.replace[service] ? "fields" : "saved";
    return source ? "external" : "fields";
  }

  async remove(service, cx) {
    if (this.finishing()) return; // Remove waits for Finish; it never deletes a key Finish just saved
    await this.exclusive([service], async () => {
      await keys("remove", service).catch(() => null);
      this.replace[service] = false;
      this.ownMode[service] = false;
      this.tested[service] = null;
      this.clearService(service);
    });
    await findServices(); // where the sources are now, after the key is gone
    const step = removeStep({ jira: found()?.jira ?? null, slack: found()?.slack ?? null }, service);
    this.sources = step.sources;
    this.switches[service] = { value: step.on, touched: true }; // No only when no other source is left
    cx.notify();
  }

  /** Removes one service's draft through keys.py: a mod may write only under the app home, never in
   *  ~/.config/meoworc. Never touches the other service's draft or a saved key. When it cannot be
   *  removed, the step says so in one sentence (no path, no key) and the failure is not hidden. */
  async dropDraft(service, { quiet = false } = {}) {
    let gone = false;
    try { const r = await keys("drop", service); gone = r?.ok !== false; } catch { gone = false; }
    if (gone) this.draftProblem[service] = "";
    else if (!quiet) this.draftProblem[service] = DRAFT_NOT_REMOVED;
    return gone;
  }

  /** The No / Yes switch. No cancels this service's Test (never another service's), lets a new Test be pressed
   *  at once (it waits in this service's queue), clears what was typed and queues the draft's removal.
   *  A saved key is never touched. Clicks are ignored while Finish runs. */
  choose(service, value, cx) {
    if (this.state.activity === "finish") return;
    if (!value) {
      const wasMine = this.state.activity === "test" && this.active?.kind === "test" && this.active.service === service;
      this.testRun[service] = (this.testRun[service] ?? 0) + 1; // a Test of this service still running no longer counts
      this.testing[service] = false; // Test is ready again now; a new one waits its turn in the queue
      if (wasMine) { this.state = setupStep(this.state, "end"); this.active = null; } // only this service's own Test
      this.clearService(service); this.replace[service] = false; this.ownMode[service] = false;
      this.enqueue(service, async () => {
        await this.dropDraft(service);
        try { cx.notify(); } catch { /* the copy closed; nothing to redraw */ }
      });
    }
    this.switches[service] = { value, touched: true };
    this.tested[service] = null; // an answer was about the fields as they were
    this.error = ""; cx.notify();
  }

  /** One Test for a service, run inside that service's queue: draft, write, run, answer or cleanup. A run
   *  cancelled by No (or by closing) stops at its next step and removes only its own draft, before the next
   *  queued step starts. */
  test(service, cx) {
    if (this.otherTesting(service)) {
      // Not silently ignored: the other service's Test is running, and the step says so.
      this.error = `${TITLES[this.active.service]} is being tested. Wait for it to finish.`;
      cx.notify();
      return;
    }
    const next = setupStep(this.state, "test");
    if (!next) return; // Finish is running, or closed
    const fields = this.fieldsOf(service);
    const missing = testMissing(service, { fields, source: this.sources[service], own: this.ownMode[service] });
    if (missing) { this.tested[service] = { ok: false, sentence: missing }; cx.notify(); return; }
    const run = ++this.testRun[service];
    this.state = next;
    this.active = { kind: "test", service, run };
    this.testing[service] = true; // shows as running while it waits its turn in the queue
    this.tested[service] = null;
    cx.notify();
    return this.enqueue(service, () => this.runTest(service, run, fields, cx));
  }

  async runTest(service, run, fields, cx) {
    const live = () => this.testRun[service] === run;
    let wroteDraft = false;
    try {
      if (!live()) return; // No came while it waited in the queue: no draft is made
      this.draftProblem[service] = ""; // this Test starts clean after any older drop's failure sentence
      const made = await keys("draft", service);
      if (made?.ok !== false) wroteDraft = true;
      if (!live()) return;
      if (made?.ok === false) {
        if (live()) this.tested[service] = { ok: false, sentence: service === "jira" ? jiraProblem(made) : slackProblem(made) };
        return;
      }
      // The typed key goes straight into its private draft file: never into shared state or a command.
      await writeTextFile(made.path, JSON.stringify(draftOf(service, fields)), "");
      if (!live()) return;
      const r = await runPython([slash(`${appHome()}/mods/meoworc/${service}.py`), "test"], { timeout: 50_000 });
      if (!live()) return;
      const answer = JSON.parse(r.stdout);
      this.tested[service] = answer.ok
        ? { ok: true, sentence: `Connected as ${answer.who || "your account"}.` }
        : { ok: false, sentence: service === "jira" ? jiraProblem(answer) : slackProblem(answer) };
    } catch {
      // A raw error's text may hold anything, even a typed key: never show it.
      if (live()) this.tested[service] = { ok: false, sentence: testFailed(service) };
    } finally {
      if (!live()) {
        // Cancelled by No or closing: remove only this run's own draft before the next queued step starts.
        // The queued No drop (or closing's cleanup) says so if a removal fails.
        if (wroteDraft) await this.dropDraft(service, { quiet: true });
        try { cx.notify(); } catch { /* closed */ }
        return;
      }
      this.testing[service] = false;
      if (this.endOwned("test", service, run) && / is being tested\. Wait for it to finish\.$/.test(this.error)) this.error = "";
      if (this.state.closed) await this.dropDraft(service, { quiet: true });
      cx.notify();
    }
  }

  async finish(cx) {
    if (!this.loaded) {
      // The first lookup (sources, folder, agents) is still on its way: Finish waits for it rather than save a guess.
      if (this.loading) return;
      this.loading = true;
      try { await this.loadPromise; } finally { this.loading = false; }
      if (this.state.closed || this.state.activity) return;
      this.switches = applyFound(this.switches, setup(), found());
      cx.notify();
    }
    const next = setupStep(this.state, "finish");
    if (!next) return; // already finishing, or closed
    const fields = { jira: this.fieldsOf("jira"), slack: this.fieldsOf("slack") };
    const choices = finishSwitches(this.switches, setup(), found()); // unknown stays null: not saved as No
    const missing = setupMissing({
      jira: { on: choices.jira, fields: fields.jira, source: this.sources.jira, own: this.ownMode.jira },
      slack: { on: choices.slack, fields: fields.slack, source: this.sources.slack, own: this.ownMode.slack },
    });
    if (missing) {
      this.step = STEPS.indexOf(missing.at);
      this.error = missing.problem;
      cx.notify();
      return;
    }
    this.state = next;
    this.active = { kind: "finish" };
    this.error = "";
    cx.notify();
    await this.runFinish(fields, choices, cx);
  }

  async runFinish(fields, choices, cx) {
    try {
      // Holding both service queues keeps Finish's draft -> write -> keep from meeting a pending drop.
      await this.exclusive(["jira", "slack"], async () => {
      const io = {
        draft: (service) => keys("draft", service),
        write: (path, text) => writeTextFile(path, text, ""),
        keep: (service) => keys("keep", service),
        drop: () => keys("drop"),
        makeFolder: async (vault, name) => {
          try { return { ok: true, folder: await createHarness(vault, name) }; } catch (e) { return { ok: false, problem: e.message }; }
        },
        saveChoices: async (choices) => { setShared("meoworc.setup", choices); },
        noteAgents: (folder) => noteAgents(folder),
      };
      const folder = folderToMake({ folderLocked: this.folderLocked, currentFolder: this.currentFolder, vault: this.vault, name: this.folderName.value() });
      const r = await finishSteps({ folder, agents: { lead: this.lead, worker: this.worker }, jira: { on: choices.jira, fields: fields.jira }, slack: { on: choices.slack, fields: fields.slack } }, io);
      if (r.problem) {
        await dropAtOnce(); // no draft is left behind by a Finish that failed
        this.step = STEPS.indexOf(r.at);
        this.error = r.problem;
        return;
      }
      this.clearInputs(); // the typed keys are no longer needed in the inputs
      await findServices(); // nothing waits for a restart
      this.state = setupStep(this.state, "done");
      const after = endsWith(this.hadFolder, closingAgent(this.known, this.knownError, this.lead));
      if (this.state.closed || after === "close") { closeOverlay(props().overlay); return; }
      this.after = after; // after the first setup: show how to start with C.A.T
      this.startError = "";
      });
    } finally {
      this.endOwned("finish");
      this.active = null;
      cx.notify();
    }
  }

  /** "Send and open C.A.T": saves what the person wrote first, then opens C.A.T; an empty box only opens it. */
  sendFirst(cx) {
    if (this.busySend) return;
    this.busySend = true;
    this.startError = "";
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await sendStart(this.firstBox.value, { ask });
      if (!r.sent) { this.startError = r.problem; this.busySend = false; cx.notify(); return; } // the text stays
      this.firstBox.value = "";
      this.busySend = false;
      this.later();
      await openCoordinator();
    });
  }

  /** Closes the closing screen without opening C.A.T. */
  later() {
    this.state = setupStep(this.state, "close");
    this.clearInputs();
    closeOverlay(props().overlay);
  }

  choice(id, text, sub, on, onClick) {
    return h_flex().id(id).flex_none().h(40).px(12).gap(10).items_center().rounded(14).bg(on ? C.main : C.soft).text_color(on ? C.mainInk : C.charcoal).cursor_pointer()
      .accessibility_label(`${text}${on ? ", chosen" : ""}`).on_click(onClick)
      .child(div().flex_none().text_size(13.5).font_medium().child(text))
      .when(Boolean(sub), (el) => el.child(div().flex_1().min_w(0).truncate().text_size(12).text_color(on ? C.mainInk : C.label).child(sub)));
  }

  link(id, text, url) {
    return h_flex().id(id).flex_none().cursor_pointer().accessibility_label(text).on_click((_e, cx) => openLink(url, cx))
      .child(div().text_size(12.5).text_color(C.link).underline().child(text));
  }

  folderStep(cx) {
    if (this.folderLocked) {
      return v_flex().flex_none().gap(8)
        .child(note("These notes are kept in"))
        .child(div().text_size(14).font_medium().child(shortFolder(this.currentFolder, home())))
        .child(note("A folder that is already set up is never moved or renamed."));
    }
    const vaults = this.vaults.filter((v) => v !== slash(home()));
    const homeOn = this.vault === slash(home());
    return v_flex().gap(10)
      .child(label("Where should the notes go?"))
      .child(v_flex().gap(6)
        .child(this.choice("folder-home", "~/Meoworc", "Made in your home folder.", homeOn, (_e, cx) => { this.vault = slash(home()); this.folderName.set_value("Meoworc"); this.error = ""; cx.notify(); }))
        .children(vaults.map((v) => this.choice(`folder-${v}`, v.split("/").pop(), shortFolder(v, home()), this.vault === v, (_e, cx) => { this.vault = v; this.error = ""; cx.notify(); })))
        .child(h_flex().id("folder-other").flex_none().h(36).px(12).items_center().rounded(14).cursor_pointer().hover((s) => s.bg(C.soft))
          .accessibility_label("Choose another folder…").text_size(13).on_click((_e, cx) => cx.spawn(async (cx) => {
            const folder = await pickVault();
            if (!folder) return;
            if (!this.vaults.includes(folder)) this.vaults = [...this.vaults, folder];
            this.vault = folder;
            this.error = "";
            cx.notify();
          })).child("Choose another folder…")))
      .child(label("Folder name"))
      .child(field(this.folderName))
      .child(note(this.vault === slash(home())
        ? `New folder: ${shortFolder(`${slash(home())}/${this.folderName.value().trim() || "Meoworc"}`, home())}. Your own notes are left alone.`
        : `A new folder is made in ${shortFolder(this.vault, home())}. Your own notes are left alone.`));
  }

  agentList(role) {
    const installed = (this.known ?? []).filter((a) => a.installed);
    const chosen = role === "lead" ? this.lead : this.worker;
    return v_flex().flex_none().gap(4).children(installed.map((a) => this.choice(`${role}-${a.key}`, a.name, null, chosen === a.key, (_e, cx) => {
      if (role === "lead") this.lead = a.key; else this.worker = a.key;
      this.error = "";
      cx.notify();
    })));
  }

  agentName(key) {
    return (this.known ?? []).find((a) => a.key === key)?.name ?? key;
  }

  missingAgent(key) {
    if (!key) return null;
    const a = (this.known ?? []).find((x) => x.key === key);
    return !a ? key : a.installed ? null : a.name;
  }

  agentsStep(cx) {
    const state = agentsState(this.known, this.knownError);
    if (state === "error") return v_flex().gap(8).child(note("The agents on this computer could not be read. You can go on and finish the other steps."));
    if (state === "loading") return v_flex().gap(8).child(note("Reading which agents are installed…"));
    if (state === "none") return v_flex().gap(8).child(note("No agent is installed. Install one first, such as Claude Code or OpenCode. You can go on and finish the other steps."));
    const missingLead = this.missingAgent(this.lead), missingWorker = this.missingAgent(this.worker);
    return v_flex().gap(10)
      .child(label("C.A.T, your coordinator"))
      .when(Boolean(missingLead), (el) => el.child(div().text_size(12.5).font_medium().child(`${missingLead} is not installed any more. Choose another agent for C.A.T.`)))
      .child(this.agentList("lead"))
      .when(Boolean(this.lead) && this.lead !== "claude" && !missingLead, (el) => el.child(div().text_size(12.5).child(`These limits are only instructions in ${this.agentName(this.lead)}. It follows your own permission settings for it.`)))
      .child(label("Workers"))
      .when(Boolean(missingWorker), (el) => el.child(div().text_size(12.5).font_medium().child(`${missingWorker} is not installed any more. Choose another agent for workers.`)))
      .child(this.agentList("worker"));
  }

  switchRow(service) {
    const state = this.serviceState(service), locked = this.finishing();
    const seg = (text, on, value) => {
      const el = h_flex().id(`${service}-${text.toLowerCase()}`).h(28).px(12).items_center().rounded_full().bg(on ? C.main : C.card).text_color(on ? C.mainInk : C.charcoal)
        .text_size(13).font_medium().accessibility_label(text).child(text);
      return locked ? el.opacity(0.45) : el.cursor_pointer().on_click((_e, cx) => this.choose(service, value, cx));
    };
    return h_flex().id(`${service}-switch`).self_start().flex_none().p(3).gap(2).rounded_full().bg(C.soft)
      .child(seg("No", state === "off", false)).child(seg("Yes", state === "on", true));
  }

  /** The Test button: while a Finish runs it is locked (no on_click, looks disabled, a tooltip why); while the
   *  other service is being tested it looks disabled, says why in a tooltip, and a press is answered with that
   *  sentence (never silently ignored). */
  testButton(service) {
    const label = this.testing[service] ? "Testing…" : "Test";
    if (this.finishing()) {
      return pill(`${service}-test`, label, { bg: C.soft, fg: C.charcoal, height: 34 })
        .opacity(0.45).tooltip("Finish is running. Wait for it to finish.");
    }
    const other = this.otherTesting(service);
    const el = pill(`${service}-test`, label, { bg: C.soft, fg: C.charcoal, height: 34, onClick: (_e, cx) => cx.spawn(async (cx) => this.test(service, cx)) });
    return other ? el.opacity(0.45).tooltip(`${TITLES[this.active.service]} is being tested. Wait for it to finish.`) : el;
  }

  testedLine(service) {
    const t = this.tested[service];
    if (!t) return null;
    return div().id(`${service}-tested`).text_size(12.5).font_medium().child(t.sentence);
  }

  externalStep(service, connected, ownNote) {
    return v_flex().flex_none().gap(8)
      .child(note(connected))
      .child(pill(`${service}-own`, "Use a key of its own instead", { bg: C.soft, fg: C.charcoal, height: 34, onClick: (_e, cx) => { this.ownMode[service] = true; this.error = ""; cx.notify(); } }))
      .child(note(ownNote));
  }

  savedStep(service, cx) {
    // Read back by keys.py status: only a confirmed key file is called Saved.
    const confirmed = found()?.rights?.[service] !== false;
    const locked = this.finishing(); // Remove and Replace do nothing while Finish runs, and look disabled
    const action = (id, label, onClick) => pill(id, label, { bg: C.soft, fg: C.charcoal, height: 34, onClick })
      .when(locked, (el) => el.opacity(0.45));
    return v_flex().flex_none().gap(8)
      .child(note(confirmed ? "Saved." : "The key file is there, but Meoworc could not confirm that only you can read it. Replace or Remove it."))
      .child(h_flex().gap(8)
        .child(action(`${service}-replace`, "Replace", locked ? undefined : (_e, cx) => cx.spawn(async (cx) => {
          if (this.finishing()) return;
          await this.enqueue(service, async () => {
            this.clearService(service); this.replace[service] = true; this.tested[service] = null; this.error = "";
            await this.dropDraft(service, { quiet: true }); // a draft left by an older Test goes first
          });
          cx.notify();
        })))
        .child(action(`${service}-remove`, "Remove", locked ? undefined : (_e, cx) => cx.spawn(async (cx) => this.remove(service, cx)))));
  }

  /** What Jira or Slack needs on this computer, shown on the step whether it is off or on. */
  toolNotes(service) {
    if (!this.py) return [div().flex_none().text_size(12.5).font_medium().child(pythonMissingNote()), this.link(`${service}-py-link`, pythonLinkLabel(), PY_URL)];
    if (service === "jira" && tools()?.uvx === false) return [div().flex_none().text_size(12.5).font_medium().child("uvx is not installed. Jira needs it to start its helper."), this.link("jira-uvx-link", "Where to get uvx", UV_URL)];
    return [];
  }

  jiraStep(cx) {
    const state = this.serviceState("jira"), on = state === "on", mode = this.mode("jira");
    return v_flex().gap(10)
      .child(this.switchRow("jira"))
      .when(state === null && !this.loaded, (el) => el.child(note("Looking…")))
      .when(state === null && this.loaded, (el) => el.child(note("Meoworc could not look for a Jira connection. Choose No or Yes.")))
      .when(Boolean(this.draftProblem.jira), (el) => el.child(div().id("jira-draft-problem").text_size(12.5).font_medium().child(this.draftProblem.jira)))
      .when(state === "off", (el) => el.child(note(this.sources.jira === "own" ? "Jira is off. Its saved key is kept, so Yes works again later." : "Jira is off.")))
      .when(state === "off", (el) => el.child(this.feedbackBlock("jira", cx)))
      .when(on && mode === "external", (el) => el.child(this.externalStep("jira", "Connected through your OpenCode settings.", "A key of its own is then used instead of your OpenCode settings.")))
      .when(on && mode === "saved", (el) => el.child(this.savedStep("jira", cx)))
      .when(on && mode === "fields", (el) => el.child(v_flex().gap(8)
        .child(label("Site address"))
        .child(field(this.jiraUrl))
        .child(label("Email"))
        .child(field(this.jiraUser))
        .child(label("API token"))
        .child(field(this.jiraToken))
        .child(this.link("jira-token-link", "Where Atlassian makes API tokens", TOKEN_URL))
        .child(h_flex().flex_none().gap(10).items_center()
          .child(this.testButton("jira"))
          .when(Boolean(this.testedLine("jira")), (el) => el.child(this.testedLine("jira") ?? div())))))
      .children(this.toolNotes("jira"));
  }

  slackStep(cx) {
    const state = this.serviceState("slack"), on = state === "on", mode = this.mode("slack");
    return v_flex().gap(10)
      .child(this.switchRow("slack"))
      .when(state === null && !this.loaded, (el) => el.child(note("Looking…")))
      .when(state === null && this.loaded, (el) => el.child(note("Meoworc could not look for a Slack connection. Choose No or Yes.")))
      .when(Boolean(this.draftProblem.slack), (el) => el.child(div().id("slack-draft-problem").text_size(12.5).font_medium().child(this.draftProblem.slack)))
      .when(state === "off", (el) => el.child(note(this.sources.slack === "own" ? "Slack is off. Its saved key is kept, so Yes works again later." : "Slack is off.")))
      .when(state === "off", (el) => el.child(this.feedbackBlock("slack", cx)))
      .when(on && mode === "external", (el) => el.child(this.externalStep("slack", "Connected through slack-watch.", "A key of its own is then used instead; the channels, routing and the one channel that may be sent to stay behind.")))
      .when(on && mode === "saved", (el) => el.child(this.savedStep("slack", cx)))
      .when(on && mode === "fields", (el) => el.child(v_flex().gap(8)
        .child(label("User token"))
        .child(field(this.slackToken))
        .child(label("Words to watch for (optional)"))
        .child(field(this.slackWords))
        .child(note("It needs search:read, the history and read permissions of the channels you watch, usergroups:read and users:read."))
        .child(note("If this is a work Slack, check that its rules allow this."))
        .child(h_flex().flex_none().gap(10).items_center()
          .child(this.testButton("slack"))
          .when(Boolean(this.testedLine("slack")), (el) => el.child(this.testedLine("slack") ?? div())))))
      .children(this.toolNotes("slack"));
  }

  render(cx) {
    if (this.after) {
      this.firstBox.typing.begin();
      return v_flex().size_full().min_h(0).p(22).gap(12).rounded(22).bg(C.card).text_color(C.charcoal)
        .child(v_flex().id("setup-body").flex_1().min_h(0).overflow_y_scrollbar().mode("hover")
          .child(startSteps({
            mode: "after", box: this.firstBox, error: this.startError, busy: this.busySend, install: this.after === "install",
            onSend: (_e, cx) => cx.spawn(async (cx) => this.sendFirst(cx)),
            onLater: () => this.later(),
          })));
    }
    const step = STEPS[this.step];
    const body = step === "folder" ? this.folderStep(cx) : step === "agents" ? this.agentsStep(cx) : step === "jira" ? this.jiraStep(cx) : this.slackStep(cx);
    const last = this.step === STEPS.length - 1;
    return v_flex().size_full().min_h(0).p(22).gap(12).rounded(22).bg(C.card).text_color(C.charcoal)
      .child(h_flex().flex_none().items_center().gap(10)
        .child(div().flex_1().text_size(20).font_semibold().child("Set up Meoworc"))
        .child(div().flex_none().text_size(12).text_color(C.label).child(`${this.step + 1} of 4 · ${TITLES[step]}`)))
      .when(Boolean(this.git), (el) => el.child(div().id("setup-git").flex_none().text_size(12.5).font_medium().child(this.git)))
      .when(Boolean(this.arm), (el) => el.child(div().id("setup-arm").flex_none().text_size(12.5).font_medium().child(this.arm)))
      .when(Boolean(this.wsl), (el) => el.child(div().id("setup-wsl").flex_none().text_size(12.5).font_medium().child(this.wsl)))
      .child(v_flex().id("setup-body").flex_1().min_h(0).gap(10).overflow_y_scrollbar().mode("hover").child(body))
      .when(Boolean(this.error), (el) => el.child(div().id("setup-error").flex_none().text_size(12.5).font_medium().child(this.error)))
      .child(h_flex().flex_none().justify_between().gap(8)
        .child(pill("setup-cancel", "Cancel", { bg: C.soft, fg: C.charcoal, onClick: () => this.cancel() }))
        .child(h_flex().flex_none().gap(8)
          .when(this.step > 0, (el) => el.child(pill("setup-back", "Back", { bg: C.soft, fg: C.charcoal, onClick: (_e, cx) => { this.step -= 1; this.error = ""; cx.notify(); } })))
          .child(pill("setup-next", last ? (this.state.activity === "finish" ? "Finishing…" : "Finish") : "Next", {
            bg: C.charcoal, fg: C.card, hover: C.primaryHover,
            onClick: (_e, cx) => { if (last) cx.spawn(async (cx) => this.finish(cx)); else { this.step += 1; this.error = ""; cx.notify(); } },
          }))));
  }
}
