// Local API without Wrangler: `npm run api` (reads .dev.vars / .env for keys). Serves POST /api/analyze on :8787.
// Same handler as Cloudflare Pages, so the benchmark measures the code that ships.
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { onRequest } from "../functions/api/analyze.js";
import { onRequest as onCopilot } from "../functions/api/copilot.js";
import { aiProvider } from "./ai.js";

const env = { ...process.env };
for (const file of [".dev.vars", ".env"]) {
	if (!existsSync(file)) continue;
	for (const line of readFileSync(file, "utf8").split("\n")) {
		const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
		if (m && !(m[1] in process.env))
			env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
	}
}
const port = Number(process.env.PORT) || 8787;

createServer(async (req, res) => {
	const origin = "http://localhost";
	const handler =
		req.url === "/api/analyze"
			? onRequest
			: req.url === "/api/copilot"
				? onCopilot
				: null;
	if (!handler) {
		res.writeHead(404).end();
		return;
	}
	const chunks = [];
	for await (const chunk of req) chunks.push(chunk);
	const request = new Request(origin + req.url, {
		method: req.method,
		headers: req.headers,
		body: ["GET", "HEAD"].includes(req.method)
			? undefined
			: Buffer.concat(chunks),
	});
	const response = await handler({ request, env });
	res.writeHead(response.status, Object.fromEntries(response.headers));
	res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => {
	console.log(
		`ShieldMate API on http://localhost:${port}/api/analyze (+ /api/copilot) · AI ${aiProvider(env) ? `on (${aiProvider(env) === "gemini" ? env.GEMINI_MODEL || "gemini-flash-latest" : env.ANTHROPIC_MODEL || "claude-opus-5-5"})` : "off (no ANTHROPIC_API_KEY / GEMINI_API_KEY)"}`,
	);
});
