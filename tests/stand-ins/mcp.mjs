// A pretend mcp-atlassian. SAY picks how it behaves; LOG gets what it was asked and allowed.
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const { SAY = "", LOG, JIRA_API_TOKEN, JIRA_URL } = process.env;
const log = (x) => LOG && appendFileSync(LOG, `${JSON.stringify(x)}\n`);
log({ readOnly: process.env.READ_ONLY_MODE, tools: process.env.ENABLED_TOOLS, tz: process.env.TZ, ...(process.env.CONFLUENCE_URL && { wiki: process.env.CONFLUENCE_URL }), pid: process.pid });
const issue = (key, more = {}) => ({ id: "1", key, summary: `About ${key}`, browse_url: `${JIRA_URL.replace(/\/$/, "")}/browse/${key}`, description: "Do it", status: { name: "To Do", category: "To Do" }, issue_type: { name: "Bug" }, priority: { name: "High" }, created: "2026-01-02 03:04:05 UTC", updated: "2026-01-02 03:04:05 UTC", ...more });
const text = (x, isError = false) => ({ isError, content: [{ type: "text", text: typeof x === "string" ? x : JSON.stringify(x) }] });
function call({ name, arguments: a }) {
  log({ name, a });
  if (SAY === "silent") return null;
  if (SAY === "die") process.exit(1);
  if (SAY === "auth") return text(`Authentication failed for Jira API (401) with ${JIRA_API_TOKEN}`, true);
  if (SAY === "odd") return text("<html>");
  if (SAY === "timeout") return text("Read timed out", true);
  if (SAY === "gateway") return text(`504 Server Error: Gateway Timeout for url: ${JIRA_URL}/rest/api/3/issue/${a.issue_key}/comment`, true);
  if (SAY === "missing") return text(`404 Client Error for url: ${JIRA_URL}/issue/${a.issue_key}`, true);
  if (SAY === "forbidden") return text("403 Forbidden: no permission to comment", true);
  if (name === "jira_search_fields") return SAY === "nofields" ? text("Unknown tool", true) : text([{ id: "customfield_1", name: "ID_Sprint", schema: { custom: "x:textfield" } }, { id: "customfield_10023", name: "Sprint", schema: { custom: "com.pyxis.greenhopper.jira:gh-sprint" } }]);
  if (a.jql?.includes("openSprints")) {
    const sprint = (...all) => (a.fields.includes("customfield_10023") ? { customfield_10023: { value: all.map(([name, state, startDate, endDate]) => ({ name, state, startDate, endDate, goal: "x" })) } } : {});
    const now = ["Web 2026 Q4 S7", "active", "2026-12-21T02:55:05.187Z", "2027-01-03T16:30:00.000Z"], old = ["Web 2025 Q3 S7", "active", "2025-09-15T02:00:00.000Z", "2025-09-25T02:00:00.000Z"];
    return text({ issues: [issue("ABC-3", { status: { name: "Deployed", category: "Done" }, ...sprint(now) }), issue("ABC-1", sprint(["Web 2026 Q4 S6", "closed"], now)), issue("ABC-2", { status: { name: "Dev Done", category: "In Progress" }, ...sprint(old, now) }), issue("ABC-4", sprint(old)), issue("ABC-5", sprint(old))] });
  }
  if (name === "jira_get_issue") return text({ ...issue(a.issue_key), comments: Array.from({ length: 25 }, (_x, i) => ({ id: String(i), body: `Comment ${25 - i}`, author: { display_name: i % 2 ? "Mia" : "Noor", name: "x" }, created: `2026-01-${String(25 - i).padStart(2, "0")} 03:04:05 UTC` })) });
  if (name === "confluence_create_page") return text({ message: "Page created successfully", page: { id: "7", title: a.title, url: SAY === "elsewhere" ? "https://evil.example/x" : `${process.env.CONFLUENCE_URL}/spaces/${a.space_key}/pages/7` } });
  if (name === "jira_add_comment") return text({ id: "9" });
  if (SAY === "half" && a.jql.startsWith("reporter")) return text("Error: a hiccup", true);
  if (SAY === "many") return text({ total: -1, issues: Array.from({ length: a.limit }, (_x, i) => issue(`ABC-${(Number(a.page_token ?? 0) * 50) + i + 1}`)), next_page_token: String(Number(a.page_token ?? 0) + 1) });
  return text({ total: -1, issues: [issue("ABC-1"), issue("ABC-2", { status: { name: "In Review" } })] });
}
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  const result = m.method === "tools/call" ? call(m.params) : { protocolVersion: "2025-03-26", capabilities: {}, serverInfo: { name: "x", version: "1" } };
  if (result) console.log(JSON.stringify({ jsonrpc: "2.0", id: m.id, result }));
});
