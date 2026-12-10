# Domain Ontology & Requirements Traceability — `the.good.life`

This document defines the domain ontology of **the.good.life** (Personal Retirement & Longevity Atelier) for a **two-income married household** with distinct spouse retirement and longevity ages, staggered Medicare/RMD timelines, and automatic **Married Filing Jointly (`married_joint`) → Single (`single`)** survivor transition upon the first spouse's death. It maps every requirement and extension to its implementing modules, symbols, and verification tests.

---

## 1. Domain Ontology

### Core Aggregate: `Plan`
Defined in `src/types/plan.ts`.

| Entity | Cardinality | Key Attributes | Relationships & Role |
| :--- | :--- | :--- | :--- |
| `PersonProfile` | `1` (`primary`) + `0..1` (`spouse`) per `UserProfile` | `name`, `currentAge`, `retirementAge`, `longevityAge`, `birthYear` | Models each spouse's independent timeline: retirement age, longevity horizon (age 100+ configurable), Medicare age 65 start, and SECURE 2.0 RMD start age (`72` / `73` / `75`). |
| `UserProfile` | `1` per `Plan` | `householdMode` (`couple` \| `individual`), `primary: PersonProfile`, `spouse?: PersonProfile`, `filingStatus` (initial: `married_joint` \| `single` \| `head_of_household`), `stateTaxRate`, `itemizedDeductions`, `withdrawalOrder`, `stepUpTaxableBasisOnFirstDeath` | Defines the joint simulation horizon (runs to the **second-to-die** longevity year), initial tax filing rules, and automatic `married_joint → single` survivor transition after the year of first death. |
| `Account` | `0..N` per `Plan` | `owner` (`primary` \| `spouse` \| `joint`), `type` (`cash`, `taxable`, `tax_deferred`, `roth`, `real_estate`), `assetClass`, `balance`, `costBasis`, `annualContribution`, `employerMatch`, `contributionEndAge`, `expectedReturn`, `stdDev`, `plannedSaleAge` | Stores household assets; individual `tax_deferred` accounts calculate RMDs using their owner's `age` and `birthYear` while alive and roll over to the surviving spouse on first death; `taxable` tracks `costBasis` for capital gains. |
| `Liability` | `0..N` per `Plan` | `owner` (`primary` \| `spouse` \| `joint`), `type` (`mortgage`, `student_loan`, `credit_card`, `other`), `balance`, `interestRate`, `monthlyPayment`, `monthsRemaining` | Amortized monthly; `mortgage` interest feeds itemized deduction selection (`max(standard, itemized)`). |
| `IncomeStream` | `0..N` per `Plan` | `owner` (`primary` \| `spouse` \| `joint`), `type`, `annualAmount`, `startAge`, `endAge`, `growthType`, `ficaTaxable`, `stateTaxable`, `survivorBenefitPct` | Generates inflows keyed to its owner's age; earned incomes (`salary`, `self_employed`) cease upon owner's death and apply the FICA OASDI wage cap **per earner**; `social_security` feeds IRS Pub 915 provisional income and applies the SSA survivor step-up rule. |
| `ExpenseItem` | `0..N` per `Plan` | `owner` (`primary` \| `spouse` \| `joint`), `tier` (`must_spend`, `like_to_spend`), `annualAmount`, `startAge`, `endAge`, `inflationType`, `survivorReductionPct` | Generates outflows; owner-specific items (e.g., Medicare, LTC) end when that spouse dies; `joint` items continue through second-to-die scaled by `1 - survivorReductionPct` after first death; `exp-goalseek-additional` (`GOAL_SEEK_EXPENSE_ID`) is reserved for Goal-Seek additions. |
| `EconomicAssumptions` | `1` per `Plan` | `preset`, `generalInflation`, `medicalInflation`, `wageGrowth`, `housingAppreciation`, `ssCola`, `samplingMethod` | Drives annual indexing of brackets, deductions, IRMAA tiers, incomes, expenses, and stochastic return sampling. |
| `RothConversionConfig` | `0..1` per `Plan` | `enabled`, `mode` (`fixed_amount`, `fill_bracket`), `annualAmount`, `targetBracketRate`, `startAge`, `endAge` | Controls annual post-RMD `tax_deferred → roth` transfers (keyed to `primary` age / simulation year), dynamically using `effectiveFilingStatus` (`married_joint` vs `single`) for bracket ceilings. |
| `GuardrailsConfig` | `0..1` per `Plan` | `enabled`, `initialWithdrawalRate`, `upperGuardrailPct`, `lowerGuardrailPct`, `spendingAdjustmentPct`, `scope`, `includeDebtAndTaxesInRate` | Scales household retirement spending dynamically across Guyton-Klinger guardrails once at least one spouse (or both, per retirement trigger) is retired. |

### Simulation Outputs
- `AnnualLedgerRow`: One row per simulation year through the second-to-die longevity horizon containing `year`, `primaryAge`, `spouseAge`, `primaryAlive`, `spouseAlive`, `effectiveFilingStatus` (`married_joint` | `single` | `head_of_household`), `inflows`, `mustSpend`, `likeToSpend`, `targetLikeToSpend`, `debtPayments`, `guardrailMultiplier`, `guardrailAction`, `primaryRmd`, `spouseRmd`, `rmdAmount`, `rothConversion`, tax breakdown (`federalOrdinaryTax`, `capitalGainsTax`, `ficaTax`, `stateTax`, `irmaaSurcharge`, `totalTax`), `magi`, `deductionUsed`, `withdrawals` by account bucket, `shortfall`, and ending balances (`endingCash`, `endingTaxable`, `endingTaxDeferred`, `endingRoth`, `endingRealEstate`, `endingDebt`, `endingLiquidPortfolio`, `endingNetWorth`).
- `MonteCarloResult`: Aggregates 1,000 `AnnualLedgerRow[]` trajectories into `chanceOfSuccess`, `failedTrials`, `p10`/`p25`/`p50`/`p75`/`p90`, `medianEndingNetWorth`, `p10EndingNetWorth`, and optional `guardrailStats` (`GuardrailSpendingStats`).
- `GoalSeekResult`: Reports `feasible`, `targetSuccessPct`, `baselineSuccessPct`, `currentAnnualSpend`, `additionalAnnualSpend`, `recommendedMaxSpend`, `achievedSuccessPct`, and `errorMessage`.

---

## 2. Requirements Traceability Matrix

| Req ID | Requirement | Implementation File(s) | Key Symbol(s) | Verification Test(s) |
| :--- | :--- | :--- | :--- | :--- |
| **REQ-01** | **Objective & Horizon:** Month-by-month/year-by-year projection through the **second-to-die** longevity horizon (age 100+ configurable for both spouses). | `src/engine/simulate.ts` | `simulatePlan` | `simulates the default two-income couple plan through second-to-die longevity with RMDs and CSV export` |
| **REQ-02** | **Target User & Access:** Self-hosted SPA, local browser storage (`IndexedDB`), no public API, no sharing. | `src/storage/indexedDb.ts`, `vite.config.ts` | `loadPlanFromDb`, `savePlanToDb`, `clearPlanDb` | Verified via `tsc -b && vite build` |
| **REQ-03** | **Core Data Model:** Two-spouse household profiles, owner-tagged accounts, debts, two-income streams, and owner/joint tiered expenses (`Must Spend` / `Like to Spend`) + healthcare/LTC. | `src/types/plan.ts`, `src/data/defaultPlan.ts`, `src/components/PlanEditor.tsx` | `Plan`, `PersonProfile`, `Account`, `Liability`, `IncomeStream`, `ExpenseItem`, `createDefaultPlan` | Exercised by all simulation tests in `src/engine/__tests__/engine.test.ts` |
| **REQ-04** | **Data Intake & Export:** Guided manual forms, JSON plan import/export (with backward-compatible migration), CSV ledger export. Account aggregation deferred. | `src/storage/exportUtils.ts`, `src/components/PlanEditor.tsx`, `src/App.tsx` | `exportPlanJson`, `parsePlanJson`, `exportLedgerCsv`, `PlanEditor` | `simulates the default two-income couple plan through second-to-die longevity with RMDs and CSV export` |
| **REQ-05** | **Deterministic Engine:** Monthly compounding, economic presets, shortfall detection, configurable withdrawal order. | `src/engine/simulate.ts`, `src/data/defaultPlan.ts` | `simulatePlan`, `ASSUMPTION_PRESETS`, `WITHDRAWAL_SEQUENCES` | `simulates the default two-income couple plan through second-to-die longevity with RMDs and CSV export` |
| **REQ-06** | **Tax, RMD, Pub 915 & IRMAA:** Dynamic `effectiveFilingStatus` (`married_joint` → `single` after year of first death), per-earner FICA cap, `max(standard, itemized)` with per-spouse 65+ bonus, Pub 915 SS, per-owner SECURE 2.0 RMDs + spousal rollover, 2-yr MAGI IRMAA lookback per alive age-65+ enrollee. | `src/engine/taxRules.ts`, `src/engine/simulate.ts` | `getEffectiveFilingStatus`, `getRmdStartAge`, `computeRmd`, `computeTaxableSocialSecurity`, `computeFederalOrdinaryTax`, `computeCapitalGainsTax`, `computeFicaTax`, `computeIrmaaSurcharge` | 4 unit tests in `Tax, RMD, Social Security, IRMAA & Survivor rules` |
| **REQ-07** | **Monte Carlo Stress Testing:** 1,000 correlated trials in Web Worker, Chance of Success, P10–P90 bands across the full second-to-die horizon. | `src/engine/monteCarlo.ts`, `src/workers/monteCarlo.worker.ts`, `src/components/Charts.tsx` | `runMonteCarlo`, `MonteCarloChart` | `runs Monte Carlo trials with valid percentile ordering` |
| **REQ-08** | **UI & View Full Plan:** Consolidated dashboard with dual-spouse timeline markers (both retirements + first death), Net Worth, Inflation-Adjusted Annual Budget by Category & MC charts, annual ledger table with both ages & filing status column. | `src/App.tsx`, `src/components/Charts.tsx`, `src/components/LedgerTable.tsx`, `src/styles.css` | `App`, `NetWorthChart`, `BudgetBreakdownChart`, `MonteCarloChart`, `LedgerTable` | Verified via `tsc -b && vite build` |
| **EXT-01** | **Roth Conversions:** Fixed-amount and bracket-filling conversions post-RMD using `effectiveFilingStatus` (highlighting MFJ bracket-fill value before widow's tax transition), with lifetime tax delta KPI and ledger column. | `src/engine/taxRules.ts`, `src/engine/simulate.ts`, `src/components/PlanEditor.tsx`, `src/components/LedgerTable.tsx`, `src/App.tsx` | `getFederalBracketCeiling`, `RothConversionConfig` | `executes fixed-amount and bracket-filling Roth conversions` |
| **EXT-02** | **Goal-Seek (95% Max Spend):** Binary search in Web Worker; appends/combines into single `"Like to Spend"` row; red error if baseline `< 95%`. | `src/engine/goalSeek.ts`, `src/workers/goalSeek.worker.ts`, `src/App.tsx` | `findMaxSpendForSuccess`, `withAdditionalLikeToSpend`, `GOAL_SEEK_EXPENSE_ID` | `goal-seeks additional like-to-spend for 95% success and errors if below 95%` |
| **EXT-03** | **Withdrawal Guardrails & Visualization:** Dynamic spending guardrails in Monte Carlo + P10/P50/P90 `"Like to Spend"` realization chart & cut/boost KPIs. | `src/engine/simulate.ts`, `src/engine/monteCarlo.ts`, `src/components/Charts.tsx`, `src/components/PlanEditor.tsx` | `GuardrailsConfig`, `GuardrailSpendingStats`, `GuardrailSpendingChart` | `improves or maintains Monte Carlo success when withdrawal guardrails are enabled` |
| **EXT-04** | **Two-Income Couple & Survivor Transition ("Widow's Tax Penalty"):** Independent spouse retirement & longevity ages, per-earner FICA cap, SSA higher-of-two survivor benefit, spousal tax-deferred rollover, expense `survivorReductionPct`, and automatic `married_joint → single` filing transition after year of first death. | `src/types/plan.ts`, `src/engine/taxRules.ts`, `src/engine/simulate.ts`, `src/components/PlanEditor.tsx`, `src/components/Charts.tsx`, `src/components/LedgerTable.tsx` | `PersonProfile`, `getEffectiveFilingStatus`, `computeHouseholdFicaTax` | `transitions filing status from married_joint to single after first death with SSA survivor benefit and spousal RMD rollover` |
| **EXT-05** | **In-App User Guide & Contextual Help Tooltips:** Built-in User Guide accessible from a Help link in the app masthead (`USER_GUIDE.md` mirrored/rendered offline), plus accessible contextual tooltips (`InfoTooltip`) across KPIs, editor inputs, strategies, charts, and ledger columns. | `USER_GUIDE.md`, `src/components/HelpGuideModal.tsx`, `src/components/InfoTooltip.tsx`, `src/App.tsx`, `src/components/PlanEditor.tsx`, `src/components/LedgerTable.tsx` | `HelpGuideModal`, `InfoTooltip`, `HELP_COPY` | Verified via `tsc -b && vite build` and keyboard/accessibility check |
| **EXT-06** | **Interactive Guided Walkthrough (First-Run & Post-Reset):** Dismissible step-by-step interactive tour launched automatically on first run and after Reset-to-Default, navigating to and highlighting tabs and personal-detail forms across the app. | `src/components/GuidedWalkthrough.tsx`, `src/storage/indexedDb.ts`, `src/App.tsx`, `src/components/PlanEditor.tsx` | `GuidedWalkthrough`, `WALKTHROUGH_STEPS`, `loadWalkthroughSeen`, `saveWalkthroughSeen` | Verified via `tsc -b && vite build` and first-run / post-reset state test |
| **EXT-07** | **Private Google Sheets Two-Way Sync (OAuth 2.0 + Sheets API v4):** Direct browser-to-Google private spreadsheet sync using Google Identity Services (no backend, no public publishing); creates a structured multi-tab workbook, pulls edits into the app, and pushes plan + annual ledger back. | `src/storage/googleSheets.ts`, `src/components/GoogleSheetsModal.tsx`, `src/storage/indexedDb.ts`, `src/App.tsx` | `extractSpreadsheetId`, `planToSheetValues`, `sheetValuesToPlan`, `createPlanSpreadsheet`, `pullPlanFromSheet`, `pushPlanToSheet`, `GoogleSheetsModal` | `round-trips a full two-income couple plan through Google Sheets tabular values` |

---

## 3. Authoritative Tax & Regulatory Data Sources

All statutory brackets, deductions, wage bases, life-expectancy tables, survivor rules, and Medicare surcharges in `src/engine/taxRules.ts` are calibrated to 2025 base tables and inflation-indexed forward annually from the following primary publications:

| Rule / Table | Authoritative Source | Reference |
| :--- | :--- | :--- |
| **Federal Ordinary Income Brackets, LTCG Brackets, Standard Deduction & Age 65+ Bonus** | IRS Annual Revenue Procedure for Inflation Adjustments | `irs.gov` (*IRS Rev. Proc. 2024-40* for 2025 base tables) |
| **Filing Status in Year of Spouse's Death & Subsequent Years** | Internal Revenue Code §6013(a)(3) & IRS Publication 559 | `irs.gov/publications/p559` (`married_joint` in year of death; `single` in all subsequent survivor years) |
| **FICA Social Security Wage Base (6.2% Cap — Per Earner)** | Social Security Administration (SSA) | `ssa.gov/oact/cola/cbb.html` (`$176,100` per earner for 2025, inflation-indexed) |
| **Medicare (1.45%) & Additional Medicare Tax (0.9% above \$200k Single / \$250k MFJ combined)** | IRS Topic No. 751 / Form 8959 Instructions | `irs.gov` |
| **Social Security Provisional Income Tiers (\$25k/\$34k Single, \$32k/\$44k MFJ)** | IRS Publication 915 | `irs.gov/publications/p915` (unindexed by statute) |
| **Social Security Survivor Benefit Rule** | SSA Survivors Benefits | `ssa.gov/benefits/survivors` (surviving spouse retains `max(primaryBenefit, spouseBenefit)`) |
| **RMD Uniform Lifetime Table (Table III) & Spousal Rollover** | IRS Publication 590-B, Appendix B & IRC §408(d)(3) | `irs.gov/publications/p590b` |
| **RMD Statutory Start Age (72 for ≤1950, 73 for 1951–1959, 75 for 1960+)** | SECURE 2.0 Act of 2022, Section 107 | Statutory (evaluated per account owner's `birthYear`) |
| **Medicare Part B & D IRMAA Brackets & Surcharges** | CMS Annual Medicare Part B & D Premiums Fact Sheet & SSA Pub. 05-10536 | `cms.gov` / `ssa.gov/pubs/EN-05-10536.pdf` (2025 CMS tiers, 2-yr MAGI lookback, evaluated per alive enrollee age 65+) |

---

## 4. Two-Income Household & Survivor Transition Mechanics

To eliminate ambiguity when simulating two spouses with distinct retirement and longevity ages:

### 4.1 Horizon & Alive Status
- For each simulation year `yearIndex = 0 .. horizonYears`:
  - `primaryAge = primary.currentAge + yearIndex`
  - `spouseAge = spouse ? spouse.currentAge + yearIndex : null`
  - `primaryAlive = primaryAge <= primary.longevityAge`
  - `spouseAlive = spouse ? spouseAge <= spouse.longevityAge : false`
  - `horizonYears = max(primary.longevityAge - primary.currentAge, spouse ? spouse.longevityAge - spouse.currentAge : 0)`
- Define `firstDeathYearIndex` as the first year in which one spouse dies while the other remains alive (i.e., `min(primary.longevityAge - primary.currentAge, spouse.longevityAge - spouse.currentAge)` when their longevity years differ).

### 4.2 Filing Status Transition (`getEffectiveFilingStatus`)
- While both spouses are alive (`primaryAlive && spouseAlive`), `effectiveFilingStatus = profile.filingStatus` (`married_joint`).
- **Year of First Death** (the final year the first-to-die spouse is alive, `yearIndex === firstDeathYearIndex`): under IRS Pub 559, the couple still files **`married_joint`**.
- **Subsequent Survivor Years** (`yearIndex > firstDeathYearIndex`, while one spouse survives): `effectiveFilingStatus` automatically switches from **`married_joint` → `single`**.
  - Federal ordinary brackets, LTCG brackets, standard deduction, Additional Medicare threshold (`$250k → $200k`), Pub 915 SS thresholds (`$32k/$44k → $25k/$34k`), and IRMAA thresholds (`$212k+ → $106k+`) all immediately reflect **`single`**.
  - Standard deduction Age 65+ bonus reflects only alive spouses aged 65+ (`$1,600` per qualifying spouse under `married_joint`; `$2,000` for the surviving spouse aged 65+ under `single`).
  - Medicare IRMAA surcharge multiplies the per-person tier surcharge by `activeMedicareEnrollees` (`count of alive spouses with age >= 65`, i.e., `0`, `1`, or `2`), using `effectiveFilingStatus` and `magiTwoYearsPrior`.

### 4.3 Two-Income FICA & Staggered Retirements
- Each spouse has an independent `retirementAge` and owns their own earned `IncomeStream`s and employer-sponsored `Account`s (`contributionEndAge` is evaluated against the account owner's age and stops immediately if the owner dies).
- **Timeline Anchor for `joint` Items & `RothConversionConfig`:** Items with `owner: 'primary'` or `owner: 'spouse'` evaluate `[startAge, endAge]` against their owner's age. Items with `owner: 'joint'` and `RothConversionConfig` (`startAge..endAge`) are anchored to **`primary`'s timeline (`primary.currentAge + yearIndex`)**, continuing seamlessly past `primary.longevityAge` until the second-to-die year.
- **Per-Earner OASDI Cap:** The 6.2% Social Security FICA tax cap (`$176,100 * inflationFactor`) is computed **separately** on `primaryFicaWages` and `spouseFicaWages` so a two-income couple pays OASDI accurately on each earner's salary. The 0.9% Additional Medicare Tax is evaluated on **combined** household FICA wages above the `effectiveFilingStatus` threshold (`$250k` MFJ / `$200k` Single).
- **Household Retirement State & Guardrails Trigger:** A spouse is retired when `ownerAge >= owner.retirementAge`. Guyton-Klinger guardrails engage only once **all alive spouses are retired** (full retirement), preventing a still-working spouse's salary from triggering artificial prosperity boosts.

### 4.4 Survivor Income, RMD Rollover & Expense Rules
- **Social Security Survivor Rule:** While both spouses are alive, each `social_security` stream pays when its owner is alive and within `[startAge, endAge]`. After the first spouse dies (`yearIndex > firstDeathYearIndex`), the lower indexed Social Security benefit ceases and the surviving spouse receives `max(primaryIndexedSs, spouseIndexedSs)` starting once the surviving spouse reaches their own Social Security `startAge` (or `67` if the survivor has no SS stream of their own) through the survivor's longevity.
- **Pensions & Annuities:** Upon the owner's death, owner-tagged `pension`/`annuity` streams continue for the surviving spouse at `annualAmount * (survivorBenefitPct ?? 0)`.
- **Spousal Tax-Deferred Rollover & RMDs:** Each `tax_deferred` account computes its annual RMD using its owner's `age` and `birthYear` while alive. Immediately after the first spouse's death (`yearIndex > firstDeathYearIndex`), the deceased spouse's `tax_deferred` accounts roll over to the surviving spouse and compute subsequent RMDs using the **surviving spouse's** `age` and `birthYear`.
- **Optional Taxable Step-Up in Basis:** When `profile.stepUpTaxableBasisOnFirstDeath` is `true`, upon first death the `costBasis` of deceased-owned `taxable` accounts steps up to current balance (100% step-up), and `joint` `taxable` accounts receive a 50% step-up (`costBasis += 0.5 * max(0, balance - costBasis)`).
- **Survivor Expense Adjustments:**
  - Expenses tagged `owner: 'primary'` or `owner: 'spouse'` (such as individual pre-Medicare healthcare, Medicare/Medigap, or individual LTC) automatically terminate once that spouse dies.
  - Expenses tagged `owner: 'joint'` continue through the second-to-die longevity year, multiplied by `(1 - (survivorReductionPct ?? 0))` in survivor years (`yearIndex > firstDeathYearIndex`).

---

## 5. Monte Carlo Sampling Methods (`samplingMethod`)

`Plan.assumptions.samplingMethod` (or top-level `Plan.samplingMethod` override) selects the stochastic return generator used in `runMonteCarlo`:

| Method | Formula / Mechanism | Status |
| :--- | :--- | :--- |
| **`log_normal`** *(Default)* | `r_m = exp((mu_m - 0.5 * sigma_m^2) + sigma_m * z) - 1`, where `mu_m = ln(1 + r_annual) / 12`, `sigma_m = sigma_annual / sqrt(12)`, and `z` uses correlated market/idiosyncratic factors (`0.85` equities, `-0.15` bonds, `0.35` real estate, `0.65` balanced, `0.0` cash). | **Implemented (Default)** — prevents returns `< -100%` without clamping and models geometric volatility drag. |
| **`normal`** | `r_m = max(-0.95, (r_annual / 12) + (sigma_annual / sqrt(12)) * z)`. | **Implemented** — linear-return approximation clamped at `-95%`. |
| **`fat_tail_t`** | Replaces Gaussian `z` with a variance-normalized Student-t draw (`df = 5`) inside the `log_normal` step. | **Implemented** — conservative fat-tail risk modeling. |
| **`historical_bootstrap`** | Resamples contiguous 12–36 month blocks from an embedded multi-regime historical shock series spanning major equity, bond, inflation, and housing cycles. | **Implemented** — preserves empirical regime clustering and stagflation sequences. |

---

## 6. Guardrail Scope & Withdrawal-Rate Numerator (`GuardrailsConfig`)

- **`scope: 'like_to_spend_only' | 'all_spending'`** (default: **`'like_to_spend_only'`**)
  - **`like_to_spend_only`:** Protects essential `must_spend` expenses; guardrail cuts and prosperity raises scale only discretionary `like_to_spend` items (clamped to `[0.65x, 1.50x]`).
  - **`all_spending`:** Scales both `must_spend` and `like_to_spend` proportionally.
- **`includeDebtAndTaxesInRate: boolean`** (default: **`true`**)
  - When `true`, the annual withdrawal-rate numerator includes scheduled `debtPayments` and prior-year `totalTax` (including IRMAA) in addition to net living expenses:
    `withdrawalRate = max(0, estSpending + estDebtPayments + estPriorTax - nonPortfolioInflows) / max(1, priorLiquidPortfolio)`.
  - When `false`, only net living expenses above non-portfolio inflows are divided by `priorLiquidPortfolio`.

---

## 7. Two-Pass Tax, Surplus & Cost-Basis Mechanics (`simulatePlan`)

- **Cash Surplus Routing:** When `netCashNeeded < 0`, the surplus (`-netCashNeeded`) is deposited into the first `cash` account (falling back to the first `taxable` account, incrementing its `costBasis` by the surplus).
- **Taxable Cost-Basis & Capital Gains:** On any withdrawal `take` from a `taxable` account:
  - `gainRatio = max(0, (balance - costBasis) / balance)`
  - `realizedCapGains += take * gainRatio`
  - `costBasis = max(0, costBasis - take * (1 - gainRatio))`
- **Flat State Tax Base:**
  - `stateBase = max(0, stateTaxableIncome - taxDeferredEmployeeContrib + withdrawnTaxDeferred + rothConversion + realizedCapGains - 0.5 * stdDed)`
  - `stateTax = stateBase * profile.stateTaxRate`
- **Two-Pass Convergence:** The withdrawal and tax solver runs `2` passes per simulation year from a pre-withdrawal balance snapshot so tax-on-withdrawal (`tax_deferred` ordinary tax, `taxable` LTCG, and Pub 915 SS taxation) converges cleanly without mutating state twice.

---

## 8. Goal-Seek Search Parameters (`findMaxSpendForSuccess`)

- **Baseline Feasibility Check:** Runs `runMonteCarlo(plan, 1000)` on the unmodified plan. If `chanceOfSuccess < targetSuccessPct` (default `95`), returns `feasible: false` with `additionalAnnualSpend: 0` and a user-facing error message.
- **Upper-Bound Expansion & Binary Search:**
  - Initializes `lo = 0`, `hi = max(25000, currentAnnualSpend || 50000)`, doubling `hi` up to `2,000,000` while `searchTrials = 250` still meets `targetSuccessPct`.
  - Runs `11` binary-search iterations using `searchTrials = 250`, appending/combining `exp-goalseek-additional` (`owner: 'joint'`, `tier: 'like_to_spend'`, spanning full household retirement through second-to-die longevity) via `withAdditionalLikeToSpend`.
- **Verification & Rounding:** Rounds `bestAdd` to whole dollars (`Math.round`), verifies at `verifyTrials = 1000`, and steps down (`max(0, floor(bestAdd * 0.95) - 500)`) if needed until `achievedSuccessPct >= targetSuccessPct`.

---

## 9. In-App User Guide, Contextual Help & Guided Walkthrough (`EXT-05`, `EXT-06`)

To ensure financial modeling concepts remain transparent and new or reset users know exactly where to personalize their household plan without requiring external documentation:

### 9.1 In-App Help Link & User Guide (`USER_GUIDE.md` / `HelpGuideModal`)
- A prominent **Help / User Guide** link in the main application masthead opens an embedded, offline-capable User Guide drawer/modal inside the SPA, importing and rendering `USER_GUIDE.md` directly via Vite (`?raw`) as a single source of truth so docs never drift.
- Covers getting started, two-income & staggered retirement setup, the `married_joint → single` survivor tax transition, account ownership & cost basis, tax/RMD/Pub 915/IRMAA rules, Monte Carlo sampling methods, Roth conversions, Goal-Seek, Guyton-Klinger guardrails, and local IndexedDB / JSON / CSV data portability.
- Includes a **"Restart Guided Walkthrough"** button so users can replay the interactive tour on demand.

### 9.2 Contextual Tooltips (`InfoTooltip`)
- Lightweight, accessible tooltip triggers rendered via a viewport-clamped portal (so popovers inside scrollable containers like `LedgerTable` never clip), supporting mouse hover, keyboard `Tab`/`Escape` focus, and click/tap on touch screens (`role="tooltip"`, `aria-describedby`). Placed selectively on non-obvious financial concepts:
  - **Executive KPIs:** Monte Carlo Chance of Success, P10/P50/P90 Ending Net Worth, Lifetime Roth Tax Delta, Survivor Tax Transition impact.
  - **Profile & Assumptions:** Longevity horizon, SECURE 2.0 RMD start age, `stepUpTaxableBasisOnFirstDeath`, withdrawal sequences, economic presets, and all four stochastic `samplingMethod` formulas.
  - **Accounts, Incomes & Expenses:** Account `owner`, `costBasis`, `plannedSaleAge` (Section 121), per-earner FICA cap, SSA survivor step-up, `survivorBenefitPct`, `Must Spend` vs `Like to Spend`, and `survivorReductionPct`.
  - **Strategy Lab & Goal-Seek:** Roth `fill_bracket` vs `fixed_amount`, Guyton-Klinger `upperGuardrailPct` / `lowerGuardrailPct`, `scope`, `includeDebtAndTaxesInRate`, and Goal-Seek `exp-goalseek-additional` behavior.
  - **Full Annual Ledger:** Column headers for `MAGI`, `IRMAA` (2-yr lookback), `RMD`, `GR Mult`, `Ded. Used`, and `Filing` (`MFJ` → `Single`).

### 9.3 Interactive Guided Walkthrough (`EXT-06`)
- **Trigger Conditions:**
  - Launches automatically on the **first run** when no completed/dismissed walkthrough flag exists in local storage (`IndexedDB` / `localStorage`).
  - Resets its completion flag and **re-launches automatically** immediately after the user invokes **Reset Default** (`clearPlanDb`).
- **Interactive Navigation & Spotlight Pointing:**
  - Guides the user step-by-step with a visual pointer/spotlight anchored to the active tab or form region, automatically switching the active workspace tab (`Overview` / `Plan Studio` / `Full Annual Ledger`) and `PlanEditor` sub-section as the user clicks **Next** / **Back**:
    1. **Welcome & KPIs (`Overview`):** Introduces the pre-loaded sample plan and top KPI ribbon.
    2. **Household Spouses & Tax Profile (`Plan Studio → Profile & Assumptions`):** Points to entering both spouses' ages, retirement ages, longevity horizons, state tax rate, and economic preset.
    3. **Accounts & Balances (`Plan Studio → Accounts`):** Points to entering cash, taxable (with cost basis), tax-deferred 401(k)/IRA, Roth, and real estate balances with owner tags.
    4. **Liabilities (`Plan Studio → Liabilities`):** Points to entering mortgage and other debts for monthly amortization and mortgage interest deductions.
    5. **Two-Income Streams & Social Security (`Plan Studio → Incomes`):** Points to entering both spouses' salaries, pensions, and Social Security start ages/benefits.
    6. **Tiered Spending & Healthcare (`Plan Studio → Expenses`):** Points to separating essential `Must Spend` (living, healthcare/LTC) from flexible `Like to Spend` goals and survivor reductions.
    7. **Roth & Guardrails Lab (`Plan Studio → Roth & Guardrails`):** Points to optional bracket-filling Roth conversions and Guyton-Klinger withdrawal guardrails.
    8. **Stress Testing, Goal-Seek & Annual Ledger (`Overview` & `Full Annual Ledger`):** Points to the 95% Goal-Seek solver, Monte Carlo bands, CSV/JSON export, and the Masthead **Help / User Guide** link.
- **Always Dismissible & Non-Blocking:**
  - Uses a lightweight floating coachmark card with a soft highlight ring on the active tab/form rather than an opaque full-screen blocker so fields remain readable.
  - Can be dismissed at any step via a visible **Skip Tour** button, a close (`×`) button, or pressing `Escape`, and automatically dismisses if the user imports a saved JSON plan.
  - Dismissing or finishing records the walkthrough state locally (`IndexedDB`) so it does not reappear on subsequent page reloads until **Reset Default** is triggered or the user manually replays it from **Help**.

---

## 10. Private Google Sheets Two-Way Sync (`EXT-07`)

To allow spreadsheet-native data entry and auditing while preserving local-only privacy (no backend server and no public "Publish to Web" URL):

- **Direct Browser OAuth 2.0 (Google Identity Services):**
  - Dynamically loads Google Identity Services (`accounts.google.com/gsi/client`) only when the user connects Google Sheets.
  - Uses the user's own Google Cloud OAuth 2.0 Web Client ID (stored locally in IndexedDB, never committed to source control; optional `VITE_GOOGLE_CLIENT_ID` build default).
  - Requests the `https://www.googleapis.com/auth/spreadsheets` scope and holds the short-lived OAuth access token strictly in memory.
- **Multi-Tab Workbook Schema (`src/storage/googleSheets.ts`):**
  - `Profile`: Key-value household settings (`primary` & `spouse` profiles, filing status, tax rate, economic assumptions, Roth conversions, guardrails).
  - `Accounts`, `Liabilities`, `Incomes`, `Expenses`: Clean tabular sheets accepting either canonical owner keys (`primary`, `spouse`, `joint`) or the spouses' display names, `$`-formatted currency values, and `%`-formatted rates.
  - `Annual Ledger` *(optional push output)*: Exports the complete deterministic annual projection into the workbook for spreadsheet pivoting/charting.
- **Operations:**
  - **Create New Sheet from Current Plan:** Provisions a formatted private Google Sheet with all tabs and saves the Spreadsheet ID locally.
  - **Pull from Sheet (`Sheet → App`):** Batch-reads input tabs via Sheets API v4, validates and normalizes into `Plan`, and updates IndexedDB + Monte Carlo.
  - **Push to Sheet (`App → Sheet`):** Updates input tabs (and optionally `Annual Ledger`) while preserving any custom user tabs in the workbook.

---

## 11. Default Two-Income Sample Plan & Economic Presets (`defaultPlan.ts`)

### Economic Assumption Presets (`ASSUMPTION_PRESETS`)
| Preset | General CPI | Medical Inflation | Wage Growth | Housing Appreciation | SS COLA |
| :--- | :---: | :---: | :---: | :---: | :---: |
| **`pessimistic`** | `3.5%` | `6.0%` | `2.0%` | `2.0%` | `2.5%` |
| **`average`** *(Default)* | `2.6%` | `4.8%` | `3.0%` | `3.5%` | `2.4%` |
| **`optimistic`** | `2.0%` | `3.8%` | `4.0%` | `4.5%` | `2.2%` |

### Default Two-Income Couple Sample Plan (`createDefaultPlan`)
- **Household Profile:** `householdMode: 'couple'`, `filingStatus: 'married_joint'` (automatically transitions to `'single'` after first death), `stateTaxRate: 5.0%`, `itemizedDeductions: $14,000`, `withdrawalOrder: 'cash_taxable_deferred_roth'`, `stepUpTaxableBasisOnFirstDeath: true`.
  - **Primary (`Spouse A`):** `currentAge: 45`, `retirementAge: 62`, `longevityAge: 90` (dies in simulation year `+45`).
  - **Spouse (`Spouse B`):** `currentAge: 43`, `retirementAge: 65`, `longevityAge: 95` (retires 5 calendar years after Spouse A; survives 7 years filing `single` from ages 89–95).
- **Accounts:**
  - Joint High-Yield Cash `$60k` (`joint`, `3.5%` / `1%` std)
  - Joint Taxable Brokerage `$240k` (`joint`, `$160k` basis, `+$18k/yr` to Primary age 62, `7.5%` / `15.5%`)
  - Spouse A Traditional 401(k) `$380k` (`primary`, `+$15k/yr` + `$5k` match to Primary age 62, `7.2%` / `14%`)
  - Spouse B Traditional 401(k) `$240k` (`spouse`, `+$12k/yr` + `$4k` match to Spouse age 65, `7.2%` / `14%`)
  - Spouse A Roth IRA `$85k` (`primary`, `+$3.5k/yr` to Primary age 62, `7.8%` / `16%`)
  - Spouse B Roth IRA `$65k` (`spouse`, `+$3.5k/yr` to Spouse age 65, `7.8%` / `16%`)
  - Primary Residence `$650k` (`joint`, `$450k` basis, `3.5%` / `6%`)
- **Liabilities:** Home Mortgage `$280k` (`joint`) at `3.75%` APR, `$2,150/mo`, `180` months remaining.
- **Incomes (Two-Income + Dual Social Security):**
  - Spouse A W-2 Salary `$115k/yr` (`primary`, Primary ages 45–62, wage growth, FICA + state taxable)
  - Spouse B W-2 Salary `$90k/yr` (`spouse`, Spouse ages 43–65, wage growth, FICA + state taxable)
  - Spouse A Social Security `$30k/yr` (`primary`, Primary ages 67–90, SS COLA)
  - Spouse B Social Security `$24k/yr` (`spouse`, Spouse ages 67–95, SS COLA — steps up to Spouse A's higher indexed benefit upon Spouse A's death)
- **Expenses (Owner-Specific & Joint Survivor-Adjusted):**
  - Core Living `$58k/yr` (`joint`, `must_spend`, full horizon, CPI, `survivorReductionPct: 0.20`)
  - Spouse A Pre-Medicare Healthcare `$9k/yr` (`primary`, `must_spend`, Primary ages 62–65, medical)
  - Spouse A Medicare & Medigap `$5k/yr` (`primary`, `must_spend`, Primary ages 65–90, medical)
  - Spouse B Medicare & Medigap `$5k/yr` (`spouse`, `must_spend`, Spouse ages 65–95, medical)
  - Travel & Hobbies `$18k/yr` (`joint`, `like_to_spend`, Primary 62 through Spouse 85, CPI, `survivorReductionPct: 0.25`)
  - Spouse A Late-Life LTC `$45k/yr` (`primary`, `must_spend`, Primary ages 86–90, medical)
  - Spouse B Late-Life LTC `$45k/yr` (`spouse`, `must_spend`, Spouse ages 91–95, medical)
