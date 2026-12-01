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

## Backend

`functions/api/analyze.js` serves `POST /api/analyze` on the same origin. It runs the shared rules in `src/lib/rules.js` and checks up to 5 links against Google Safe Browsing v5 and URLhaus (`server/linkReputation.js`). Only links are sent to those services, without user info or fragment (query strings are kept). This code does not store or log content, and never opens submitted links.

Both lookups are optional. Add the keys as Pages secrets, then redeploy:

```bash
npx wrangler pages secret put GOOGLE_SAFE_BROWSING_KEY --project-name momo-shieldmate
npx wrangler pages secret put URLHAUS_AUTH_KEY --project-name momo-shieldmate
```

For local runs put the same names in `.dev.vars` (ignored by git) and use `npm run dev:cf`.

Safe Browsing is for non-commercial use; use Web Risk for a commercial product. There is no authentication or rate limiting yet: add rate limiting before sharing widely, because anonymous requests consume the API quota.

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
