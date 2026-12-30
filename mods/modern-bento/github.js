// The only file that runs `gh`, and only to read.
import { exec } from "herdr";
import { problem } from "./github-model.js";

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
