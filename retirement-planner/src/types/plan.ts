export type FilingStatus = 'single' | 'married_joint';

export type AccountType =
  | 'cash'
  | 'taxable'
  | 'tax_deferred'
  | 'roth'
  | 'real_estate';

export type AssetClass = 'cash' | 'bonds' | 'equities' | 'real_estate';

export interface Account {
  id: string;
  name: string;
  type: AccountType;
  assetClass: AssetClass;
  balance: number;
  costBasis?: number;
  annualContribution: number;
  employerMatch: number;
  contributionEndAge: number;
  expectedReturn: number; // Annual arithmetic average (e.g., 0.07 = 7%)
  stdDev: number; // Annual volatility (e.g., 0.15 = 15%)
  plannedSaleAge?: number;
  sellingCostPct?: number;
}

export type LiabilityType = 'mortgage' | 'student_loan' | 'credit_card' | 'other';

export interface Liability {
  id: string;
  name: string;
  type: LiabilityType;
  balance: number;
  interestRate: number; // APR (e.g., 0.045)
  monthlyPayment: number;
  remainingTermMonths: number;
}

export type IncomeType =
  | 'w2_salary'
  | 'side_income'
  | 'pension'
  | 'rental'
  | 'social_security'
  | 'other';

export type GrowthType = 'wage' | 'cola' | 'fixed';

export interface IncomeStream {
  id: string;
  name: string;
  type: IncomeType;
  annualAmount: number;
  startAge: number;
  endAge: number;
  growthType: GrowthType;
  fixedGrowthRate: number;
  ficaTaxable: boolean;
  stateTaxable: boolean;
}

export type ExpenseTier = 'must_spend' | 'like_to_spend';
export type InflationType = 'general' | 'medical' | 'fixed';

export interface ExpenseItem {
  id: string;
  name: string;
  tier: ExpenseTier;
  category: string;
  annualAmount: number;
  startAge: number;
  endAge: number;
  inflationType: InflationType;
}

export type AssumptionPreset = 'pessimistic' | 'average' | 'optimistic' | 'custom';

export interface EconomicAssumptions {
  preset: AssumptionPreset;
  generalInflation: number;
  medicalInflation: number;
  wageGrowth: number;
  housingAppreciation: number;
  ssCola: number;
}

export type WithdrawalOrder =
  | 'cash_taxable_deferred_roth'
  | 'cash_deferred_taxable_roth'
  | 'cash_taxable_roth_deferred';

export type RothConversionMode = 'fixed_amount' | 'fill_bracket';

export interface RothConversionConfig {
  enabled: boolean;
  mode: RothConversionMode;
  annualAmount: number;
  targetBracketRate: number; // e.g., 0.12, 0.22, 0.24
  startAge: number;
  endAge: number;
}

export type GuardrailScope = 'like_to_spend_only' | 'all_spending';

export interface GuardrailsConfig {
  enabled: boolean;
  initialWithdrawalRate: number; // e.g., 0.045 (4.5%)
  upperGuardrailPct: number; // e.g., 0.20 (+20% above initial -> cut spending)
  lowerGuardrailPct: number; // e.g., 0.20 (-20% below initial -> raise spending)
  spendingAdjustmentPct: number; // e.g., 0.10 (10% cut/raise)
  scope?: GuardrailScope; // default: 'like_to_spend_only'
  includeDebtAndTaxesInRate?: boolean; // default: true
}

export type MonteCarloSamplingMethod = 'log_normal' | 'normal';

export interface UserProfile {
  currentAge: number;
  retirementAge: number;
  longevityAge: number;
  birthYear: number;
  filingStatus: FilingStatus;
  stateTaxRate: number; // Flat state tax rate for MVP
  itemizedDeductions: number; // Base annual itemized deductions (excluding mortgage interest)
}

export interface Plan {
  version: number;
  updatedAt: string;
  profile: UserProfile;
  accounts: Account[];
  liabilities: Liability[];
  incomes: IncomeStream[];
  expenses: ExpenseItem[];
  assumptions: EconomicAssumptions;
  withdrawalOrder: WithdrawalOrder;
  rothConversion?: RothConversionConfig;
  guardrails?: GuardrailsConfig;
  samplingMethod?: MonteCarloSamplingMethod; // default: 'log_normal'
}

export interface AnnualLedgerRow {
  age: number;
  year: number;
  // Inflows
  w2AndSideIncome: number;
  pensionAndRentalIncome: number;
  socialSecurityGross: number;
  rmdAmount: number;
  rothConversion: number;
  totalInflows: number;
  // Outflows
  mustSpend: number;
  likeToSpend: number;
  guardrailMultiplier: number;
  debtPayments: number;
  contributions: number;
  // Taxes & IRMAA
  federalOrdinaryTax: number;
  capitalGainsTax: number;
  ficaTax: number;
  stateTax: number;
  irmaaSurcharge: number;
  totalTax: number;
  magi: number;
  deductionUsed: number;
  taxableSocialSecurity: number;
  // Withdrawals
  withdrawnCash: number;
  withdrawnTaxable: number;
  withdrawnTaxDeferred: number;
  withdrawnRoth: number;
  totalWithdrawals: number;
  shortfall: number;
  // Ending Balances
  endingCash: number;
  endingTaxable: number;
  endingTaxDeferred: number;
  endingRoth: number;
  endingRealEstate: number;
  endingDebt: number;
  totalLiquidPortfolio: number;
  netWorth: number;
}

export interface GuardrailSpendingStats {
  retirementAges: number[];
  plannedLikeToSpend: number[];
  spendP10: number[];
  spendP50: number[];
  spendP90: number[];
  pctYearsCut: number;
  pctYearsBoosted: number;
  avgP10Spend: number;
  avgP90Spend: number;
}

export interface MonteCarloResult {
  trials: number;
  chanceOfSuccess: number; // 0..100
  failedTrials: number;
  ages: number[];
  p10: number[];
  p25: number[];
  p50: number[];
  p75: number[];
  p90: number[];
  medianEndingNetWorth: number;
  durationMs: number;
  guardrailStats?: GuardrailSpendingStats;
}
