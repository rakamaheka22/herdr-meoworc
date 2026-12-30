// The names the person sees. No imports, so Node can test it. Ids, files and the agents' rules keep "coordinator".

export const LEAD = "C.A.T";
export const LEAD_TITLE = `${LEAD} — Coordinated Agent Taskmaster`;

/** The pages, in the order of the menu. */
export const PAGES = [["board", "Board"], ["stats", "Statistics"], ["inbox", "Inbox"], ["pr", "Pull requests"], ["issue", "Issues"], ["kanban", "Tasks"]];

/** Who a card is from, as shown. */
export const shownFrom = (from) => (/^coordinator$/i.test(from) ? LEAD : from);

/** The picture of the worker in a terminal: picked as if at random, but always the same for one address. Addresses count up;
 *  each five in a row get the five pictures in an order of their own, so workers opened together differ. */
export function faceOf(address, lead) {
  if (!address) return null;
  if (address === lead) return "cat";
  const n = parseInt(address.replace(/^(?:.*\/)?t/, ""), 36) || 0, left = [1, 2, 3, 4, 5];
  let seed = Math.floor(n / 5) + 1, pick;
  for (let i = 0; i <= n % 5; i++) {
    seed = (seed * 48271) % 2147483647;
    [pick] = left.splice(Math.floor((seed / 2147483647) * 1e4) % left.length, 1);
  }
  return `worker-${pick}`;
}
