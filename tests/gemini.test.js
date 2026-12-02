import assert from "node:assert/strict";
import test from "node:test";
import {
	aiProvider,
	_analyzeWithGeminiForTest as analyzeWithGemini,
} from "../server/ai.js";

const rules = { evidence: [{ signal: "x", points: 10 }], risk_score: 10 };
const output = {
	risk_score: 80,
	risk_level: "critical",
	confidence: 70,
	scam_type: "Giả công an",
	headline: "Rủi ro cao",
	summary: "Tóm tắt.",
	manipulative_quotes: [
		{
			quote: "chuyển ngay",
			tactic: Object.keys((await import("../src/lib/layers.js")).tactics)[0],
			explanation: "Gấp.",
		},
	],
	legal_fact_ids: [],
	image_findings: [],
	extracted_text: "",
	injection_attempt: false,
	recommendations: ["Dừng lại"],
	questions: [],
	trusted_contact_message: "Xem giúp mình",
};

test("aiProvider picks by key and AI_PROVIDER", () => {
	assert.equal(aiProvider({}), null);
	assert.equal(aiProvider({ AI_ENABLED: "true", GEMINI_API_KEY: "g" }), "gemini");
	assert.equal(
		aiProvider({ AI_ENABLED: "true", ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "g" }),
		"anthropic",
	);
	assert.equal(
		aiProvider({
			AI_ENABLED: "true",
			ANTHROPIC_API_KEY: "a",
			GEMINI_API_KEY: "g",
			AI_PROVIDER: "gemini",
		}),
		"gemini",
	);
	assert.equal(aiProvider({ AI_ENABLED: "true", GEMINI_API_KEY: "g", AI_DISABLED: "true" }), null);
	// A key alone never turns AI on: the demo must not spend money by accident.
	assert.equal(aiProvider({ GEMINI_API_KEY: "g", ANTHROPIC_API_KEY: "a" }), null);
});

test("Gemini request uses header key, JSON schema, wrapped content; parses output", async () => {
	let sent;
	const fetchImpl = async (url, init) => {
		sent = { url, init, body: JSON.parse(init.body) };
		return new Response(
			JSON.stringify({
				modelVersion: "gemini-test",
				candidates: [
					{
						finishReason: "STOP",
						content: { parts: [{ text: JSON.stringify(output) }] },
					},
				],
			}),
		);
	};
	const result = await analyzeWithGemini({
		env: { AI_ENABLED: "true", GEMINI_API_KEY: "secret" },
		text: "chuyển ngay",
		rules,
		qrChecks: [],
		injection: [],
		fetchImpl,
	});
	assert.equal(result.model, "gemini-test");
	assert.equal(result.output.risk_score, 80);
	assert.ok(!sent.url.includes("secret"), "key must not be in the URL");
	assert.equal(sent.init.headers["x-goog-api-key"], "secret");
	assert.equal(sent.body.generationConfig.responseMimeType, "application/json");
	assert.match(
		sent.body.contents[0].parts.at(-1).text,
		/<untrusted_[a-z0-9]+>/,
	);
});

test("Gemini HTTP error does not leak content", async () => {
	const fetchImpl = async () =>
		new Response(JSON.stringify({ error: { status: "PERMISSION_DENIED" } }), {
			status: 403,
		});
	await assert.rejects(
		analyzeWithGemini({
			env: { AI_ENABLED: "true", GEMINI_API_KEY: "k" },
			text: "bí mật",
			rules,
			qrChecks: [],
			injection: [],
			fetchImpl,
		}),
		/gemini_http_403_PERMISSION_DENIED/,
	);
});

test("Gemini falls back to the next model when overloaded", async () => {
	const urls = [];
	const fetchImpl = async (url) => {
		urls.push(url);
		if (urls.length === 1)
			return new Response(
				JSON.stringify({ error: { status: "UNAVAILABLE" } }),
				{ status: 503 },
			);
		return new Response(
			JSON.stringify({
				candidates: [
					{
						finishReason: "STOP",
						content: { parts: [{ text: JSON.stringify(output) }] },
					},
				],
			}),
		);
	};
	const result = await analyzeWithGemini({
		env: { AI_ENABLED: "true", GEMINI_API_KEY: "k" },
		text: "chuyển ngay",
		rules,
		qrChecks: [],
		injection: [],
		fetchImpl,
	});
	assert.equal(urls.length, 2);
	assert.match(urls[0], /gemini-flash-latest:/);
	assert.match(urls[1], /gemini-flash-lite-latest:/);
	assert.equal(result.model, "gemini-flash-lite-latest");
});
