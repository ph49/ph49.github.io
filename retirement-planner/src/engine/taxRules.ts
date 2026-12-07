import { FilingStatus } from '../types/plan';

interface TaxBracket {
  upTo: number;
  rate: number;
}

const FEDERAL_BRACKETS_SINGLE: TaxBracket[] = [
  { upTo: 11925, rate: 0.1 },
  { upTo: 48475, rate: 0.12 },
  { upTo: 103350, rate: 0.22 },
  { upTo: 197300, rate: 0.24 },
  { upTo: 250525, rate: 0.32 },
  { upTo: 626350, rate: 0.35 },
  { upTo: Infinity, rate: 0.37 },
];

const FEDERAL_BRACKETS_MFJ: TaxBracket[] = [
  { upTo: 23850, rate: 0.1 },
  { upTo: 96950, rate: 0.12 },
  { upTo: 206700, rate: 0.22 },
  { upTo: 394600, rate: 0.24 },
  { upTo: 501050, rate: 0.32 },
  { upTo: 751600, rate: 0.35 },
  { upTo: Infinity, rate: 0.37 },
];

const LTCG_BRACKETS_SINGLE: TaxBracket[] = [
  { upTo: 48350, rate: 0.0 },
  { upTo: 533400, rate: 0.15 },
  { upTo: Infinity, rate: 0.2 },
];

const LTCG_BRACKETS_MFJ: TaxBracket[] = [
  { upTo: 96700, rate: 0.0 },
  { upTo: 600050, rate: 0.15 },
  { upTo: Infinity, rate: 0.2 },
];

// IRS Uniform Lifetime Table (2022+ SECURE 2.0)
const UNIFORM_LIFETIME_TABLE: Record<number, number> = {
  72: 27.4, 73: 26.5, 74: 25.5, 75: 24.6, 76: 23.7, 77: 22.9, 78: 22.0,
  79: 21.1, 80: 20.2, 81: 19.4, 82: 18.5, 83: 17.7, 84: 16.8, 85: 16.0,
  86: 15.2, 87: 14.4, 88: 13.7, 89: 12.9, 90: 12.2, 91: 11.5, 92: 10.8,
  93: 10.1, 94: 9.5, 95: 8.9, 96: 8.4, 97: 7.8, 98: 7.3, 99: 6.8,
  100: 6.4, 101: 6.0, 102: 5.6, 103: 5.2, 104: 4.9, 105: 4.6, 106: 4.3,
  107: 4.1, 108: 3.9, 109: 3.7, 110: 3.5, 111: 3.4, 112: 3.3, 113: 3.1,
  114: 3.0, 115: 2.9, 116: 2.8, 117: 2.7, 118: 2.5, 119: 2.3, 120: 2.0,
};

// Annualized Part B + Part D IRMAA surcharges per person (2025 baseline)
interface IrmaaTier {
  singleMax: number;
  mfjMax: number;
  annualSurchargePerPerson: number;
}

const IRMAA_TIERS: IrmaaTier[] = [
  { singleMax: 106000, mfjMax: 212000, annualSurchargePerPerson: 0 },
  { singleMax: 133000, mfjMax: 266000, annualSurchargePerPerson: 1056 },
  { singleMax: 167000, mfjMax: 334000, annualSurchargePerPerson: 2652 },
  { singleMax: 200000, mfjMax: 400000, annualSurchargePerPerson: 4248 },
  { singleMax: 500000, mfjMax: 750000, annualSurchargePerPerson: 5832 },
  { singleMax: Infinity, mfjMax: Infinity, annualSurchargePerPerson: 6384 },
];

export function getRmdStartAge(birthYear: number): number {
  return birthYear >= 1960 ? 75 : 73;
}

export function computeRmd(
  age: number,
  birthYear: number,
  priorYearTaxDeferredBalance: number,
): number {
  if (priorYearTaxDeferredBalance <= 0) return 0;
  if (age < getRmdStartAge(birthYear)) return 0;
  const clampedAge = Math.min(120, Math.max(72, Math.floor(age)));
  const factor = UNIFORM_LIFETIME_TABLE[clampedAge] ?? 2.0;
  return priorYearTaxDeferredBalance / factor;
}

export function computeStandardDeduction(
  filingStatus: FilingStatus,
  age: number,
  inflationFactor: number,
): number {
  const base = filingStatus === 'married_joint' ? 30000 : 15000;
  const seniorBonus =
    age >= 65 ? (filingStatus === 'married_joint' ? 3200 : 2000) : 0;
  return (base + seniorBonus) * inflationFactor;
}

export function computeTaxableSocialSecurity(
  nonSsMagi: number,
  ssGross: number,
  filingStatus: FilingStatus,
): number {
  if (ssGross <= 0) return 0;
  const provisional = nonSsMagi + 0.5 * ssGross;
  const t1 = filingStatus === 'married_joint' ? 32000 : 25000;
  const t2 = filingStatus === 'married_joint' ? 44000 : 34000;

  if (provisional <= t1) return 0;
  if (provisional <= t2) {
    return Math.min(0.5 * ssGross, 0.5 * (provisional - t1));
  }
  const tier1Max = 0.5 * (t2 - t1);
  const tier2 = 0.85 * (provisional - t2) + Math.min(tier1Max, 0.5 * ssGross);
  return Math.min(0.85 * ssGross, tier2);
}

export function computeProgressiveTax(
  taxableIncome: number,
  brackets: TaxBracket[],
  inflationFactor: number,
): number {
  if (taxableIncome <= 0) return 0;
  let tax = 0;
  let prevCap = 0;
  for (const b of brackets) {
    const cap = b.upTo === Infinity ? Infinity : b.upTo * inflationFactor;
    if (taxableIncome <= prevCap) break;
    const slice = Math.min(taxableIncome, cap) - prevCap;
    if (slice > 0) tax += slice * b.rate;
    prevCap = cap;
  }
  return tax;
}

export function getFederalBracketCeiling(
  targetRate: number,
  filingStatus: FilingStatus,
  inflationFactor: number,
): number {
  const brackets =
    filingStatus === 'married_joint'
      ? FEDERAL_BRACKETS_MFJ
      : FEDERAL_BRACKETS_SINGLE;
  const match = brackets.find((b) => b.rate >= targetRate);
  if (!match || match.upTo === Infinity) return Infinity;
  return match.upTo * inflationFactor;
}

export function computeFederalOrdinaryTax(
  taxableOrdinaryIncome: number,
  filingStatus: FilingStatus,
  inflationFactor: number,
): number {
  const brackets =
    filingStatus === 'married_joint'
      ? FEDERAL_BRACKETS_MFJ
      : FEDERAL_BRACKETS_SINGLE;
  return computeProgressiveTax(taxableOrdinaryIncome, brackets, inflationFactor);
}

export function computeCapitalGainsTax(
  taxableOrdinaryIncome: number,
  realizedCapitalGains: number,
  filingStatus: FilingStatus,
  inflationFactor: number,
): number {
  if (realizedCapitalGains <= 0) return 0;
  const brackets =
    filingStatus === 'married_joint'
      ? LTCG_BRACKETS_MFJ
      : LTCG_BRACKETS_SINGLE;
  const base = Math.max(0, taxableOrdinaryIncome);
  const totalTaxWithGains = computeProgressiveTax(
    base + realizedCapitalGains,
    brackets,
    inflationFactor,
  );
  const baseGainsTax = computeProgressiveTax(base, brackets, inflationFactor);
  return Math.max(0, totalTaxWithGains - baseGainsTax);
}

export function computeFicaTax(
  ficaWages: number,
  filingStatus: FilingStatus,
  inflationFactor: number,
): number {
  if (ficaWages <= 0) return 0;
  const ssWageBase = 176100 * inflationFactor;
  const ssTax = Math.min(ficaWages, ssWageBase) * 0.062;
  const medicareBase = ficaWages * 0.0145;
  const addlThreshold = filingStatus === 'married_joint' ? 250000 : 200000;
  const addlMedicare = Math.max(0, ficaWages - addlThreshold) * 0.009;
  return ssTax + medicareBase + addlMedicare;
}

export function computeIrmaaSurcharge(
  age: number,
  lookbackMagi: number,
  filingStatus: FilingStatus,
  inflationFactor: number,
): number {
  if (age < 65) return 0;
  const multiplier = filingStatus === 'married_joint' ? 2 : 1;
  for (const tier of IRMAA_TIERS) {
    const rawMax =
      filingStatus === 'married_joint' ? tier.mfjMax : tier.singleMax;
    const cap = rawMax === Infinity ? Infinity : rawMax * inflationFactor;
    if (lookbackMagi <= cap) {
      return tier.annualSurchargePerPerson * multiplier * inflationFactor;
    }
  }
  return 0;
}
