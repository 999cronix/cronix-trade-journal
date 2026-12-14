# API contracts

Local-only JSON API of the trade journal (`apps/web/src/app/api/**/route.ts`, 66 route files).
Every route runs inside `handler()` (`server/api.ts`); `POST /api/auth` and `DELETE /api/auth`
are the only public ones.

## Conventions

- **Origin guard** (`lib/request-guard.ts`): loopback `Host` only; writes reject cross-site
  `Origin`/`Sec-Fetch-Site`; JSON writes need `Content-Type: application/json` (415).
  Exempt: `POST /api/attachments` (multipart) and `POST /api/market-data/csv`.
- **Request bodies** are read with `readJsonBody` (`server/validation.ts`): at most **1 MB**
  (413), must be a JSON object (400), `__proto__`/`constructor`/`prototype` keys are dropped
  at every depth. Larger limits: `POST /api/import` 9.5 MB (and 250,000 rows), attachments 8 MB
  file (9 MB request), `POST /api/market-data/csv` 10 MB, `POST /api/prop-firms/csv` 3 MB,
  `POST /api/prop-firms` 32 KB, `POST /api/auth` 16 KB.
- **Success**: `200 {...}`. Shapes: lists `{<plural>: [...]}`, create `{id}`, change/delete
  `{updated|saved|deleted: ...}` (not yet unified; 201/204 are not used).
- **Errors**: `{ "error": string, "code": string }` with `Cache-Control: private, no-store`.

| Status          | `code`              | Meaning                                                                                                                                                      |
| --------------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 400             | `BAD_REQUEST`       | invalid JSON, wrong type, unknown enum value, missing field                                                                                                  |
| 401             | none                | password configured and no valid session (`{error}` only)                                                                                                    |
| 403 / 415 / 400 | none                | request guard (cross-site, wrong content type, foreign host)                                                                                                 |
| 404             | `NOT_FOUND`         | unknown id (PATCH/DELETE on a missing note, playbook, account, attachment, backtest session/trade, plan, event, outlook, template) or unknown route resource |
| 409             | `CONFLICT`          | prop tracker revision conflict                                                                                                                               |
| 413             | `PAYLOAD_TOO_LARGE` | body above the route's limit                                                                                                                                 |
| 429             | `RATE_LIMITED`      | login throttled; `Retry-After` in seconds                                                                                                                    |
| 502             | `UPSTREAM_FAILED`   | broker or market-data provider failed                                                                                                                        |
| 500             | `INTERNAL_ERROR`    | unexpected; text is always `Internal request error.`, details only in `security.log` (class name)                                                            |

- **Security log**: `<data dir>/security.log` (mode 0600, rotated at 1 MB to `security.log.1`),
  JSON lines `{ts, event, route, method, detail}` for `request-rejected`, `login-failed`,
  `login-throttled`, `server-error`. Never contains bodies, query strings, passwords, tokens or
  error messages.
- **Auth** (only with `JOURNAL_PASSWORD`): `POST /api/auth {password}` sets a random 32-byte
  session cookie (`HttpOnly; SameSite=Strict; Path=/`, 30 days, held in server memory, revoked by
  `DELETE /api/auth`, invalid after a restart or password change). After 5 wrong passwords in 15
  minutes the next attempts get 429.
- Times are ISO-8601 strings except the backtest tables (epoch milliseconds).
- Trade keys contain `:`, `/` and `+`: URL-encode them in paths.

## Routes

`(w)` = reads a body. Bodies are validated field by field; unknown fields are ignored.

### Journal data

| Route                           | Methods                   | Body / query                                                                                                                                                                                                                                  | Notes                                                                                      |
| ------------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `/api/trades`                   | GET                       | filters: `accounts`, `from`, `to`, `symbol`, ...                                                                                                                                                                                              | list; `view=list`                                                                          |
| `/api/trades/lookup`            | GET                       | `?key=`                                                                                                                                                                                                                                       |                                                                                            |
| `/api/trades/bulk`              | POST (w)                  | `{keys: string[<=2000], action: review\|unreview\|tag\|untag\|playbook\|delete, tag?, playbookId?}`                                                                                                                                           | 400 on bad action/types                                                                    |
| `/api/trades/[key]`             | GET, PATCH (w), DELETE    | PATCH: notes, tags, mistakes, playbookId, rating 1-5, stopLoss, profitTarget, reviewed, followedPlan, emotion, marketPhase, entryType waited\|forced\|unsure, planAdherenceScore 1-4, inlineReviewed                                          | 404 unknown key; followedPlan true clears mistakes                                         |
| `/api/trades/[key]/rules`       | GET, POST (w)             | `{rule, followed}`                                                                                                                                                                                                                            |                                                                                            |
| `/api/trades/[key]/market-data` | GET, POST (w)             | POST: `{provider, symbol, resolution, ...}`                                                                                                                                                                                                   | 502 provider error                                                                         |
| `/api/executions`               | POST (w)                  | manual fills `{accountId, rows, notes}`                                                                                                                                                                                                       |                                                                                            |
| `/api/executions/[id]`          | PATCH (w), DELETE (w)     | `{accountId, side, quantity, price, fee?, executedAt}` / `{accountId}`                                                                                                                                                                        |                                                                                            |
| `/api/journal`                  | GET                       |                                                                                                                                                                                                                                               | day list                                                                                   |
| `/api/journal/[date]`           | GET, PUT (w)              | PUT `{note: string}`                                                                                                                                                                                                                          | date `YYYY-MM-DD`                                                                          |
| `/api/journal/[date]/routine`   | GET, PUT (w)              | bias, levels, maxTrades, phase, followed, emotion, tomorrow, stateBefore green\|yellow\|red, stateReason, clarity clear\|mixed\|unclear, scenarios, maxRisk, planBreak (300), notradeWaited, notradeNote                                      | GET also returns `today` and `suggestion` (latest earlier Tomorrow); `date` may be `today` |
| `/api/notes`                    | GET, POST (w)             | GET `folder,q,tag,sort=updated\|created\|title`; POST `{folderId?, title?, content?, tags?, tradeKey?, dayDate?}`                                                                                                                             | unknown `sort` is 400                                                                      |
| `/api/notes/[id]`               | PATCH (w), DELETE         | `{title?, content?, tags?, folderId?}`                                                                                                                                                                                                        | 404 unknown id                                                                             |
| `/api/folders`                  | POST (w)                  | `{name}` (<=100)                                                                                                                                                                                                                              |                                                                                            |
| `/api/playbooks`                | GET, POST (w)             | `{name, description?, rules?: string[]}`                                                                                                                                                                                                      |                                                                                            |
| `/api/playbooks/[id]`           | PATCH (w), DELETE         | same fields, optional                                                                                                                                                                                                                         | 404 unknown id                                                                             |
| `/api/workspace/[resource]`     | GET, POST (w), DELETE (w) | resource in `templates, progress, missed, defaults, learn`; DELETE `{id}`; learn: `{action}`, see Learn                                                                                                                                       | 404 unknown resource or id                                                                 |
| `/api/plans`                    | GET, POST (w)             | POST: optional plan fields; or `{symbols: string[1..10], ...shared fields}` for one draft per symbol in one transaction, returns `{ids}`                                                                                                      |                                                                                            |
| `/api/plans/rules`              | PUT (w)                   | `{rules: string[]}`                                                                                                                                                                                                                           |                                                                                            |
| `/api/plans/assist`             | POST (w)                  | `{text: 10..6000}` only. Returns `{source ai/fallback, notice?, injectionFlags, assets, ctx, plans: [{draft, questions (max 3), marks}]}`                                                                                                     | Saves nothing, no status or ready; offline parser without AI; 413/429 from the AI gate     |
| `/api/plans/[id]`               | GET, PATCH (w), DELETE    | plan fields (incl. context, trigger, rangeHigh/rangeLow/rangeTf, levels, reactions, orderType, activation, alertsSet, cvdRead, confluenceItems); `ready: true` needs asset, direction, entry, stop, invalidation and why (400 names the gaps) | 404 unknown id                                                                             |
| `/api/plans/[id]/execute`       | POST (w)                  | `{accountId, rows, notes}`                                                                                                                                                                                                                    |                                                                                            |
| `/api/circuit-breaker`          | GET, PUT (w)              | limits                                                                                                                                                                                                                                        | GET also `dailyLossToday` (the day's Max risk or the rulebook value)                       |
| `/api/rulebook`                 | GET, PUT (w)              | GET `?accountId`; PUT partial rulebook fields, `capReason` when `maxRiskPct` rises (the cap history is server-owned)                                                                                                                          | 400 invalid field, missing reason                                                          |

### Accounts, import, export

| Route                        | Methods                   | Body / query                                                                                                                                                                                                                                       | Notes                                                                                           |
| ---------------------------- | ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/api/accounts`              | GET, POST (w)             | POST `{name, kind: sync\|import\|manual, broker?, currency?, initialBalance?, profitCalcMethod?: fifo\|lifo\|wavg, credentials?, autoSync?}`                                                                                                       | 502 broker failure                                                                              |
| `/api/accounts/[id]`         | PATCH (w), DELETE         | name, broker, currency, initialBalance, profitCalcMethod, autoSync                                                                                                                                                                                 | 404 unknown id                                                                                  |
| `/api/accounts/[id]/actions` | POST (w)                  | `{action: archive\|unarchive\|clear\|sync\|transfer, toAccountId?}`                                                                                                                                                                                | RPC exception                                                                                   |
| `/api/brokers`               | GET                       |                                                                                                                                                                                                                                                    | roster of the broker SDK                                                                        |
| `/api/import`                | GET, POST (w)             | POST `{mode: preview\|commit, content, accountId?, mapping?, timeZone?, fileName?, symbol?, review?}`                                                                                                                                              | 9.5 MB, 250,000 rows                                                                            |
| `/api/import/uploads`        | GET                       | `?accountId=`                                                                                                                                                                                                                                      |                                                                                                 |
| `/api/import/uploads/[id]`   | DELETE                    |                                                                                                                                                                                                                                                    |                                                                                                 |
| `/api/export`                | GET                       | `?format=csv` or JSON                                                                                                                                                                                                                              | CSV cells starting with `= + - @` get a leading `'`                                             |
| `/api/attachments`           | GET, POST                 | GET `?type=&id=`; POST multipart `type,id,file` (owner types: day, trade, note, prop-account, prop-entry, backtest-trade, plan, outlook, missed)                                                                                                   | PNG/JPEG/WebP/PDF by bytes, 8 MB                                                                |
| `/api/attachments/[id]`      | GET, PATCH, DELETE        | PATCH `{type: trade\|plan\|day\|outlook, id}` moves the file (only owner_type/owner_id change)                                                                                                                                                     | served with `nosniff` and CSP `default-src 'none'; sandbox`; 404 unknown id; 400 unknown target |
| `/api/attachments/suggest`   | GET                       | `?filename=&lastModified=&tradeId=&planId=&date=` -> `{primary, alternatives}` (S-3, read-only; the open page wins)                                                                                                                                | nothing is stored; the client confirms before upload                                            |
| `/api/positions`             | GET, POST (w), DELETE (w) | GET `?id=` latest snapshot + rows, changes vs the previous one, concentration, history; POST `{mode: preview\|commit, content, fileName?, asOf?, accountId?}` (pasted sheet, CSV/TSV or IBKR statement with Open Positions; 9.5 MB); DELETE `?id=` | local text only, no broker connection                                                           |
| `/api/demo`                  | POST                      |                                                                                                                                                                                                                                                    | action route; idempotent                                                                        |
| `/api/settings`              | GET, PATCH (w)            | timeZone, importTimeZone, multipliers, defaultAccountId, anthropicKey, openaiKey, aiProvider, aiModel, disableExternalMarketFetch, backtestFibLevels                                                                                               |                                                                                                 |

### Analysis (read only)

`/api/stats`, `/api/analysis`, `/api/calendar`, `/api/adherence`, `/api/discipline`,
`/api/performance-trends`, `/api/trade-explorer`, `/api/backtest-vs-live`, `/api/replay`: GET
with the shared trade filters.
`/api/news-week`, `/api/market-context`, `/api/news-events`: GET; the first two fill a cache
table from the internet (off with `disableExternalMarketFetch`).

### Market data, outlook, prop firms, backtest

| Route                                | Methods                          | Body                                                                                                                                                                            | Notes                 |
| ------------------------------------ | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `/api/market-data/connections`       | GET, POST (w)                    | `{provider, action: save\|remove\|test\|enable, credentials?}`                                                                                                                  |                       |
| `/api/market-data/csv`               | GET, POST (w)                    | `{action: preview\|import\|remove, ...}`                                                                                                                                        | 413 above 10 MB       |
| `/api/market-data/auto-estimate`     | POST                             | none                                                                                                                                                                            |                       |
| `/api/market-events`                 | GET, POST (w), PATCH (w), DELETE | `?id=` for PATCH/DELETE                                                                                                                                                         | 404 unknown id        |
| `/api/outlooks`                      | GET, PUT (w)                     | PUT `{id, context?, marketPhase?, bigHigh?, bigLow?, innerHigh?, innerLow?, read?, validUntil?, invalidation?, entryZone?, state?, keyLevel?, wyckoffPhase?, backInsideRange?}` | 404 unknown id        |
| `/api/outlook-assets`                | GET, PUT (w)                     | `{assets: [{label, aliases}]}`                                                                                                                                                  |                       |
| `/api/prop-firms`                    | GET, POST (w)                    | tracker action                                                                                                                                                                  | 409 revision conflict |
| `/api/prop-firms/csv`                | POST (w)                         | `{action: preview\|import, content}`                                                                                                                                            |                       |
| `/api/backtest/sessions`             | GET, POST (w)                    | session settings                                                                                                                                                                |                       |
| `/api/backtest/sessions/[id]`        | GET, PATCH (w), DELETE           |                                                                                                                                                                                 | 404 unknown id        |
| `/api/backtest/sessions/[id]/trades` | POST (w)                         | trade                                                                                                                                                                           | nested 4 segments     |
| `/api/backtest/trades/[id]`          | PATCH (w), DELETE                |                                                                                                                                                                                 | 404 unknown id        |
| `/api/backtest/trades/[id]/critique` | POST                             | none                                                                                                                                                                            | AI                    |

### AI (Claude CLI, no API cost)

`/api/ai/recap` (w), `/api/ai/critique` (w), `/api/ai/weekly` (w), `/api/ai/extract` (w),
`/api/ai/ask` (w): POST, unknown fields rejected (`docs/ai-scope.md`).
`/api/ai/knowledge`: GET, PUT `{knowledge: string<=30000}`.

### Auth

| Route       | Methods          | Notes                                                                                                              |
| ----------- | ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `/api/auth` | POST (w), DELETE | public; POST `{password}`; DELETE logs out; without `JOURNAL_PASSWORD` POST always answers `{authenticated: true}` |

## Documented exceptions to the REST conventions

Verb or collection routes: `/api/demo`, `/api/plans/[id]/execute`,
`/api/accounts/[id]/actions` (RPC via `{action}`), `/api/workspace/[resource]` (collection route
for templates, progress, missed, defaults, learn), `/api/trades/bulk`, `/api/market-data/auto-estimate`.
Four-segment routes: `backtest/sessions/[id]/trades`, `backtest/trades/[id]/critique`.
GET routes that write a cache: `/api/news-week`, `/api/market-context`
(`news_weeks` rows, nothing the user entered).

## Learn (`/api/workspace/learn`)

GET answers today's unit, up to 5 due cards, this week's block and one summary per week (content
from `knowledge/curriculum.json`, state from `learn_progress`). POST `{action}`:

- `done` `{unitId}`: marks an open unit done and schedules its cards for tomorrow (400 if already marked).
- `skip` `{unitId}`: marks an open unit skipped, no cards.
- `rate` `{cardId, answer: knew, partly or no}`: only for a card that is due (400 otherwise). The typed answer is never sent.
- `save` `{unitId, teachBack?<=600, replayHits?, replayTotal?, exercises?: {index: boolean}}`: whole numbers, hits <= total.
- `blockDay` `{day: 0-6}`: setting `learn.blockWeekday`, default 6 (Saturday).

400 for any invalid value or unknown unit or card. Rows of ids that are not in the file are ignored, never deleted.

## Week plan and market rules (PKG-10)

- `GET /api/week-plans?weekStart=` (default this week) answers `{plan: {weekStart, types, riskPct, maxTrades, note}, suggested}`. `PUT {weekStart (a Monday), types?, riskPct? (0-100, null), maxTrades? (1-100, null), note?}` saves. 400 for unknown type, non-Monday, bad numbers.
- `GET /api/market-rules` answers the rules of `knowledge/market-rules.json` with `status` (no row = draft), `decidedAt`, `seen`, `worked`, plus the states Felix set (not older than 14 days), the Wyckoff phases and "valid until" per asset. `PUT {ruleId, status: draft|approved|rejected, note?}` records the decision with date; 400 for unknown rule.
- `POST /api/market-rules/obs {ruleId, symbol, kind: seen|worked}` counts one observation per rule, day and symbol.
- An outlook state must come from the fixed list of its asset; `PAIR:ETHBTC`, `PAIR:SMT-BTC-ETH`, `PAIR:SMT-TOTAL-BTC`, `PAIR:USDC.D` are weekly-only outlook keys.

## Weekly reflection (PKG-15)

- `GET /api/reflection?period=2026-W48` (default this ISO week) answers `{period, from, to, plusWeek, questions: [{key, text, fact, badShare}] (exactly 3), entries: {key: {answer, choice}}, topLeak: {tag, count}|null, lastAction, suggestedBest, trades: [{key, label}]}`. 400 for a period that is not an ISO week.
- `PUT {scope: week|month, period, key, answer? (<=4000), choice?}` saves one entry (upsert on scope, period, key). `key` is one of the 12 pool questions (`choice` yes|no|unsure|null), `leak_name` (`choice` one of the six leak ids or null), `best_trade` (`choice` a trade key or null; sets and moves the tag `best-execution` on the trade), or `action`, `best_setup`, `best_feel`, `best_manage` (text only). 400 for anything else.
- The answers are never read by an `/api/ai/*` route or prompt builder (test `reflection-api.test.ts`).
- `GET /api/discipline` also answers `mirror` (followed vs broke the plan, gap, cost by mistake) and `series` (win rate and average R of winners and losers for the series spread).

## Known gaps

- Origin/Host rejections happen in the middleware (Edge runtime) and are not written to `security.log`; only rejections inside `handler()`, failed logins and server errors are logged.
- In password mode, sessions live in memory: every server restart signs out.
