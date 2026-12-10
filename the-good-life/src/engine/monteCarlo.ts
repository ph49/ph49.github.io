import { getHouseholdMilestones } from '../data/defaultPlan';
import type {
  Account,
  AssetClass,
  GuardrailSpendingStats,
  MonteCarloResult,
  Plan,
  SamplingMethod,
} from '../types/plan';
import { simulatePlan } from './simulate';

// Market correlation coefficients per ONTOLOGY.md Section 5
const MARKET_CORRELATION: Record<AssetClass, number> = {
  equities: 0.85,
  bonds: -0.15,
  real_estate: 0.35,
  balanced: 0.65,
  cash: 0.0,
};

// Standardized regime shocks for historical block bootstrap (12-36 month blocks)
const HISTORICAL_REGIME_Z: Array<[number, number, number]> = [
  [-1.9, 0.5, -1.1],
  [-2.3, 0.8, -1.4],
  [-1.1, 0.4, -0.8],
  [1.4, 0.2, 0.4],
  [0.7, 0.3, 0.5],
  [0.9, 0.1, 0.6],
  [-0.9, 0.4, -0.3],
  [0.6, 0.2, 0.4],
  [1.1, -0.2, 0.7],
  [-1.3, -0.8, 0.2],
  [-1.8, -0.6, -0.2],
  [1.3, 0.6, 0.5],
  [0.8, 0.7, 0.7],
  [-0.4, -0.5, 0.6],
  [0.5, -0.9, 0.4],
  [1.2, 1.4, 0.5],
  [0.9, 0.5, 0.6],
  [0.3, 0.6, 0.4],
  [1.1, 0.8, 0.5],
  [-0.3, 0.2, 0.1],
  [1.0, 0.5, 0.3],
  [0.8, 0.4, 0.4],
  [1.2, 0.3, 0.6],
  [1.1, 0.1, 0.8],
  [-0.8, 0.7, 0.5],
  [-1.1, 0.6, 0.6],
  [-1.6, 0.9, 0.7],
  [1.2, 0.3, 0.8],
  [0.6, 0.2, 0.9],
  [0.5, 0.1, 0.5],
  [0.7, 0.2, -0.2],
  [-2.4, 1.1, -1.8],
  [1.3, 0.4, -0.7],
  [0.8, 0.5, 0.2],
  [0.1, 0.6, 0.3],
  [0.9, 0.3, 0.6],
  [1.4, -0.3, 0.8],
  [0.7, 0.4, 0.6],
  [0.2, 0.1, 0.5],
  [0.8, 0.2, 0.6],
  [1.0, 0.1, 0.5],
  [-0.5, 0.0, 0.3],
  [1.3, 0.6, 0.5],
  [0.9, 0.5, 0.9],
  [1.2, -0.4, 1.3],
  [-1.4, -1.5, 0.2],
  [1.1, 0.4, 0.3],
  [0.9, 0.2, 0.4],
];

function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function drawStandardNormal(rand: () => number): number {
  let u1 = 0;
  let u2 = 0;
  while (u1 <= 1e-12) u1 = rand();
  while (u2 <= 1e-12) u2 = rand();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

function drawNormalizedStudentT(rand: () => number, df = 5): number {
  const z = drawStandardNormal(rand);
  let chiSq = 0;
  for (let i = 0; i < df; i++) {
    const g = drawStandardNormal(rand);
    chiSq += g * g;
  }
  const t = z / Math.sqrt(chiSq / df);
  return t * Math.sqrt((df - 2) / df);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  const weight = idx - lo;
  return sorted[lo] * (1 - weight) + sorted[hi] * weight;
}

export interface MonteCarloOptions {
  seed?: number;
  startYear?: number;
  samplingMethod?: SamplingMethod;
}

/**
 * Runs correlated stochastic Monte Carlo simulations through second-to-die longevity.
 */
export function runMonteCarlo(
  plan: Plan,
  trials = 1000,
  options: MonteCarloOptions = {},
): MonteCarloResult {
  const samplingMethod: SamplingMethod =
    options.samplingMethod ??
    plan.samplingMethod ??
    plan.assumptions.samplingMethod ??
    'log_normal';

  const startYear = options.startYear ?? new Date().getFullYear();
  const milestones = getHouseholdMilestones(plan.profile);
  const totalYears = milestones.horizonYears + 1;

  const ages: number[] = Array.from(
    { length: totalYears },
    (_, i) => plan.profile.primary.currentAge + i,
  );
  const years: number[] = Array.from({ length: totalYears }, (_, i) => startYear + i);

  const netWorthMatrix: number[][] = Array.from({ length: totalYears }, () =>
    new Array<number>(trials),
  );

  const trackGuardrails = plan.guardrails.enabled;
  const likeToSpendMatrix: number[][] = trackGuardrails
    ? Array.from({ length: totalYears }, () => new Array<number>(trials))
    : [];
  const targetLikeToSpendByAge: number[] = new Array<number>(totalYears).fill(0);

  let failedTrials = 0;
  let trialsWithCut = 0;
  let trialsWithBoost = 0;
  let totalCutYears = 0;
  let totalBoostYears = 0;
  let sumMinMult = 0;
  let sumMaxMult = 0;

  const rand = createPrng(options.seed ?? 492026);
  const sqrt12 = Math.sqrt(12);

  for (let trial = 0; trial < trials; trial++) {
    const marketShocks = new Float64Array(totalYears * 12);
    const bondBootShocks = new Float64Array(totalYears * 12);
    const reBootShocks = new Float64Array(totalYears * 12);

    if (samplingMethod === 'historical_bootstrap') {
      let cursor = 0;
      const totalMonths = totalYears * 12;
      while (cursor < totalMonths) {
        const blockYears = 1 + Math.floor(rand() * 3);
        const startIdx = Math.floor(rand() * HISTORICAL_REGIME_Z.length);
        for (let y = 0; y < blockYears && cursor < totalMonths; y++) {
          const regime = HISTORICAL_REGIME_Z[(startIdx + y) % HISTORICAL_REGIME_Z.length];
          for (let m = 0; m < 12 && cursor < totalMonths; m++) {
            marketShocks[cursor] = 0.65 * regime[0] + 0.76 * drawStandardNormal(rand);
            bondBootShocks[cursor] = 0.65 * regime[1] + 0.76 * drawStandardNormal(rand);
            reBootShocks[cursor] = 0.65 * regime[2] + 0.76 * drawStandardNormal(rand);
            cursor++;
          }
        }
      }
    } else {
      for (let i = 0; i < totalYears * 12; i++) {
        marketShocks[i] =
          samplingMethod === 'fat_tail_t'
            ? drawNormalizedStudentT(rand, 5)
            : drawStandardNormal(rand);
      }
    }

    const monthlyReturnProvider = (
      yearIndex: number,
      monthIndex: number,
      account: Account,
    ): number => {
      const idx = yearIndex * 12 + monthIndex;
      const rAnnual = account.expectedReturn;
      const sigmaAnnual = Math.max(0, account.stdDev);

      if (sigmaAnnual === 0) {
        return Math.pow(1 + rAnnual, 1 / 12) - 1;
      }

      const rho = MARKET_CORRELATION[account.assetClass] ?? 0.5;
      let z: number;

      if (samplingMethod === 'historical_bootstrap') {
        if (account.assetClass === 'bonds') {
          z = bondBootShocks[idx];
        } else if (account.assetClass === 'real_estate') {
          z = reBootShocks[idx];
        } else if (account.assetClass === 'cash') {
          z = drawStandardNormal(rand);
        } else {
          const zIdio = drawStandardNormal(rand);
          z = rho * marketShocks[idx] + Math.sqrt(1 - rho * rho) * zIdio;
        }
      } else {
        const zMkt = marketShocks[idx];
        const zIdio =
          samplingMethod === 'fat_tail_t'
            ? drawNormalizedStudentT(rand, 5)
            : drawStandardNormal(rand);
        z = rho * zMkt + Math.sqrt(1 - rho * rho) * zIdio;
      }

      const sigmaM = sigmaAnnual / sqrt12;

      if (samplingMethod === 'normal') {
        return Math.max(-0.95, rAnnual / 12 + sigmaM * z);
      }

      const muM = Math.log(1 + rAnnual) / 12;
      return Math.exp(muM - 0.5 * sigmaM * sigmaM + sigmaM * z) - 1;
    };

    const ledger = simulatePlan(plan, {
      startYear,
      applyGuardrails: plan.guardrails.enabled,
      monthlyReturnProvider,
    });

    let trialFailed = false;
    let hadCut = false;
    let hadBoost = false;
    let cutYears = 0;
    let boostYears = 0;
    let minMult = 1.0;
    let maxMult = 1.0;

    for (let y = 0; y < ledger.length; y++) {
      const row = ledger[y];
      netWorthMatrix[y][trial] = row.endingNetWorth;
      if (row.shortfall > 1) {
        trialFailed = true;
      }

      if (trackGuardrails) {
        likeToSpendMatrix[y][trial] = row.likeToSpend;
        if (trial === 0) {
          targetLikeToSpendByAge[y] = row.targetLikeToSpend;
        }
        if (row.isRetired) {
          if (row.guardrailAction === 'cut') {
            hadCut = true;
            cutYears++;
          } else if (row.guardrailAction === 'boost') {
            hadBoost = true;
            boostYears++;
          }
          if (row.guardrailMultiplier < minMult) minMult = row.guardrailMultiplier;
          if (row.guardrailMultiplier > maxMult) maxMult = row.guardrailMultiplier;
        }
      }
    }

    if (trialFailed) failedTrials++;
    if (trackGuardrails) {
      if (hadCut) trialsWithCut++;
      if (hadBoost) trialsWithBoost++;
      totalCutYears += cutYears;
      totalBoostYears += boostYears;
      sumMinMult += minMult;
      sumMaxMult += maxMult;
    }
  }

  const p10: number[] = [];
  const p25: number[] = [];
  const p50: number[] = [];
  const p75: number[] = [];
  const p90: number[] = [];

  for (let y = 0; y < totalYears; y++) {
    const sorted = netWorthMatrix[y].slice().sort((a, b) => a - b);
    p10.push(percentile(sorted, 10));
    p25.push(percentile(sorted, 25));
    p50.push(percentile(sorted, 50));
    p75.push(percentile(sorted, 75));
    p90.push(percentile(sorted, 90));
  }

  let guardrailStats: GuardrailSpendingStats | undefined;
  if (trackGuardrails) {
    const p10LikeToSpend: number[] = [];
    const p50LikeToSpend: number[] = [];
    const p90LikeToSpend: number[] = [];

    for (let y = 0; y < totalYears; y++) {
      const sorted = likeToSpendMatrix[y].slice().sort((a, b) => a - b);
      p10LikeToSpend.push(percentile(sorted, 10));
      p50LikeToSpend.push(percentile(sorted, 50));
      p90LikeToSpend.push(percentile(sorted, 90));
    }

    guardrailStats = {
      ages,
      years,
      p10LikeToSpend,
      p50LikeToSpend,
      p90LikeToSpend,
      targetLikeToSpend: targetLikeToSpendByAge,
      pctTrialsWithCut: (trialsWithCut / trials) * 100,
      pctTrialsWithBoost: (trialsWithBoost / trials) * 100,
      avgCutYears: totalCutYears / trials,
      avgBoostYears: totalBoostYears / trials,
      avgMinMultiplier: sumMinMult / trials,
      avgMaxMultiplier: sumMaxMult / trials,
    };
  }

  const chanceOfSuccess = ((trials - failedTrials) / trials) * 100;

  return {
    trials,
    samplingMethod,
    chanceOfSuccess,
    failedTrials,
    ages,
    years,
    p10,
    p25,
    p50,
    p75,
    p90,
    medianEndingNetWorth: p50[p50.length - 1] ?? 0,
    p10EndingNetWorth: p10[p10.length - 1] ?? 0,
    guardrailStats,
  };
}
