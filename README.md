# ShieldMate — frontend demo

Mobile-first React/Vite frontend for the ShieldMate contest prototype. It is an independent student project and is not an official MoMo service.

## Run locally

```bash
npm install
npm run dev
```

## Build for Vercel or Cloudflare Pages

```bash
npm run build
```

The static site is emitted to `dist/`. Use `npm run build` as the build command and `dist` as the output directory. `vercel.json` and `public/_redirects` provide SPA fallbacks for Vercel and Cloudflare Pages.

## API contract expected by the frontend

The adapter in `src/lib/api.js` sends:

```json
{
  "input_type": "message",
  "content": "...",
  "source": "web"
}
```

to `POST /api/analyze`. Set `VITE_API_BASE_URL` when the API is hosted on a different origin. The response can use `risk_level`, `risk_score`, `headline`, `summary`, `evidence`, `recommendations`, `trusted_contact_message`, and `trace`; the frontend normalizes common field aliases in one adapter.

Copy `.env.example` to `.env.local` to configure the API origin for local development. Do not put private API credentials in `VITE_*` variables; those values are included in the browser bundle.

The four one-click scenarios are local, synthetic fixtures. They do not call a model and the UI labels them as simulated. Manual analysis requires the backend endpoint and displays a clear connection error if it is unavailable.

## Safety and privacy notes

- The frontend does not persist an input history.
- Once connected, manually submitted content is sent to the team's API. Do not submit OTPs, passwords, account credentials, or personal identifiers.
- The QR example is synthetic and compares a payload with a pre-registered demo account. A valid CRC does not establish who owns the destination account.
- The app does not authenticate bank receipts or assert that a transfer happened. Users should verify the balance or transaction in the official banking app.
- Contact sharing is user initiated through the device share sheet; the app does not send messages automatically.
