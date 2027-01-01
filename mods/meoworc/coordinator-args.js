// How the coordinator is started. No imports, so Node can test it.

const DENY = ["herdr-app", "claude", "codex", "pi", "gemini", "opencode", "hc run", "hc exec", "hc kill", "hc rm", "hc keys", "hc attach", "hc send", "hc interrupt", "hc machine", "hc server", "hc connect",
  "python", "python3", "uvx", "security", // these reach Jira and Slack, or keys
  "rm", "rmdir", "unlink", "mv", "cp", "sed"]; // these change files without asking, and notes are never deleted;
const SCRIPTS = ["tell.sh", "report.sh", "unread.sh", "picked.sh", ".picked"];
const TOKENS = ["~/.config/opencode/**", "~/.config/slack-watch/**", "~/.config/meoworc/**"];

/** The rules stop mistakes: the person starts workers, from a plan. They are not a wall
 *  against an agent that wants out, since a command can be written in other ways. */
const settings = (programs, windows = false) => ({
  permissions: {
    deny: [
      // Windows: Claude Code's PowerShell tool would not be bound by the Bash rules below; Git for Windows' Git Bash is its Bash tool.
      ...(windows ? ["PowerShell"] : []),
      ...[...new Set([...DENY, ...(windows ? ["py"] : []), ...programs])].flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]),
      ...["Preferences.md", ".coordinator", ".modern-bento", ...SCRIPTS].map((f) => `Edit(./${f})`),
      ...TOKENS.map((f) => `Read(${f})`),
    ],
    allow: ["Bash(sh tell.sh *)", "Bash(sh unread.sh)", "Bash(sh picked.sh *)", "Bash(hc ls)", "Bash(hc ls *)", "Bash(hc read *)"],
  },
});

export function coordinatorArgs({ again, instructions, programs = [], windows = false }) {
  return ["claude", ...(again ? ["--continue"] : []), "--permission-mode", "acceptEdits", "--append-system-prompt-file", instructions, "--settings", JSON.stringify(settings(programs, windows))];
}

const quoted = (text) => (/^[^\s'"`$\\]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`);
const psQuoted = (text) => `'${text.replaceAll("'", "''")}'`; // PowerShell

/** The tab that opens C.A.T: its command, and the message that starts it.
 *  Claude Code keeps today's arguments and settings. Any other agent starts with its own `run`
 *  command and a first message: its deny rules cannot be passed on, so they are only instructions. */
export function leadTab({ agent, again, instructions, programs = [], waiting = false, windows = null }) {
  const key = agent?.key ?? "claude";
  if (key === "claude") {
    const argv = coordinatorArgs({ again, instructions, programs, windows: Boolean(windows) });
    return { argv, ...(waiting ? { task: "Run sh unread.sh and carry on from there." } : {}) };
  }
  const run = windows
    ? `Then run sh unread.sh in Git Bash, or & ${psQuoted(windows.sh)} './unread.sh' in PowerShell, and carry on from there.`
    : "Then run sh unread.sh and carry on from there.";
  return { argv: [...(agent.run ?? [])], task: `Read ${windows ? psQuoted(instructions ?? "") : quoted(instructions ?? "")} and follow it as your rules for this whole conversation. ${run}` };
}
