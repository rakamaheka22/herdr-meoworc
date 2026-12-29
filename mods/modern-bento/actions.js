// What the Inbox's buttons do. Disk and Herdr come in as `io`, so Node can test the rules.
import { agentFor, canStart, parseCard, withAnswer, withStarted } from "./cards-model.js";

const CHANGED = "This card changed just now. Look again before you choose.";

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

function firstMessage(worker, folder) {
  return `${worker.task}

Before you start, read these if they exist:
- ${folder}/Projects/${worker.name}.md (this project)
- ${folder}/Preferences.md (how the person likes to work)

You work for a coordinator. When you finish, or need a decision you should not make alone, report to it with:
sh ${quoted(`${folder}/report.sh`)} <<'REPORT'
${worker.name}: what happened or what you need
REPORT
Then wait. Do not write in ${folder} yourself.`;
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
      throw new Error(`This is saved in the card, but the coordinator could not be told: ${e.message}`);
    }
    io.nudge();
  }

  async function answer(card, text) {
    if (!text.trim()) throw new Error("The answer is empty.");
    await close(card, (t) => withAnswer(t, text, io.now()));
    await finish(card, (place) => `Inbox answer to ${which(card, place)}: ${text}`);
  }

  return {
    answer,

    async dismiss(card) {
      await close(card, (t) => withAnswer(t, "dismissed", io.now()));
      await finish(card, (place) => `The person dismissed ${which(card, place)}. Do not go on with it.`);
    },

    /** Opens a plan's workers. Marking the card comes first, so a second click finds it taken. */
    async start(shown) {
      const card = parseCard(shown.name, shown.text);
      const check = () => { const may = canStart(card, io.running()); if (!may.ok) throw new Error(may.reason); };
      check();
      for (const w of card.workers) {
        if (!(await io.isFolder(w.folder))) throw new Error(`There is no folder at ${w.folder}.`);
      }
      const known = await io.agents();
      const argv = card.workers.map((w) => agentFor(w.agent, known).run);
      check(); // again, and with nothing awaited before the places are taken: another plan may have started
      const release = io.reserve(card.workers.length);
      const opened = [], failed = [];
      let reason = "", marked;
      try {
        await close(shown, (t) => (marked = withStarted(t, io.now())));
        for (const [i, w] of card.workers.entries()) {
          try {
            const terminal = await io.newTab({ name: w.name, folder: w.folder, argv: argv[i], task: firstMessage(w, io.folder), focus: false }, release);
            opened.push(`${w.name} (${terminal})`);
          } catch (e) { failed.push(w.name); reason ||= e.message; }
        }
      } finally { release(); }
      if (!opened.length) {
        await io.write(card.name, shown.text, marked); // so that Start can be pressed again
        throw new Error(`Nothing was opened: ${reason}`);
      }
      await finish(card, () => [
        `The person started your plan "${card.title}".`,
        opened.length ? `Workers: ${opened.join(", ")}.` : "",
        failed.length ? `These could not be opened: ${failed.join(", ")}.` : "",
      ].filter(Boolean).join(" "));
      return { failed, reason };
    },
  };
}
