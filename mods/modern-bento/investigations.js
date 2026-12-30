// The approvals from Investigate, and starting RCA Agent once the coordinator's plan is there.
import { checking, exec, notify, setShared, shared } from "herdr";
import { cardActions, harness, openFile } from "./harness.js";
import { approvalOf, approve, KEEP, nextStart, RCA, reportPath } from "./investigation-model.js";

const KEY = "modern-bento.investigations", SPACE = "modern-bento.space";
export const approvals = () => (Array.isArray(shared(KEY)) ? shared(KEY) : []);
export const lastSpace = () => shared(SPACE) ?? "";
const change = (id, more) => setShared(KEY, approvals().map((a) => (a.id === id ? { ...a, ...more } : a)));

/** Remembers one press, before the coordinator is asked. */
export function addApproval(press) {
  const a = approve({ ...press, now: Date.now() });
  if (a.space) setShared(SPACE, a.space);
  setShared(KEY, [...approvals().filter((o) => o.id !== a.id && a.at - o.at < KEEP), a]);
  return a;
}
export const dropApproval = (id) => setShared(KEY, approvals().filter((a) => a.id !== id));
export const resultOf = (card) => (card.kind === "done" ? approvalOf(card, approvals()) : null);
/** Why a plan did not start by itself, or null. */
export const problemOf = (card) => (card.kind === "plan" ? approvalOf(card, approvals())?.problem ?? null : null);

/** Shows the report. Throws a sentence when there is none. */
export async function openReport(a) {
  const path = reportPath(harness().folder, a);
  if ((await exec("test", ["-f", path])).code !== 0) throw new Error(`There is no report at ${path}.`);
  await openFile(path);
}

let busy = false;
/** Call from a timer, with the cards there are. */
export async function startApproved(cards) {
  if (busy || checking() || !harness()) return;
  const card = nextStart(cards, approvals(), Date.now());
  if (!card) return;
  busy = true;
  const { id, key } = approvalOf(card, approvals());
  change(id, { tried: true }); // before anything is awaited: it may start only once
  try {
    const { failed, reason } = await cardActions().start(card);
    if (failed.length) throw new Error(reason);
    notify({ title: `${RCA} started`, body: key });
  } catch (e) {
    if (!approvals().find((a) => a.id === id)?.started) change(id, { problem: `It did not start by itself: ${e.message}` });
  } finally { busy = false; }
}
