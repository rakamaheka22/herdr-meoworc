// GitHub's answers as lists for the pages. No imports, so Node can test it.

const QUIET = 30 * 86_400_000; // ms without an update

const search = (name, query) =>
  `${name}: search(query: "is:open archived:false ${query}", type: ISSUE, first: 50) { issueCount nodes { ...f } }`;
const COMMON = "id number title url updatedAt author { login } repository { nameWithOwner }";

// Only ever queries: nothing here changes anything on GitHub.
export const PULLS = `query {
  ${search("review", "is:pr review-requested:@me")}
  ${search("mine", "is:pr author:@me")}
}
fragment f on PullRequest { ${COMMON} isDraft additions deletions reviewDecision mergeable
  commits(last: 1) { nodes { commit { statusCheckRollup { state } } } } }`;

export const ISSUES = `query {
  ${search("assigned", "is:issue assignee:@me")}
  ${search("created", "is:issue author:@me")}
}
fragment f on Issue { ${COMMON} body comments { totalCount } labels(first: 5) { nodes { name } } }`;

/** For the sidebar's badge. It loads by itself, as a page is not built before it is first shown. */
export const WAITING = 'query { review: search(query: "is:open archived:false is:pr review-requested:@me", type: ISSUE) { issueCount } }';
export const readWaiting = (data) => ({ waiting: data?.review?.issueCount ?? 0 });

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
const list = (found, items) => ({ items, total: found?.issueCount ?? items.length, loaded: found?.nodes?.length ?? 0 });
const oldest = (a, b) => a.updated - b.updated;
const newest = (a, b) => b.updated - a.updated;

export function readPulls(data) {
  const read = (found) => (found?.nodes ?? []).filter(usable).map((n) => ({
    ...common(n), added: n.additions ?? 0, removed: n.deletions ?? 0, state: pullState(n), draft: n.isDraft === true }));
  const mine = read(data?.mine);
  const rank = (i) => STATES.indexOf(i.state);
  return {
    review: list(data?.review, read(data?.review).sort(oldest)),
    mine: list(data?.mine, mine.filter((i) => !i.draft).sort((a, b) => rank(a) - rank(b) || newest(a, b))),
    drafts: list(data?.mine, mine.filter((i) => i.draft).sort(newest)),
  };
}

export function readIssues(data, now) {
  const read = (found) => (found?.nodes ?? []).filter(usable).map((n) => ({
    ...common(n), body: n.body ?? "", comments: n.comments?.totalCount ?? 0, labels: (n.labels?.nodes ?? []).map((l) => l?.name).filter(Boolean) })).sort(newest);
  const assigned = read(data?.assigned), created = read(data?.created);
  const all = [...new Map([...assigned, ...created].map((i) => [i.key, i])).values()];
  const quiet = all.filter((i) => now - i.updated >= QUIET).sort(oldest);
  return { assigned: list(data?.assigned, assigned), created: list(data?.created, created), quiet: { items: quiet, total: quiet.length, loaded: quiet.length } };
}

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

/** What a page knows of its lists. A failed load never takes the last ones away. */
export function feedStep(state, event) {
  if (event.type === "start") return state.loading ? state : { ...state, loading: true };
  if (event.type === "answer") return { lists: event.lists, asOf: event.now, loading: false, problem: event.problem };
  return { ...state, loading: false, problem: event.problem };
}
