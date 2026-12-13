# Watt's Left

An unofficial companion for your USMS meters: a read-only dashboard for Brunei USMS prepaid electricity and water meters. It signs in with your USMS app credentials, then shows balances, days of credit left, daily and hourly use, the price you're paying per unit, and monthly totals. Built for Netlify: a Vite + React page and five Netlify Functions that talk to USMS.

It only reads: it can't top up, take payments or change anything in your account. Top-ups are made in the official USMS app. Not affiliated with USMS Sdn Bhd, DST Network Sdn Bhd or the Government of Brunei.

## Run it locally

Node 20 or newer and the Netlify CLI (`npm i -g netlify-cli`).

```sh
npm install
cp .env.example .env    # then fill in the three values
npm run dev             # http://localhost:8888
```

`npm run dev` runs `netlify dev`, which serves the page and the functions together. `npm run dev:ui` runs the page alone on Vite (welcome and help pages only, since there's nothing to sign in to).

Before you connect, the page shows only a welcome screen and the help pages: no figures, real or example. The example data in `shared/demo.ts` is used by the tests.

## Settings

| Variable | What it is |
|---|---|
| `USMS_AES_KEY` | The 32-character compatibility key from the USMS 2.8 app. See `docs/usms-api-map.md`. |
| `SESSION_SECRET` | 64 hex characters made just for this app: `openssl rand -hex 32`. Encrypts the session cookie. |

**Running it for everyone.** Anyone with a residential USMS account can sign in. Sign-ins are limited to 5 a minute per visitor (USMS locks an account after 5 wrong passwords), and the other routes have per-visitor limits too. Before opening it up: fill in `VITE_OPERATOR_NAME` and `VITE_CONTACT`, review the FAQ, Privacy and Terms pages, and decide whether to set a site AI key, since every account could then use it (up to 40 questions and 6 summary rewrites a day each).

`/api/health` reports whether the settings are present and USMS is reachable, without sending any identity.

Optional site details: `VITE_OPERATOR_NAME` (who runs this copy) and `VITE_CONTACT` (an email or web address). They appear on the Privacy and Terms pages, which otherwise say "the person who runs this site". Set them before building, since they're built into the page.

Optional assistant settings: `ANTHROPIC_API_KEY`, or `OPENAI_API_KEY` / `OPENROUTER_API_KEY` with `AI_MODEL`. These are the site's own key, used when someone hasn't added their own in Settings. Without any of them, the assistant is off until a key is added in Settings.

## Your homes

The **Meters** screen (header, phone tab bar, or **Your homes** in the account menu) shows **Your homes**: each property's address as USMS records it, and for each meter its number, status, date it became active, supply phase, customer type, balance, units left and last reading. Give each home a name there ("Mum's house") and the whole dashboard uses it.

Names are saved per USMS account in Netlify Blobs, encrypted with `SESSION_SECRET`, so they follow you to other devices. By default the assistant never sees them: it gets "Home A", "Home B", and replies are shown with your names. Letters follow USMS's order, so renaming never swaps them.

**Send home names to the AI** (a switch in the account card on the same screen, off by default, saved per device) sends the names shown on the dashboard instead. Written answers show your names either way, because the app swaps them back in; the switch matters for charts Wattson draws, which otherwise say "Home A". Only those names are added; addresses, meter numbers and IC numbers are still never sent. Turning it on or off starts a new chat conversation.

Addresses come from the sign-in response and are kept only in the encrypted session cookie, cut to 100 characters each. If an account has so many meters that the cookie would pass the browser's 4 KB limit, the addresses are left out and the rest still works.

## Top-ups

**Top up** on a balance card, a notification, a meter on the Meters screen or the "Top up for a month" card opens a short note pointing to the official USMS app, with about a month's worth to put in. The app never takes payments.

## Help and policy pages

**FAQ**, **Privacy** and **Terms** are linked from the footer (and Privacy from the Connect dialog), at `#faq`, `#privacy` and `#terms`. They describe what this code does; review them, and fill in `VITE_OPERATOR_NAME` and `VITE_CONTACT`, before making a copy public.

Visits are counted with Zoho PageSense. The build writes `/pagesense.js` to load the project named by the `PAGESENSE_SCRIPT` environment variable (its full `https://cdn.pagesense.io/js/...` URL); it isn't loaded on localhost. The content security policy in `vite.config.ts` allows PageSense but leaves out its session-recording server. Without `PAGESENSE_SCRIPT`, nothing is counted; a copy run by someone else should leave it unset or use its own project, and update the Privacy page to match.

## Assistant

| Feature | How it works |
|---|---|
| Unusual usage | App code only, no AI: water still flowing between 1am and 5am on most nights (possible leak), a rise in overnight electricity (something now always on), or one day well above the usual. Each shows in Notifications on the Overview, with "Ask Wattson" when the assistant is on. |
| Top up for a month | App code only: a month at the last 30 days' average use, priced at what USMS charged over those 30 days (so it already mixes the tariff's bands), + 10%, minus the credit left, plus any debt. $2 minimum. Also says when the current credit runs out. The assistant's `plan_top_up` tool still plans to any date. |
| Usage screen | App code only, no AI: 30-day trends, this week against last for electricity and water, USMS monthly totals, hour-of-day pattern, the most unusual day in the last 14 (25% or more above the usual day), an hour-by-hour heatmap, and where this month sits in Brunei's electricity tariff (1¢ to 600 kWh, 8¢ to 2,000, 10¢ to 4,000, 12¢ above). Clicking a day's bar shows its figures; "Ask Wattson why" opens the chat with that question. |
| Today's summary | Two or three sentences written by the chosen model. Shown in the Overview's side panel and saved for the day; "Rewrite" makes a new one with the latest figures. |
| Wattson (Ask) | Chat that answers from your figures. Opens in place of the summary panel (Ask Wattson, ⌘K / Ctrl K, or the orb on phones). Totals, averages and top-up amounts come from two calculator tools (`usage_total`, `plan_top_up`) that run the app's own code, so the model doesn't do arithmetic. |
| Charts in Ask | Ask to see, plot or overlay something and the model writes and runs Python (matplotlib) in its provider's sandbox, reading your figures from an uploaded `usage.csv` rather than retyping them. The image appears in the chat with a caption saying which home is Home A and Home B. |

**Providers.** In Assistant settings (account menu, after connecting USMS) choose Anthropic, OpenAI or OpenRouter, paste a key and pick a model.
- Claude: Opus 5.5 (default), Sonnet 5.5, Haiku 5.5.
- OpenAI: "Check key and load models" lists the chat models your key can use.
- OpenRouter: lists only models that support tool calling, with prices. Suggested presets are the newest paid model from Anthropic, OpenAI, Google, Meta, DeepSeek, Mistral, Qwen and xAI, worked out from OpenRouter's live list, so they don't go stale. Every request asks OpenRouter to use only companies that don't store or train on the data and that support tool calling (`provider: { data_collection: "deny", require_parameters: true }`). Some models, often free ones, have no such company and will return an error.

 The key is checked with the provider before saving. It is stored encrypted in an HttpOnly cookie for 30 days and tied to the USMS account, and only its last 4 characters are ever shown. Your own key takes priority over the site's.

**Charts only work with some models.** Claude (all three models) uses Anthropic's code execution tool. OpenAI uses Code Interpreter, which only some models support; on others the answer comes in words with a note saying why. OpenRouter has no code sandbox, so it can't draw charts. Settings and the chat both say this. Sandbox time is billed by the provider on top of tokens. Some OpenAI regions (for example OpenAI United Kingdom) don't offer the Containers API, so the app takes chart images from the response itself and only falls back to the sandbox's files where that API exists.

**What is sent.** The figures the dashboard already shows: daily totals and costs for about 60 days, hourly averages, the last 7 days by hour, monthly totals, balances and remaining units. Homes are renamed "Home A", "Home B" in the browser before sending, and names are restored in the reply. A single distinctive word of a home's name ("rimba") is understood in questions too. No names, IC numbers, addresses or meter numbers are sent. OpenAI requests use `store: false`. For charts, the same figures are also uploaded to the provider as `usage.csv`; the uploaded file is deleted after the answer, and so is OpenAI's sandbox. Anthropic's sandbox expires on its own.

**Limits.** Per account per day: 6 summaries and 40 questions on the site's key, 20 and 200 on your own key (Netlify Blobs), plus per-minute rate limits on each AI route.

**Model details.** Claude runs at `effort: "low"`, streamed, with the data block prompt-cached between calls. Opus 5.5 and Sonnet 5.5 requests opt into Anthropic's server-side fallback (`fallbacks: "default"`), which re-runs a safety decline on another model. OpenAI uses the Responses API with encrypted reasoning carried between tool calls. OpenRouter uses Chat Completions through the OpenAI SDK at `https://openrouter.ai/api/v1`.

## Deploy to Netlify

1. Create a Netlify site and link this folder to it with `netlify link`. The build settings come from `netlify.toml` (`npm run build`, publish `dist`, functions in `netlify/functions`).
2. In Site configuration → Environment variables, add the two settings above. Mark `USMS_AES_KEY` and `SESSION_SECRET` as secret.
3. Run `npm run deploy` (`netlify deploy --build --prod`), open `/api/health`, and check `configured` is `true`.

The live copy at https://wattsleft.site is deployed by hand with `npm run deploy`, not from this repository: the Netlify site isn't linked to Git, so pushes and pull requests never build or deploy anything.

## How it works

| Route | Does |
|---|---|
| `POST /api/login` | Runs the USMS app's sign-in sequence and stores an encrypted, HttpOnly session cookie (8 hours). The password is never stored. |
| `GET /api/summary` | Checks the USMS session, then fetches balance and remaining units for every meter on the account. |
| `POST /api/history` | For one meter on your account: about 60 days of interval readings (two one-month requests) plus six months of USMS monthly totals, aggregated on the server. |
| `POST /api/logout` | Forgets this browser's session. |
| `POST /api/homes` | Saves your names for your homes (only homes on your account, 2–32 characters, no two alike). |
| `GET /api/health` | Configuration and reachability check. |
| `POST /api/ai/summary` | Today's summary, streamed as newline-delimited JSON. |
| `POST /api/ai/ask` | One chat answer, streamed, with the calculator tools. |
| `GET/POST/DELETE /api/ai/settings` | Show, save (after checking) or remove the person's AI key and model. |
| `POST /api/ai/models` | Check a key and list the models it can use. |

The cookie holds only the USMS session and selfcare IDs, a random device ID, and your meters' numbers and addresses. No IC numbers are kept. History requests are limited to meters in that list.

### Reading the data

- Usage is `daInfos[0].daValue`. `amountConsumedValue` in live responses equals the cost, and `cumulativeMeterReadingValue` is a meter reading, so neither is summed.
- Live timestamps look like `2026-10-01 00:45:00` and are Brunei time.
- An electricity reading closes its interval, so a reading at 09:00 counts toward 08:00–09:00 and a midnight reading toward the day before.
- Days with noticeably fewer readings than usual are marked as incomplete. Missing days are never counted as zero, and period comparisons only appear when both periods are complete.
- Costs and the price per unit come from what USMS charged. The app doesn't apply a tariff of its own: live readings from 1 October were already charged at 8¢/kWh, so the tier isn't simply month-to-date.

## Tests

```sh
npm test          # 62 unit tests: encryption, sessions, sign-in order, aggregation, stats, unusual usage, top-up plans, AI tools, input checks, home names, chart data, and replayed Claude (including a chart run) and OpenRouter streams
npm run build     # typecheck and production build
```

## Verified against live USMS (31 Oct 2026)

- `ApiReg` accepts a random 16-hex web device ID and returns a reference; the resulting token is accepted on a protected read. `ForceUpdate` comes back as `"N"`.
- `ConsumptionHistory` returns roughly half-hourly readings in the shape above.

Not yet verified: a full sign-in through this app with real credentials (`ValidUsernamePass` onwards).

## License

MIT. See [LICENSE](LICENSE).
