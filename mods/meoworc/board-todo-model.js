// The Board's card when Jira is off: what waits for the person in the Inbox, and the pull requests that ask
// for their review. The counting is the sidebar badge's rule; the order and the five shown are here.
// No imports from Herdr, so Node can test it.
import { inboxItems } from "./cards-model.js";

export const TODO_LIMIT = 5;

/** A number for a tab only when it is known: null while loading, failed or answered without it. */
export const knownNumber = (value) => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** The tab's words: "Inbox (3)", or "Inbox" when the number is not known yet. Never "(0)" for unknown. */
export const tabLabel = (name, count) => (knownNumber(count) === null ? name : `${name} (${count})`);

/** What still waits for the person: the same rule as the Inbox badge in the sidebar and the Inbox page.
 *  Open cards (plans, questions, to send, done...) and agents waiting for the person; new Jira tickets and
 *  Slack mentions when those services are on (their lists are empty when off). */
export function inboxWaiting({ cards = [], agents = [], tickets = [], mentions = [] } = {}) {
  return [...inboxItems(cards, agents), ...tickets, ...mentions];
}

/** Newest first by the item's own time (`created`); an item without a known time comes last.
 *  Equal times keep the order they were given in. */
export function newestFirst(items = []) {
  const when = (item) => (typeof item?.created === "number" && Number.isFinite(item.created) ? item.created : null);
  return items.map((item, i) => ({ item, i, at: when(item) }))
    .sort((a, b) => (a.at === null) - (b.at === null) || (a.at !== null && b.at !== null && a.at !== b.at ? b.at - a.at : a.i - b.i))
    .map((x) => x.item);
}

/** The first five of a list, in its order. */
export const firstFive = (items = [], limit = TODO_LIMIT) => items.slice(0, Math.max(0, limit));

/** The Inbox tab: the whole number that waits, and the five newest, newest first. */
export function inboxTodo(parts) {
  const all = inboxWaiting(parts);
  return { count: all.length, items: firstFive(newestFirst(all)) };
}

/** Whether every list the Inbox badge's rule reads has answered: the notes folder, and each service that is on.
 *  While loading or after a failure without a list, the number is not known. */
export function inboxKnown({ cardsState, jiraOn = true, slackOn = true, tickets, slack } = {}) {
  if (cardsState !== "ready") return false;
  if (jiraOn && !tickets?.lists) return false;
  if (slackOn && !slack?.lists) return false;
  return true;
}

/** The Pull requests tab: the whole number (the page's `total`, not just what it loaded), and the first five in
 *  the page's order. No list at all: no number and no rows. */
export function reviewList(list, limit = TODO_LIMIT) {
  if (!list) return { count: null, items: [] };
  return { count: knownNumber(list.total), items: firstFive(list.items ?? [], limit) };
}

/** The number for the Pull requests tab: the sidebar badge's number (review-requested:@me), or the page's own
 *  whole number when its list answered. Null when neither is known. */
export function reviewCount({ waiting, review } = {}) {
  return knownNumber(waiting) ?? knownNumber(review?.total);
}

/** The kind of an Inbox item, as the Inbox page names it. */
export function kindLabel(item) {
  if (item?.broken) return "Cannot read";
  const kind = item?.kind;
  if (kind === "comment" || kind === "reply") return "To send";
  if (kind === "plan") return "Plan";
  if (kind === "question") return "Question";
  if (kind === "jira") return "Jira";
  if (kind === "slack" || kind === "watched") return kind === "watched" ? "Watched" : "Slack";
  if (kind === "waiting") return "Waiting";
  if (kind === "done") return "Done";
  return kind ? String(kind) : "Item";
}
