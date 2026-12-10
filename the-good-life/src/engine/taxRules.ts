import type { FilingStatus } from '../types/plan';

export interface TaxBracket {
  rate: number;
  upper: number; // Infinity for top bracket
}

// 2025 Federal Ordinary Income Brackets (IRS Rev. Proc. 2024-40)
const FEDERAL_ORDINARY_BRACKETS_2025: Record<FilingStatus, TaxBracket[]> = {
  single: [
    { rate: 0.1, upper: 11925 },
    { rate: 0.12, upper: 48475 },
    { rate: 0.22, upper: 103350 },
    { rate: 0.24, upper: 197300 },
    { rate: 0.32, upper: 250525 },
    { rate: 0.35, upper: 626350 },
    { rate: 0.37, upper: Infinity },
  ],
  married_joint: [
    { rate: 0.1, upper: 23850 },
    { rate: 0.12, upper: 96950 },
    { rate: 0.22, upper: 206700 },
    { rate: 0.24, upper: 394600 },
    { rate: 0.32, upper: 501050 },
    { rate: 0.35, upper: 751600 },
    { rate: 0.37, upper: Infinity },
  ],
  head_of_household: [
    { rate: 0.1, upper: 17000 },
    { rate: 0.12, upper: 64850 },
    { rate: 0.22, upper: 103350 },
    { rate: 0.24, upper: 197300 },
    { rate: 0.32, upper: 250500 },
    { rate: 0.35, upper: 626350 },
    { rate: 0.37, upper: Infinity },
  ],
};

// 2025 Long-Term Capital Gains Brackets (IRS Rev. Proc. 2024-40)
const FEDERAL_LTCG_BRACKETS_2025: Record<FilingStatus, TaxBracket[]> = {
  single: [
    { rate: 0.0, upper: 48350 },
    { rate: 0.15, upper: 533400 },
    { rate: 0.2, upper: Infinity },
  ],
  married_joint: [
    { rate: 0.0, upper: 96700 },
    { rate: 0.15, upper: 600050 },
    { rate: 0.2, upper: Infinity },
  ],
  head_of_household: [
    { rate: 0.0, upper: 64750 },
    { rate: 0.15, upper: 566700 },
    { rate: 0.2, upper: Infinity },
  ],
};

// 2025 Standard Deduction & Per-Senior Age 65+ Bonus (IRS Rev. Proc. 2024-40)
const STANDARD_DEDUCTION_2025: Record<
  FilingStatus,
  { base: number; perSeniorBonus: number; maxSeniors: number }
> = {
  single: { base: 15000, perSeniorBonus: 2000, maxSeniors: 1 },
  married_joint: { base: 30000, perSeniorBonus: 1600, maxSeniors: 2 },
  head_of_household: { base: 22500, perSeniorBonus: 2000, maxSeniors: 1 },
};

// 2025 SSA OASDI Wage Base (ssa.gov/oact/cola/cbb.html)
const FICA_SS_WAGE_BASE_2025 = 176100;
const FICA_SS_RATE = 0.062;
const FICA_MEDICARE_RATE = 0.0145;
const FICA_ADDITIONAL_MEDICARE_RATE = 0.009;
const ADDITIONAL_MEDICARE_THRESHOLD: Record<FilingStatus, number> = {
  single: 200000,
  married_joint: 250000,
  head_of_household: 200000,
};

// IRS Publication 590-B Appendix B — Uniform Lifetime Table (Table III)
export const UNIFORM_LIFETIME_TABLE: Record<number, number> = {
  72: 27.4,
  73: 26.5,
  74: 25.5,
  75: 24.6,
  76: 23.7,
  77: 22.9,
  78: 22.0,
  79: 21.1,
  80: 20.2,
  81: 19.4,
  82: 18.5,
  83: 17.7,
  84: 16.8,
  85: 16.0,
  86: 15.2,
  87: 14.4,
  88: 13.7,
  89: 12.9,
  90: 12.2,
  91: 11.5,
  92: 10.8,
  93: 10.1,
  94: 9.5,
  95: 8.9,
  96: 8.4,
  97: 7.8,
  98: 7.3,
  99: 6.8,
  100: 6.4,
  101: 6.0,
  102: 5.6,
  103: 5.2,
  104: 4.9,
  105: 4.6,
  106: 4.3,
  107: 4.1,
  108: 3.9,
  109: 3.7,
  110: 3.5,
  111: 3.4,
  112: 3.3,
  113: 3.1,
  114: 3.0,
  115: 2.9,
  116: 2.8,
  117: 2.7,
  118: 2.5,
  119: 2.3,
  120: 2.0,
};

interface IrmaaTier {
  singleMax: number;
  mfjMax: number;
  monthlyPerPerson: number; // Combined Part B + Part D IRMAA monthly surcharge (2025 CMS)
}

// 2025 CMS Medicare Part B & Part D IRMAA Surcharges
const IRMAA_TIERS_2025: IrmaaTier[] = [
  { singleMax: 106000, mfjMax: 212000, monthlyPerPerson: 0 },
  { singleMax: 133000, mfjMax: 266000, monthlyPerPerson: 74.0 + 13.7 },
  { singleMax: 167000, mfjMax: 334000, monthlyPerPerson: 185.0 + 35.3 },
  { singleMax: 200000, mfjMax: 400000, monthlyPerPerson: 295.9 + 57.0 },
  { singleMax: 500000, mfjMax: 750000, monthlyPerPerson: 406.9 + 78.6 },
  { singleMax: Infinity, mfjMax: Infinity, monthlyPerPerson: 443.9 + 85.8 },
];

export const FEDERAL_BRACKET_RATES = [0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37] as const;

/**
 * IRC §6013(a)(3) / IRS Pub 559 filing status transition:
 * - Both spouses alive -> baseFilingStatus (married_joint)
 * - Year of first spouse's death -> married_joint
 * - Subsequent survivor years -> single
 */
export function getEffectiveFilingStatus(
  baseFilingStatus: FilingStatus,
  primaryAlive: boolean,
  spouseAlive: boolean,
  isYearOfFirstDeath: boolean,
): FilingStatus {
  if (baseFilingStatus !== 'married_joint') return baseFilingStatus;
  if (primaryAlive && spouseAlive) return 'married_joint';
  if (isYearOfFirstDeath) return 'married_joint';
  return 'single';
}

/**
 * SECURE 2.0 Act Section 107 RMD statutory start age.
 * - Born <= 1950: 72
 * - Born 1951–1959: 73
 * - Born 1960+: 75
 */
export function getRmdStartAge(birthYear: number): number {
  if (birthYear <= 1950) return 72;
  if (birthYear <= 1959) return 73;
  return 75;
}

/**
 * Computes Required Minimum Distribution using IRS Pub 590-B Uniform Lifetime Table III.
 */
export function computeRmd(
  priorYearEndTaxDeferredBalance: number,
  age: number,
  birthYear: number,
): number {
  if (priorYearEndTaxDeferredBalance <= 0) return 0;
  const startAge = getRmdStartAge(birthYear);
  if (age < startAge) return 0;
  const lookupAge = Math.min(120, Math.max(72, Math.floor(age)));
  const divisor = UNIFORM_LIFETIME_TABLE[lookupAge] ?? 2.0;
  return priorYearEndTaxDeferredBalance / divisor;
}

/**
 * Household inflation-indexed standard deduction counting alive spouses aged 65+.
 */
export function getHouseholdStandardDeduction(
  filingStatus: FilingStatus,
  seniors65PlusCount: number,
  inflationFactor = 1,
): number {
  const def = STANDARD_DEDUCTION_2025[filingStatus];
  const qualifyingSeniors = Math.min(def.maxSeniors, Math.max(0, Math.floor(seniors65PlusCount)));
  return (def.base + qualifyingSeniors * def.perSeniorBonus) * inflationFactor;
}

/**
 * Single-age convenience wrapper for standard deduction.
 */
export function getStandardDeduction(
  filingStatus: FilingStatus,
  age: number,
  inflationFactor = 1,
): number {
  const seniors = age >= 65 ? (filingStatus === 'married_joint' ? 2 : 1) : 0;
  return getHouseholdStandardDeduction(filingStatus, seniors, inflationFactor);
}

/**
 * IRS Publication 915 Social Security taxable benefit calculation.
 * Provisional income thresholds ($25k/$34k Single, $32k/$44k MFJ) are statutorily unindexed.
 */
export function computeTaxableSocialSecurity(
  ssBenefit: number,
  otherOrdinaryAndCapGainIncome: number,
  filingStatus: FilingStatus,
): number {
  if (ssBenefit <= 0) return 0;

  const base1 = filingStatus === 'married_joint' ? 32000 : 25000;
  const base2 = filingStatus === 'married_joint' ? 44000 : 34000;

  const provisionalIncome = Math.max(0, otherOrdinaryAndCapGainIncome) + 0.5 * ssBenefit;

  if (provisionalIncome <= base1) {
    return 0;
  }

  if (provisionalIncome <= base2) {
    return Math.min(0.5 * ssBenefit, 0.5 * (provisionalIncome - base1));
  }

  const tier1Portion = Math.min(0.5 * ssBenefit, 0.5 * (base2 - base1));
  const tier2Portion = 0.85 * (provisionalIncome - base2);
  return Math.min(0.85 * ssBenefit, tier1Portion + tier2Portion);
}

/**
 * Progressive Federal Ordinary Income Tax (inflation-indexed brackets).
 */
export function computeFederalOrdinaryTax(
  taxableOrdinaryIncome: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
): number {
  if (taxableOrdinaryIncome <= 0) return 0;
  const brackets = FEDERAL_ORDINARY_BRACKETS_2025[filingStatus];
  let tax = 0;
  let lower = 0;

  for (const bracket of brackets) {
    const upper = Number.isFinite(bracket.upper) ? bracket.upper * inflationFactor : Infinity;
    if (taxableOrdinaryIncome <= lower) break;
    const slice = Math.min(taxableOrdinaryIncome, upper) - lower;
    if (slice > 0) {
      tax += slice * bracket.rate;
    }
    lower = upper;
  }

  return tax;
}

/**
 * Returns the upper taxable-income ceiling for a target Federal ordinary bracket rate,
 * used by bracket-filling Roth conversion strategies.
 */
export function getFederalBracketCeiling(
  targetBracketRate: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
): number {
  const brackets = FEDERAL_ORDINARY_BRACKETS_2025[filingStatus];
  const match =
    brackets.find((b) => Math.abs(b.rate - targetBracketRate) < 1e-6) ??
    brackets.find((b) => b.rate >= targetBracketRate) ??
    brackets[brackets.length - 2];

  if (!Number.isFinite(match.upper)) {
    return brackets[brackets.length - 2].upper * inflationFactor;
  }
  return match.upper * inflationFactor;
}

/**
 * Long-Term Capital Gains Tax stacked atop taxable ordinary income.
 */
export function computeCapitalGainsTax(
  realizedCapGains: number,
  taxableOrdinaryIncome: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
): number {
  if (realizedCapGains <= 0) return 0;
  const brackets = FEDERAL_LTCG_BRACKETS_2025[filingStatus];
  const start = Math.max(0, taxableOrdinaryIncome);
  const end = start + realizedCapGains;

  let tax = 0;
  let lower = 0;

  for (const bracket of brackets) {
    const upper = Number.isFinite(bracket.upper) ? bracket.upper * inflationFactor : Infinity;
    const overlapStart = Math.max(start, lower);
    const overlapEnd = Math.min(end, upper);
    if (overlapEnd > overlapStart) {
      tax += (overlapEnd - overlapStart) * bracket.rate;
    }
    lower = upper;
  }

  return tax;
}

/**
 * Two-earner household FICA Tax:
 * - 6.2% OASDI cap applied separately per earner
 * - 1.45% Medicare on combined FICA wages
 * - 0.9% Additional Medicare Tax on combined FICA wages above $250k (MFJ) / $200k (Single/HOH)
 */
export function computeHouseholdFicaTax(
  primaryWages: number,
  spouseWages: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
): number {
  const w1 = Math.max(0, primaryWages);
  const w2 = Math.max(0, spouseWages);
  const combined = w1 + w2;
  if (combined <= 0) return 0;

  const wageBase = FICA_SS_WAGE_BASE_2025 * inflationFactor;
  const ssTax =
    Math.min(w1, wageBase) * FICA_SS_RATE + Math.min(w2, wageBase) * FICA_SS_RATE;
  const medicareTax = combined * FICA_MEDICARE_RATE;
  const addlThreshold = ADDITIONAL_MEDICARE_THRESHOLD[filingStatus];
  const additionalMedicareTax =
    Math.max(0, combined - addlThreshold) * FICA_ADDITIONAL_MEDICARE_RATE;

  return ssTax + medicareTax + additionalMedicareTax;
}

/**
 * Single-earner FICA convenience wrapper.
 */
export function computeFicaTax(
  ficaTaxableWages: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
): number {
  return computeHouseholdFicaTax(ficaTaxableWages, 0, filingStatus, inflationFactor);
}

/**
 * Medicare Part B & D IRMAA Annual Surcharge using 2-year prior MAGI lookback.
 * Supports explicit `activeEnrollees` count (0, 1, or 2 alive spouses aged 65+) for couples.
 */
export function computeIrmaaSurcharge(
  magiTwoYearsPrior: number,
  age: number,
  filingStatus: FilingStatus,
  inflationFactor = 1,
  activeEnrollees?: number,
): number {
  if (magiTwoYearsPrior <= 0) return 0;
  const isMfj = filingStatus === 'married_joint';
  const enrollees =
    activeEnrollees !== undefined
      ? Math.max(0, Math.floor(activeEnrollees))
      : age >= 65
        ? isMfj
          ? 2
          : 1
        : 0;

  if (enrollees <= 0) return 0;

  for (const tier of IRMAA_TIERS_2025) {
    const limit = isMfj ? tier.mfjMax : tier.singleMax;
    const scaledLimit = Number.isFinite(limit) ? limit * inflationFactor : Infinity;
    if (magiTwoYearsPrior <= scaledLimit) {
      return tier.monthlyPerPerson * 12 * enrollees * inflationFactor;
    }
  }

  const top = IRMAA_TIERS_2025[IRMAA_TIERS_2025.length - 1];
  return top.monthlyPerPerson * 12 * enrollees * inflationFactor;
}
