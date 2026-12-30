// Remembers on which day an item from Jira or Slack reached the Inbox: ids and days only.
import { setShared, shared } from "herdr";
import { arrived } from "./news.js";

const ARRIVALS = "modern-bento.arrivals";
export const arrivals = () => shared(ARRIVALS) ?? {};

export function countArrivals(items) {
  const known = shared(ARRIVALS) ?? null, next = arrived(known, items, Date.now());
  if (next !== known) setShared(ARRIVALS, next);
}
