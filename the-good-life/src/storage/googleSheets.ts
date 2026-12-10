import { createDefaultPlan } from '../data/defaultPlan';
import type {
  Account,
  AccountType,
  AnnualLedgerRow,
  AssetClass,
  AssumptionPresetId,
  ExpenseInflationType,
  ExpenseItem,
  ExpenseTier,
  FilingStatus,
  GuardrailScope,
  HouseholdMode,
  IncomeGrowthType,
  IncomeStream,
  IncomeType,
  Liability,
  LiabilityType,
  OwnerRole,
  Plan,
  RothConversionMode,
  SamplingMethod,
  WithdrawalSequenceId,
} from '../types/plan';

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const SHEETS_API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export const SHEET_TABS = {
  profile: 'Profile',
  accounts: 'Accounts',
  liabilities: 'Liabilities',
  incomes: 'Incomes',
  expenses: 'Expenses',
  ledger: 'Annual Ledger',
} as const;

export interface GoogleSheetsConfig {
  clientId: string;
  spreadsheetId: string;
  includeLedgerOnPush: boolean;
  lastSyncedAt?: string;
}

export interface SheetWorkbookValues {
  Profile: Array<Array<string | number | boolean>>;
  Accounts: Array<Array<string | number | boolean>>;
  Liabilities: Array<Array<string | number | boolean>>;
  Incomes: Array<Array<string | number | boolean>>;
  Expenses: Array<Array<string | number | boolean>>;
  'Annual Ledger'?: Array<Array<string | number | boolean>>;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

/**
 * Accepts either a full Google Sheets URL or a raw spreadsheet ID and returns the ID.
 */
export function extractSpreadsheetId(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return '';
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  return trimmed.replace(/[^a-zA-Z0-9-_]/g, '');
}

function fmtPct(decimal: number): string {
  return `${Number((decimal * 100).toFixed(3))}%`;
}

function parseNumberCell(raw: unknown, fallback = 0): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw ?? '')
    .replace(/[$,\s]/g, '')
    .trim();
  if (!s) return fallback;
  const n = Number(s);
  return Number.isFinite(n) ? n : fallback;
}

function parseOptionalNumberCell(raw: unknown): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  const s = String(raw)
    .replace(/[$,\s]/g, '')
    .trim();
  if (!s) return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/**
 * Parses percentage cells formatted either as "5.5%" or plain "5.5" -> 0.055.
 */
function parsePercentCell(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw / 100;
  }
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  const hasPct = s.includes('%');
  const cleaned = s.replace(/[%\s,]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return fallback;
  return hasPct ? n / 100 : n / 100;
}

function parseBoolCell(raw: unknown, fallback: boolean): boolean {
  if (typeof raw === 'boolean') return raw;
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'true' || s === 'yes' || s === '1' || s === 'y') return true;
  if (s === 'false' || s === 'no' || s === '0' || s === 'n') return false;
  return fallback;
}

function parseOwnerCell(
  raw: unknown,
  primaryName: string,
  spouseName: string | undefined,
  fallback: OwnerRole,
): OwnerRole {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!s) return fallback;
  if (s === 'primary' || s === 'spouse a' || s === primaryName.trim().toLowerCase()) {
    return 'primary';
  }
  if (
    s === 'spouse' ||
    s === 'spouse b' ||
    (spouseName && s === spouseName.trim().toLowerCase())
  ) {
    return 'spouse';
  }
  if (s === 'joint' || s === 'both' || s === 'shared') {
    return 'joint';
  }
  return fallback;
}

function parseEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_') as T;
  return allowed.includes(s) ? s : fallback;
}

/**
 * Converts an AnnualLedgerRow[] array into a tabular matrix for the "Annual Ledger" tab.
 */
export function ledgerToSheetValues(
  ledger: AnnualLedgerRow[],
): Array<Array<string | number | boolean>> {
  const rows: Array<Array<string | number | boolean>> = [
    [
      'Year',
      'Primary Age',
      'Spouse Age',
      'Filing Status',
      'Retired',
      'Inflows',
      'Social Security',
      'Must Spend',
      'Like to Spend',
      'Debt Payments',
      'Guardrail Mult',
      'RMD',
      'Roth Conversion',
      'Federal Ordinary Tax',
      'Cap Gains Tax',
      'FICA Tax',
      'State Tax',
      'IRMAA',
      'Total Tax',
      'MAGI',
      'Deduction Used',
      'Total Withdrawals',
      'Shortfall',
      'Ending Liquid',
      'Ending Net Worth',
    ],
  ];

  for (const r of ledger) {
    rows.push([
      r.year,
      r.primaryAlive ? r.primaryAge : '',
      r.spouseAge !== null && r.spouseAlive ? r.spouseAge : '',
      r.effectiveFilingStatus === 'married_joint'
        ? 'MFJ'
        : r.effectiveFilingStatus === 'head_of_household'
          ? 'HOH'
          : 'Single',
      r.isRetired ? 'Yes' : 'No',
      Math.round(r.inflows),
      Math.round(r.socialSecurityInflow),
      Math.round(r.mustSpend),
      Math.round(r.likeToSpend),
      Math.round(r.debtPayments),
      Number(r.guardrailMultiplier.toFixed(3)),
      Math.round(r.rmdAmount),
      Math.round(r.rothConversion),
      Math.round(r.federalOrdinaryTax),
      Math.round(r.capitalGainsTax),
      Math.round(r.ficaTax),
      Math.round(r.stateTax),
      Math.round(r.irmaaSurcharge),
      Math.round(r.totalTax),
      Math.round(r.magi),
      Math.round(r.deductionUsed),
      Math.round(r.withdrawals.total),
      Math.round(r.shortfall),
      Math.round(r.endingLiquidPortfolio),
      Math.round(r.endingNetWorth),
    ]);
  }

  return rows;
}

/**
 * Serializes a Plan (and optional AnnualLedgerRow[]) into human-friendly Google Sheets tabs.
 */
export function planToSheetValues(
  plan: Plan,
  ledger?: AnnualLedgerRow[],
): SheetWorkbookValues {
  const p = plan.profile.primary;
  const s = plan.profile.spouse;

  const profileRows: Array<Array<string | number | boolean>> = [
    ['Setting', 'Value', 'Notes / Allowed Values'],
    ['Plan Name', plan.name, 'Display title for your plan'],
    ['Household Mode', plan.profile.householdMode, 'couple | individual'],
    [
      'Initial Filing Status',
      plan.profile.filingStatus,
      'married_joint | single | head_of_household (auto-switches MFJ -> single after 1st death)',
    ],
    ['State Tax Rate (%)', fmtPct(plan.profile.stateTaxRate), 'Flat state income tax rate'],
    ['Itemized Deductions ($)', plan.profile.itemizedDeductions, 'Base non-mortgage deductions'],
    [
      'Withdrawal Order',
      plan.profile.withdrawalOrder,
      'cash_taxable_deferred_roth | taxable_cash_deferred_roth | cash_deferred_taxable_roth | pro_rata_liquid',
    ],
    [
      'Step-Up Taxable Basis on 1st Death',
      plan.profile.stepUpTaxableBasisOnFirstDeath,
      'TRUE | FALSE (100% deceased / 50% joint step-up)',
    ],
    ['Primary Name', p.name, 'Primary spouse label'],
    ['Primary Current Age', p.currentAge, 'Integer age'],
    ['Primary Retirement Age', p.retirementAge, 'Target retirement age'],
    ['Primary Longevity Age', p.longevityAge, 'Planning horizon age (100+ supported)'],
    ['Primary Birth Year', p.birthYear, 'Drives SECURE 2.0 RMD age (72/73/75)'],
    ['Spouse Name', s?.name ?? '', 'Second spouse label (blank if individual)'],
    ['Spouse Current Age', s?.currentAge ?? '', 'Integer age'],
    ['Spouse Retirement Age', s?.retirementAge ?? '', 'Target retirement age'],
    ['Spouse Longevity Age', s?.longevityAge ?? '', 'Planning horizon age (100+ supported)'],
    ['Spouse Birth Year', s?.birthYear ?? '', 'Drives SECURE 2.0 RMD age (72/73/75)'],
    ['Assumption Preset', plan.assumptions.preset, 'pessimistic | average | optimistic | custom'],
    ['General CPI (%)', fmtPct(plan.assumptions.generalInflation), 'Annual general inflation'],
    ['Medical Inflation (%)', fmtPct(plan.assumptions.medicalInflation), 'Annual medical & LTC inflation'],
    ['Wage Growth (%)', fmtPct(plan.assumptions.wageGrowth), 'Annual earned income growth'],
    ['Housing Appreciation (%)', fmtPct(plan.assumptions.housingAppreciation), 'Annual housing inflation'],
    ['SS COLA (%)', fmtPct(plan.assumptions.ssCola), 'Annual Social Security COLA'],
    [
      'Sampling Method',
      plan.assumptions.samplingMethod,
      'log_normal | normal | fat_tail_t | historical_bootstrap',
    ],
    ['Roth Enabled', plan.rothConversion.enabled, 'TRUE | FALSE'],
    ['Roth Mode', plan.rothConversion.mode, 'fill_bracket | fixed_amount'],
    ['Roth Annual Amount ($)', plan.rothConversion.annualAmount, 'Used in fixed_amount mode'],
    [
      'Roth Target Bracket (%)',
      fmtPct(plan.rothConversion.targetBracketRate),
      '10% | 12% | 22% | 24% | 32% | 35% | 37%',
    ],
    ['Roth Start Age', plan.rothConversion.startAge, 'Anchored to Primary timeline'],
    ['Roth End Age', plan.rothConversion.endAge, 'Anchored to Primary timeline'],
    ['Guardrails Enabled', plan.guardrails.enabled, 'TRUE | FALSE'],
    ['Guardrails Initial WR (%)', fmtPct(plan.guardrails.initialWithdrawalRate), 'e.g. 4.5%'],
    ['Guardrails Upper Trigger (%)', fmtPct(plan.guardrails.upperGuardrailPct), 'Cut spending above this WR'],
    ['Guardrails Lower Trigger (%)', fmtPct(plan.guardrails.lowerGuardrailPct), 'Boost spending below this WR'],
    ['Guardrails Adj Step (%)', fmtPct(plan.guardrails.spendingAdjustmentPct), 'e.g. 10%'],
    ['Guardrails Scope', plan.guardrails.scope, 'like_to_spend_only | all_spending'],
    [
      'Guardrails Include Debt & Taxes',
      plan.guardrails.includeDebtAndTaxesInRate,
      'TRUE | FALSE',
    ],
  ];

  const accountRows: Array<Array<string | number | boolean>> = [
    [
      'Name',
      'Owner',
      'Type',
      'Asset Class',
      'Balance',
      'Cost Basis',
      'Annual Contribution',
      'Employer Match',
      'Contrib End Age',
      'Expected Return (%)',
      'Std Dev (%)',
      'Planned Sale Age',
    ],
    ...plan.accounts.map((a) => [
      a.name,
      a.owner,
      a.type,
      a.assetClass,
      Math.round(a.balance),
      Math.round(a.costBasis),
      Math.round(a.annualContribution),
      Math.round(a.employerMatch),
      a.contributionEndAge,
      fmtPct(a.expectedReturn),
      fmtPct(a.stdDev),
      a.plannedSaleAge ?? '',
    ]),
  ];

  const liabilityRows: Array<Array<string | number | boolean>> = [
    ['Name', 'Owner', 'Type', 'Balance', 'Interest Rate (%)', 'Monthly Payment', 'Months Remaining'],
    ...plan.liabilities.map((l) => [
      l.name,
      l.owner,
      l.type,
      Math.round(l.balance),
      fmtPct(l.interestRate),
      Math.round(l.monthlyPayment),
      l.monthsRemaining ?? '',
    ]),
  ];

  const incomeRows: Array<Array<string | number | boolean>> = [
    [
      'Name',
      'Owner',
      'Type',
      'Annual Amount',
      'Start Age',
      'End Age',
      'Growth Type',
      'FICA Taxable',
      'State Taxable',
      'Survivor Benefit (%)',
    ],
    ...plan.incomes.map((i) => [
      i.name,
      i.owner,
      i.type,
      Math.round(i.annualAmount),
      i.startAge,
      i.endAge,
      i.growthType,
      i.ficaTaxable,
      i.stateTaxable,
      fmtPct(i.survivorBenefitPct ?? 0),
    ]),
  ];

  const expenseRows: Array<Array<string | number | boolean>> = [
    [
      'Name',
      'Owner',
      'Tier',
      'Annual Amount',
      'Start Age',
      'End Age',
      'Inflation Type',
      'Survivor Reduction (%)',
    ],
    ...plan.expenses.map((e) => [
      e.name,
      e.owner,
      e.tier,
      Math.round(e.annualAmount),
      e.startAge,
      e.endAge,
      e.inflationType,
      fmtPct(e.survivorReductionPct ?? 0),
    ]),
  ];

  const result: SheetWorkbookValues = {
    Profile: profileRows,
    Accounts: accountRows,
    Liabilities: liabilityRows,
    Incomes: incomeRows,
    Expenses: expenseRows,
  };

  if (ledger && ledger.length > 0) {
    result['Annual Ledger'] = ledgerToSheetValues(ledger);
  }

  return result;
}

/**
 * Parses Google Sheets tabular values back into a validated Plan object.
 */
export function sheetValuesToPlan(
  values: Partial<SheetWorkbookValues>,
  fallbackPlan: Plan = createDefaultPlan(),
): Plan {
  const kv = new Map<string, string | number | boolean>();
  for (const row of values.Profile ?? []) {
    if (!row || row.length < 2) continue;
    const key = String(row[0] ?? '')
      .trim()
      .toLowerCase();
    if (!key || key === 'setting') continue;
    kv.set(key, row[1]);
  }

  const get = (label: string) => kv.get(label.toLowerCase());

  const householdMode = parseEnum<HouseholdMode>(
    get('Household Mode'),
    ['couple', 'individual'],
    fallbackPlan.profile.householdMode,
  );

  const primaryCurrentAge = Math.round(
    parseNumberCell(get('Primary Current Age'), fallbackPlan.profile.primary.currentAge),
  );
  const primary = {
    name: String(get('Primary Name') ?? fallbackPlan.profile.primary.name).trim() || 'Spouse A',
    currentAge: primaryCurrentAge,
    retirementAge: Math.round(
      parseNumberCell(get('Primary Retirement Age'), fallbackPlan.profile.primary.retirementAge),
    ),
    longevityAge: Math.round(
      parseNumberCell(get('Primary Longevity Age'), fallbackPlan.profile.primary.longevityAge),
    ),
    birthYear: Math.round(
      parseNumberCell(
        get('Primary Birth Year'),
        new Date().getFullYear() - primaryCurrentAge,
      ),
    ),
  };

  const defaultSpouse = fallbackPlan.profile.spouse ?? createDefaultPlan().profile.spouse!;
  const spouseCurrentAge = Math.round(
    parseNumberCell(get('Spouse Current Age'), defaultSpouse.currentAge),
  );
  const spouse =
    householdMode === 'couple'
      ? {
          name: String(get('Spouse Name') ?? defaultSpouse.name).trim() || 'Spouse B',
          currentAge: spouseCurrentAge,
          retirementAge: Math.round(
            parseNumberCell(get('Spouse Retirement Age'), defaultSpouse.retirementAge),
          ),
          longevityAge: Math.round(
            parseNumberCell(get('Spouse Longevity Age'), defaultSpouse.longevityAge),
          ),
          birthYear: Math.round(
            parseNumberCell(
              get('Spouse Birth Year'),
              new Date().getFullYear() - spouseCurrentAge,
            ),
          ),
        }
      : undefined;

  const filingStatus = parseEnum<FilingStatus>(
    get('Initial Filing Status'),
    ['married_joint', 'single', 'head_of_household'],
    householdMode === 'couple' ? 'married_joint' : 'single',
  );

  const accounts: Account[] = [];
  for (let i = 1; i < (values.Accounts?.length ?? 0); i++) {
    const r = values.Accounts![i];
    if (!r || !String(r[0] ?? '').trim()) continue;
    const type = parseEnum<AccountType>(
      r[2],
      ['cash', 'taxable', 'tax_deferred', 'roth', 'real_estate'],
      'taxable',
    );
    const balance = Math.max(0, parseNumberCell(r[4], 0));
    accounts.push({
      id: `sheet-acct-${i}`,
      name: String(r[0]).trim(),
      owner: parseOwnerCell(
        r[1],
        primary.name,
        spouse?.name,
        type === 'tax_deferred' || type === 'roth' ? 'primary' : 'joint',
      ),
      type,
      assetClass: parseEnum<AssetClass>(
        r[3],
        ['cash', 'equities', 'bonds', 'balanced', 'real_estate'],
        type === 'cash' ? 'cash' : type === 'real_estate' ? 'real_estate' : 'equities',
      ),
      balance,
      costBasis: Math.max(0, parseNumberCell(r[5], type === 'tax_deferred' ? 0 : balance)),
      annualContribution: Math.max(0, parseNumberCell(r[6], 0)),
      employerMatch: Math.max(0, parseNumberCell(r[7], 0)),
      contributionEndAge: Math.round(parseNumberCell(r[8], primary.retirementAge)),
      expectedReturn: parsePercentCell(r[9], 0.07),
      stdDev: Math.max(0, parsePercentCell(r[10], 0.14)),
      plannedSaleAge: parseOptionalNumberCell(r[11]),
    });
  }

  const liabilities: Liability[] = [];
  for (let i = 1; i < (values.Liabilities?.length ?? 0); i++) {
    const r = values.Liabilities![i];
    if (!r || !String(r[0] ?? '').trim()) continue;
    liabilities.push({
      id: `sheet-debt-${i}`,
      name: String(r[0]).trim(),
      owner: parseOwnerCell(r[1], primary.name, spouse?.name, 'joint'),
      type: parseEnum<LiabilityType>(
        r[2],
        ['mortgage', 'student_loan', 'credit_card', 'other'],
        'other',
      ),
      balance: Math.max(0, parseNumberCell(r[3], 0)),
      interestRate: Math.max(0, parsePercentCell(r[4], 0.05)),
      monthlyPayment: Math.max(0, parseNumberCell(r[5], 0)),
      monthsRemaining: parseOptionalNumberCell(r[6]),
    });
  }

  const incomes: IncomeStream[] = [];
  for (let i = 1; i < (values.Incomes?.length ?? 0); i++) {
    const r = values.Incomes![i];
    if (!r || !String(r[0] ?? '').trim()) continue;
    const type = parseEnum<IncomeType>(
      r[2],
      ['salary', 'self_employed', 'social_security', 'pension', 'rental', 'annuity', 'other'],
      'salary',
    );
    incomes.push({
      id: `sheet-inc-${i}`,
      name: String(r[0]).trim(),
      owner: parseOwnerCell(r[1], primary.name, spouse?.name, 'primary'),
      type,
      annualAmount: Math.max(0, parseNumberCell(r[3], 0)),
      startAge: Math.round(parseNumberCell(r[4], primary.currentAge)),
      endAge: Math.round(parseNumberCell(r[5], primary.retirementAge)),
      growthType: parseEnum<IncomeGrowthType>(
        r[6],
        ['general', 'wage', 'ss_cola', 'fixed'],
        type === 'social_security' ? 'ss_cola' : type === 'salary' ? 'wage' : 'general',
      ),
      ficaTaxable: parseBoolCell(r[7], type === 'salary' || type === 'self_employed'),
      stateTaxable: parseBoolCell(r[8], type !== 'social_security'),
      survivorBenefitPct: Math.max(0, Math.min(1, parsePercentCell(r[9], 0))),
    });
  }

  const expenses: ExpenseItem[] = [];
  for (let i = 1; i < (values.Expenses?.length ?? 0); i++) {
    const r = values.Expenses![i];
    if (!r || !String(r[0] ?? '').trim()) continue;
    expenses.push({
      id: `sheet-exp-${i}`,
      name: String(r[0]).trim(),
      owner: parseOwnerCell(r[1], primary.name, spouse?.name, 'joint'),
      tier: parseEnum<ExpenseTier>(r[2], ['must_spend', 'like_to_spend'], 'must_spend'),
      annualAmount: Math.max(0, parseNumberCell(r[3], 0)),
      startAge: Math.round(parseNumberCell(r[4], primary.currentAge)),
      endAge: Math.round(parseNumberCell(r[5], primary.longevityAge)),
      inflationType: parseEnum<ExpenseInflationType>(
        r[6],
        ['general', 'medical', 'housing', 'fixed'],
        'general',
      ),
      survivorReductionPct: Math.max(0, Math.min(1, parsePercentCell(r[7], 0))),
    });
  }

  return {
    id: fallbackPlan.id,
    name: String(get('Plan Name') ?? fallbackPlan.name).trim() || fallbackPlan.name,
    updatedAt: new Date().toISOString(),
    profile: {
      householdMode,
      primary,
      spouse,
      filingStatus:
        householdMode === 'individual' && filingStatus === 'married_joint'
          ? 'single'
          : filingStatus,
      stateTaxRate: Math.max(
        0,
        parsePercentCell(get('State Tax Rate (%)'), fallbackPlan.profile.stateTaxRate),
      ),
      itemizedDeductions: Math.max(
        0,
        parseNumberCell(
          get('Itemized Deductions ($)'),
          fallbackPlan.profile.itemizedDeductions,
        ),
      ),
      withdrawalOrder: parseEnum<WithdrawalSequenceId>(
        get('Withdrawal Order'),
        [
          'cash_taxable_deferred_roth',
          'taxable_cash_deferred_roth',
          'cash_deferred_taxable_roth',
          'pro_rata_liquid',
        ],
        fallbackPlan.profile.withdrawalOrder,
      ),
      stepUpTaxableBasisOnFirstDeath: parseBoolCell(
        get('Step-Up Taxable Basis on 1st Death'),
        fallbackPlan.profile.stepUpTaxableBasisOnFirstDeath,
      ),
    },
    accounts: values.Accounts ? accounts : fallbackPlan.accounts,
    liabilities: values.Liabilities ? liabilities : fallbackPlan.liabilities,
    incomes: values.Incomes ? incomes : fallbackPlan.incomes,
    expenses: values.Expenses ? expenses : fallbackPlan.expenses,
    assumptions: {
      preset: parseEnum<AssumptionPresetId>(
        get('Assumption Preset'),
        ['pessimistic', 'average', 'optimistic', 'custom'],
        fallbackPlan.assumptions.preset,
      ),
      generalInflation: parsePercentCell(
        get('General CPI (%)'),
        fallbackPlan.assumptions.generalInflation,
      ),
      medicalInflation: parsePercentCell(
        get('Medical Inflation (%)'),
        fallbackPlan.assumptions.medicalInflation,
      ),
      wageGrowth: parsePercentCell(get('Wage Growth (%)'), fallbackPlan.assumptions.wageGrowth),
      housingAppreciation: parsePercentCell(
        get('Housing Appreciation (%)'),
        fallbackPlan.assumptions.housingAppreciation,
      ),
      ssCola: parsePercentCell(get('SS COLA (%)'), fallbackPlan.assumptions.ssCola),
      samplingMethod: parseEnum<SamplingMethod>(
        get('Sampling Method'),
        ['log_normal', 'normal', 'fat_tail_t', 'historical_bootstrap'],
        fallbackPlan.assumptions.samplingMethod,
      ),
    },
    rothConversion: {
      enabled: parseBoolCell(get('Roth Enabled'), fallbackPlan.rothConversion.enabled),
      mode: parseEnum<RothConversionMode>(
        get('Roth Mode'),
        ['fill_bracket', 'fixed_amount'],
        fallbackPlan.rothConversion.mode,
      ),
      annualAmount: Math.max(
        0,
        parseNumberCell(
          get('Roth Annual Amount ($)'),
          fallbackPlan.rothConversion.annualAmount,
        ),
      ),
      targetBracketRate: parsePercentCell(
        get('Roth Target Bracket (%)'),
        fallbackPlan.rothConversion.targetBracketRate,
      ),
      startAge: Math.round(
        parseNumberCell(get('Roth Start Age'), fallbackPlan.rothConversion.startAge),
      ),
      endAge: Math.round(
        parseNumberCell(get('Roth End Age'), fallbackPlan.rothConversion.endAge),
      ),
    },
    guardrails: {
      enabled: parseBoolCell(get('Guardrails Enabled'), fallbackPlan.guardrails.enabled),
      initialWithdrawalRate: parsePercentCell(
        get('Guardrails Initial WR (%)'),
        fallbackPlan.guardrails.initialWithdrawalRate,
      ),
      upperGuardrailPct: parsePercentCell(
        get('Guardrails Upper Trigger (%)'),
        fallbackPlan.guardrails.upperGuardrailPct,
      ),
      lowerGuardrailPct: parsePercentCell(
        get('Guardrails Lower Trigger (%)'),
        fallbackPlan.guardrails.lowerGuardrailPct,
      ),
      spendingAdjustmentPct: parsePercentCell(
        get('Guardrails Adj Step (%)'),
        fallbackPlan.guardrails.spendingAdjustmentPct,
      ),
      scope: parseEnum<GuardrailScope>(
        get('Guardrails Scope'),
        ['like_to_spend_only', 'all_spending'],
        fallbackPlan.guardrails.scope,
      ),
      includeDebtAndTaxesInRate: parseBoolCell(
        get('Guardrails Include Debt & Taxes'),
        fallbackPlan.guardrails.includeDebtAndTaxesInRate,
      ),
    },
  };
}

/**
 * Dynamically loads Google Identity Services script only when the user initiates OAuth.
 */
let gisLoadPromise: Promise<void> | null = null;
function loadGisScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Google OAuth requires a browser environment.'));
  }
  if (window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Could not load Google Identity Services (check network/ad-blocker).'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

/**
 * Requests a short-lived in-memory OAuth 2.0 access token via Google Identity Services.
 */
export async function requestGoogleAccessToken(
  clientId: string,
  prompt: '' | 'consent' | 'select_account' = 'select_account',
): Promise<{ accessToken: string; expiresAt: number }> {
  const cleanId = clientId.trim();
  if (!cleanId) {
    throw new Error('Enter your Google Cloud OAuth 2.0 Web Client ID first.');
  }
  await loadGisScript();

  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services failed to initialize.');
  }

  return new Promise((resolve, reject) => {
    const tokenClient = oauth2.initTokenClient({
      client_id: cleanId,
      scope: SHEETS_SCOPE,
      callback: (resp) => {
        if (resp.error || !resp.access_token) {
          reject(
            new Error(
              resp.error_description || resp.error || 'Google sign-in was cancelled or denied.',
            ),
          );
          return;
        }
        const expiresInSec = resp.expires_in ?? 3500;
        resolve({
          accessToken: resp.access_token,
          expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
        });
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || 'Google OAuth popup could not be opened.'));
      },
    });
    tokenClient.requestAccessToken({ prompt });
  });
}

async function sheetsFetch<T>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    let detail = `Google Sheets API error (${res.status})`;
    try {
      const body = (await res.json()) as { error?: { message?: string } };
      if (body.error?.message) detail = body.error.message;
    } catch {
      // ignore non-JSON body
    }
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

async function ensureTabsExist(
  spreadsheetId: string,
  accessToken: string,
  requiredTitles: string[],
): Promise<Map<string, number>> {
  const meta = await sheetsFetch<{
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties`, accessToken);

  const existing = new Map<string, number>();
  for (const s of meta.sheets ?? []) {
    if (s.properties?.title && s.properties.sheetId !== undefined) {
      existing.set(s.properties.title, s.properties.sheetId);
    }
  }

  const missing = requiredTitles.filter((t) => !existing.has(t));
  if (missing.length > 0) {
    const added = await sheetsFetch<{
      replies?: Array<{ addSheet?: { properties?: { sheetId?: number; title?: string } } }>;
    }>(`${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`, accessToken, {
      method: 'POST',
      body: JSON.stringify({
        requests: missing.map((title) => ({
          addSheet: {
            properties: {
              title,
              gridProperties: { frozenRowCount: 1 },
            },
          },
        })),
      }),
    });
    for (const r of added.replies ?? []) {
      const prop = r.addSheet?.properties;
      if (prop?.title && prop.sheetId !== undefined) {
        existing.set(prop.title, prop.sheetId);
      }
    }
  }

  return existing;
}

async function styleHeaderRows(
  spreadsheetId: string,
  accessToken: string,
  sheetIds: number[],
): Promise<void> {
  if (sheetIds.length === 0) return;
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: sheetIds.map((sheetId) => ({
          repeatCell: {
            range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
            cell: {
              userEnteredFormat: {
                backgroundColor: { red: 0.106, green: 0.302, blue: 0.243 },
                textFormat: {
                  bold: true,
                  foregroundColor: { red: 1, green: 0.992, blue: 0.976 },
                },
              },
            },
            fields: 'userEnteredFormat(backgroundColor,textFormat)',
          },
        })),
      }),
    },
  );
}

/**
 * Creates a brand-new private Google Sheet in the user's Drive populated with all tabs.
 */
export async function createPlanSpreadsheet(
  plan: Plan,
  accessToken: string,
  ledger?: AnnualLedgerRow[],
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const tabTitles = [
    SHEET_TABS.profile,
    SHEET_TABS.accounts,
    SHEET_TABS.liabilities,
    SHEET_TABS.incomes,
    SHEET_TABS.expenses,
    ...(ledger ? [SHEET_TABS.ledger] : []),
  ];

  const created = await sheetsFetch<{
    spreadsheetId: string;
    spreadsheetUrl: string;
    sheets?: Array<{ properties?: { sheetId?: number } }>;
  }>(SHEETS_API_BASE, accessToken, {
    method: 'POST',
    body: JSON.stringify({
      properties: {
        title: `the.good.life — ${plan.name}`,
      },
      sheets: tabTitles.map((title) => ({
        properties: {
          title,
          gridProperties: { frozenRowCount: 1 },
        },
      })),
    }),
  });

  const sheetIds = (created.sheets ?? [])
    .map((s) => s.properties?.sheetId)
    .filter((id): id is number => typeof id === 'number');

  await pushPlanToSheet(created.spreadsheetId, plan, accessToken, ledger);
  try {
    await styleHeaderRows(created.spreadsheetId, accessToken, sheetIds);
  } catch {
    // Non-fatal styling step
  }

  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetUrl: created.spreadsheetUrl,
  };
}

/**
 * Pushes the current Plan (and optionally Annual Ledger) to an existing private Google Sheet.
 */
export async function pushPlanToSheet(
  rawSpreadsheetId: string,
  plan: Plan,
  accessToken: string,
  ledger?: AnnualLedgerRow[],
): Promise<void> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Provide a valid Google Spreadsheet ID or URL.');
  }

  const values = planToSheetValues(plan, ledger);
  const tabEntries = Object.entries(values) as Array<
    [string, Array<Array<string | number | boolean>>]
  >;

  await ensureTabsExist(
    spreadsheetId,
    accessToken,
    tabEntries.map(([title]) => title),
  );

  // Clear existing data in managed tabs first so deleted rows don't linger
  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        ranges: tabEntries.map(([title]) => `'${title}'!A1:Z2000`),
      }),
    },
  );

  await sheetsFetch(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: tabEntries.map(([title, rows]) => ({
          range: `'${title}'!A1`,
          majorDimension: 'ROWS',
          values: rows,
        })),
      }),
    },
  );
}

/**
 * Pulls Profile, Accounts, Liabilities, Incomes, and Expenses from a private Google Sheet.
 */
export async function pullPlanFromSheet(
  rawSpreadsheetId: string,
  accessToken: string,
  fallbackPlan: Plan,
): Promise<Plan> {
  const spreadsheetId = extractSpreadsheetId(rawSpreadsheetId);
  if (!spreadsheetId) {
    throw new Error('Provide a valid Google Spreadsheet ID or URL.');
  }

  const tabs = [
    SHEET_TABS.profile,
    SHEET_TABS.accounts,
    SHEET_TABS.liabilities,
    SHEET_TABS.incomes,
    SHEET_TABS.expenses,
  ];

  const query = tabs
    .map((t) => `ranges=${encodeURIComponent(`'${t}'!A1:Z500`)}`)
    .join('&');

  const resp = await sheetsFetch<{
    valueRanges?: Array<{
      range?: string;
      values?: Array<Array<string | number | boolean>>;
    }>;
  }>(
    `${SHEETS_API_BASE}/${encodeURIComponent(spreadsheetId)}/values:batchGet?${query}&valueRenderOption=FORMATTED_VALUE`,
    accessToken,
  );

  const byTab: Partial<SheetWorkbookValues> = {};
  const ranges = resp.valueRanges ?? [];
  tabs.forEach((tab, idx) => {
    const vals = ranges[idx]?.values;
    if (vals) {
      byTab[tab] = vals;
    }
  });

  if (!byTab.Profile || byTab.Profile.length < 2) {
    throw new Error(
      'Could not find a populated "Profile" tab in this spreadsheet. Click "Create New Sheet from Plan" or "Push to Sheet" first.',
    );
  }

  return sheetValuesToPlan(byTab, fallbackPlan);
}
