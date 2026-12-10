# the.good.life — User Guide

Welcome to **the.good.life**, a local-only personal retirement and longevity planner built for two-income couples (and individuals). Every calculation runs in your browser, and your plan is saved strictly in your browser's local IndexedDB storage — nothing is uploaded to any server.

---

## 1. Quick Start: Personalizing Your Plan

When you first open **the.good.life** (or click **Reset Default**), the app loads a realistic two-income couple sample plan and starts the **Interactive Guided Walkthrough** pointing you to each section to replace with your real numbers:

1. **Plan Studio → Profile & Assumptions:** Enter each spouse's name, current age, retirement age, longevity horizon (age 100+ supported), flat state tax rate, and economic preset (`Pessimistic`, `Average`, `Optimistic`, or custom).
2. **Plan Studio → Accounts:** Add your Cash, Taxable Brokerage (including **Cost Basis** for capital gains), Traditional 401(k)/IRA (`Tax-Deferred`), Roth, and Real Estate accounts tagged by owner (`Spouse A`, `Spouse B`, or `Joint`).
3. **Plan Studio → Liabilities:** Enter your mortgage (mortgage interest feeds itemized deductions automatically) and any other debts.
4. **Plan Studio → Incomes:** Enter both spouses' W-2 / self-employed salaries, pensions/annuities (with optional survivor continuation %), and Social Security claiming ages & estimated annual benefits.
5. **Plan Studio → Expenses:** Separate essential **Must Spend** obligations (core living, pre-Medicare healthcare, Medicare/Medigap, late-life LTC) from flexible **Like to Spend** lifestyle spending (travel, hobbies).
6. **Plan Studio → Roth & Guardrails:** Experiment with post-RMD Roth conversions and Guyton-Klinger dynamic withdrawal guardrails.
7. **Overview & Stress Tests:** Review your 1,000-trial Monte Carlo Chance of Success, P10–P90 bands, Net Worth trajectory, and run **Goal-Seek 95% Max Spend**.

---

## 2. Two-Income Households & The Survivor Filing Transition

Real couples rarely retire in the same year or pass away simultaneously. **the.good.life** models each spouse independently through the **second-to-die** longevity horizon:

- **Staggered Retirements & Per-Earner FICA Cap:** Each spouse has an independent retirement age and earned income timeline. The 6.2% Social Security FICA wage base cap (`$176,100` in 2025, indexed annually) applies separately to each earner, while the 0.9% Additional Medicare Tax applies to combined household wages above `$250,000` (MFJ) or `$200,000` (Single).
- **Year of First Death (IRS Pub 559 / IRC §6013(a)(3)):** In the calendar year the first spouse dies, the household still files **Married Filing Jointly (`MFJ`)**.
- **Subsequent Survivor Years ("Widow's Tax Penalty"):** Starting the year *after* the first spouse's death, the filing status automatically switches from **`MFJ` → `Single`**:
  - Federal ordinary and LTCG tax brackets compress to Single thresholds.
  - The standard deduction drops from MFJ (`$30,000` + `$1,600` per senior 65+) to Single (`$15,000` + `$2,000` if 65+).
  - Social Security Publication 915 provisional income thresholds tighten (`$32k/$44k` → `$25k/$34k`).
  - Medicare IRMAA thresholds drop from MFJ (`$212k+`) to Single (`$106k+`), while Medicare enrollee count drops from 2 to 1.
- **Social Security Survivor Step-Up:** While both spouses are alive, each collects their own benefit. After the first death, the lower benefit ends and the surviving spouse retains **the higher of the two benefits** (`max(Spouse A, Spouse B)`) growing with SS COLA.
- **Spousal IRA/401(k) Rollover (IRC §408(d)(3)):** Deceased-owned tax-deferred accounts automatically roll over to the surviving spouse and calculate future RMDs using the surviving spouse's age and SECURE 2.0 birth-year start age (`72`, `73`, or `75`).
- **Taxable Step-Up in Basis (Optional):** When enabled in Profile, deceased-owned taxable accounts step up 100% to market value and joint taxable accounts receive a 50% basis step-up upon the first death.
- **Survivor Expenses:** Owner-specific expenses (such as individual Medicare or LTC) cease automatically when that spouse dies. Joint expenses continue through second-to-die scaled by `1 - survivorReductionPct`.

---

## 3. Tax, RMD, Social Security & IRMAA Mechanics

All statutory tables start from 2025 IRS Rev. Proc. 2024-40 and 2025 CMS IRMAA schedules and index forward annually by General CPI (except statutory unindexed thresholds like IRS Pub 915 provisional income and Additional Medicare thresholds):

- **Two-Pass Tax & Withdrawal Solver:** Each simulation year runs two passes from a pre-withdrawal snapshot so tax-on-withdrawal (ordinary tax on 401(k)/IRA withdrawals, LTCG on taxable brokerage gains, and Pub 915 Social Security taxation) converges cleanly.
- **Standard vs. Itemized Deduction:** Every year automatically picks `max(Standard Deduction + Age 65+ Bonus, Base Itemized Deductions + Annual Mortgage Interest)`.
- **2-Year MAGI Lookback for IRMAA:** Medicare Part B & D IRMAA surcharges in year `T` use your household MAGI from year `T - 2`. Large Roth conversions or capital gains at age 63+ can trigger IRMAA two years later.
- **Cash Surplus Routing:** Any annual cash surplus (such as working years where income exceeds spending, taxes, debt, and contributions) deposits automatically into your first Cash account (or Taxable account, incrementing cost basis).

---

## 4. Monte Carlo Stress Testing & Sampling Methods

The Monte Carlo engine runs **1,000 correlated monthly trials** in a background Web Worker so the interface stays responsive:

- **Log-Normal (Recommended Default):** Geometric Brownian motion step preventing returns `< -100%` and capturing volatility drag, with cross-asset market correlations (`0.85` equities, `-0.15` bonds, `0.35` real estate, `0.65` balanced, `0.0` cash).
- **Normal:** Linear monthly return approximation clamped at `-95%`.
- **Fat-Tail Student-t (`df = 5`):** Variance-normalized Student-t shocks inside the log-normal model to stress-test extreme market crashes.
- **Historical Block Bootstrap:** Resamples contiguous 12–36 month regime blocks spanning historical market cycles (stagflation, bear markets, rate shocks, and bull expansions).

---

## 5. Strategy Lab: Roth Conversions, Guardrails & Goal-Seek

- **Roth Conversions (EXT-01):** Transfers money from `Tax-Deferred` to `Roth` *after* mandatory RMDs are satisfied. Choose **Fixed Annual Amount** or **Fill Target Federal Bracket** (which dynamically fills the `MFJ` bracket while both spouses are alive, helping defuse future `Single`-bracket RMD tax spikes!). Check the **Lifetime Tax Delta** KPI to compare total taxes with vs. without conversions.
- **Guyton-Klinger Guardrails (EXT-03):** Engages once all alive spouses are retired. If the annual portfolio withdrawal rate rises above the **Upper Guardrail**, spending cuts by the adjustment step (clamped to `0.65x`); if it falls below the **Lower Guardrail**, spending boosts (clamped to `1.50x`). Choose **Like to Spend Only** (protecting essential `Must Spend`) or **All Spending**, and toggle whether scheduled debt payments and prior-year taxes count in the withdrawal-rate numerator.
- **Goal-Seek Max Spend (EXT-02):** Runs a binary search in a Web Worker to find the maximum additional annual `"Like to Spend"` funded from full retirement through second-to-die longevity at your target success rate (default `95%`). If your baseline plan is already below target, Goal-Seek displays a clear error instead of guessing. Applying a result appends or combines into the single `Goal-Seek Additional Lifestyle` row.

---

## 6. Local Storage, Google Sheets Sync, JSON Backup & CSV Export

- **IndexedDB Auto-Save:** Changes save locally after a brief debounce. No cloud accounts or tracking by default.
- **Private Google Sheets Two-Way Sync (`Google Sheets` button in header):**
  - Connect directly from your browser to a **private** Google Sheet using Google Identity Services (OAuth 2.0) and the Google Sheets API v4 — no backend server and no public sharing needed.
  - Click **Create New Sheet from Plan** to auto-generate a formatted workbook with `Profile`, `Accounts`, `Liabilities`, `Incomes`, `Expenses`, and `Annual Ledger` tabs.
  - Edit your household numbers in Google Sheets and click **Pull from Sheet** to refresh **the.good.life**, or click **Push to Sheet** to write your latest plan and computed Annual Ledger back to Google Sheets.
  - Requires a one-time free Google Cloud OAuth 2.0 Web Client ID (step-by-step instructions are built into the Google Sheets Sync dialog). Note: Google OAuth requires `http://localhost:5173` or `https://` origins.
- **Export / Import JSON:** Download a portable `.json` snapshot of your full plan anytime to back up or compare scenarios. Legacy single-person plans import cleanly and upgrade automatically.
- **Export CSV:** Download the full year-by-year **Annual Ledger** (including both spouses' ages, filing status transitions, RMDs, Roth conversions, tax components, IRMAA, withdrawals by bucket, and ending net worth) for spreadsheet inspection.
- **Reset Default:** Clears local IndexedDB storage, restores the default two-income sample plan, and restarts the guided walkthrough.
