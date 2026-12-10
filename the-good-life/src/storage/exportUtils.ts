import { createDefaultPlan } from '../data/defaultPlan';
import type {
  Account,
  AnnualLedgerRow,
  ExpenseItem,
  IncomeStream,
  Liability,
  OwnerRole,
  Plan,
  UserProfile,
} from '../types/plan';

export function exportPlanJson(plan: Plan): string {
  return JSON.stringify(plan, null, 2);
}

interface LegacyProfileShape {
  currentAge?: number;
  retirementAge?: number;
  longevityAge?: number;
  birthYear?: number;
  filingStatus?: UserProfile['filingStatus'];
  stateTaxRate?: number;
  itemizedDeductions?: number;
  withdrawalOrder?: UserProfile['withdrawalOrder'];
  householdMode?: UserProfile['householdMode'];
  primary?: Partial<UserProfile['primary']>;
  spouse?: Partial<NonNullable<UserProfile['spouse']>>;
  stepUpTaxableBasisOnFirstDeath?: boolean;
}

function normalizeOwner(owner: unknown, fallback: OwnerRole): OwnerRole {
  if (owner === 'primary' || owner === 'spouse' || owner === 'joint') return owner;
  return fallback;
}

/**
 * Normalizes either a current two-spouse v2 plan or a legacy single-profile v1 plan.
 */
export function normalizePlan(input: unknown): Plan {
  if (!input || typeof input !== 'object') {
    throw new Error('Plan file must contain a JSON object.');
  }

  const candidate = input as Partial<Plan> & { profile?: LegacyProfileShape };
  const defaults = createDefaultPlan();
  const rawProfile = candidate.profile;

  if (!rawProfile) {
    throw new Error('Plan JSON is missing required profile attributes.');
  }

  const isV2 = Boolean(rawProfile.primary && typeof rawProfile.primary.currentAge === 'number');
  const isV1 = !isV2 && typeof rawProfile.currentAge === 'number';

  if (!isV2 && !isV1) {
    throw new Error('Plan JSON profile must specify primary.currentAge (or legacy currentAge).');
  }

  const filingStatus = rawProfile.filingStatus ?? defaults.profile.filingStatus;
  const householdMode: UserProfile['householdMode'] =
    rawProfile.householdMode ??
    (isV1 ? (filingStatus === 'married_joint' ? 'couple' : 'individual') : 'couple');

  const primary = isV2
    ? {
        ...defaults.profile.primary,
        ...rawProfile.primary,
      }
    : {
        name: 'Spouse A',
        currentAge: rawProfile.currentAge ?? defaults.profile.primary.currentAge,
        retirementAge: rawProfile.retirementAge ?? defaults.profile.primary.retirementAge,
        longevityAge: rawProfile.longevityAge ?? defaults.profile.primary.longevityAge,
        birthYear:
          rawProfile.birthYear ??
          new Date().getFullYear() - (rawProfile.currentAge ?? defaults.profile.primary.currentAge),
      };

  const spouse =
    householdMode === 'couple'
      ? isV2 && rawProfile.spouse
        ? {
            ...defaults.profile.spouse!,
            ...rawProfile.spouse,
          }
        : {
            name: 'Spouse B',
            currentAge: Math.max(18, primary.currentAge - 2),
            retirementAge: primary.retirementAge,
            longevityAge: Math.min(115, primary.longevityAge + 3),
            birthYear: primary.birthYear + 2,
          }
      : undefined;

  const profile: UserProfile = {
    householdMode,
    primary,
    spouse,
    filingStatus: householdMode === 'individual' && filingStatus === 'married_joint'
      ? 'single'
      : filingStatus,
    stateTaxRate: rawProfile.stateTaxRate ?? defaults.profile.stateTaxRate,
    itemizedDeductions: rawProfile.itemizedDeductions ?? defaults.profile.itemizedDeductions,
    withdrawalOrder: rawProfile.withdrawalOrder ?? defaults.profile.withdrawalOrder,
    stepUpTaxableBasisOnFirstDeath:
      rawProfile.stepUpTaxableBasisOnFirstDeath ?? true,
  };

  const accounts: Account[] = Array.isArray(candidate.accounts)
    ? candidate.accounts.map((a) => ({
        ...a,
        owner: normalizeOwner(
          (a as Partial<Account>).owner,
          a.type === 'tax_deferred' || a.type === 'roth' ? 'primary' : 'joint',
        ),
      }))
    : defaults.accounts;

  const liabilities: Liability[] = Array.isArray(candidate.liabilities)
    ? candidate.liabilities.map((l) => ({
        ...l,
        owner: normalizeOwner((l as Partial<Liability>).owner, 'joint'),
      }))
    : defaults.liabilities;

  const incomes: IncomeStream[] = Array.isArray(candidate.incomes)
    ? candidate.incomes.map((inc) => ({
        ...inc,
        owner: normalizeOwner((inc as Partial<IncomeStream>).owner, 'primary'),
      }))
    : defaults.incomes;

  const expenses: ExpenseItem[] = Array.isArray(candidate.expenses)
    ? candidate.expenses.map((exp) => ({
        ...exp,
        owner: normalizeOwner((exp as Partial<ExpenseItem>).owner, 'joint'),
      }))
    : defaults.expenses;

  return {
    id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : defaults.id,
    name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name : defaults.name,
    updatedAt: new Date().toISOString(),
    profile,
    accounts,
    liabilities,
    incomes,
    expenses,
    assumptions: {
      ...defaults.assumptions,
      ...(candidate.assumptions ?? {}),
      samplingMethod:
        candidate.assumptions?.samplingMethod ??
        candidate.samplingMethod ??
        defaults.assumptions.samplingMethod,
    },
    rothConversion: {
      ...defaults.rothConversion,
      ...(candidate.rothConversion ?? {}),
    },
    guardrails: {
      ...defaults.guardrails,
      ...(candidate.guardrails ?? {}),
      scope: candidate.guardrails?.scope ?? 'like_to_spend_only',
      includeDebtAndTaxesInRate:
        candidate.guardrails?.includeDebtAndTaxesInRate ?? true,
    },
  };
}

/**
 * Validates and normalizes an imported JSON plan against the domain ontology.
 */
export function parsePlanJson(rawJson: string): Plan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Invalid JSON syntax in plan file.');
  }
  return normalizePlan(parsed);
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportLedgerCsv(ledger: AnnualLedgerRow[]): string {
  const headers = [
    'Year',
    'PrimaryAge',
    'SpouseAge',
    'PrimaryAlive',
    'SpouseAlive',
    'FilingStatus',
    'Status',
    'Inflows',
    'SocialSecurity',
    'MustSpend',
    'LikeToSpend',
    'DebtPayments',
    'GuardrailMultiplier',
    'PrimaryRMD',
    'SpouseRMD',
    'TotalRMD',
    'RothConversion',
    'FederalOrdinaryTax',
    'CapitalGainsTax',
    'FICATax',
    'StateTax',
    'IRMAA',
    'TotalTax',
    'MAGI',
    'DeductionUsed',
    'WithdrawCash',
    'WithdrawTaxable',
    'WithdrawTaxDeferred',
    'WithdrawRoth',
    'TotalWithdrawals',
    'Shortfall',
    'EndingCash',
    'EndingTaxable',
    'EndingTaxDeferred',
    'EndingRoth',
    'EndingRealEstate',
    'EndingDebt',
    'EndingLiquidPortfolio',
    'EndingNetWorth',
  ];

  const lines = [headers.join(',')];

  for (const row of ledger) {
    const values = [
      row.year,
      row.primaryAlive ? row.primaryAge : '',
      row.spouseAge !== null && row.spouseAlive ? row.spouseAge : '',
      row.primaryAlive ? 'Yes' : 'No',
      row.spouseAge !== null ? (row.spouseAlive ? 'Yes' : 'No') : 'N/A',
      row.effectiveFilingStatus,
      row.isRetired ? 'Retired' : 'Working',
      Math.round(row.inflows),
      Math.round(row.socialSecurityInflow),
      Math.round(row.mustSpend),
      Math.round(row.likeToSpend),
      Math.round(row.debtPayments),
      row.guardrailMultiplier.toFixed(3),
      Math.round(row.primaryRmd),
      Math.round(row.spouseRmd),
      Math.round(row.rmdAmount),
      Math.round(row.rothConversion),
      Math.round(row.federalOrdinaryTax),
      Math.round(row.capitalGainsTax),
      Math.round(row.ficaTax),
      Math.round(row.stateTax),
      Math.round(row.irmaaSurcharge),
      Math.round(row.totalTax),
      Math.round(row.magi),
      Math.round(row.deductionUsed),
      Math.round(row.withdrawals.cash),
      Math.round(row.withdrawals.taxable),
      Math.round(row.withdrawals.taxDeferred),
      Math.round(row.withdrawals.roth),
      Math.round(row.withdrawals.total),
      Math.round(row.shortfall),
      Math.round(row.endingCash),
      Math.round(row.endingTaxable),
      Math.round(row.endingTaxDeferred),
      Math.round(row.endingRoth),
      Math.round(row.endingRealEstate),
      Math.round(row.endingDebt),
      Math.round(row.endingLiquidPortfolio),
      Math.round(row.endingNetWorth),
    ];
    lines.push(values.map(csvEscape).join(','));
  }

  return lines.join('\n');
}

export function triggerFileDownload(
  content: string,
  filename: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
