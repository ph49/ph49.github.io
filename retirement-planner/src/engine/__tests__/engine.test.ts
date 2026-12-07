import { describe, expect, it } from 'vitest';
import { createDefaultPlan } from '../../data/defaultPlan';
import { exportLedgerCsv } from '../../storage/exportUtils';
import { findMaxSpendForSuccess, withAdditionalLikeToSpend } from '../goalSeek';
import { runMonteCarlo } from '../monteCarlo';
import { simulatePlan } from '../simulate';
import {
  computeIrmaaSurcharge,
  computeRmd,
  computeTaxableSocialSecurity,
  getRmdStartAge,
} from '../taxRules';

describe('Tax, RMD, Social Security & IRMAA rules', () => {
  it('applies SECURE 2.0 RMD start ages and Uniform Lifetime Table', () => {
    expect(getRmdStartAge(1955)).toBe(73);
    expect(getRmdStartAge(1960)).toBe(75);
    expect(computeRmd(74, 1960, 1_000_000)).toBe(0);
    expect(computeRmd(75, 1960, 1_000_000)).toBeCloseTo(1_000_000 / 24.6, 2);
  });

  it('computes IRS Publication 915 taxable Social Security tiers', () => {
    expect(computeTaxableSocialSecurity(10000, 30000, 'married_joint')).toBe(0);
    const mid = computeTaxableSocialSecurity(25000, 30000, 'married_joint');
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(0.85 * 30000);
    expect(computeTaxableSocialSecurity(120000, 40000, 'married_joint')).toBeCloseTo(
      0.85 * 40000,
      2,
    );
  });

  it('computes Medicare IRMAA surcharges at age 65+ and 0 before 65', () => {
    expect(computeIrmaaSurcharge(64, 500000, 'married_joint', 1)).toBe(0);
    expect(computeIrmaaSurcharge(66, 150000, 'married_joint', 1)).toBe(0);
    expect(computeIrmaaSurcharge(66, 300000, 'married_joint', 1)).toBeGreaterThan(
      0,
    );
  });
});

describe('Deterministic & Monte Carlo simulation engines', () => {
  it('simulates the default plan through longevity with RMDs and CSV export', () => {
    const plan = createDefaultPlan();
    const rows = simulatePlan(plan);
    expect(rows.length).toBe(
      plan.profile.longevityAge - plan.profile.currentAge + 1,
    );
    const rmdRow = rows.find((r) => r.age === 76);
    expect(rmdRow?.rmdAmount).toBeGreaterThan(0);
    const csv = exportLedgerCsv(rows);
    expect(csv.split('\n').length).toBe(rows.length + 1);
  });

  it('runs Monte Carlo trials with valid percentile ordering', () => {
    const plan = createDefaultPlan();
    const mc = runMonteCarlo(plan, 100, 123);
    expect(mc.trials).toBe(100);
    expect(mc.chanceOfSuccess).toBeGreaterThanOrEqual(0);
    expect(mc.chanceOfSuccess).toBeLessThanOrEqual(100);
    for (let i = 0; i < mc.ages.length; i++) {
      expect(mc.p10[i]).toBeLessThanOrEqual(mc.p50[i]);
      expect(mc.p50[i]).toBeLessThanOrEqual(mc.p90[i]);
    }
  });

  it('executes fixed-amount and bracket-filling Roth conversions', () => {
    const fixedPlan = createDefaultPlan();
    fixedPlan.rothConversion = {
      enabled: true,
      mode: 'fixed_amount',
      annualAmount: 40000,
      targetBracketRate: 0.22,
      startAge: 62,
      endAge: 65,
    };
    const fixedRows = simulatePlan(fixedPlan);
    const row63 = fixedRows.find((r) => r.age === 63);
    const row66 = fixedRows.find((r) => r.age === 66);
    expect(row63?.rothConversion).toBeCloseTo(40000, 0);
    expect(row66?.rothConversion).toBe(0);

    const basePlan = createDefaultPlan();
    const baseRows = simulatePlan(basePlan);
    const baseRow63 = baseRows.find((r) => r.age === 63);
    expect(row63!.endingRoth).toBeGreaterThan(baseRow63!.endingRoth);

    const bracketPlan = createDefaultPlan();
    bracketPlan.rothConversion = {
      enabled: true,
      mode: 'fill_bracket',
      annualAmount: 0,
      targetBracketRate: 0.22,
      startAge: 62,
      endAge: 70,
    };
    const bracketRows = simulatePlan(bracketPlan);
    const bRow63 = bracketRows.find((r) => r.age === 63);
    expect(bRow63?.rothConversion).toBeGreaterThan(0);
  });

  it('goal-seeks additional like-to-spend for 95% success and errors if below 95%', () => {
    const plan = createDefaultPlan();
    plan.accounts = plan.accounts.map((a) =>
      a.type === 'tax_deferred' ? { ...a, balance: 1_800_000 } : a,
    );
    const res95 = findMaxSpendForSuccess(plan, 95, 100, 200);
    expect(res95.feasible).toBe(true);
    expect(res95.achievedSuccessPct).toBeGreaterThanOrEqual(95);
    expect(res95.recommendedMaxSpend).toBeGreaterThanOrEqual(
      res95.currentAnnualSpend,
    );

    const updated = withAdditionalLikeToSpend(plan, res95.additionalAnnualSpend);
    if (res95.additionalAnnualSpend > 0) {
      expect(updated.expenses.length).toBe(plan.expenses.length + 1);
      expect(updated.expenses[updated.expenses.length - 1].tier).toBe(
        'like_to_spend',
      );
      expect(updated.expenses.slice(0, plan.expenses.length)).toEqual(
        plan.expenses,
      );

      // Applying a second time combines into the single goal-seek row
      const updatedTwice = withAdditionalLikeToSpend(updated, 5000);
      expect(updatedTwice.expenses.length).toBe(plan.expenses.length + 1);
      expect(updatedTwice.expenses[updatedTwice.expenses.length - 1].annualAmount).toBe(
        Math.round(res95.additionalAnnualSpend) + 5000,
      );
    }

    const overspent = createDefaultPlan();
    overspent.expenses[0].annualAmount = 250000;
    const failRes = findMaxSpendForSuccess(overspent, 95, 100, 200);
    expect(failRes.feasible).toBe(false);
    expect(failRes.additionalAnnualSpend).toBe(0);
    expect(failRes.errorMessage).toBeTruthy();
  });

  it('improves or maintains Monte Carlo success when withdrawal guardrails are enabled', () => {
    const noGuardrails = createDefaultPlan();
    noGuardrails.guardrails = {
      enabled: false,
      initialWithdrawalRate: 0.045,
      upperGuardrailPct: 0.2,
      lowerGuardrailPct: 0.2,
      spendingAdjustmentPct: 0.1,
    };
    const withGuardrails = {
      ...noGuardrails,
      guardrails: {
        ...noGuardrails.guardrails,
        enabled: true,
        scope: 'all_spending' as const,
      },
    };

    const mcOff = runMonteCarlo(noGuardrails, 250, 99);
    const mcOn = runMonteCarlo(withGuardrails, 250, 99);
    expect(mcOn.chanceOfSuccess).toBeGreaterThanOrEqual(mcOff.chanceOfSuccess);
    expect(mcOff.guardrailStats).toBeUndefined();
    expect(mcOn.guardrailStats).toBeDefined();
    const gs = mcOn.guardrailStats!;
    expect(gs.pctYearsCut).toBeGreaterThanOrEqual(0);
    expect(gs.pctYearsBoosted).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < gs.retirementAges.length; i++) {
      expect(gs.spendP10[i]).toBeLessThanOrEqual(gs.spendP50[i]);
      expect(gs.spendP50[i]).toBeLessThanOrEqual(gs.spendP90[i]);
    }
  });

  it('supports log_normal vs normal sampling and protects mustSpend in like_to_spend_only scope', () => {
    const base = createDefaultPlan();
    const mcLog = runMonteCarlo({ ...base, samplingMethod: 'log_normal' }, 100, 7);
    const mcNorm = runMonteCarlo({ ...base, samplingMethod: 'normal' }, 100, 7);
    expect(mcLog.chanceOfSuccess).toBeGreaterThanOrEqual(0);
    expect(mcNorm.chanceOfSuccess).toBeGreaterThanOrEqual(0);

    // Protect mustSpend when scope === 'like_to_spend_only'
    const grPlan = createDefaultPlan();
    grPlan.guardrails = {
      enabled: true,
      initialWithdrawalRate: 0.01, // force immediate guardrail cut
      upperGuardrailPct: 0.1,
      lowerGuardrailPct: 0.1,
      spendingAdjustmentPct: 0.2,
      scope: 'like_to_spend_only',
      includeDebtAndTaxesInRate: true,
    };
    const noGrRows = simulatePlan(base);
    const grRows = simulatePlan(grPlan, undefined, { applyGuardrails: true });
    const retNoGr = noGrRows.find((r) => r.age === 65)!;
    const retGr = grRows.find((r) => r.age === 65)!;
    expect(retGr.mustSpend).toBeCloseTo(retNoGr.mustSpend, 2);
    expect(retGr.likeToSpend).toBeLessThan(retNoGr.likeToSpend);
  });
});
