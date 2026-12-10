import {
  GOAL_SEEK_EXPENSE_ID,
  getHouseholdMilestones,
} from '../data/defaultPlan';
import type { GoalSeekResult, Plan } from '../types/plan';
import { runMonteCarlo } from './monteCarlo';

export { GOAL_SEEK_EXPENSE_ID };

/**
 * Returns a copy of the plan with additional annual "Like to Spend" appended or
 * combined into the single reserved `exp-goalseek-additional` joint expense row
 * spanning full household retirement through second-to-die longevity.
 */
export function withAdditionalLikeToSpend(
  plan: Plan,
  additionalAnnualSpend: number,
): Plan {
  const existing = plan.expenses.find((e) => e.id === GOAL_SEEK_EXPENSE_ID);
  const otherExpenses = plan.expenses.filter((e) => e.id !== GOAL_SEEK_EXPENSE_ID);
  const combinedAmount = Math.max(
    0,
    Math.round((existing?.annualAmount ?? 0) + additionalAnnualSpend),
  );

  if (combinedAmount <= 0) {
    return {
      ...plan,
      expenses: otherExpenses,
    };
  }

  const milestones = getHouseholdMilestones(plan.profile);
  const defaultStartAge =
    plan.profile.primary.currentAge + milestones.fullRetirementIdx;
  const defaultEndAge = milestones.secondDeathAgeOnPrimaryTimeline;

  return {
    ...plan,
    expenses: [
      ...otherExpenses,
      {
        id: GOAL_SEEK_EXPENSE_ID,
        name: existing?.name ?? 'Goal-Seek Additional Lifestyle',
        owner: existing?.owner ?? 'joint',
        tier: 'like_to_spend',
        annualAmount: combinedAmount,
        startAge: existing?.startAge ?? defaultStartAge,
        endAge: existing?.endAge ?? defaultEndAge,
        inflationType: existing?.inflationType ?? 'general',
        survivorReductionPct: existing?.survivorReductionPct ?? 0,
      },
    ],
  };
}

function getCurrentFullRetirementAnnualSpend(plan: Plan): number {
  const milestones = getHouseholdMilestones(plan.profile);
  const fullRetIdx = milestones.fullRetirementIdx;
  const primaryAgeAtRet = plan.profile.primary.currentAge + fullRetIdx;
  const spouseAgeAtRet =
    plan.profile.householdMode === 'couple' && plan.profile.spouse
      ? plan.profile.spouse.currentAge + fullRetIdx
      : null;

  return plan.expenses.reduce((sum, exp) => {
    if (exp.owner === 'primary') {
      return primaryAgeAtRet >= exp.startAge && primaryAgeAtRet <= exp.endAge
        ? sum + exp.annualAmount
        : sum;
    }
    if (exp.owner === 'spouse') {
      return spouseAgeAtRet !== null &&
        spouseAgeAtRet >= exp.startAge &&
        spouseAgeAtRet <= exp.endAge
        ? sum + exp.annualAmount
        : sum;
    }
    return primaryAgeAtRet >= exp.startAge && primaryAgeAtRet <= exp.endAge
      ? sum + exp.annualAmount
      : sum;
  }, 0);
}

/**
 * Goal-Seek search per ONTOLOGY.md Section 8.
 */
export function findMaxSpendForSuccess(
  plan: Plan,
  targetSuccessPct = 95,
): GoalSeekResult {
  const currentAnnualSpend = getCurrentFullRetirementAnnualSpend(plan);

  const baselineMc = runMonteCarlo(plan, 1000);
  if (baselineMc.chanceOfSuccess < targetSuccessPct) {
    return {
      feasible: false,
      targetSuccessPct,
      baselineSuccessPct: baselineMc.chanceOfSuccess,
      currentAnnualSpend,
      additionalAnnualSpend: 0,
      recommendedMaxSpend: currentAnnualSpend,
      achievedSuccessPct: baselineMc.chanceOfSuccess,
      errorMessage: `Baseline chance of success is ${baselineMc.chanceOfSuccess.toFixed(1)}%, which is below the ${targetSuccessPct}% target. Reduce expenses, delay retirement, or adjust assumptions before goal-seeking additional spending.`,
    };
  }

  const searchTrials = 250;
  const verifyTrials = 1000;
  const maxHi = 2000000;

  let lo = 0;
  let hi = Math.max(25000, currentAnnualSpend || 50000);

  while (hi < maxHi) {
    const candidate = withAdditionalLikeToSpend(plan, hi);
    const mc = runMonteCarlo(candidate, searchTrials);
    if (mc.chanceOfSuccess >= targetSuccessPct) {
      lo = hi;
      hi = Math.min(maxHi, hi * 2);
    } else {
      break;
    }
  }

  let bestAdd = lo;
  for (let iter = 0; iter < 11; iter++) {
    const mid = (lo + hi) / 2;
    const candidate = withAdditionalLikeToSpend(plan, mid);
    const mc = runMonteCarlo(candidate, searchTrials);
    if (mc.chanceOfSuccess >= targetSuccessPct) {
      bestAdd = mid;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  bestAdd = Math.round(bestAdd);
  let verifiedMc = runMonteCarlo(withAdditionalLikeToSpend(plan, bestAdd), verifyTrials);

  let guardLoops = 0;
  while (
    verifiedMc.chanceOfSuccess < targetSuccessPct &&
    bestAdd > 0 &&
    guardLoops < 20
  ) {
    bestAdd = Math.max(0, Math.floor(bestAdd * 0.95) - 500);
    verifiedMc = runMonteCarlo(withAdditionalLikeToSpend(plan, bestAdd), verifyTrials);
    guardLoops++;
  }

  return {
    feasible: true,
    targetSuccessPct,
    baselineSuccessPct: baselineMc.chanceOfSuccess,
    currentAnnualSpend,
    additionalAnnualSpend: bestAdd,
    recommendedMaxSpend: currentAnnualSpend + bestAdd,
    achievedSuccessPct: verifiedMc.chanceOfSuccess,
  };
}
