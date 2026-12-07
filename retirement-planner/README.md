# Retirement Planner

Self-hosted, single-user retirement planning web application modeled on Boldin's core planning capabilities. All financial state stays in the browser (`IndexedDB`) with zero server-side persistence.

## Overview

- **Stack:** React 19, TypeScript, Vite 6, Vitest, Lucide icons, custom SVG charts.
- **Execution Model:** Deterministic simulation runs synchronously on plan edits; 1,000-trial Monte Carlo simulations and 95%-success Goal-Seek binary searches run off the main thread in dedicated Web Workers.
- **Storage & Portability:** Auto-saves to `IndexedDB` (`retirement_planner_db` / `plans`). Supports full plan JSON import/export and annual ledger CSV export.

## Project Structure

```text
src/
├── App.tsx                        # Main shell, KPI strip, tabs, workers, import/export
├── main.tsx                       # React entry point
├── styles.css                     # Application styles
├── types/
│   └── plan.ts                    # Core Plan, Ledger, MonteCarlo, and Guardrail types
├── data/
│   └── defaultPlan.ts             # Sample baseline plan & economic presets
├── storage/
│   ├── indexedDb.ts               # IndexedDB load/save/clear helpers
│   └── exportUtils.ts             # JSON plan import/export & CSV ledger export
├── engine/
│   ├── taxRules.ts                # Federal/LTCG/FICA brackets, RMDs, Pub 915 SS, IRMAA
│   ├── simulate.ts                # Monthly/annual deterministic & guardrail simulation
│   ├── monteCarlo.ts              # 1,000-trial correlated stochastic simulation
│   ├── goalSeek.ts                # Binary search for 95%-success additional spend
│   └── __tests__/
│       └── engine.test.ts         # Vitest suite (8 tests)
├── workers/
│   ├── monteCarlo.worker.ts       # Web Worker wrapper for runMonteCarlo
│   └── goalSeek.worker.ts         # Web Worker wrapper for findMaxSpendForSuccess
└── components/
    ├── Charts.tsx                 # NetWorthChart, MonteCarloChart, GuardrailSpendingChart
    ├── LedgerTable.tsx            # Annual cash-flow, tax, RMD, and balance table
    └── PlanEditor.tsx             # Forms for Profile, Roth, Guardrails, Accounts, Cashflow
```

## Simulation Engine Mechanics

### Per-Year Order of Operations (`simulatePlan`)
1. **RMD Calculation:** Computes statutory Required Minimum Distribution from prior year-end `tax_deferred` balances using the IRS Uniform Lifetime Table (SECURE 2.0 start age: 73 for `birthYear < 1960`, 75 for `birthYear >= 1960`).
2. **Inflows & Expenses:** Aggregates active income streams (with `wage`, `cola`, or `fixed` growth) and tiered expenses (`must_spend` and `like_to_spend` with `general`, `medical`, or `fixed` inflation).
3. **Withdrawal Guardrails (when enabled):** In retirement years (`age >= retirementAge`), compares estimated portfolio withdrawal need against `initialWithdrawalRate`. Cuts or boosts spending by `spendingAdjustmentPct` when outside `±upperGuardrailPct` / `±lowerGuardrailPct` (clamped between `0.65x` and `1.50x`).
4. **Monthly Loop (12 steps):** Amortizes liabilities (tracking mortgage interest for itemized deductions), applies scheduled account contributions/matches, compounds balances, and processes planned real estate sales.
5. **Roth Conversion:** If enabled and within `[startAge, endAge]`, converts `tax_deferred` to `roth` after RMDs—either a fixed annual amount or filling up to a target federal marginal bracket (`getFederalBracketCeiling`).
6. **Two-Pass Tax & Shortfall Solver:** Computes IRMAA using a 2-year MAGI lookback (`MAGI[t-2]`), solves withdrawals per `withdrawalOrder` (`cash`, `taxable`, `tax_deferred`, `roth`) with proportional cost-basis tracking on `taxable` accounts, and computes Federal ordinary, LTCG, FICA, flat state tax, IRS Pub 915 Social Security taxation, and `max(standard, itemized)` deductions.

### Monte Carlo (`runMonteCarlo`)
- Runs 1,000 trials with Box-Muller normal monthly shocks and cross-asset correlation (`0.85` equity market factor, `-0.15` bonds, `0.35` real estate).
- Outputs `chanceOfSuccess` (% of trials with zero shortfall and liquid portfolio `> $0` through longevity), P10/P25/P50/P75/P90 liquid portfolio bands, and `guardrailStats` when guardrails are active.

## Running Locally

```bash
npm install
npm test          # Run Vitest unit tests
npm run build     # Type-check (tsc -b) and build production bundle to dist/
npm run dev       # Start Vite dev server on port 5173 (host: true, allowedHosts: true)
```

- **Local machine (SSH tunnel):** `ssh -L 5173:localhost:5173 <cloudtop-host>` → `http://localhost:5173`
- **Direct network access:** `http://<cloudtop-host>:5173`
