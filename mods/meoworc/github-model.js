// GitHub's answers as lists for the pages. No imports, so Node can test it.

const QUIET = 30 * 86_400_000; // ms without an update

const search = (name, query) =>
  `${name}: search(query: "is:open archived:false ${query}", type: ISSUE, first: 50) { issueCount nodes { ...f } }`;
const COMMON = "id number title url updatedAt author { login } repository { nameWithOwner }";

// Only ever queries: nothing here changes anything on GitHub.
export const PULLS = `query {
  ${search("review", "is:pr review-requested:@me sort:updated-asc")}
  ${search("mine", "is:pr author:@me")}
}
fragment f on PullRequest { ${COMMON} isDraft additions deletions reviewDecision mergeable
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }`;

/** For the Board: all the person's open pull requests, drafts too. */
export const MINE = `query { ${search("mine", "is:pr author:@me sort:updated-desc")} }
fragment f on PullRequest { ${COMMON} isDraft reviewDecision labels(first: 10) { nodes { name color } } latestReviews(first: 20) { nodes { state } } }`;

/** The quiet ones are asked for by date: among the 50 newest there may be none. */
export const issues = (now, before = new Date(now - QUIET).toISOString().replace(/\.\d+/, "")) => `query {
  ${search("assigned", "is:issue assignee:@me")}
  ${search("created", "is:issue author:@me")}
  ${search("quietAssigned", `is:issue assignee:@me updated:<${before} sort:updated-asc`)}
  ${search("quietCreated", `is:issue author:@me updated:<${before} sort:updated-asc`)}
}
fragment f on Issue { ${COMMON} body comments { totalCount } labels(first: 5) { nodes { name } } }`;

/** For the sidebar's badge. It loads by itself, as a page is not built before it is first shown. */
export const WAITING = 'query { review: search(query: "is:open archived:false is:pr review-requested:@me", type: ISSUE) { issueCount } }';
export const readWaiting = (data) => (data?.review ? { waiting: data.review.issueCount } : {});

/** In the order they need the person. */
export const STATES = ["changes", "failing", "conflict", "approved", "waiting", "open"];

function pullState(p) {
  const checks = p.commits?.nodes?.[0]?.commit?.statusCheckRollup?.state;
  if (p.reviewDecision === "CHANGES_REQUESTED") return "changes";
  if (checks === "FAILURE" || checks === "ERROR") return "failing";
  if (p.mergeable === "CONFLICTING") return "conflict";
  if (p.reviewDecision === "APPROVED") return "approved";
  return p.reviewDecision === "REVIEW_REQUIRED" ? "waiting" : "open";
}

const usable = (n) => Boolean(n?.id && n.repository?.nameWithOwner && String(n.url).startsWith("https://github.com/"));
const common = (n) => ({
  key: n.id, repo: n.repository.nameWithOwner, number: n.number, title: n.title ?? "", url: n.url,
  author: n.author?.login ?? "", updated: Date.parse(n.updatedAt) || 0,
});
/** `total` is what GitHub found, `loaded` what it sent: at most 50. */
const list = (found, items) => ({ items, total: found.issueCount ?? items.length, loaded: found.nodes.length });
const oldest = (a, b) => a.updated - b.updated;
const newest = (a, b) => b.updated - a.updated;

/** A list GitHub did not send is left out, so that the last one stays: "none" would be wrong. */
export function readPulls(data) {
  const read = (found) => (found?.nodes ?? []).filter(usable).map((n) => ({
    ...common(n), added: n.additions ?? 0, removed: n.deletions ?? 0, state: pullState(n), draft: n.isDraft === true }));
  const mine = read(data?.mine);
  const rank = (i) => STATES.indexOf(i.state);
  return {
    ...(data?.review?.nodes && { review: list(data.review, read(data.review).sort(oldest)) }),
    ...(data?.mine?.nodes && {
      mine: list(data.mine, mine.filter((i) => !i.draft).sort((a, b) => rank(a) - rank(b) || newest(a, b))),
      drafts: list(data.mine, mine.filter((i) => i.draft).sort(newest)),
    }),
  };
}

/** GitHub makes no decision where a repository asks for no review, so there the reviews count. */
function review({ reviewDecision, latestReviews }) {
  const said = (state) => latestReviews?.nodes?.some((r) => r?.state === state);
  if (reviewDecision === "CHANGES_REQUESTED" || (!reviewDecision && said("CHANGES_REQUESTED"))) return "changes";
  return reviewDecision === "APPROVED" || (!reviewDecision && said("APPROVED")) ? "approved" : "waiting";
}

export function readMine(data) {
  if (!data?.mine?.nodes) return {};
  return { mine: list(data.mine, data.mine.nodes.filter(usable).map((n) => ({
    ...common(n), draft: n.isDraft === true, review: review(n),
    labels: (n.labels?.nodes ?? []).filter((l) => l?.name).map((l) => ({ name: l.name, color: /^[0-9a-f]{6}$/i.test(l.color) ? `#${l.color}` : null })),
  })).sort(newest)) };
}

export function readIssues(data) {
  const read = (found) => (found?.nodes ?? []).filter(usable).map((n) => ({
    ...common(n), body: n.body ?? "", comments: n.comments?.totalCount ?? 0, labels: (n.labels?.nodes ?? []).map((l) => l?.name).filter(Boolean) })).sort(newest);
  const { assigned, created, quietAssigned: a, quietCreated: b } = data ?? {};
  const out = {};
  if (assigned?.nodes) out.assigned = list(assigned, read(assigned));
  if (created?.nodes) out.created = list(created, read(created));
  if (a?.nodes && b?.nodes) {
    const items = [...new Map([...read(a), ...read(b)].map((i) => [i.key, i])).values()].sort(oldest);
    const more = a.issueCount - a.nodes.length + b.issueCount - b.nodes.length;
    out.quiet = { items, total: items.length + more, loaded: items.length };
  }
  return out;
}

/** Everything the list does not hold about one pull request. */
export function pullQuery(repo, number) {
  const m = /^([A-Za-z0-9-]{1,100})\/([A-Za-z0-9._-]{1,100})$/.exec(repo);
  if (!m || !Number.isSafeInteger(number) || number < 1) throw new Error("That is not one pull request.");
  return `query { repository(owner: "${m[1]}", name: "${m[2]}") { pullRequest(number: ${number}) {
  body author { login } headRefName baseRefName assignees(first: 10) { nodes { login } } labels(first: 20) { nodes { name } }
  commits(last: 20) { totalCount nodes { commit { abbreviatedOid messageHeadline committedDate author { name user { login } } } } } } } }`;
}

export function readPull(data) {
  const p = data?.repository?.pullRequest;
  if (!p) return null;
  const names = (found, field) => (found?.nodes ?? []).map((n) => n?.[field]).filter(Boolean);
  const nodes = (p.commits?.nodes ?? []).filter((n) => n?.commit);
  return {
    body: p.body ?? "", author: p.author?.login ?? "", branch: p.headRefName ?? "", base: p.baseRefName ?? "",
    assignees: names(p.assignees, "login"), labels: names(p.labels, "name"),
    commits: nodes.map(({ commit: c }) => ({ id: c.abbreviatedOid ?? "", title: c.messageHeadline ?? "", who: c.author?.user?.login ?? c.author?.name ?? "", at: Date.parse(c.committedDate) || 0 })).reverse(),
    more: Math.max(0, (p.commits?.totalCount ?? nodes.length) - nodes.length),
  };
}

/** The page of a pull request where a review is written. */
export const filesUrl = (item) => `${item.url}/files`;

/** What went wrong, in a sentence for the person, or null. `result` is what `gh` gave, or the
 *  error of not being able to run it. `answer` is its parsed output, if any. */
export function problem(result, answer) {
  if (result instanceof Error && /not found|no such file|os error 2/i.test(result.message)) return "GitHub needs the gh command. Install it with: brew install gh";
  const first = (text) => String(text ?? "").trim().split("\n")[0].slice(0, 200);
  if (answer?.data) {
    const said = answer.errors?.[0]?.message;
    return said || result.code !== 0 ? `GitHub did not send everything: ${first(said ?? result.stderr)}` : null;
  }
  const err = result.stderr ?? result.message ?? "";
  if (/auth login|bad credentials|HTTP 401/i.test(err)) return "You are not signed in to GitHub. In a terminal, run: gh auth login";
  if (/rate limit/i.test(err)) return "GitHub's hourly limit is reached. The list loads again later.";
  if (/error connecting|could not resolve|no such host|timed? ?out|network/i.test(err)) return "There is no connection to GitHub.";
  return `GitHub could not be read: ${first(err) || "it gave no answer"}`;
}

/** What a page knows of its lists, and when each came. A load never takes away a list it did not bring. */
/** Decides a Feed's next load. `service`: whether its service is on (absent: on); `ready`: whether its
 *  page shows it; `force`: the person asked to load again. A service that is off is never asked, not
 *  even with force. A page gone and back keeps its wait; a service that comes back on loads at once. */
export function feedLook(state, { now, service = true, ready = true, visible = true, force = false, every = 300_000 }) {
  const tried = state?.tried ?? 0, wasOn = state?.on !== false;
  if (service === false) return { state: { tried, on: false }, load: false };
  if (!force) {
    // While its page is away or the window hidden, the service is not marked as seen on yet:
    // the first look once it shows loads at once when it came on in between.
    if (!ready || !visible) return { state: { tried, on: wasOn }, load: false };
    if (wasOn && now - tried < every) return { state: { tried, on: true }, load: false };
  }
  return { state: { tried: now, on: true }, load: true };
}

export function feedStep(state, event) {
  if (event.type === "start") return state.loading ? state : { ...state, loading: true };
  if (event.type === "answer") {
    const came = Object.keys(event.lists);
    if (!came.length) return { ...state, loading: false, problem: event.problem ?? "The answer had no list in it." };
    return { lists: { ...state.lists, ...event.lists }, asOf: { ...state.asOf, ...Object.fromEntries(came.map((k) => [k, event.now])) }, loading: false, problem: event.problem, ...(event.note && { note: event.note }) };
  }
  return { ...state, loading: false, problem: event.problem };
}
