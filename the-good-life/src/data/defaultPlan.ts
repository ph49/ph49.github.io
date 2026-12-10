import type {
  AssumptionPresetId,
  EconomicAssumptions,
  Plan,
  UserProfile,
  WithdrawalSequenceId,
} from '../types/plan';

export const GOAL_SEEK_EXPENSE_ID = 'exp-goalseek-additional';

export interface AssumptionPresetDefinition {
  id: Exclude<AssumptionPresetId, 'custom'>;
  label: string;
  description: string;
  generalInflation: number;
  medicalInflation: number;
  wageGrowth: number;
  housingAppreciation: number;
  ssCola: number;
}

export const ASSUMPTION_PRESETS: Record<
  Exclude<AssumptionPresetId, 'custom'>,
  AssumptionPresetDefinition
> = {
  pessimistic: {
    id: 'pessimistic',
    label: 'Pessimistic',
    description: 'Higher inflation and softer real wage & housing growth.',
    generalInflation: 0.035,
    medicalInflation: 0.06,
    wageGrowth: 0.02,
    housingAppreciation: 0.02,
    ssCola: 0.025,
  },
  average: {
    id: 'average',
    label: 'Average',
    description: 'Long-term historical baseline assumptions.',
    generalInflation: 0.026,
    medicalInflation: 0.048,
    wageGrowth: 0.03,
    housingAppreciation: 0.035,
    ssCola: 0.024,
  },
  optimistic: {
    id: 'optimistic',
    label: 'Optimistic',
    description: 'Contained inflation with resilient earnings and property growth.',
    generalInflation: 0.02,
    medicalInflation: 0.038,
    wageGrowth: 0.04,
    housingAppreciation: 0.045,
    ssCola: 0.022,
  },
};

export interface WithdrawalSequenceOption {
  id: WithdrawalSequenceId;
  label: string;
  description: string;
  order: Array<'cash' | 'taxable' | 'tax_deferred' | 'roth'>;
}

export const WITHDRAWAL_SEQUENCES: Record<
  WithdrawalSequenceId,
  WithdrawalSequenceOption
> = {
  cash_taxable_deferred_roth: {
    id: 'cash_taxable_deferred_roth',
    label: 'Cash → Taxable → Tax-Deferred → Roth',
    description: 'Conventional tax-deferred compounding order; preserves Roth last.',
    order: ['cash', 'taxable', 'tax_deferred', 'roth'],
  },
  taxable_cash_deferred_roth: {
    id: 'taxable_cash_deferred_roth',
    label: 'Taxable → Cash → Tax-Deferred → Roth',
    description: 'Draws brokerage first while keeping cash reserve intact longer.',
    order: ['taxable', 'cash', 'tax_deferred', 'roth'],
  },
  cash_deferred_taxable_roth: {
    id: 'cash_deferred_taxable_roth',
    label: 'Cash → Tax-Deferred → Taxable → Roth',
    description: 'Reduces future RMDs earlier by drawing pre-tax accounts before brokerage.',
    order: ['cash', 'tax_deferred', 'taxable', 'roth'],
  },
  pro_rata_liquid: {
    id: 'pro_rata_liquid',
    label: 'Pro-Rata Across Liquid Buckets',
    description: 'Draws proportionally across Cash, Taxable, Tax-Deferred, and Roth.',
    order: ['cash', 'taxable', 'tax_deferred', 'roth'],
  },
};

export function createAssumptionsFromPreset(
  preset: Exclude<AssumptionPresetId, 'custom'>,
  samplingMethod: EconomicAssumptions['samplingMethod'] = 'log_normal',
): EconomicAssumptions {
  const def = ASSUMPTION_PRESETS[preset];
  return {
    preset,
    generalInflation: def.generalInflation,
    medicalInflation: def.medicalInflation,
    wageGrowth: def.wageGrowth,
    housingAppreciation: def.housingAppreciation,
    ssCola: def.ssCola,
    samplingMethod,
  };
}

/**
 * Helper computing key household timeline milestones in year offsets from yearIndex = 0.
 */
export function getHouseholdMilestones(profile: UserProfile): {
  horizonYears: number;
  primaryRetireIdx: number;
  spouseRetireIdx: number | null;
  fullRetirementIdx: number;
  firstDeathIdx: number | null;
  firstDeathOwner: 'primary' | 'spouse' | null;
  secondDeathAgeOnPrimaryTimeline: number;
} {
  const p = profile.primary;
  const s = profile.householdMode === 'couple' ? profile.spouse : undefined;

  const primarySpan = Math.max(0, p.longevityAge - p.currentAge);
  const spouseSpan = s ? Math.max(0, s.longevityAge - s.currentAge) : -1;
  const horizonYears = Math.max(primarySpan, spouseSpan);

  const primaryRetireIdx = Math.max(0, p.retirementAge - p.currentAge);
  const spouseRetireIdx = s ? Math.max(0, s.retirementAge - s.currentAge) : null;
  const fullRetirementIdx =
    spouseRetireIdx !== null
      ? Math.max(primaryRetireIdx, spouseRetireIdx)
      : primaryRetireIdx;

  let firstDeathIdx: number | null = null;
  let firstDeathOwner: 'primary' | 'spouse' | null = null;
  if (s && primarySpan !== spouseSpan) {
    if (primarySpan < spouseSpan) {
      firstDeathIdx = primarySpan;
      firstDeathOwner = 'primary';
    } else {
      firstDeathIdx = spouseSpan;
      firstDeathOwner = 'spouse';
    }
  }

  return {
    horizonYears,
    primaryRetireIdx,
    spouseRetireIdx,
    fullRetirementIdx,
    firstDeathIdx,
    firstDeathOwner,
    secondDeathAgeOnPrimaryTimeline: p.currentAge + horizonYears,
  };
}

export function createDefaultPlan(): Plan {
  const currentYear = new Date().getFullYear();
  const primaryAge = 45;
  const spouseAge = 43;

  return {
    id: 'default-good-life-couple',
    name: 'Two-Income Household Longevity Plan',
    updatedAt: new Date().toISOString(),
    profile: {
      householdMode: 'couple',
      primary: {
        name: 'Spouse A',
        currentAge: primaryAge,
        retirementAge: 62,
        longevityAge: 90,
        birthYear: currentYear - primaryAge,
      },
      spouse: {
        name: 'Spouse B',
        currentAge: spouseAge,
        retirementAge: 65,
        longevityAge: 95,
        birthYear: currentYear - spouseAge,
      },
      filingStatus: 'married_joint',
      stateTaxRate: 0.05,
      itemizedDeductions: 14000,
      withdrawalOrder: 'cash_taxable_deferred_roth',
      stepUpTaxableBasisOnFirstDeath: true,
    },
    accounts: [
      {
        id: 'acct-cash',
        name: 'Joint High-Yield Cash',
        owner: 'joint',
        type: 'cash',
        assetClass: 'cash',
        balance: 60000,
        costBasis: 60000,
        annualContribution: 0,
        employerMatch: 0,
        contributionEndAge: 62,
        expectedReturn: 0.035,
        stdDev: 0.01,
      },
      {
        id: 'acct-taxable',
        name: 'Joint Taxable Brokerage',
        owner: 'joint',
        type: 'taxable',
        assetClass: 'equities',
        balance: 240000,
        costBasis: 160000,
        annualContribution: 18000,
        employerMatch: 0,
        contributionEndAge: 62,
        expectedReturn: 0.075,
        stdDev: 0.155,
      },
      {
        id: 'acct-401k-primary',
        name: 'Spouse A Traditional 401(k)',
        owner: 'primary',
        type: 'tax_deferred',
        assetClass: 'balanced',
        balance: 380000,
        costBasis: 0,
        annualContribution: 15000,
        employerMatch: 5000,
        contributionEndAge: 62,
        expectedReturn: 0.072,
        stdDev: 0.14,
      },
      {
        id: 'acct-401k-spouse',
        name: 'Spouse B Traditional 401(k)',
        owner: 'spouse',
        type: 'tax_deferred',
        assetClass: 'balanced',
        balance: 240000,
        costBasis: 0,
        annualContribution: 12000,
        employerMatch: 4000,
        contributionEndAge: 65,
        expectedReturn: 0.072,
        stdDev: 0.14,
      },
      {
        id: 'acct-roth-primary',
        name: 'Spouse A Roth IRA',
        owner: 'primary',
        type: 'roth',
        assetClass: 'equities',
        balance: 85000,
        costBasis: 85000,
        annualContribution: 3500,
        employerMatch: 0,
        contributionEndAge: 62,
        expectedReturn: 0.078,
        stdDev: 0.16,
      },
      {
        id: 'acct-roth-spouse',
        name: 'Spouse B Roth IRA',
        owner: 'spouse',
        type: 'roth',
        assetClass: 'equities',
        balance: 65000,
        costBasis: 65000,
        annualContribution: 3500,
        employerMatch: 0,
        contributionEndAge: 65,
        expectedReturn: 0.078,
        stdDev: 0.16,
      },
      {
        id: 'acct-home',
        name: 'Primary Residence',
        owner: 'joint',
        type: 'real_estate',
        assetClass: 'real_estate',
        balance: 650000,
        costBasis: 450000,
        annualContribution: 0,
        employerMatch: 0,
        contributionEndAge: 62,
        expectedReturn: 0.035,
        stdDev: 0.06,
      },
    ],
    liabilities: [
      {
        id: 'debt-mortgage',
        name: 'Home Mortgage',
        owner: 'joint',
        type: 'mortgage',
        balance: 280000,
        interestRate: 0.0375,
        monthlyPayment: 2150,
        monthsRemaining: 180,
      },
    ],
    incomes: [
      {
        id: 'inc-salary-primary',
        name: 'Spouse A W-2 Salary',
        owner: 'primary',
        type: 'salary',
        annualAmount: 115000,
        startAge: 45,
        endAge: 62,
        growthType: 'wage',
        ficaTaxable: true,
        stateTaxable: true,
      },
      {
        id: 'inc-salary-spouse',
        name: 'Spouse B W-2 Salary',
        owner: 'spouse',
        type: 'salary',
        annualAmount: 90000,
        startAge: 43,
        endAge: 65,
        growthType: 'wage',
        ficaTaxable: true,
        stateTaxable: true,
      },
      {
        id: 'inc-ss-primary',
        name: 'Spouse A Social Security',
        owner: 'primary',
        type: 'social_security',
        annualAmount: 30000,
        startAge: 67,
        endAge: 90,
        growthType: 'ss_cola',
        ficaTaxable: false,
        stateTaxable: false,
      },
      {
        id: 'inc-ss-spouse',
        name: 'Spouse B Social Security',
        owner: 'spouse',
        type: 'social_security',
        annualAmount: 24000,
        startAge: 67,
        endAge: 95,
        growthType: 'ss_cola',
        ficaTaxable: false,
        stateTaxable: false,
      },
    ],
    expenses: [
      {
        id: 'exp-core',
        name: 'Core Living',
        owner: 'joint',
        tier: 'must_spend',
        annualAmount: 58000,
        startAge: 45,
        endAge: 105,
        inflationType: 'general',
        survivorReductionPct: 0.2,
      },
      {
        id: 'exp-pre-medicare-primary',
        name: 'Spouse A Pre-Medicare Healthcare',
        owner: 'primary',
        tier: 'must_spend',
        annualAmount: 9000,
        startAge: 62,
        endAge: 64,
        inflationType: 'medical',
      },
      {
        id: 'exp-medicare-primary',
        name: 'Spouse A Medicare & Medigap',
        owner: 'primary',
        tier: 'must_spend',
        annualAmount: 5000,
        startAge: 65,
        endAge: 90,
        inflationType: 'medical',
      },
      {
        id: 'exp-medicare-spouse',
        name: 'Spouse B Medicare & Medigap',
        owner: 'spouse',
        tier: 'must_spend',
        annualAmount: 5000,
        startAge: 65,
        endAge: 95,
        inflationType: 'medical',
      },
      {
        id: 'exp-travel',
        name: 'Travel & Hobbies',
        owner: 'joint',
        tier: 'like_to_spend',
        annualAmount: 18000,
        startAge: 62,
        endAge: 87,
        inflationType: 'general',
        survivorReductionPct: 0.25,
      },
      {
        id: 'exp-ltc-primary',
        name: 'Spouse A Late-Life LTC',
        owner: 'primary',
        tier: 'must_spend',
        annualAmount: 45000,
        startAge: 86,
        endAge: 90,
        inflationType: 'medical',
      },
      {
        id: 'exp-ltc-spouse',
        name: 'Spouse B Late-Life LTC',
        owner: 'spouse',
        tier: 'must_spend',
        annualAmount: 45000,
        startAge: 91,
        endAge: 95,
        inflationType: 'medical',
      },
    ],
    assumptions: createAssumptionsFromPreset('average', 'log_normal'),
    rothConversion: {
      enabled: false,
      mode: 'fill_bracket',
      annualAmount: 50000,
      targetBracketRate: 0.22,
      startAge: 67,
      endAge: 74,
    },
    guardrails: {
      enabled: false,
      initialWithdrawalRate: 0.045,
      upperGuardrailPct: 0.055,
      lowerGuardrailPct: 0.035,
      spendingAdjustmentPct: 0.1,
      scope: 'like_to_spend_only',
      includeDebtAndTaxesInRate: true,
    },
  };
}
