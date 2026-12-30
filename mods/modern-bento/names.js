// The names the person sees. No imports, so Node can test it. Ids, files and the agents' rules keep "coordinator".

export const LEAD = "J.A.R.V.I.S";

/** The pages, in the order of the menu. */
export const PAGES = [["board", "Board"], ["stats", "Overview"], ["inbox", "Inbox"], ["pr", "Pull requests"], ["issue", "Issues"], ["kanban", "Tasks"]];

/** Who a card is from, as shown. */
export const shownFrom = (from) => (/^coordinator$/i.test(from) ? LEAD : from);
