# ShieldMate — frontend demo

Mobile-first React/Vite frontend for the ShieldMate contest prototype. It is an independent student project, not an official MoMo service, and is not integrated with MoMo systems.

## Run, test, build

```bash
npm install
npm run dev
npm test
npm run build
```

The static site is emitted to `dist/`.

## Deploy to Cloudflare Pages (frontend and API)

```bash
npm run deploy
```

This runs the tests, builds with `.env.cloudflare` (API enabled) and publishes `dist/` plus `functions/`.

## Backend & AI-First Pipeline

- `functions/api/analyze.js` (`POST /api/analyze`) & `functions/api/copilot.js` (`POST /api/copilot`) run identically on Cloudflare Pages Functions and local Node (`npm run api`).
- **AI-First First-Principles Reasoning (`server/ai.js`):** Supports Gemini (`gemini-flash-latest` with `gemini-flash-lite-latest` & `gemini-3-flash-preview` failover) and Anthropic Claude. Accepts **up to 8 images (`images[]`) + `.txt/.log` attachments (`documents[]`)** in a single call, reconstructs speaker roles (`[Đối phương]` / `[Người dùng]`), reasons from 6 core fraud principles (catching novel unseen scams even when static rules = 0), and generates bespoke `red_flags`, dynamic Attack Kill-Chain `timeline`, and verification `questions`.
- **IOC Extraction, Cross-Entity Consistency & Live OSINT (`server/osint.js`):** Automatically extracts Bank Accounts (`STK` 6–19 digits), Vietnamese phone numbers (`SĐT`), Facebook UIDs (`615...`) / Fanpages, Emails, Domains, and SHA-256 hashes; catches commercial/authority impersonation mismatches (`@gmail.com`, personal `UID 615...` accountant redirects); generates 1-click links (`CheckScam.vn`, `CheckScam.com.vn`, `NCSC`, `Meta Ad Library`, `Chống Lừa Đảo`, `VirusTotal`); and supports live reputation checks when `ENABLE_LIVE_OSINT=true` (strictly filtering out clean `/thongtin/` lookup-counter pages).
- **CSCV 2026 CyberSec & Forensics (`server/cybersec.js`):** Detects SQLi, Path Traversal/LFI, SSRF Cloud Metadata (`169.254.169.254`), JWT `alg:none`, ClickFix PowerShell, Fake BTS 2G Brandname SMS, leaked secrets, and auto-decodes Base64 UTF-8/UTF-16LE obfuscated payloads & indirect Prompt Injections.
- **Multi-Turn Emergency Copilot (`server/copilot.js`):** Answers urgent follow-up questions (*golden-hour money recovery*, *APK/link containment*, *5-second Deepfake challenge*) grounded in the analyzed case.
- Optional link reputation lookups (`server/linkReputation.js`): Google Safe Browsing v5 and URLhaus. Add keys as Pages secrets, then redeploy:

```bash
npx wrangler pages secret put GEMINI_API_KEY --project-name momo-shieldmate
npx wrangler pages secret put GOOGLE_SAFE_BROWSING_KEY --project-name momo-shieldmate
npx wrangler pages secret put URLHAUS_AUTH_KEY --project-name momo-shieldmate
```

For local runs put the same names (plus optional `ENABLE_LIVE_OSINT=true`) in `.dev.vars` (ignored by git) and use `npm run api` or `npm run dev:cf`.

## Payment QR text

`src/lib/qr.js` parses pasted EMV / VietQR text (starting with `000201`), checks the CRC and shows bank, account, amount, name and memo. The response carries these in `qr` (`bin`, `bank`, `account`, `service`, `amount`, `currency`, `name`, `city`, `bill`, `memo`, `crcValid`, `vietqr`, `reusable`). A valid CRC does not identify the account owner. Bank names come from a snapshot in `src/data/banks.js`. Tested with the CRC standard check value and synthetic payloads, not yet with codes from real banking apps.

Photos are shrunk in the browser (longest side 1568 px, JPEG) and any QR code in them is read with `jsqr`. Not implemented: phone or account lookup, audio analysis.

`vercel.json` and `public/_redirects` provide SPA fallbacks.

## What works and what does not

| Capability | Without an API (`npm run build`) |
| --- | --- |
| Text, link and QR-text check | On-device keyword and link rules (`src/lib/rules.js`), no AI |
| 10 one-click scenarios | Synthetic fixtures, labelled as simulated |
| Verification questions, share message, report draft, voice warning | Work in the browser |
| Photo | Only the QR code in it is read; analysing the picture needs the API |
| Audio, multi-image analysis | Not implemented |
| OSINT lookup | Not implemented |

Rule weights and demo scores are not calibrated. Precision, recall and false-positive rate have not been measured on a labelled dataset. A result with no matching rule is shown as "not enough to assess", never as safe.

## Result view

Three layers (score, verbatim manipulative quotes highlighted by offset, legal facts marked "đang chờ đối chiếu" until verified), a trusted-contact block from `medium` upwards (number kept in `localStorage`), and an "AI Trace" tab. The four "Demo 1-Click" buttons send the payloads in `docs/api/` to the real API, so they are disabled in a build without it. To run both on one machine: `npm run dev:cf`, or `npm run api` plus a build with `--mode cloudflare` and `vite preview`. Whether the API uses an AI model depends on its `ANTHROPIC_API_KEY`; see `docs/BACKEND.md`.

## API contract

Set `VITE_API_BASE_URL` (other origin) or `VITE_API_ENABLED=true` (same origin) at build time. The adapter in `src/lib/api.js` sends `POST /api/analyze`:

```json
{ "input_type": "message", "content": "...", "source": "web" }
```

Response fields, all optional except that at least one of `risk_level`, `risk_score` or `evidence` is required:

- `risk_level` (`low`, `medium`, `high`, `critical`), `risk_score` 0–100, `confidence` 0–100 or 0–1
- `category`, `headline`, `summary`
- `evidence[]` `{ quote, signal, points }`
- `breakdown` `{ rules, osint, behavior }`
- `osint` `{ status: exact | partial | unverified | none | not_run, detail }`
- `recommendations[]`, `questions[]`, `timeline[]` `{ stage, detail, state: seen | next }`
- `trusted_contact_message`, `trace[]` `{ stage, status, detail }`

If level and score disagree, the UI shows the more severe one with a warning. Send `osint.status = exact` only for a full identifier match.

Do not put private API credentials in `VITE_*` variables; they are included in the browser bundle.

## Sources

`src/data/sources.js` holds the report channels and official advisories shown in the UI. The API returns matching advisories in `references[]` `{ publisher, title, url }` (https only). `docs/sources/` keeps the wider research list and scam patterns for backend work; most entries there are not integrated.

## Rule evaluation

```bash
npm run eval
```

`eval/dev.json` and `eval/test.json` each hold 20 scam and 20 legitimate sentences. "Flagged" means medium or higher. Rules were tuned on `dev`; `test` results were not inspected per sentence while tuning.

| Set | Before: recall / false alarms | After: recall / false alarms | After: recall at high or critical |
| --- | --- | --- | --- |
| dev | 60% / 35% | 100% / 0% | 70% |
| test | 50% / 40% | 85% / 0% | 45% |

All sentences are synthetic and written by the same author as the rules, so these figures are optimistic and do not measure real-world accuracy. A real estimate needs messages collected and labelled independently.

## Safety and privacy notes

- The frontend does not persist input history.
- With an API enabled, submitted content is sent to the team's server. Do not submit OTPs, passwords or personal identifiers.
- The report draft and share message are never sent automatically.
- Voice warnings use the browser's speech engine; some engines process text online.
- The app does not authenticate bank receipts. Verify balances in the official banking app.
