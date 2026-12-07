# Domain Ontology & Requirements Traceability

This document defines the domain ontology of the Retirement Planner and maps every approved requirement (and post-MVP enhancement) to its implementing modules, symbols, and verification tests.

---

## 1. Domain Ontology

### Core Aggregate: `Plan`
Defined in `src/types/plan.ts`.

| Entity | Cardinality | Key Attributes | Relationships & Role |
| :--- | :--- | :--- | :--- |
| `UserProfile` | `1` per `Plan` | `currentAge`, `retirementAge`, `longevityAge`, `birthYear`, `filingStatus`, `stateTaxRate`, `itemizedDeductions` | Defines simulation horizon, RMD start age (`73` vs `75`), and tax filing rules. |
| `Account` | `0..N` per `Plan` | `type` (`cash`, `taxable`, `tax_deferred`, `roth`, `real_estate`), `assetClass`, `balance`, `costBasis`, `expectedReturn`, `stdDev`, `plannedSaleAge` | Stores assets; `tax_deferred` feeds RMDs and Roth conversions; `taxable` tracks `costBasis` for capital gains. |
| `Liability` | `0..N` per `Plan` | `type` (`mortgage`, `student_loan`, `credit_card`, `other`), `balance`, `interestRate`, `monthlyPayment` | Amortized monthly; `mortgage` interest feeds itemized deduction selection. |
| `IncomeStream` | `0..N` per `Plan` | `type`, `annualAmount`, `startAge`, `endAge`, `growthType`, `ficaTaxable`, `stateTaxable` | Generates inflows; `social_security` feeds IRS Pub 915 provisional income. |
| `ExpenseItem` | `0..N` per `Plan` | `tier` (`must_spend`, `like_to_spend`), `annualAmount`, `startAge`, `endAge`, `inflationType` | Generates outflows; `exp-goalseek-additional` is reserved for Goal-Seek additions. |
| `EconomicAssumptions` | `1` per `Plan` | `preset`, `generalInflation`, `medicalInflation`, `wageGrowth`, `housingAppreciation`, `ssCola` | Drives annual indexing of brackets, deductions, IRMAA tiers, incomes, and expenses. |
| `RothConversionConfig` | `0..1` per `Plan` | `enabled`, `mode` (`fixed_amount`, `fill_bracket`), `annualAmount`, `targetBracketRate`, `startAge`, `endAge` | Controls annual post-RMD `tax_deferred → roth` transfers. |
| `GuardrailsConfig` | `0..1` per `Plan` | `enabled`, `initialWithdrawalRate`, `upperGuardrailPct`, `lowerGuardrailPct`, `spendingAdjustmentPct` | Scales retirement spending dynamically in Monte Carlo trials. |

### Simulation Outputs
- `AnnualLedgerRow`: One row per simulation year (`currentAge..longevityAge`) containing inflows, `mustSpend`, `likeToSpend`, `guardrailMultiplier`, `rmdAmount`, `rothConversion`, tax breakdown (`federalOrdinaryTax`, `capitalGainsTax`, `ficaTax`, `stateTax`, `irmaaSurcharge`), `magi`, `deductionUsed`, withdrawals by account bucket, `shortfall`, and ending balances.
- `MonteCarloResult`: Aggregates 1,000 `AnnualLedgerRow[]` trajectories into `chanceOfSuccess`, `failedTrials`, `p10`/`p25`/`p50`/`p75`/`p90`, and optional `guardrailStats` (`GuardrailSpendingStats`).
- `GoalSeekResult`: Reports `feasible`, `currentAnnualSpend`, `additionalAnnualSpend`, `recommendedMaxSpend`, `achievedSuccessPct`, and `errorMessage`.

---

## 2. Requirements Traceability Matrix

| Req ID | Requirement | Implementation File(s) | Key Symbol(s) | Verification Test(s) |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-01** | **Objective & Horizon:** Month-by-month/year-by-year projection through longevity (age 100+ configurable). | `src/engine/simulate.ts` | `simulatePlan` | `simulates the default plan through longevity with RMDs and CSV export` |
| **REQ-02** | **Target User & Access:** Self-hosted SPA, browser storage (`IndexedDB`), no public API, no sharing. | `src/storage/indexedDb.ts`, `vite.config.ts` | `loadPlanFromDb`, `savePlanToDb`, `clearPlanDb` | Verified via `tsc -b && vite build` |
| **REQ-03** | **Core Data Model:** Accounts, debts, income streams, and tiered expenses (`Must Spend` / `Like to Spend`) + healthcare/LTC. | `src/types/plan.ts`, `src/data/defaultPlan.ts`, `src/components/PlanEditor.tsx` | `Plan`, `Account`, `Liability`, `IncomeStream`, `ExpenseItem`, `createDefaultPlan` | Exercised by all simulation tests in `engine.test.ts` |
| **REQ-04** | **Data Intake & Export:** Guided manual forms, JSON plan import/export, CSV ledger export. Account aggregation deferred. | `src/storage/exportUtils.ts`, `src/components/PlanEditor.tsx`, `src/App.tsx` | `exportPlanJson`, `parsePlanJson`, `exportLedgerCsv`, `PlanEditor` | `simulates the default plan through longevity with RMDs and CSV export` |
| **REQ-05** | **Deterministic Engine:** Monthly compounding, economic presets, shortfall detection, configurable withdrawal order. | `src/engine/simulate.ts`, `src/data/defaultPlan.ts` | `simulatePlan`, `ASSUMPTION_PRESETS`, `WITHDRAWAL_SEQUENCES` | `simulates the default plan through longevity with RMDs and CSV export` |
| **REQ-06** | **Tax, RMD, Pub 915 & IRMAA:** Federal/LTCG/FICA/flat-state tax, `max(standard, itemized)`, Pub 915 SS, SECURE 2.0 RMDs, 2-yr MAGI IRMAA lookback. | `src/engine/taxRules.ts`, `src/engine/simulate.ts` | `getRmdStartAge`, `computeRmd`, `computeTaxableSocialSecurity`, `computeFederalOrdinaryTax`, `computeCapitalGainsTax`, `computeFicaTax`, `computeIrmaaSurcharge` | 3 unit tests in `Tax, RMD, Social Security & IRMAA rules` |
| **REQ-07** | **Monte Carlo Stress Testing:** 1,000 correlated trials in Web Worker, Chance of Success, P10–P90 bands. | `src/engine/monteCarlo.ts`, `src/workers/monteCarlo.worker.ts`, `src/components/Charts.tsx` | `runMonteCarlo`, `MonteCarloChart` | `runs Monte Carlo trials with valid percentile ordering` |
| **REQ-08** | **UI & View Full Plan:** Consolidated dashboard, Net Worth & MC charts, annual ledger table. | `src/App.tsx`, `src/components/Charts.tsx`, `src/components/LedgerTable.tsx` | `App`, `NetWorthChart`, `MonteCarloChart`, `LedgerTable` | Verified via `tsc -b && vite build` |
| **EXT-01** | **Roth Conversions:** Fixed-amount and bracket-filling conversions post-RMD, with lifetime tax delta KPI and ledger column. | `src/engine/taxRules.ts`, `src/engine/simulate.ts`, `src/components/PlanEditor.tsx`, `src/components/LedgerTable.tsx`, `src/App.tsx` | `getFederalBracketCeiling`, `RothConversionConfig` | `executes fixed-amount and bracket-filling Roth conversions` |
| **EXT-02** | **Goal-Seek (95% Max Spend):** Binary search in Web Worker; appends/combines into single `"Like to Spend"` row; red error if baseline `< 95%`. | `src/engine/goalSeek.ts`, `src/workers/goalSeek.worker.ts`, `src/App.tsx` | `findMaxSpendForSuccess`, `withAdditionalLikeToSpend`, `GOAL_SEEK_EXPENSE_ID` | `goal-seeks additional like-to-spend for 95% success and errors if below 95%` |
| **EXT-03** | **Withdrawal Guardrails & Visualization:** Dynamic spending guardrails in Monte Carlo + P10/P50/P90 `"Like to Spend"` realization chart & cut/boost KPIs. | `src/engine/simulate.ts`, `src/engine/monteCarlo.ts`, `src/components/Charts.tsx`, `src/components/PlanEditor.tsx` | `GuardrailsConfig`, `GuardrailSpendingStats`, `GuardrailSpendingChart` | `improves or maintains Monte Carlo success when withdrawal guardrails are enabled` |

---

## 3. Authoritative Tax & Regulatory Data Sources

All statutory brackets, deductions, wage bases, life-expectancy tables, and Medicare surcharges in `src/engine/taxRules.ts` should be sourced and annually updated from the following primary publications:

| Rule / Table | Authoritative Source | Reference |
| :--- | :--- | :--- |
| **Federal Ordinary Income Brackets, LTCG Brackets, Standard Deduction & Age 65+ Bonus** | IRS Annual Revenue Procedure for Inflation Adjustments | `irs.gov` (e.g., *IRS Rev. Proc. 2024-40* for 2025, *Rev. Proc. 2025-32* for 2026) |
| **FICA Social Security Wage Base (6.2% Cap)** | Social Security Administration (SSA) | `ssa.gov/oact/cola/cbb.html` |
| **Medicare (1.45%) & Additional Medicare Tax (0.9% above \$200k / \$250k)** | IRS Topic No. 751 / Form 8959 Instructions | `irs.gov` |
| **Social Security Provisional Income Tiers (\$25k/\$34k Single, \$32k/\$44k MFJ)** | IRS Publication 915 | `irs.gov/publications/p915` |
| **RMD Uniform Lifetime Table (Table III)** | IRS Publication 590-B, Appendix B | `irs.gov/publications/p590b` |
| **RMD Statutory Start Age (73 for 1951–1959, 75 for 1960+)** | SECURE 2.0 Act of 2022, Section 107 | Statutory |
| **Medicare Part B & D IRMAA Brackets & Surcharges** | CMS Annual Medicare Part B & D Premiums Fact Sheet & SSA Pub. 05-10536 | `cms.gov` / `ssa.gov/pubs/EN-05-10536.pdf` |

---

## 4. Monte Carlo Sampling Formula Alternatives (`samplingMethod`)

`Plan.samplingMethod` (or `EconomicAssumptions.samplingMethod`) selects the stochastic return generator used in `runMonteCarlo`:

| Method | Formula / Mechanism | Status |
| :--- | :--- | :--- |
| **`log_normal`** *(Recommended Default)* | `r_m = exp((mu_m - 0.5 * sigma_m^2) + sigma_m * z) - 1`, where `mu_m = ln(1 + r_annual) / 12`, `sigma_m = sigma_annual / sqrt(12)`, and `z` uses correlated market/idiosyncratic factors (`0.85` equities, `-0.15` bonds, `0.35` real estate). | **Recommended Default** — prevents returns `< -100%` without clamping and models geometric volatility drag. |
| **`normal`** | `r_m = (r_annual / 12) + (sigma_annual / sqrt(12)) * z`, clamped at `-0.95`. | **Supported Alternative** — simple linear-return approximation. |
| **`historical_bootstrap`** | Resamples contiguous 12–36 month blocks from historical equity, bond, and CPI series (1926–present). | **Future Alternative** — preserves empirical fat tails and stagflation regimes. |
| **`fat_tail_t`** | Replaces Gaussian `z` with a variance-normalized Student-t draw (e.g., `df = 5`) inside the `log_normal` step. | **Future Alternative** — conservative tail-risk modeling without historical tables. |

---

## 5. Guardrail Scope & Withdrawal-Rate Numerator (`GuardrailsConfig`)

To remove ambiguity in how Guyton-Klinger guardrails adjust spending and measure the portfolio withdrawal rate:

- **`scope: 'like_to_spend_only' | 'all_spending'`** (default: **`'like_to_spend_only'`**)
  - **`like_to_spend_only`:** Protects essential `must_spend` expenses; guardrail cuts and prosperity raises scale only discretionary `like_to_spend` items (clamped to `[0.65x, 1.50x]`).
  - **`all_spending`:** Scales both `must_spend` and `like_to_spend` proportionally.
- **`includeDebtAndTaxesInRate: boolean`** (default: **`true`**)
  - When `true`, the annual withdrawal-rate numerator includes scheduled `debtPayments` and estimated prior-year `totalTax` (including IRMAA) in addition to net living expenses:
    `withdrawalRate = max(0, estSpending + estDebtPayments + estPriorTax - nonPortfolioInflows) / max(1, priorLiquidPortfolio)`.
  - When `false`, only net living expenses above non-portfolio inflows are divided by `priorLiquidPortfolio`.

---

## 6. Two-Pass Tax, Surplus & Cost-Basis Mechanics (`simulatePlan`)

- **Cash Surplus Routing:** When `netCashNeeded < 0`, the surplus (`-netCashNeeded`) is deposited into the first `cash` account (falling back to the first `taxable` account, incrementing its `costBasis` by the surplus).
- **Taxable Cost-Basis & Capital Gains:** On any withdrawal `take` from a `taxable` account:
  - `gainRatio = max(0, (balance - costBasis) / balance)`
  - `realizedCapGains += take * gainRatio`
  - `costBasis = max(0, costBasis - take * (1 - gainRatio))`
- **Flat State Tax Base:**
  - `stateBase = max(0, stateTaxableIncome + withdrawnTaxDeferred + rothConversion + realizedCapGains - 0.5 * stdDed)`
  - `stateTax = stateBase * profile.stateTaxRate`
- **Two-Pass Convergence:** The withdrawal and tax solver runs `2` passes per simulation year from a pre-withdrawal balance snapshot so tax-on-withdrawal (`tax_deferred` ordinary tax, `taxable` LTCG, and Pub 915 SS taxation) converges without mutating state twice.

---

## 7. Goal-Seek Search Parameters (`findMaxSpendForSuccess`)

- **Baseline Feasibility Check:** Runs `runMonteCarlo(plan, 1000)` on the unmodified plan. If `chanceOfSuccess < targetSuccessPct` (default `95`), returns `feasible: false` with `additionalAnnualSpend: 0` and an error message.
- **Upper-Bound Expansion & Binary Search:**
  - Initializes `lo = 0`, `hi = max(25000, currentAnnualSpend || 50000)`, doubling `hi` up to `2,000,000` while `searchTrials = 250` still meets `targetSuccessPct`.
  - Runs `11` binary-search iterations using `searchTrials = 250`, appending `exp-goalseek-additional` via `withAdditionalLikeToSpend`.
- **Verification & Rounding:** Rounds `bestAdd` to whole dollars (`Math.round`), verifies at `verifyTrials = 1000`, and steps down (`max(0, floor(bestAdd * 0.95) - 500)`) if needed until `achievedSuccessPct >= targetSuccessPct`.

---

## 8. Default Sample Plan & Economic Presets (`defaultPlan.ts`)

### Economic Assumption Presets (`ASSUMPTION_PRESETS`)
| Preset | General CPI | Medical Inflation | Wage Growth | Housing Appreciation | SS COLA |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`pessimistic`** | `3.5%` | `6.0%` | `2.0%` | `2.0%` | `2.5%` |
| **`average`** *(Default)* | `2.6%` | `4.8%` | `3.0%` | `3.5%` | `2.4%` |
| **`optimistic`** | `2.0%` | `3.8%` | `4.0%` | `4.5%` | `2.2%` |

### Default Sample Plan (`createDefaultPlan`)
- **Profile:** `currentAge: 45`, `retirementAge: 62`, `longevityAge: 95`, `filingStatus: 'married_joint'`, `stateTaxRate: 5.0%`, `itemizedDeductions: $14,000`, `withdrawalOrder: 'cash_taxable_deferred_roth'`.
- **Accounts:** Cash `$60k` (`3.5%` / `1%` std), Taxable `$240k` (`$160k` basis, `+$18k/yr` to 62, `7.5%` / `15.5%`), Traditional 401(k) `$620k` (`+$23k/yr` + `$8k` match to 62, `7.2%` / `14%`), Roth IRA `$150k` (`+$7k/yr` to 62, `7.8%` / `16%`), Primary Residence `$650k` (`3.5%` / `6%`).
- **Liabilities:** Home Mortgage `$280k` at `3.75%` APR, `$2,150/mo`, `180` months remaining.
- **Incomes:** W-2 Salary `$195k/yr` (ages 45–62, wage growth, FICA + state taxable); Social Security `$48k/yr` (ages 67–95, COLA).
- **Expenses:** Core Living `$58k/yr` (`must_spend`, 45–95, CPI), Pre-Medicare Healthcare `$16k/yr` (`must_spend`, 62–65, medical), Medicare Base & Medigap `$9.5k/yr` (`must_spend`, 65–95, medical), Travel & Hobbies `$18k/yr` (`like_to_spend`, 62–85, CPI), Late-Life LTC `$45k/yr` (`must_spend`, 86–95, medical).
