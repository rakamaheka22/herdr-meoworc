// The only file that runs usage.py, which counts what the coding agents recorded on this computer.
import { agents, appHome, panes, readTextFile, terminals } from "herdr";
import { crewRows } from "./crew.js";
import { sharedFeed, SharedView } from "./shared-feed.js";
import { harness } from "./harness.js";
import { readPrices, usageProblem } from "./stats-model.js";
import { runPython, slash } from "./platform.js";

const folder = () => slash(`${appHome()}/data/meoworc/usage`);

async function load() {
  const [shipped, own] = await Promise.all([readTextFile(`${appHome()}/mods/meoworc/prices.json`), readTextFile(`${appHome()}/meoworc-prices.json`)]);
  const { models, problem } = readPrices(JSON.parse(shipped), own);
  let data;
  try {
    const at = harness()?.folder;
    data = JSON.parse((await runPython([slash(`${appHome()}/mods/meoworc/usage.py`), "load", folder(), ...(at ? [at] : [])], { timeout: 50_000 })).stdout);
  } catch (e) {
    data = e instanceof Error ? e : new Error(String(e));
  }
  const failed = usageProblem(data);
  return { lists: failed ? {} : { usage: { data, models } }, problem: failed ?? problem };
}

/** The counted usage, one shared feed for the sidebar, the Board, Statistics and the worker panel: loaded at
 *  most once per 5 minutes (shared-feed's EVERY), never during `herdr-app check`, and never by a view whose
 *  `wanted()` is false (the sidebar's is: some agent runs now). lists.usage = {data, models}. */
export const usageFeed = (cx, { wanted = () => true, service = () => true } = {}) => new SharedView(cx, sharedFeed("usage", load), { wanted, service });

const KEYS = { claude: "claude-code" }; // Herdr's names for programs, where they differ from ours

/** The agents that run on this computer now, to find their sessions. */
export function liveAgents() {
  const rows = new Map(crewRows().filter((r) => r.address).map((r) => [r.address, r]));
  const own = new Set(), out = [];
  const add = (address, program, title, cwd) => {
    if (!program?.agent || address.includes("/") || own.has(address)) return;
    own.add(address);
    const name = rows.get(address)?.name;
    out.push({ agent: KEYS[program.key] ?? program.key, label: program.name, address, title: title ?? "", cwd: cwd ?? null, name: name === program.name || name === address ? null : name });
  };
  for (const a of agents()) add(a.address, a.program, a.title, panes().find((p) => p.pane === a.pane)?.cwd);
  for (const t of terminals()) if (t.state === "live" && t.status) add(t.address, t.program, t.title, t.cwd);
  return out;
}
