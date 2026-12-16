# Redline: developer handoff

Redline is an AI contract-review tool. It scans a contract for 14 common traps, gives it a risk score from 12 to 99, and suggests safe rewrites. The rewrites stay locked until the user pays. Tila is the chat assistant on the site.

- Live site: https://redline-mpr16m.v2.appdeploy.ai (hosted on AppDeploy, app id `redline-mpr16m`)
- Repository: `theblueprintvip/fleetdeck`, branch `claude/redline-sms-email-pwa-kkdh5o`, folder `redline/`

## What's in this folder

| Path | What it is |
|---|---|
| `index.html` | The whole website (a PWA), written in plain HTML, CSS and JS. PDFs are read in the browser with pdf.js. The 14-trap scan engine runs on the user's device. |
| `public/` | PWA `manifest.json`, the service worker `sw.js`, and `resources/` (logo and Tila images) |
| `appdeploy/backend/` | The live backend (TypeScript, `@appdeploy/sdk`). `index.ts` is the routes, `engine.ts` the scan engine, `kb.ts` the knowledge base (traps and 195 countries), `billing.ts` the Stripe integration. |
| `appdeploy/src/` | Frontend extras for AppDeploy: `cloud.js` (sign-in, saved scans, wallet), plus the manifest and service worker |
| `appdeploy/patches/` | Scripts that turn the root `index.html` into the deployed version (`apply.py`, `apply2.py`) by adding the cloud UI, onboarding and billing UI |
| `api/` | Vercel-style serverless handlers for the SMS (Twilio) and email (SendGrid Inbound Parse) channels. Not deployed yet. |
| `extension/` | Chrome extension, Manifest V3: shows a "Redline this" button on pages, runs the review in a side panel, adds buttons to PDFs in Gmail, and opens the contract in Redline |
| `store/` | Chrome Web Store package: the zip, `LISTING.md` (store listing copy), the privacy policy, screenshots and promo tiles |
| `mcp-server/` | Python MCP server that exposes the same engine to Claude (see its README) |
| `scripts/build-kb.mjs` | Builds the knowledge base |
| `test/` | Node tests for the scan engine (`npm test`) |

## Backend routes (AppDeploy)

- `GET /api/_healthcheck`
- `POST /api/analyze`
- `POST /api/counter-offer`
- `GET /api/me`, `PUT /api/me`
- `GET /api/scans`, `DELETE /api/scans/:id`, `POST /api/scans/:id/unlock`
- `GET /api/library`, `GET /api/wallet`
- `GET /api/billing`
- `POST /api/billing/checkout`, `POST /api/billing/confirm`, `POST /api/billing/portal`

## Pricing

Using Redline is free: every scan, flag, safe rewrite and missing-protection check, shown as a watermarked preview. A clean copy of a review (no watermark; print, download, copy, counter-offer email) costs one credit: $1.99 for 1, $4.99 for 3, $12.99 for 10. Pro is $9.99 a month or $19.99 a year for unlimited clean copies. Products live in `appdeploy/backend/billing.ts`; a credit is spent in `POST /api/scans/:id/unlock`. Plan cards and plan copy (10 languages) are in `index.html`, mirrored in `appdeploy/patches/apply2.py` and `billing-ui.js`. Until `STRIPE_SECRET_KEY` is set, nothing is watermarked.

### Free-preview protection

The goal is to keep free users from copying Redline's work into ChatGPT or Claude. On a free result the page:

- draws every safe rewrite onto a canvas with "REDLINE · FREE PREVIEW" across it, so the rewrite isn't selectable text;
- tiles the same watermark over the whole result and turns off text selection;
- replaces anything copied from the result with a note pointing back to Redline;
- prints only a "get a clean copy" notice instead of the result;
- hides download, print and counter-offer until a clean copy is bought.

This stops casual copying and printing. It can't stop someone retyping the text, taking a screenshot for OCR, or reading the API response in developer tools; the rewrite text still reaches the browser so it can be drawn.

## Secrets

Never commit secrets. On AppDeploy they are stored as app secrets.

- `STRIPE_SECRET_KEY`: **not set yet.** Without it, payments and the rewrite unlock are switched off. `billing.ts` checks whether the key is present.
- The SMS and email channels need the variables listed in `.env.example`: Twilio, SendGrid, `INBOUND_PARSE_KEY` and `PUBLIC_URL`.

## Run locally

```
npm install
npm test            # engine tests (7 passing)
npx serve .         # static preview of index.html
```

The deployed backend runs only on AppDeploy. For the latest live source (including the logo and Tila changes), download the snapshot from the AppDeploy dashboard (dashboard.appdeploy.ai).

## Missing protections

Besides flagging risky clauses, every scan checks a whole contract (280+ characters) for six protections it should have: a way out, a liability cap, payment terms, a dispute plan, an end date and an "in writing" rule. These checks are rules, not AI, so the same text always gives the same result. Each gap adds to the risk score and comes with clause text to add. The list lives in three places that must stay in sync (a test checks this): `api/_lib/scan.js` (`MISSING`), the copy in `index.html`, and `appdeploy/backend/engine.ts` (`findMissing`, used by the full AI review and saved with each scan).

The home page also has an Example section (`#example`) and a "Why not just paste it into ChatGPT or Claude?" section (`#why`). Keep every claim there true to what the product does.

## Deal Lab

`deal-lab.js` (beside `index.html`, loaded before the main script) shows what a deal really pays: payouts to a team, a tax set-aside, savings, and a verdict (Get it reviewed, Negotiate, Not enough to judge yet, Looks solid) that combines the money with the contract scan. It appears in `<section id="deal">` only when the contract names a dollar amount or is a creator, athlete or booking deal, with a "See what this deal pays" button under the result.

- Redline sends it each result with the `redline:result` event (`DealLab.fromScan` for the quick scan, `DealLab.fromReview` for the full AI review), including missing protections. A missing way out, payment terms or liability cap means Negotiate.
- Free: the breakdown and the verdict. A clean copy or Pro: the asking price and the counter message. The counter shows the asking price, never the user's minimum or savings.
- Nothing is sent to a server; inputs stay in the browser under `redline.deal`.
- Tests: `test/deal-lab.test.js`. Before launch, a tax professional should review the 30% tax default, and a lawyer the verdicts, counter message and student-athlete note.
- Deploy `deal-lab.js` alongside `index.html` on AppDeploy.

## Still to do

1. Add `STRIPE_SECRET_KEY` so checkout and the rewrite unlock work.
2. Deploy the new pricing, the missing-protections check, the Example section and the ChatGPT/Claude comparison to the live site (`index.html` plus `appdeploy/backend/engine.ts` and `index.ts`). They are in the code but not live yet.
3. Replace placeholders: the SMS number, the inbound email address and the lawyer referral link.
4. Deploy `api/sms.js` and `api/email.js`, then point the Twilio and SendGrid webhooks at them.
5. App icons (gold nib with the red line) are in `public/icons/`, and the manifest, favicon and service worker already point to them. Upload them to AppDeploy so the live site uses them too.
6. Publish the extension: upload `store/redline-extension-0.1.0.zip` in the Chrome Web Store dashboard and paste in the copy from `store/LISTING.md`.
7. Have a lawyer review the legal content in `kb.ts` and the Tila answers before launch.
