export type FilingStatus = 'single' | 'married_joint' | 'head_of_household';

export type HouseholdMode = 'couple' | 'individual';

export type OwnerRole = 'primary' | 'spouse' | 'joint';

export type AccountType =
  | 'cash'
  | 'taxable'
  | 'tax_deferred'
  | 'roth'
  | 'real_estate';

export type AssetClass =
  | 'cash'
  | 'equities'
  | 'bonds'
  | 'balanced'
  | 'real_estate';

export type LiabilityType = 'mortgage' | 'student_loan' | 'credit_card' | 'other';

export type IncomeType =
  | 'salary'
  | 'self_employed'
  | 'social_security'
  | 'pension'
  | 'rental'
  | 'annuity'
  | 'other';

export type IncomeGrowthType = 'general' | 'wage' | 'ss_cola' | 'fixed';

export type ExpenseTier = 'must_spend' | 'like_to_spend';

export type ExpenseInflationType = 'general' | 'medical' | 'housing' | 'fixed';

export type AssumptionPresetId = 'pessimistic' | 'average' | 'optimistic' | 'custom';

export type SamplingMethod =
  | 'log_normal'
  | 'normal'
  | 'fat_tail_t'
  | 'historical_bootstrap';

export type WithdrawalSequenceId =
  | 'cash_taxable_deferred_roth'
  | 'taxable_cash_deferred_roth'
  | 'cash_deferred_taxable_roth'
  | 'pro_rata_liquid';

export type RothConversionMode = 'fixed_amount' | 'fill_bracket';

export type GuardrailScope = 'like_to_spend_only' | 'all_spending';

export interface PersonProfile {
  name: string;
  currentAge: number;
  retirementAge: number;
  longevityAge: number;
  birthYear: number;
}

export interface UserProfile {
  householdMode: HouseholdMode;
  primary: PersonProfile;
  spouse?: PersonProfile;
  filingStatus: FilingStatus; // initial filing status; transitions MFJ -> single after year of first death
  stateTaxRate: number; // decimal, e.g. 0.05 = 5%
  itemizedDeductions: number; // annual non-mortgage itemized deductions
  withdrawalOrder: WithdrawalSequenceId;
  stepUpTaxableBasisOnFirstDeath: boolean;
}

export interface Account {
  id: string;
  name: string;
  owner: OwnerRole;
  type: AccountType;
  assetClass: AssetClass;
  balance: number;
  costBasis: number; // tracked for taxable & real_estate
  annualContribution: number;
  employerMatch: number;
  contributionEndAge: number; // evaluated against owner's age (primary's timeline for joint)
  expectedReturn: number; // annual decimal, e.g. 0.075
  stdDev: number; // annual decimal, e.g. 0.155
  plannedSaleAge?: number; // optional age on primary's timeline to liquidate real_estate
}

export interface Liability {
  id: string;
  name: string;
  owner: OwnerRole;
  type: LiabilityType;
  balance: number;
  interestRate: number; // annual APR decimal, e.g. 0.0375
  monthlyPayment: number;
  monthsRemaining?: number;
}

export interface IncomeStream {
  id: string;
  name: string;
  owner: OwnerRole;
  type: IncomeType;
  annualAmount: number;
  startAge: number; // owner's age (primary's timeline for joint)
  endAge: number; // owner's age (primary's timeline for joint)
  growthType: IncomeGrowthType;
  ficaTaxable: boolean;
  stateTaxable: boolean;
  survivorBenefitPct?: number; // 0..1 continuation pct on owner's death (pensions/annuities)
}

export interface ExpenseItem {
  id: string;
  name: string;
  owner: OwnerRole;
  tier: ExpenseTier;
  annualAmount: number;
  startAge: number; // owner's age (primary's timeline for joint)
  endAge: number; // owner's age (primary's timeline for joint)
  inflationType: ExpenseInflationType;
  survivorReductionPct?: number; // 0..1 reduction in survivor years for joint expenses
}

export interface EconomicAssumptions {
  preset: AssumptionPresetId;
  generalInflation: number;
  medicalInflation: number;
  wageGrowth: number;
  housingAppreciation: number;
  ssCola: number;
  samplingMethod: SamplingMethod;
}

export interface RothConversionConfig {
  enabled: boolean;
  mode: RothConversionMode;
  annualAmount: number;
  targetBracketRate: number; // decimal, e.g. 0.22 or 0.24
  startAge: number; // anchored to primary timeline
  endAge: number; // anchored to primary timeline
}

export interface GuardrailsConfig {
  enabled: boolean;
  initialWithdrawalRate: number; // e.g. 0.045
  upperGuardrailPct: number; // e.g. 0.055 (capital preservation trigger)
  lowerGuardrailPct: number; // e.g. 0.035 (prosperity trigger)
  spendingAdjustmentPct: number; // e.g. 0.10 (10% cut/boost)
  scope: GuardrailScope;
  includeDebtAndTaxesInRate: boolean;
}

export interface Plan {
  id: string;
  name: string;
  updatedAt: string;
  profile: UserProfile;
  accounts: Account[];
  liabilities: Liability[];
  incomes: IncomeStream[];
  expenses: ExpenseItem[];
  assumptions: EconomicAssumptions;
  rothConversion: RothConversionConfig;
  guardrails: GuardrailsConfig;
  samplingMethod?: SamplingMethod;
}

export interface WithdrawalsByBucket {
  cash: number;
  taxable: number;
  taxDeferred: number;
  roth: number;
  total: number;
}

export interface AnnualLedgerRow {
  yearIndex: number;
  year: number;
  age: number; // primary timeline age (primary.currentAge + yearIndex)
  primaryAge: number;
  spouseAge: number | null;
  primaryAlive: boolean;
  spouseAlive: boolean;
  effectiveFilingStatus: FilingStatus;
  isRetired: boolean; // true once all alive spouses are retired
  inflows: number;
  socialSecurityInflow: number;
  otherInflows: number;
  plannedSaleProceeds: number;
  mustSpend: number;
  likeToSpend: number;
  targetLikeToSpend: number;
  expenseBreakdown: Record<string, number>; // inflation-adjusted spend per ExpenseItem.id
  debtPayments: number;
  guardrailMultiplier: number;
  guardrailAction: 'none' | 'cut' | 'boost';
  primaryRmd: number;
  spouseRmd: number;
  rmdAmount: number;
  rothConversion: number;
  federalOrdinaryTax: number;
  capitalGainsTax: number;
  ficaTax: number;
  stateTax: number;
  irmaaSurcharge: number;
  totalTax: number;
  magi: number;
  deductionUsed: number;
  withdrawals: WithdrawalsByBucket;
  shortfall: number;
  endingCash: number;
  endingTaxable: number;
  endingTaxDeferred: number;
  endingRoth: number;
  endingRealEstate: number;
  endingDebt: number;
  endingLiquidPortfolio: number;
  endingNetWorth: number;
}

export interface GuardrailSpendingStats {
  ages: number[];
  years: number[];
  p10LikeToSpend: number[];
  p50LikeToSpend: number[];
  p90LikeToSpend: number[];
  targetLikeToSpend: number[];
  pctTrialsWithCut: number;
  pctTrialsWithBoost: number;
  avgCutYears: number;
  avgBoostYears: number;
  avgMinMultiplier: number;
  avgMaxMultiplier: number;
}

export interface MonteCarloResult {
  trials: number;
  samplingMethod: SamplingMethod;
  chanceOfSuccess: number; // 0..100
  failedTrials: number;
  ages: number[];
  years: number[];
  p10: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p90: number[];
  medianEndingNetWorth: number;
  p10EndingNetWorth: number;
  guardrailStats?: GuardrailSpendingStats;
}

export interface GoalSeekResult {
  feasible: boolean;
  targetSuccessPct: number;
  baselineSuccessPct: number;
  currentAnnualSpend: number;
  additionalAnnualSpend: number;
  recommendedMaxSpend: number;
  achievedSuccessPct: number;
  errorMessage?: string;
}
