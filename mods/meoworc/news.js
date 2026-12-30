// What is new for the person. No imports, so Node can test it.
// Kept on disk: ids, statuses and times. Never a title, a name or a text.

const DAY = 86_400_000;
const KEEP = 90 * DAY; // for tickets that a list too long to load whole left out

/** What is known of the person's tickets after a load. `complete`: the list held all of them.
 *  Gives the same object when nothing changed, so that nothing is written. */
export function jiraNews(known, tickets, { now, complete }) {
  const before = known?.tickets ?? {}, after = {};
  let changed = !known || known.complete !== complete;
  for (const { key, status } of tickets) {
    const old = before[key];
    let next = old;
    if (!old) next = { status, seen: now, ...(known && { what: known.complete && complete ? "new" : "updated", at: now }) };
    else if (old.status !== status) {
      const { was = old.status, what, at, ...rest } = old;
      const back = what !== "new" && was === status;
      next = { ...rest, status, seen: now, ...(what === "new" ? { what, at } : back ? {} : { what: "moved", was, at: now }) };
    } else if (now - old.seen > DAY) next = { ...old, seen: now };
    after[key] = next;
    changed ||= next !== old;
  }
  for (const [key, old] of Object.entries(before)) {
    if (after[key]) continue;
    if (complete || now - old.seen > KEEP) changed = true;
    else after[key] = old;
  }
  return changed ? { complete, tickets: after } : known;
}

/** Takes a ticket's news away. */
export function jiraDone(known, key) {
  const old = known?.tickets?.[key];
  if (!old) return known;
  return { ...known, tickets: { ...known.tickets, [key]: { status: old.status, seen: old.seen } } };
}

/** The news as entries for the Inbox. */
export const jiraItems = (known, tickets) => tickets.flatMap((ticket) => {
  const k = known?.tickets?.[ticket.key];
  return k?.what ? [{ kind: "jira", key: `jira:${ticket.key}`, created: k.at, what: k.what, was: k.was, ticket }] : [];
});

/** Remembers that a thread is dealt with, up to its newest message. */
export function slackDone(known, item, now) {
  const kept = Object.entries(known ?? {}).filter(([, done]) => now - done.when < 7 * DAY);
  return { ...Object.fromEntries(kept), [item.key]: { upTo: item.at, when: now } };
}
export const slackItems = (known, list, kind) =>
  list.filter((i) => !(known?.[i.key]?.upTo >= i.at)).map((slack) => ({ kind, key: `${kind}:${slack.key}`, created: slack.at, slack }));

/** What the Inbox says about its feeds: how old the oldest list is, and what went wrong. One that is
 *  not connected is left out, unless its own filter is open. */
export function outsideState(states, own) {
  const used = states.filter((s) => own || !/ is not connected\./.test(s.problem ?? ""));
  const times = used.flatMap((s) => Object.values(s.asOf ?? {}));
  return {
    count: used.length, loading: used.some((s) => s.loading), asOf: times.length ? Math.min(...times) : null,
    says: used.flatMap((s) => [s.problem, own && s.note]).filter(Boolean),
  };
}

const two = (n) => String(n).padStart(2, "0");
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };

/** On which day each item reached the Inbox: {key: day}, for 31 days. `items`: [{key, at}].
 *  Gives the same object when nothing is new. Keys, so that two windows count an item once. */
export function arrived(known, items, now) {
  const oldest = dayOf(now - 31 * DAY), fresh = items.filter((i) => !(known && Object.hasOwn(known, i.key)) && dayOf(i.at) >= oldest);
  if (!fresh.length) return known;
  return Object.fromEntries([...Object.entries(known ?? {}).filter(([, day]) => day >= oldest), ...fresh.map((i) => [i.key, dayOf(i.at)])]);
}
