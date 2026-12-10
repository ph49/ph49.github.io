import { describe, expect, it } from 'vitest';
import { createDefaultPlan } from '../../data/defaultPlan';
import {
  exportLedgerCsv,
  exportPlanJson,
  parsePlanJson,
} from '../../storage/exportUtils';
import {
  extractSpreadsheetId,
  planToSheetValues,
  sheetValuesToPlan,
} from '../../storage/googleSheets';
import type { Plan } from '../../types/plan';
import {
  GOAL_SEEK_EXPENSE_ID,
  findMaxSpendForSuccess,
  withAdditionalLikeToSpend,
} from '../goalSeek';
import { runMonteCarlo } from '../monteCarlo';
import { simulatePlan } from '../simulate';
import {
  computeCapitalGainsTax,
  computeFederalOrdinaryTax,
  computeFicaTax,
  computeHouseholdFicaTax,
  computeIrmaaSurcharge,
  computeRmd,
  computeTaxableSocialSecurity,
  getEffectiveFilingStatus,
  getFederalBracketCeiling,
  getHouseholdStandardDeduction,
  getRmdStartAge,
  getStandardDeduction,
} from '../taxRules';

describe('Tax, RMD, Social Security, IRMAA & Survivor rules', () => {
  it('computes SECURE 2.0 RMD start ages and Uniform Lifetime Table III distributions', () => {
    expect(getRmdStartAge(1950)).toBe(72);
    expect(getRmdStartAge(1955)).toBe(73);
    expect(getRmdStartAge(1959)).toBe(73);
    expect(getRmdStartAge(1960)).toBe(75);
    expect(getRmdStartAge(1981)).toBe(75);

    expect(computeRmd(1000000, 74, 1965)).toBe(0);
    expect(computeRmd(1000000, 75, 1965)).toBeCloseTo(1000000 / 24.6, 2);
    expect(computeRmd(530000, 73, 1955)).toBeCloseTo(20000, 2);
  });

  it('computes IRS Pub 915 taxable Social Security across provisional income tiers', () => {
    expect(computeTaxableSocialSecurity(30000, 10000, 'married_joint')).toBe(0);
    expect(computeTaxableSocialSecurity(24000, 25000, 'married_joint')).toBeCloseTo(2500, 2);
    expect(computeTaxableSocialSecurity(40000, 120000, 'married_joint')).toBeCloseTo(34000, 2);
    expect(computeTaxableSocialSecurity(30000, 100000, 'single')).toBeCloseTo(25500, 2);
  });

  it('computes Federal ordinary, LTCG stacking, per-earner FICA, and 2-year IRMAA surcharges accurately', () => {
    expect(getStandardDeduction('married_joint', 60, 1)).toBe(30000);
    expect(getStandardDeduction('married_joint', 65, 1)).toBe(33200);
    expect(getHouseholdStandardDeduction('married_joint', 1, 1)).toBe(31600);
    expect(getHouseholdStandardDeduction('single', 1, 1)).toBe(17000);

    const ceiling22 = getFederalBracketCeiling(0.22, 'married_joint', 1);
    expect(ceiling22).toBe(206700);
    expect(computeFederalOrdinaryTax(23850, 'married_joint', 1)).toBeCloseTo(2385, 2);
    expect(computeCapitalGainsTax(50000, 80000, 'married_joint', 1)).toBeCloseTo(4995, 2);

    // Single earner over OASDI cap
    const ficaSingleHigh = computeFicaTax(300000, 'married_joint', 1);
    expect(ficaSingleHigh).toBeCloseTo(
      176100 * 0.062 + 300000 * 0.0145 + 50000 * 0.009,
      2,
    );

    // Two-earner household ($150k + $150k = $300k): BOTH earners are below $176.1k cap,
    // so OASDI applies to full $300k (higher than single $300k earner!)
    const ficaTwoEarner = computeHouseholdFicaTax(150000, 150000, 'married_joint', 1);
    expect(ficaTwoEarner).toBeCloseTo(
      300000 * 0.062 + 300000 * 0.0145 + 50000 * 0.009,
      2,
    );
    expect(ficaTwoEarner).toBeGreaterThan(ficaSingleHigh);

    // IRMAA enrollees & MFJ vs Single thresholds
    expect(computeIrmaaSurcharge(300000, 64, 'married_joint', 1)).toBe(0);
    expect(computeIrmaaSurcharge(200000, 66, 'married_joint', 1, 2)).toBe(0);
    // Same $200k MAGI as Single with 1 enrollee triggers high IRMAA!
    expect(computeIrmaaSurcharge(200000, 66, 'single', 1, 1)).toBeGreaterThan(3000);
  });

  it('transitions effective filing status from married_joint to single only after year of first death', () => {
    expect(getEffectiveFilingStatus('married_joint', true, true, false)).toBe('married_joint');
    // Year of first death still files MFJ (IRC §6013(a)(3))
    expect(getEffectiveFilingStatus('married_joint', false, true, true)).toBe('married_joint');
    // Subsequent survivor years switch to Single
    expect(getEffectiveFilingStatus('married_joint', false, true, false)).toBe('single');
    expect(getEffectiveFilingStatus('married_joint', true, false, false)).toBe('single');
  });
});

describe('Two-income couple simulation, Survivor Transition, Monte Carlo, Roth, Goal-Seek & Guardrails', () => {
  it('simulates the default two-income couple plan through second-to-die longevity with RMDs and CSV export', () => {
    const plan = createDefaultPlan();
    const ledger = simulatePlan(plan, { startYear: 2026 });

    // Primary 45->90 (45 yrs), Spouse 43->95 (52 yrs) => 53 rows (yearIndex 0..52)
    expect(ledger.length).toBe(53);
    expect(ledger[0].primaryAge).toBe(45);
    expect(ledger[0].spouseAge).toBe(43);
    expect(ledger[ledger.length - 1].primaryAlive).toBe(false);
    expect(ledger[ledger.length - 1].spouseAlive).toBe(true);
    expect(ledger[ledger.length - 1].spouseAge).toBe(95);

    const primaryRmdAge = getRmdStartAge(plan.profile.primary.birthYear);
    const preRmdRow = ledger.find((r) => r.primaryAge === primaryRmdAge - 1)!;
    const rmdRow = ledger.find((r) => r.primaryAge === primaryRmdAge)!;
    expect(preRmdRow.primaryRmd).toBe(0);
    expect(rmdRow.primaryRmd).toBeGreaterThan(0);

    // Default plan succeeds deterministically
    const totalShortfall = ledger.reduce((s, r) => s + r.shortfall, 0);
    expect(totalShortfall).toBe(0);
    expect(ledger[ledger.length - 1].endingNetWorth).toBeGreaterThan(0);

    // CSV & JSON export verification (plus legacy v1 migration)
    const csv = exportLedgerCsv(ledger);
    const lines = csv.trim().split('\n');
    expect(lines.length).toBe(ledger.length + 1);
    expect(lines[0]).toContain('FilingStatus');
    expect(lines[0]).toContain('EndingNetWorth');

    const roundTrip = parsePlanJson(exportPlanJson(plan));
    expect(roundTrip.profile.primary.retirementAge).toBe(plan.profile.primary.retirementAge);
    expect(roundTrip.profile.spouse?.longevityAge).toBe(plan.profile.spouse?.longevityAge);
  });

  it('transitions filing status from married_joint to single after first death with SSA survivor benefit and spousal RMD rollover', () => {
    const plan = createDefaultPlan();
    const ledger = simulatePlan(plan, { startYear: 2026 });

    // Year of first death: Primary age 90 (yearIndex = 45), Spouse age 88 -> still MFJ
    const yearOfDeath = ledger[45];
    expect(yearOfDeath.primaryAge).toBe(90);
    expect(yearOfDeath.primaryAlive).toBe(true);
    expect(yearOfDeath.spouseAlive).toBe(true);
    expect(yearOfDeath.effectiveFilingStatus).toBe('married_joint');

    // First survivor year: yearIndex = 46, Primary dead, Spouse age 89 -> switches to Single
    const firstSurvivor = ledger[46];
    expect(firstSurvivor.primaryAlive).toBe(false);
    expect(firstSurvivor.spouseAlive).toBe(true);
    expect(firstSurvivor.spouseAge).toBe(89);
    expect(firstSurvivor.effectiveFilingStatus).toBe('single');

    // Standard deduction drops sharply from MFJ to Single
    expect(firstSurvivor.deductionUsed).toBeLessThan(yearOfDeath.deductionUsed);

    // SSA Survivor Benefit Rule: Spouse B ($24k base) steps up to Spouse A's higher $30k base indexed by SS COLA
    const expectedHigherSs = 30000 * Math.pow(1 + plan.assumptions.ssCola, 46);
    expect(firstSurvivor.socialSecurityInflow).toBeCloseTo(expectedHigherSs, 0);

    // Spousal RMD Rollover: Primary RMD becomes 0 and Spouse RMD absorbs rolled-over pre-tax balance
    expect(firstSurvivor.primaryRmd).toBe(0);
    expect(firstSurvivor.spouseRmd).toBeGreaterThan(yearOfDeath.spouseRmd);
  });

  it('runs Monte Carlo trials with valid percentile ordering', () => {
    const plan = createDefaultPlan();
    const mc = runMonteCarlo(plan, 180, { seed: 12345 });

    expect(mc.trials).toBe(180);
    expect(mc.chanceOfSuccess).toBeGreaterThanOrEqual(0);
    expect(mc.chanceOfSuccess).toBeLessThanOrEqual(100);
    expect(mc.ages.length).toBe(53);

    for (let i = 0; i < mc.ages.length; i++) {
      expect(mc.p10[i]).toBeLessThanOrEqual(mc.p25[i] + 1e-6);
      expect(mc.p25[i]).toBeLessThanOrEqual(mc.p50[i] + 1e-6);
      expect(mc.p50[i]).toBeLessThanOrEqual(mc.p75[i] + 1e-6);
      expect(mc.p75[i]).toBeLessThanOrEqual(mc.p90[i] + 1e-6);
    }

    for (const method of ['normal', 'fat_tail_t', 'historical_bootstrap'] as const) {
      const alt = runMonteCarlo(plan, 60, { seed: 99, samplingMethod: method });
      expect(alt.samplingMethod).toBe(method);
      expect(alt.p10[alt.p10.length - 1]).toBeLessThanOrEqual(
        alt.p90[alt.p90.length - 1] + 1e-6,
      );
    }
  });

  it('executes fixed-amount and bracket-filling Roth conversions', () => {
    const basePlan = createDefaultPlan();

    const fixedPlan: Plan = {
      ...basePlan,
      rothConversion: {
        enabled: true,
        mode: 'fixed_amount',
        annualAmount: 40000,
        targetBracketRate: 0.22,
        startAge: 67,
        endAge: 72,
      },
    };
    const fixedLedger = simulatePlan(fixedPlan, { startYear: 2026 });
    const age68Fixed = fixedLedger.find((r) => r.primaryAge === 68)!;
    expect(age68Fixed.rothConversion).toBeCloseTo(40000, 0);

    const fillPlan: Plan = {
      ...basePlan,
      rothConversion: {
        enabled: true,
        mode: 'fill_bracket',
        annualAmount: 0,
        targetBracketRate: 0.22,
        startAge: 67,
        endAge: 74,
      },
    };
    const fillLedger = simulatePlan(fillPlan, { startYear: 2026 });
    const totalConverted = fillLedger.reduce((s, r) => s + r.rothConversion, 0);
    expect(totalConverted).toBeGreaterThan(200000);

    const baseEndRoth = simulatePlan(basePlan, { startYear: 2026 }).at(-1)!.endingRoth;
    const fillEndRoth = fillLedger.at(-1)!.endingRoth;
    expect(fillEndRoth).toBeGreaterThan(baseEndRoth);
  });

  it('goal-seeks additional like-to-spend for 95% success and errors if below 95%', () => {
    const basePlan = createDefaultPlan();

    const feasibleResult = findMaxSpendForSuccess(basePlan, 95);
    expect(feasibleResult.feasible).toBe(true);
    expect(feasibleResult.additionalAnnualSpend).toBeGreaterThan(0);
    expect(feasibleResult.achievedSuccessPct).toBeGreaterThanOrEqual(95);

    const appliedOnce = withAdditionalLikeToSpend(basePlan, 10000);
    const appliedTwice = withAdditionalLikeToSpend(appliedOnce, 5000);
    const gsRows = appliedTwice.expenses.filter((e) => e.id === GOAL_SEEK_EXPENSE_ID);
    expect(gsRows.length).toBe(1);
    expect(gsRows[0].tier).toBe('like_to_spend');
    expect(gsRows[0].owner).toBe('joint');
    expect(gsRows[0].annualAmount).toBe(15000);

    const stressedPlan: Plan = {
      ...basePlan,
      expenses: [
        ...basePlan.expenses,
        {
          id: 'exp-extreme',
          name: 'Unsustainable Yacht Expense',
          owner: 'joint',
          tier: 'must_spend',
          annualAmount: 240000,
          startAge: 62,
          endAge: 100,
          inflationType: 'general',
        },
      ],
    };
    const infeasibleResult = findMaxSpendForSuccess(stressedPlan, 95);
    expect(infeasibleResult.feasible).toBe(false);
    expect(infeasibleResult.additionalAnnualSpend).toBe(0);
    expect(infeasibleResult.errorMessage).toBeTruthy();
  }, 25000);

  it('improves or maintains Monte Carlo success when withdrawal guardrails are enabled', () => {
    const basePlan = createDefaultPlan();
    const tightPlan: Plan = {
      ...basePlan,
      expenses: [
        ...basePlan.expenses,
        {
          id: 'exp-luxury',
          name: 'Discretionary Luxury Travel',
          owner: 'joint',
          tier: 'like_to_spend',
          annualAmount: 85000,
          startAge: 67,
          endAge: 100,
          inflationType: 'general',
        },
      ],
      guardrails: {
        ...basePlan.guardrails,
        enabled: false,
      },
    };

    const withoutGuardrails = runMonteCarlo(tightPlan, 250, { seed: 777 });

    const withGuardrailsPlan: Plan = {
      ...tightPlan,
      guardrails: {
        enabled: true,
        initialWithdrawalRate: 0.045,
        upperGuardrailPct: 0.055,
        lowerGuardrailPct: 0.035,
        spendingAdjustmentPct: 0.1,
        scope: 'like_to_spend_only',
        includeDebtAndTaxesInRate: true,
      },
    };

    const withGuardrails = runMonteCarlo(withGuardrailsPlan, 250, { seed: 777 });
    expect(withGuardrails.chanceOfSuccess).toBeGreaterThanOrEqual(
      withoutGuardrails.chanceOfSuccess,
    );
    expect(withGuardrails.guardrailStats).toBeDefined();
    expect(withGuardrails.guardrailStats!.p50LikeToSpend.length).toBe(
      withGuardrails.ages.length,
    );
  });

  it('round-trips a full two-income couple plan through Google Sheets tabular values', () => {
    expect(
      extractSpreadsheetId(
        'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz_12345/edit#gid=0',
      ),
    ).toBe('1AbCdEfGhIjKlMnOpQrStUvWxYz_12345');
    expect(extractSpreadsheetId('1RawSpreadsheetId99')).toBe('1RawSpreadsheetId99');

    const plan = createDefaultPlan();
    plan.profile.primary.name = 'Alex';
    plan.profile.spouse!.name = 'Jordan';
    plan.rothConversion.enabled = true;
    plan.guardrails.enabled = true;

    const ledger = simulatePlan(plan, { startYear: 2026 });
    const workbook = planToSheetValues(plan, ledger);

    expect(workbook.Profile.length).toBeGreaterThan(25);
    expect(workbook['Annual Ledger']?.length).toBe(ledger.length + 1);

    // Simulate user editing formatted currency, percentage, and spouse display name in Sheets
    workbook.Accounts[1][1] = 'Jordan';
    workbook.Accounts[1][4] = '$75,000';
    workbook.Accounts[1][9] = '4.25%';

    const restored = sheetValuesToPlan(workbook, createDefaultPlan());

    expect(restored.profile.primary.name).toBe('Alex');
    expect(restored.profile.spouse?.name).toBe('Jordan');
    expect(restored.profile.primary.longevityAge).toBe(plan.profile.primary.longevityAge);
    expect(restored.profile.spouse?.longevityAge).toBe(plan.profile.spouse?.longevityAge);
    expect(restored.profile.stateTaxRate).toBeCloseTo(plan.profile.stateTaxRate, 5);
    expect(restored.rothConversion.enabled).toBe(true);
    expect(restored.guardrails.enabled).toBe(true);

    expect(restored.accounts.length).toBe(plan.accounts.length);
    expect(restored.accounts[0].owner).toBe('spouse');
    expect(restored.accounts[0].balance).toBe(75000);
    expect(restored.accounts[0].expectedReturn).toBeCloseTo(0.0425, 5);

    expect(restored.liabilities.length).toBe(plan.liabilities.length);
    expect(restored.incomes.length).toBe(plan.incomes.length);
    expect(restored.expenses.length).toBe(plan.expenses.length);
    expect(restored.expenses[0].survivorReductionPct).toBeCloseTo(0.2, 5);
  });
});
