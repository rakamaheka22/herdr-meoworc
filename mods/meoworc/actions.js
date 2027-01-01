// What the Inbox's buttons do. Disk and Herdr come in as `io`, so Node can test the rules.
import { LEAD } from "./names.js";
import { agentFor, canStart, DEFAULT_AGENT, parseCard, withAnswer, withoutSending, withSending, withStarted } from "./cards-model.js";
import { offSentence } from "./setup-model.js";

const CHANGED = "This card changed just now. Look again before you choose.";

const ONWAY = 60_000; // ms in which a text may still be on its way

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`; // Git Bash's single quotes
const psQuoted = (text) => `'${text.replaceAll("'", "''")}'`; // PowerShell's single quotes

function firstMessage(worker, folder, card) {
  const report = `sh ${quoted(`${folder}/report.sh`)}`;
  return `${worker.task}

Before you start, read these if they exist:
- ${folder}/Projects/${worker.name}.md (this project)
- ${folder}/Preferences.md (how the person likes to work)

Split your task into steps, and show the person how far you are. Each task you give to a sub-agent is a step
too. Run this at the start with 0, after each step, and again when the number of steps changes. More work later is counted anew:
sh ${quoted(`${folder}/progress.sh`)} <steps done> <steps in all>

You work for a coordinator. When all of your task is finished, tell it with:
${report} done ${quoted(card.name)} ${card.workers.length} <<'REPORT'
${worker.name}: what you did and how you checked it
REPORT
When something stops you, or you need a decision you should not make alone, ask it with:
${report} <<'REPORT'
${worker.name}: what you need
REPORT
Then wait. Do not write in ${folder} yourself${worker.writes ? ", except for that report" : ""}.`;
}

/** The same brief on Windows, where agents run in Git Bash or in PowerShell (Git for Windows' sh is not on PATH).
 *  Free text goes through a file there. `windows`: { sh }, the shell that was found. */
function firstMessageWindows(worker, folder, card, sh) {
  const report = `${folder}/report.sh`, progress = `${folder}/progress.sh`;
  return `${worker.task}

Before you start, read these if they exist:
- ${folder}/Projects/${worker.name}.md (this project)
- ${folder}/Preferences.md (how the person likes to work)

Split your task into steps, and show the person how far you are. Each task you give to a sub-agent is a step
too. Run this at the start with 0, after each step, and again when the number of steps changes. More work later is counted anew:
  Git Bash: sh ${quoted(progress)} <steps done> <steps in all>
  PowerShell: & ${psQuoted(sh)} ${psQuoted(progress)} <steps done> <steps in all>

You work for a coordinator. When all of your task is finished, tell it with:
  Git Bash: sh ${quoted(report)} done ${quoted(card.name)} ${card.workers.length} <<'REPORT'
${worker.name}: what you did and how you checked it
REPORT
  PowerShell: write your report in a file of its own, such as report.txt in your project folder (where your shell starts), then run:
  & ${psQuoted(sh)} ${psQuoted(report)} done ${psQuoted(card.name)} ${card.workers.length} --file 'report.txt'
When something stops you, or you need a decision you should not make alone, ask it with:
  Git Bash: sh ${quoted(report)} <<'REPORT'
${worker.name}: what you need
REPORT
  PowerShell: write your question in a file of its own, such as report.txt in your project folder (where your shell starts), then run:
  & ${psQuoted(sh)} ${psQuoted(report)} --file 'report.txt'
Then wait. Do not write in ${folder} yourself${worker.writes ? ", except for that report" : ""}.`;
}

/** Names a card so the coordinator knows whom to tell and where to read it again. */
const which = (card, place) => `"${card.title}" (${card.from ? `asked by ${card.from}, ` : ""}${place})`;

export function makeActions(io) {
  /** Closes the card, but only if it still is what the person saw. Throws otherwise. */
  async function close(card, change) {
    if ((await io.read(card.name)) !== card.text) throw new Error(CHANGED);
    const next = change(card.text);
    try { await io.write(card.name, next, card.text); } catch (e) {
      const same = (await io.read(card.name).catch(() => card.text)) === card.text;
      throw new Error(same ? `The card could not be saved: ${e.message}` : CHANGED);
    }
  }

  /** Files the card, saves the message, and only then tells the coordinator to look, so none is lost
   *  or doubled. `message` is given where the card is now. */
  async function finish(card, message) {
    let place = `Inbox/${card.name}`; // if it cannot be filed it stays there, marked, and is not listed
    try { place = `Inbox/Archive/${await io.archive(card.name)}`; } catch { /* said above */ }
    try { await io.leave(message(place)); } catch (e) {
      throw new Error(`This is saved in the card, but ${LEAD} could not be told: ${e.message}`);
    }
    io.nudge();
  }

  async function answer(card, text) {
    if (!text.trim()) throw new Error("The answer is empty.");
    idle(card);
    await close(card, (t) => withAnswer(t, text, io.now()));
    await finish(card, (place) => `Inbox answer to ${which(card, place)}: ${text}`);
  }

  const sent = (card, text) => finishSent({ ...card, text }, "sent", (what) => `The person sent ${what}.`);
  /** While a text is on its way, or that is not certain, only Send again and It arrived may close its card. */
  const idle = (card) => { if (parseCard(card.name, card.text).sending) throw new Error("This text is being sent, or may have arrived."); };
  async function finishSent(card, word, message) {
    await close(card, (t) => withAnswer(t, word, io.now()));
    await finish(card, (place) => message(which(card, place)));
  }

  /** Posts a card's text, at most once. The mark comes first, so another press or window finds it. */
  async function send(shown) {
    const card = parseCard(shown.name, shown.text);
    if (card.kind !== "comment" && card.kind !== "reply" && !(card.kind === "done" && card.investigation)) throw new Error("This card has no text to send.");
    const now = io.services?.();
    if (card.kind === "reply" && now?.slack === false) throw new Error(offSentence("slack"));
    if ((card.kind === "comment" || (card.kind === "done" && card.investigation)) && now?.jira === false) throw new Error(offSentence("jira"));
    let marked;
    await close(shown, (t) => (marked = withSending(t, io.now())));
    const r = await io.post(card).catch((e) => ({ ok: false, sure: false, detail: e.message }));
    if (r.ok) return sent(card, marked).catch((e) => { throw new Error(`It was sent, but its card could not be filed. ${e.message}`); });
    if (!r.sure) throw new Error("It is not certain that this arrived. Look there before you send it again.");
    await io.write(card.name, shown.text, marked); // so that Send can be pressed again
    throw new Error(`Not sent: ${r.detail || "no reason was given."}`);
  }

  return {
    answer, send,

    /** For a text whose sending ended unclear: the person looked, and it did not arrive. */
    async again(card) {
      if (io.now() - (card.sending ?? 0) < ONWAY) throw new Error("Wait a minute: it may still be on its way.");
      const text = withoutSending(card.text);
      await close(card, () => text);
      await send({ ...card, text });
    },
    /** The person looked, and it did arrive. */
    async arrived(card) {
      if (!card.sending) throw new Error("This was not sent yet.");
      await sent(card, card.text);
    },
    copied: (card) => finishSent(card, "copied", (what) => `The person copied ${what} and sends it themselves.`),

    async dismiss(card) {
      idle(card);
      await close(card, (t) => withAnswer(t, "dismissed", io.now()));
      await finish(card, (place) => `The person dismissed ${which(card, place)}. Do not go on with it.`);
    },

    /** Opens a plan's workers. Marking the card comes first, so a second click finds it taken. */
    async start(shown) {
      const read = parseCard(shown.name, shown.text, io.worker?.() ?? DEFAULT_AGENT), card = io.prepare?.(read) ?? read;
      const check = () => { const may = canStart(card, io.running()); if (!may.ok) throw new Error(may.reason); };
      check();
      for (const w of card.workers) {
        if (!(await io.isFolder(w.folder))) throw new Error(`There is no folder at ${w.folder}.`);
      }
      await io.refresh(); // the workers are told to use the folder's scripts as they are now
      const known = await io.agents();
      const argv = card.workers.map((w) => agentFor(w.agent, known).run);
      check(); // again, and with nothing awaited before the places are taken: another plan may have started
      const release = io.reserve(card.workers.length);
      const opened = [], failed = [];
      const windows = typeof io.windows === "function" ? await io.windows() : (io.windows ?? null);
      let reason = "", marked;
      try {
        await close(shown, (t) => (marked = withStarted(t, io.now())));
        for (const [i, w] of card.workers.entries()) {
          try {
            const task = windows ? firstMessageWindows(w, io.folder, card, windows.sh) : firstMessage(w, io.folder, card);
            const terminal = await io.newTab({ name: w.name, folder: w.folder, argv: argv[i], task, focus: false }, release);
            opened.push(`${w.name} (${terminal})`);
          } catch (e) { failed.push(w.name); reason ||= e.message; }
        }
      } finally { release(); }
      if (!opened.length) {
        await io.write(card.name, shown.text, marked); // so that Start can be pressed again
        throw new Error(`Nothing was opened: ${reason}`);
      }
      io.started?.(card);
      await finish(card, () => [
        `The person started your plan "${card.title}".`,
        opened.length ? `Workers: ${opened.join(", ")}.` : "",
        failed.length ? `These could not be opened: ${failed.join(", ")}.` : "",
      ].filter(Boolean).join(" "));
      return { failed, reason };
    },
  };
}
