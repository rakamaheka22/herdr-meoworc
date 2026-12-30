// The only file that runs `gh`, and only to read.
import { exec } from "herdr";
import { problem, pullQuery, readPull } from "./github-model.js";

/** A load for a Feed. `query` gets the time, `read` makes lists of the answer. */
export const github = (query, read) => async (now) => {
  try {
    const r = await exec("gh", ["api", "graphql", "--hostname", "github.com", "-f", `query=${query(now)}`], { timeout: 30_000 });
    let answer = null;
    try { answer = JSON.parse(r.stdout); } catch { /* the reason is in stderr */ }
    return { lists: answer?.data ? read(answer.data) : {}, problem: problem(r, answer) };
  } catch (e) {
    return { lists: {}, problem: problem(e instanceof Error ? e : new Error(String(e))) };
  }
};

/** The details of one pull request. */
export async function onePull(item) {
  const { lists, problem: wrong } = await github(() => pullQuery(item.repo, item.number), readPull)();
  if (lists?.commits) return lists;
  throw new Error(wrong ?? "GitHub did not send this pull request.");
}
