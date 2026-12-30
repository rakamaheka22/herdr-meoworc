// How the coordinator is started. No imports, so Node can test it.

const DENY = ["herdr-app", "claude", "codex", "pi", "gemini", "opencode", "hc run", "hc exec", "hc kill", "hc rm", "hc keys", "hc attach", "hc send", "hc interrupt", "hc machine", "hc server", "hc connect",
  "python", "python3", "uvx", "security", // these reach Jira and Slack, or keys
  "rm", "rmdir", "unlink", "mv", "cp", "sed"]; // these change files without asking, and notes are never deleted;
const SCRIPTS = ["tell.sh", "report.sh", "unread.sh", "picked.sh", ".picked"];
const TOKENS = ["~/.config/opencode/**", "~/.config/slack-watch/**"];

/** The rules stop mistakes: the person starts workers, from a plan. They are not a wall
 *  against an agent that wants out, since a command can be written in other ways. */
const settings = (programs) => ({
  permissions: {
    deny: [
      ...[...new Set([...DENY, ...programs])].flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]),
      ...["Preferences.md", ".coordinator", ".modern-bento", ...SCRIPTS].map((f) => `Edit(./${f})`),
      ...TOKENS.map((f) => `Read(${f})`),
    ],
    allow: ["Bash(sh tell.sh *)", "Bash(sh unread.sh)", "Bash(sh picked.sh *)", "Bash(hc ls)", "Bash(hc ls *)", "Bash(hc read *)"],
  },
});

export function coordinatorArgs({ again, instructions, programs = [] }) {
  return ["claude", ...(again ? ["--continue"] : []), "--permission-mode", "acceptEdits", "--append-system-prompt-file", instructions, "--settings", JSON.stringify(settings(programs))];
}
