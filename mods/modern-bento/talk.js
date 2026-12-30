// The only file that runs talk.py, which reads one session's last messages for the open panel. Nothing is kept.
import { appHome, exec } from "herdr";
import { talkProblem } from "./talk-model.js";

/** `{ messages, seen }`, `{ same: true }`, or `{ problem }`. `key`: "agent:session". */
export async function talk(key, seen) {
  const cut = key.indexOf(":");
  let a;
  try {
    a = JSON.parse((await exec("python3", [`${appHome()}/mods/modern-bento/talk.py`, key.slice(0, cut), key.slice(cut + 1), ...(seen ? [seen] : [])], { timeout: 50_000 })).stdout);
  } catch (e) { a = e instanceof Error ? e : new Error(String(e)); }
  const problem = talkProblem(a);
  return problem ? { problem } : a;
}
