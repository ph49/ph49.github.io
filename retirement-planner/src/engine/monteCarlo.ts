import {
  AssetClass,
  GuardrailSpendingStats,
  MonteCarloResult,
  Plan,
} from '../types/plan';
import { simulatePlan } from './simulate';

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function sampleNormal(rand: () => number): number {
  const u1 = Math.max(1e-12, rand());
  const u2 = rand();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (sorted.length - 1) * p;
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

export function runMonteCarlo(
  plan: Plan,
  trials = 1000,
  seed = 42,
): MonteCarloResult {
  const t0 = performance.now();
  const rand = createRng(seed);
  const years = Math.max(
    1,
    plan.profile.longevityAge - plan.profile.currentAge + 1,
  );
  const totalMonths = years * 12;

  // Derive representative asset-class stdDev from plan accounts
  const classStdDev: Record<AssetClass, number> = {
    cash: 0.01,
    bonds: 0.06,
    equities: 0.155,
    real_estate: 0.06,
  };
  for (const acc of plan.accounts) {
    classStdDev[acc.assetClass] = acc.stdDev;
  }

  const perYearLiquid: number[][] = Array.from({ length: years }, () => []);
  const guardrailsActive = Boolean(plan.guardrails?.enabled);
  const retirementStartIdx = Math.max(
    0,
    plan.profile.retirementAge - plan.profile.currentAge,
  );
  const retirementYearsCount = Math.max(0, years - retirementStartIdx);
  const perRetYearLikeSpend: number[][] = Array.from(
    { length: retirementYearsCount },
    () => [],
  );
  const plannedLikeToSpend: number[] = new Array(retirementYearsCount).fill(0);
  let cutObs = 0;
  let boostObs = 0;
  let totalRetObs = 0;
  let failedTrials = 0;

  // Pre-allocate monthly return tables per trial
  const marketZ = new Float64Array(totalMonths);
  const equityMonthly = new Float64Array(totalMonths);
  const bondMonthly = new Float64Array(totalMonths);
  const cashMonthly = new Float64Array(totalMonths);
  const realEstateMonthly = new Float64Array(totalMonths);

  const sq12 = Math.sqrt(12);

  for (let t = 0; t < trials; t++) {
    for (let m = 0; m < totalMonths; m++) {
      const zm = sampleNormal(rand);
      marketZ[m] = zm;
      // Correlated equities (rho=0.85 to market factor), weakly correlated bonds/RE
      equityMonthly[m] = 0.85 * zm + 0.5268 * sampleNormal(rand);
      bondMonthly[m] = -0.15 * zm + 0.9887 * sampleNormal(rand);
      cashMonthly[m] = sampleNormal(rand);
      realEstateMonthly[m] = 0.35 * zm + 0.9367 * sampleNormal(rand);
    }

    const samplingMethod = plan.samplingMethod ?? 'log_normal';
    const rows = simulatePlan(
      plan,
      (monthIdx, assetClass, annualReturn) => {
        const sigmaM = (classStdDev[assetClass] ?? 0.12) / sq12;
        let z = 0;
        if (assetClass === 'equities') z = equityMonthly[monthIdx] ?? 0;
        else if (assetClass === 'bonds') z = bondMonthly[monthIdx] ?? 0;
        else if (assetClass === 'real_estate')
          z = realEstateMonthly[monthIdx] ?? 0;
        else z = cashMonthly[monthIdx] ?? 0;

        if (samplingMethod === 'normal') {
          const muM = annualReturn / 12;
          return Math.max(-0.95, muM + sigmaM * z);
        }

        const muM = Math.log(1 + annualReturn) / 12;
        return Math.exp(muM - 0.5 * sigmaM * sigmaM + sigmaM * z) - 1;
      },
      { applyGuardrails: Boolean(plan.guardrails?.enabled) },
    );

    let trialFailed = false;
    for (let y = 0; y < rows.length; y++) {
      const liquid = rows[y].totalLiquidPortfolio;
      perYearLiquid[y].push(liquid);
      if (guardrailsActive && y >= retirementStartIdx) {
        const rIdx = y - retirementStartIdx;
        perRetYearLikeSpend[rIdx].push(rows[y].likeToSpend);
        if (t === 0) {
          plannedLikeToSpend[rIdx] =
            rows[y].guardrailMultiplier > 0
              ? rows[y].likeToSpend / rows[y].guardrailMultiplier
              : rows[y].likeToSpend;
        }
        totalRetObs++;
        if (rows[y].guardrailMultiplier < 0.98) cutObs++;
        else if (rows[y].guardrailMultiplier > 1.02) boostObs++;
      }
      if (rows[y].shortfall > 1 || liquid <= 0) {
        trialFailed = true;
      }
    }
    if (trialFailed) failedTrials++;
  }

  const ages = Array.from(
    { length: years },
    (_, i) => plan.profile.currentAge + i,
  );
  const p10: number[] = [];
  const p25: number[] = [];
  const p50: number[] = [];
  const p75: number[] = [];
  const p90: number[] = [];

  for (let y = 0; y < years; y++) {
    const sorted = perYearLiquid[y].sort((a, b) => a - b);
    p10.push(percentile(sorted, 0.1));
    p25.push(percentile(sorted, 0.25));
    p50.push(percentile(sorted, 0.5));
    p75.push(percentile(sorted, 0.75));
    p90.push(percentile(sorted, 0.9));
  }

  const chanceOfSuccess = ((trials - failedTrials) / trials) * 100;

  let guardrailStats: GuardrailSpendingStats | undefined;
  if (guardrailsActive && retirementYearsCount > 0) {
    const retirementAges = ages.slice(retirementStartIdx);
    const spendP10: number[] = [];
    const spendP50: number[] = [];
    const spendP90: number[] = [];
    for (let r = 0; r < retirementYearsCount; r++) {
      const sorted = perRetYearLikeSpend[r].sort((a, b) => a - b);
      spendP10.push(percentile(sorted, 0.1));
      spendP50.push(percentile(sorted, 0.5));
      spendP90.push(percentile(sorted, 0.9));
    }
    const avgP10Spend =
      spendP10.reduce((s, v) => s + v, 0) / retirementYearsCount;
    const avgP90Spend =
      spendP90.reduce((s, v) => s + v, 0) / retirementYearsCount;

    guardrailStats = {
      retirementAges,
      plannedLikeToSpend,
      spendP10,
      spendP50,
      spendP90,
      pctYearsCut: totalRetObs > 0 ? (cutObs / totalRetObs) * 100 : 0,
      pctYearsBoosted: totalRetObs > 0 ? (boostObs / totalRetObs) * 100 : 0,
      avgP10Spend,
      avgP90Spend,
    };
  }

  return {
    trials,
    chanceOfSuccess,
    failedTrials,
    ages,
    p10,
    p25,
    p50,
    p75,
    p90,
    medianEndingNetWorth: p50[p50.length - 1] ?? 0,
    durationMs: Math.round(performance.now() - t0),
    guardrailStats,
  };
}
