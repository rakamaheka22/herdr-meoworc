// What the Inbox's buttons do. Disk and Herdr come in as `io`, so Node can test the rules.
import { canStart, parseCard, withAnswer, withStarted } from "./cards-model.js";

const CHANGED = "This card changed just now. Look again before you choose.";

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

function firstMessage(worker, folder) {
  return `${worker.task}

Before you start, read these if they exist:
- ${folder}/Projects/${worker.name}.md (this project)
- ${folder}/Preferences.md (how the person likes to work)

You work for a coordinator. When you finish, or need a decision you should not make alone, report to it with:
sh ${quoted(`${folder}/report.sh`)} "${worker.name}: what happened or what you need"
Then wait. Do not write in ${folder} yourself.`;
}

/** Names a card so the coordinator knows whom to tell and where to read it again. */
const which = (card) => `"${card.title}" (${card.from ? `asked by ${card.from}, ` : ""}Inbox/Archive/${card.name})`;

export function makeActions(io) {
  /** Closes the card, but only if it still is what the person saw. Throws otherwise. */
  async function close(card, change) {
    if ((await io.read(card.name)) !== card.text) throw new Error(CHANGED);
    const next = change(card.text);
    try { await io.write(card.name, next, card.text); } catch { throw new Error(CHANGED); }
  }

  /** The choice is already saved by now: a failure here must not look like "try again". */
  async function finish(card, message) {
    try { await io.archive(card.name); } catch { /* it stays in Inbox, marked, and is not listed */ }
    try { await io.send(message); } catch { await io.leave(message); }
  }

  async function answer(card, text) {
    if (!text.trim()) throw new Error("The answer is empty.");
    await close(card, (t) => withAnswer(t, text, io.now()));
    await finish(card, `Inbox answer to ${which(card)}: ${text}`);
  }

  return {
    answer,

    async dismiss(card) {
      await close(card, (t) => withAnswer(t, "dismissed", io.now()));
      await finish(card, `The person dismissed ${which(card)}. Do not go on with it.`);
    },

    /** Opens a plan's workers. Marking the card comes first, so a second click finds it taken. */
    async start(shown) {
      const card = parseCard(shown.name, shown.text);
      const may = canStart(card, io.running());
      if (!may.ok) throw new Error(may.reason);
      for (const w of card.workers) {
        if (!(await io.isFolder(w.folder))) throw new Error(`There is no folder at ${w.folder}.`);
      }
      await close(shown, (t) => withStarted(t, io.now()));

      const opened = [], failed = [];
      for (const w of card.workers) {
        try {
          const terminal = await io.newTab({ name: w.name, folder: w.folder, argv: [w.agent], task: firstMessage(w, io.folder), focus: false });
          opened.push(`${w.name} (${terminal})`);
        } catch { failed.push(w.name); }
      }
      await finish(card, [
        `The person started your plan "${card.title}".`,
        opened.length ? `Workers: ${opened.join(", ")}.` : "",
        failed.length ? `These could not be opened: ${failed.join(", ")}.` : "",
      ].filter(Boolean).join(" "));
      return { failed };
    },
  };
}
