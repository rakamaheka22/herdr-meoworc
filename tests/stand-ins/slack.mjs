// A pretend Slack on this computer. `answers` maps a method to a function of its parameters.
import { createServer } from "node:http";

export async function pretendSlack(answers = {}) {
  const calls = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; }).on("end", async () => {
      const url = new URL(req.url, "http://x"), method = url.pathname.slice(1);
      const params = body ? JSON.parse(body) : Object.fromEntries(url.searchParams);
      calls.push({ method, params, token: req.headers.authorization, http: req.method });
      const answer = answers[method] ? await answers[method](params) : { ok: true };
      if (answer === "drop") return req.socket.destroy();
      if (answer === "silent") return;
      if (answer.status) { res.writeHead(answer.status, answer.headers ?? {}); return res.end(answer.text ?? ""); }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(answer));
    });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, close: () => { server.closeAllConnections(); server.close(); } };
}
