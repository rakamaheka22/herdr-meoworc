// The first message of a tab on Windows: Herdr gives it through PowerShell, and an agent installed by
// npm through cmd.exe, which reads &, % and ^ as commands. So the brief is written to a file and the
// agent gets one plain line that says to read it. No imports, so Node can test it.

/** Plain enough for PowerShell and for cmd.exe: no command signs, no quotes (also '), one line. */
export const plainLine = (text) => typeof text === "string" && text.length > 0 && !/[&%^"'<>\r\n]/.test(text);

export const briefLine = (path) => `Read the brief at ${path} and follow it.`;

/** A name that is safe in the picked folder: letters, digits and dashes only. */
export const briefName = (at, id) => `brief-${at}-${String(id).replaceAll(/[^A-Za-z0-9]/g, "")}.md`;

/** The sentence when the brief's own folder cannot be named in one plain line. */
export const BRIEF_REFUSED = "The brief could not be started: its folder has a character Windows reads as a command (&, %, ^ or a quote). Move the Herdr app folder, then try again.";
