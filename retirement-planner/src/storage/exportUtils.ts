import { AnnualLedgerRow, Plan } from '../types/plan';

export function exportPlanJson(plan: Plan): string {
  return JSON.stringify(plan, null, 2);
}

export function parsePlanJson(raw: string): Plan {
  const parsed = JSON.parse(raw) as Plan;
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !parsed.profile ||
    !Array.isArray(parsed.accounts) ||
    !Array.isArray(parsed.incomes) ||
    !Array.isArray(parsed.expenses)
  ) {
    throw new Error('Invalid plan JSON structure.');
  }
  return parsed;
}

export function exportLedgerCsv(rows: AnnualLedgerRow[]): string {
  const headers: (keyof AnnualLedgerRow)[] = [
    'age',
    'year',
    'w2AndSideIncome',
    'pensionAndRentalIncome',
    'socialSecurityGross',
    'rmdAmount',
    'rothConversion',
    'totalInflows',
    'mustSpend',
    'likeToSpend',
    'debtPayments',
    'contributions',
    'magi',
    'deductionUsed',
    'taxableSocialSecurity',
    'federalOrdinaryTax',
    'capitalGainsTax',
    'ficaTax',
    'stateTax',
    'irmaaSurcharge',
    'totalTax',
    'withdrawnCash',
    'withdrawnTaxable',
    'withdrawnTaxDeferred',
    'withdrawnRoth',
    'totalWithdrawals',
    'shortfall',
    'endingCash',
    'endingTaxable',
    'endingTaxDeferred',
    'endingRoth',
    'endingRealEstate',
    'endingDebt',
    'totalLiquidPortfolio',
    'netWorth',
  ];

  const lines = [headers.join(',')];
  for (const row of rows) {
    lines.push(headers.map((h) => Math.round(row[h])).join(','));
  }
  return lines.join('\n');
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string,
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
