import { ExpenseItem, Plan } from '../types/plan';
import { runMonteCarlo } from './monteCarlo';

export interface GoalSeekResult {
  feasible: boolean;
  errorMessage?: string;
  targetSuccessPct: number;
  currentAnnualSpend: number;
  additionalAnnualSpend: number;
  recommendedMaxSpend: number;
  achievedSuccessPct: number;
  durationMs: number;
}

export function getRetirementBaseSpend(plan: Plan): number {
  const refAge = Math.max(plan.profile.currentAge, plan.profile.retirementAge);
  const active = plan.expenses.filter(
    (e) => refAge >= e.startAge && refAge <= e.endAge,
  );
  const list = active.length > 0 ? active : plan.expenses;
  return list.reduce((s, e) => s + e.annualAmount, 0);
}

export const GOAL_SEEK_EXPENSE_ID = 'exp-goalseek-additional';

export function isGoalSeekExpense(expense: ExpenseItem): boolean {
  return (
    expense.id === GOAL_SEEK_EXPENSE_ID ||
    expense.id.startsWith('exp-goalseek-')
  );
}

export function createGoalSeekExpense(
  plan: Plan,
  annualAmount: number,
): ExpenseItem {
  return {
    id: GOAL_SEEK_EXPENSE_ID,
    name: 'Goal-Seek Additional Spending (95%)',
    tier: 'like_to_spend',
    category: 'Discretionary',
    annualAmount: Math.round(annualAmount),
    startAge: Math.max(plan.profile.currentAge, plan.profile.retirementAge),
    endAge: plan.profile.longevityAge,
    inflationType: 'general',
  };
}

export function withAdditionalLikeToSpend(
  plan: Plan,
  additionalAnnualSpend: number,
): Plan {
  if (additionalAnnualSpend <= 0) return plan;
  const existingGoalSeekTotal = plan.expenses
    .filter(isGoalSeekExpense)
    .reduce((sum, e) => sum + e.annualAmount, 0);
  const otherExpenses = plan.expenses.filter((e) => !isGoalSeekExpense(e));
  return {
    ...plan,
    expenses: [
      ...otherExpenses,
      createGoalSeekExpense(plan, existingGoalSeekTotal + additionalAnnualSpend),
    ],
  };
}

export function findMaxSpendForSuccess(
  plan: Plan,
  targetSuccessPct = 95,
  searchTrials = 250,
  verifyTrials = 1000,
): GoalSeekResult {
  const t0 = performance.now();
  const currentAnnualSpend = getRetirementBaseSpend(plan);

  // First check whether the unmodified plan already meets targetSuccessPct
  const baselineMc = runMonteCarlo(plan, verifyTrials);
  if (baselineMc.chanceOfSuccess < targetSuccessPct) {
    return {
      feasible: false,
      errorMessage: `Current expenses only achieve ${baselineMc.chanceOfSuccess.toFixed(1)}% success (< ${targetSuccessPct}%). Cannot reach ${targetSuccessPct}% without decreasing existing expenses.`,
      targetSuccessPct,
      currentAnnualSpend,
      additionalAnnualSpend: 0,
      recommendedMaxSpend: currentAnnualSpend,
      achievedSuccessPct: baselineMc.chanceOfSuccess,
      durationMs: Math.round(performance.now() - t0),
    };
  }

  let lo = 0;
  let hi = Math.max(25000, currentAnnualSpend || 50000);

  // Expand upper bound while hi still achieves targetSuccessPct
  while (
    hi < 2_000_000 &&
    runMonteCarlo(withAdditionalLikeToSpend(plan, hi), searchTrials)
      .chanceOfSuccess >= targetSuccessPct
  ) {
    lo = hi;
    hi *= 2;
  }

  // Binary search for max additional annual like-to-spend
  let bestAdd = lo;
  for (let iter = 0; iter < 11; iter++) {
    const mid = (lo + hi) / 2;
    const mc = runMonteCarlo(
      withAdditionalLikeToSpend(plan, mid),
      searchTrials,
    );
    if (mc.chanceOfSuccess >= targetSuccessPct) {
      bestAdd = mid;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  // Verify final candidate with full trial count; step down if needed
  bestAdd = Math.round(bestAdd);
  let verified = runMonteCarlo(
    withAdditionalLikeToSpend(plan, bestAdd),
    verifyTrials,
  );
  while (verified.chanceOfSuccess < targetSuccessPct && bestAdd > 0) {
    bestAdd = Math.max(0, Math.floor(bestAdd * 0.95) - 500);
    verified = runMonteCarlo(
      withAdditionalLikeToSpend(plan, bestAdd),
      verifyTrials,
    );
  }

  return {
    feasible: true,
    targetSuccessPct,
    currentAnnualSpend,
    additionalAnnualSpend: bestAdd,
    recommendedMaxSpend: currentAnnualSpend + bestAdd,
    achievedSuccessPct: verified.chanceOfSuccess,
    durationMs: Math.round(performance.now() - t0),
  };
}
