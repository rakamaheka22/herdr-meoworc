// What the panel says when a conversation cannot be shown. No imports, so Node can test it.

/** What was read, if it is of the session the terminal shows now. */
export const conversation = (said, key) => (said && key !== null && said.key === key ? said : null);

/** A sentence for the person, or null. Takes talk.py's answer, or the error of not running it. */
export function talkProblem(a) {
  if (a instanceof Error) {
    if (/Python 3 is not installed/.test(a.message)) return "This needs Python 3, which is not installed. Get it from https://www.python.org/downloads/windows/.";
    return /not found|no such file|os error 2/i.test(a.message) ? "This needs python3, which is not installed." : "The conversation could not be read.";
  }
  if (a?.ok) return null;
  if (a?.problem === "none") return "There is no record of this conversation yet.";
  if (a?.problem === "time") return "Reading the conversation took too long.";
  return `The conversation could not be read${a?.detail ? ` (${a.detail})` : ""}.`;
}
