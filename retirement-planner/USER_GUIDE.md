# User Guide

## Getting Started

When you open the app, a pre-populated sample plan loads automatically and saves to your browser's `IndexedDB`. Every edit updates the deterministic projections immediately and re-runs the 1,000-trial Monte Carlo simulation in the background.

## Top Toolbar & KPI Strip

### Toolbar Actions
- **Import JSON / Export JSON:** Save or restore your complete plan (profile, accounts, debts, incomes, expenses, Roth, and guardrail settings) as a `.json` file.
- **Export CSV:** Download the full year-by-year simulation ledger (inflows, expenses, RMDs, Roth conversions, taxes, withdrawals, shortfalls, and ending balances).
- **Max Spend (95%):** Runs Goal-Seek to find the maximum additional annual `"Like to Spend"` you can afford in retirement while maintaining at least a **95% Chance of Success**.
- **Reset Sample:** Clears browser storage and restores the default sample plan.

### KPI Cards
- **Chance of Success:** Percentage of 1,000 Monte Carlo trials where your liquid portfolio remains above `\$0` through your longevity age.
- **Net Worth at Longevity:** Deterministic ending net worth (liquid portfolio + real estate − debt) alongside the median (P50) Monte Carlo liquid portfolio.
- **Lifetime Taxes & IRMAA:** Cumulative Federal, Capital Gains, FICA, State taxes, and Medicare Part B/D IRMAA surcharges. When Roth Conversions are enabled, shows the net tax savings or cost vs. no conversions.
- **Deterministic Shortfall:** Shows `None` if fully funded, or the first age and dollar amount of any funding gap.

---

## Tabs

### 1. View Full Plan
- **Deterministic Net Worth & Liquid Portfolio:** Hover over any age to inspect exact total net worth vs. investable liquid assets.
- **Monte Carlo Liquid Portfolio:** Displays P10–P90 and P25–P75 confidence bands with the P50 median line. Use the **Withdrawal Guardrails** checkbox in the card header to toggle dynamic spending guardrails on/off.
- **Guardrail "Like to Spend" Realization:** Appears below the main charts whenever Withdrawal Guardrails are enabled. Shows:
  - **% years cut (`< 98%`)** and **% years boosted (`> 102%`)** across all retirement-year trials.
  - **Avg P10–P90** annual realized `"Like to Spend"`.
  - Chart comparing your **Planned Baseline (100%)** dashed line against **P50 Realized** and shaded **Prosperity (green)** / **Cut (amber)** bands.
- **Annual Cash-Flow & Tax Ledger:** Year-by-year table of inflows, `Must Spend`, `Like Spend`, debt payments, RMDs, Roth conversions, each tax component, withdrawals, shortfalls (highlighted in red), liquid portfolio, and net worth.

### 2. Profile & Assumptions
- **Household & Tax Profile:** Set current age, retirement age, longevity age, birth year (determines RMD start age 73 vs. 75), filing status (`Married Filing Jointly` or `Single`), flat state tax rate, base itemized deductions, and account withdrawal order.
- **Economic Assumptions:** Choose `Pessimistic`, `Average`, or `Optimistic` presets, or customize General CPI, Medical Inflation, Wage Growth, Housing Appreciation, and Social Security COLA.
- **Roth Conversion Strategy:**
  - Toggle **Enable Roth Conversions**.
  - **Fill Federal Tax Bracket:** Automatically converts enough `tax_deferred` funds each year between `Start Age` and `End Age` (after RMDs) to reach the top of the selected bracket (`10%`, `12%`, `22%`, `24%`, `32%`).
  - **Fixed Annual Amount:** Converts a flat dollar amount each year.
- **Monte Carlo Withdrawal Guardrails:**
  - Toggle **Enable Guardrails in Monte Carlo**.
  - Configure **Target Withdrawal Rate** (default `4.5%`), **Upper Trigger** (`+20%` above target triggers a cut), **Lower Trigger** (`-20%` below target triggers a raise), and **Spending Adjustment** (`10%` step).

### 3. Accounts & Debts
- Add, edit, or remove accounts (`Cash`, `Taxable Brokerage`, `Tax-Deferred`, `Roth`, `Real Estate`) with balance, annual contribution, expected return (AAGR), and standard deviation (used in Monte Carlo).
- Add, edit, or remove liabilities (`Mortgage`, `Student Loan`, `Credit Card`, `Other`) with balance, APR, and monthly payment.

### 4. Income & Expenses
- **Income Streams:** Model `W-2 Salary`, `Side Income`, `Pension`, `Rental`, `Social Security`, or `Other` with independent start/end ages and growth rules (`Wage Growth`, `SS COLA`, `Fixed %`).
- **Expenses:** Categorize each item as `Must Spend (Essential)` or `Like to Spend (Discretionary)` and bind it to `General CPI`, `Medical Inflation`, or `Fixed Nominal`.

---

## Using Goal-Seek (Max Spend at 95%)

1. Click **Max Spend (95%)** in the top toolbar.
2. **If your current plan already achieves ≥ 95% success:** A green/teal banner displays the recommended maximum annual retirement spend and the additional `"Like to Spend"` amount. Click **Add "Like to Spend" Row** to append (or update/combine into) a single `"Goal-Seek Additional Spending (95%)"` row without altering any existing expenses.
3. **If your current plan is below 95% success:** A red error banner reports the current success rate and informs you that 95% cannot be reached without decreasing existing expenses.
