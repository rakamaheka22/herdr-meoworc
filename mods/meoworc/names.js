// The names the person sees. No imports, so Node can test it. Ids, files and the agents' rules keep "coordinator".

export const LEAD = "C.A.T";
export const LEAD_TITLE = `${LEAD} — Coordinated Agent Taskmaster`;

/** The pages, in the order of the menu. */
export const PAGES = [["board", "Board"], ["stats", "Statistics"], ["inbox", "Inbox"], ["pr", "Pull requests"], ["issue", "Issues"], ["kanban", "Tasks"]];

/** Who a card is from, as shown. */
export const shownFrom = (from) => (/^coordinator$/i.test(from) ? LEAD : from);

/** The worker photos beside C.A.T's cat.jpg: worker-1.jpg .. worker-10.jpg. The one place the count lives. */
export const WORKER_PHOTOS = 10;
/** The original worker photos, in order: the list everyone had before own photos (and "Back to the original
 *  photos" in Appearance gives again). */
export const ORIGINAL_PHOTOS = Array.from({ length: WORKER_PHOTOS }, (_x, i) => `worker-${i + 1}`);

/** The picture of the worker in a terminal, from `photos` (the person's list; the original ten when none is
 *  given): picked as if at random, but always the same for one address while the list stays the same. Addresses
 *  count up; each `photos.length` in a row get all of them in an order of their own, so neighbours differ as
 *  long as there are enough photos. With the original ten this is exactly the choice of 1.4.0 and before. */
export function faceFrom(address, photos, lead) {
  if (!address) return null;
  if (address === lead) return "cat";
  const list = Array.isArray(photos) && photos.length ? photos : ORIGINAL_PHOTOS;
  const size = list.length, left = list.slice();
  const n = Math.max(0, parseInt(address.replace(/^(?:.*\/)?t/, ""), 36) || 0);
  let seed = Math.floor(n / size) + 1, pick;
  for (let i = 0; i <= n % size; i++) {
    seed = (seed * 48271) % 2147483647;
    [pick] = left.splice(Math.floor((seed / 2147483647) * 1e4) % left.length, 1);
  }
  return pick;
}

/** The picture of the worker in a terminal with the original ten photos. */
export const faceOf = (address, lead) => faceFrom(address, ORIGINAL_PHOTOS, lead);
