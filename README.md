# Cronix Trade Journal

A self-hosted trading journal: plan a trade, check it against your own rules, record what happened and review the numbers. Data stays in a local SQLite database.

![Dashboard with generated demo data](docs/assets/dashboard.png)

_Dashboard with generated demo data, not a real trading account._

## Features

- **Trades:** broker sync, statement imports and manual entry, rebuilt into round-trip trades
- **Trade plans:** structured plans with context, price range, levels and reactions, a validator, and drafting from typed or dictated text
- **Rules and discipline:** rule book with risk limits, a pre-trade gate, circuit breaker, playbook cards and plan-versus-actual review
- **Analytics:** dashboard, P&L calendar and reports
- **Daily and weekly review:** daily journal, notebook, after-session review, weekly questions and backtest-versus-live report
- **Backtesting:** bar replay with sessions, orders, drawing tools, strategy report and Monte Carlo simulation
- **Learning:** curriculum with spaced repetition
- **Prop firms:** account and payout tracking
- **AI integration:** grounded trade critique with your own provider, including a local fallback
- **Security and data safety:** input validation, local hardening, versioned database migrations and verified backups

## Tech stack

TypeScript, Next.js, React, SQLite, Drizzle ORM, Vitest, pnpm workspaces, Docker.

| Folder               | Content                                 |
| -------------------- | --------------------------------------- |
| `apps/web`           | Web application and API routes          |
| `packages/core`      | Domain logic: trades, metrics, scoring  |
| `packages/importers` | Parsers for broker and platform exports |

## Run it

Requires Node.js 22 or newer.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Then open http://localhost:3001.

```bash
pnpm typecheck
pnpm test
```

The repository ships small sample files in `apps/web/knowledge/`. Personal trading knowledge is not included.

## License

MIT, see [LICENSE](LICENSE).
