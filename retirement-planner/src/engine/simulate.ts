import {
  Account,
  AnnualLedgerRow,
  AssetClass,
  Liability,
  Plan,
  WithdrawalOrder,
} from '../types/plan';
import {
  computeCapitalGainsTax,
  computeFederalOrdinaryTax,
  computeFicaTax,
  computeIrmaaSurcharge,
  computeRmd,
  computeStandardDeduction,
  computeTaxableSocialSecurity,
  getFederalBracketCeiling,
} from './taxRules';

export type MonthlyReturnFn = (
  monthIndex: number,
  assetClass: AssetClass,
  defaultAnnualReturn: number,
) => number;

const WITHDRAWAL_SEQUENCES: Record<
  WithdrawalOrder,
  Array<'cash' | 'taxable' | 'tax_deferred' | 'roth'>
> = {
  cash_taxable_deferred_roth: ['cash', 'taxable', 'tax_deferred', 'roth'],
  cash_deferred_taxable_roth: ['cash', 'tax_deferred', 'taxable', 'roth'],
  cash_taxable_roth_deferred: ['cash', 'taxable', 'roth', 'tax_deferred'],
};

interface MutableAccount extends Account {
  costBasis: number;
}

interface MutableLiability extends Liability {}

function defaultMonthlyReturn(
  _monthIndex: number,
  _assetClass: AssetClass,
  annualReturn: number,
): number {
  return Math.pow(1 + annualReturn, 1 / 12) - 1;
}

export interface SimulateOptions {
  applyGuardrails?: boolean;
}

export function simulatePlan(
  plan: Plan,
  monthlyReturnFn: MonthlyReturnFn = defaultMonthlyReturn,
  options: SimulateOptions = {},
): AnnualLedgerRow[] {
  const { profile, assumptions } = plan;
  const years = Math.max(1, profile.longevityAge - profile.currentAge + 1);
  const startYear = profile.birthYear + profile.currentAge;

  const accounts: MutableAccount[] = plan.accounts.map((a) => ({
    ...a,
    costBasis: a.costBasis ?? a.balance,
  }));
  const liabilities: MutableLiability[] = plan.liabilities.map((l) => ({
    ...l,
  }));

  const rows: AnnualLedgerRow[] = [];
  const magiHistory: number[] = [];
  let globalMonth = 0;
  let guardrailMultiplier = 1.0;
  let prevTotalTax = 0;

  for (let y = 0; y < years; y++) {
    const age = profile.currentAge + y;
    const year = startYear + y;

    const generalInfl = Math.pow(1 + assumptions.generalInflation, y);
    const medicalInfl = Math.pow(1 + assumptions.medicalInflation, y);
    const wageFactor = Math.pow(1 + assumptions.wageGrowth, y);
    const colaFactor = Math.pow(1 + assumptions.ssCola, y);

    // 1. Prior year-end tax-deferred balance for RMD
    const priorTaxDeferred = accounts
      .filter((a) => a.type === 'tax_deferred')
      .reduce((s, a) => s + a.balance, 0);
    const rmdAmount = computeRmd(age, profile.birthYear, priorTaxDeferred);

    // 2. Annual incomes
    let w2AndSideIncome = 0;
    let pensionAndRentalIncome = 0;
    let socialSecurityGross = 0;
    let ficaWages = 0;
    let stateTaxableIncome = 0;

    for (const inc of plan.incomes) {
      if (age < inc.startAge || age > inc.endAge) continue;
      let factor = 1;
      if (inc.growthType === 'wage') factor = wageFactor;
      else if (inc.growthType === 'cola') factor = colaFactor;
      else factor = Math.pow(1 + inc.fixedGrowthRate, y);

      const amt = inc.annualAmount * factor;
      if (inc.type === 'w2_salary' || inc.type === 'side_income') {
        w2AndSideIncome += amt;
      } else if (inc.type === 'social_security') {
        socialSecurityGross += amt;
      } else {
        pensionAndRentalIncome += amt;
      }
      if (inc.ficaTaxable) ficaWages += amt;
      if (inc.stateTaxable) stateTaxableIncome += amt;
    }

    // 3. Annual expenses (with optional Guyton-Klinger withdrawal guardrails)
    let mustSpend = 0;
    let likeToSpend = 0;
    for (const exp of plan.expenses) {
      if (age < exp.startAge || age > exp.endAge) continue;
      let factor = 1;
      if (exp.inflationType === 'general') factor = generalInfl;
      else if (exp.inflationType === 'medical') factor = medicalInfl;
      const amt = exp.annualAmount * factor;
      if (exp.tier === 'must_spend') mustSpend += amt;
      else likeToSpend += amt;
    }

    if (
      options.applyGuardrails &&
      plan.guardrails?.enabled &&
      age >= profile.retirementAge
    ) {
      const priorLiquid = accounts
        .filter((a) => a.type !== 'real_estate')
        .reduce((s, a) => s + a.balance, 0);
      const nonPortfolioInflows =
        w2AndSideIncome + pensionAndRentalIncome + socialSecurityGross;
      const gr = plan.guardrails;
      const scope = gr.scope ?? 'like_to_spend_only';
      const includeDebtAndTaxes = gr.includeDebtAndTaxesInRate ?? true;

      const estDebtPayments = includeDebtAndTaxes
        ? liabilities.reduce(
            (s, l) =>
              l.balance > 0
                ? s + Math.min(l.balance, l.monthlyPayment * 12)
                : s,
            0,
          )
        : 0;
      const estPriorTax = includeDebtAndTaxes ? prevTotalTax : 0;

      const estSpending =
        scope === 'all_spending'
          ? (mustSpend + likeToSpend) * guardrailMultiplier
          : mustSpend + likeToSpend * guardrailMultiplier;
      const estNeed = Math.max(
        0,
        estSpending + estDebtPayments + estPriorTax - nonPortfolioInflows,
      );
      const currentRate = estNeed / Math.max(1, priorLiquid);

      const upperTrigger = gr.initialWithdrawalRate * (1 + gr.upperGuardrailPct);
      const lowerTrigger = gr.initialWithdrawalRate * (1 - gr.lowerGuardrailPct);

      if (currentRate > upperTrigger) {
        guardrailMultiplier = Math.max(
          0.65,
          guardrailMultiplier * (1 - gr.spendingAdjustmentPct),
        );
      } else if (currentRate < lowerTrigger && priorLiquid > 0) {
        guardrailMultiplier = Math.min(
          1.5,
          guardrailMultiplier * (1 + gr.spendingAdjustmentPct),
        );
      }

      if (scope === 'all_spending') {
        mustSpend *= guardrailMultiplier;
      }
      likeToSpend *= guardrailMultiplier;
    }

    // 4. Monthly compounding, contributions, debt amortization, and planned home sales
    let debtPayments = 0;
    let mortgageInterestPaid = 0;
    let contributions = 0;

    for (let m = 0; m < 12; m++) {
      // Debt amortization
      for (const debt of liabilities) {
        if (debt.balance <= 0 || debt.monthlyPayment <= 0) continue;
        const monthlyRate = debt.interestRate / 12;
        const interest = debt.balance * monthlyRate;
        const payment = Math.min(debt.balance + interest, debt.monthlyPayment);
        const principal = payment - interest;
        debt.balance = Math.max(0, debt.balance - principal);
        debtPayments += payment;
        if (debt.type === 'mortgage') mortgageInterestPaid += interest;
      }

      // Account contributions & monthly compounding
      for (const acc of accounts) {
        if (acc.type !== 'real_estate' && age < acc.contributionEndAge) {
          const empContrib = acc.annualContribution / 12;
          const match = acc.employerMatch / 12;
          acc.balance += empContrib + match;
          if (acc.type === 'taxable') {
            acc.costBasis += empContrib + match;
          }
          contributions += empContrib;
        }

        const r = monthlyReturnFn(
          globalMonth,
          acc.assetClass,
          acc.type === 'real_estate'
            ? assumptions.housingAppreciation
            : acc.expectedReturn,
        );
        acc.balance = Math.max(0, acc.balance * (1 + r));
      }

      globalMonth++;
    }

    // Planned real estate sale at this age
    for (const acc of accounts) {
      if (
        acc.type === 'real_estate' &&
        acc.plannedSaleAge === age &&
        acc.balance > 0
      ) {
        const netProceeds = acc.balance * (1 - (acc.sellingCostPct ?? 0.06));
        acc.balance = 0;
        const cashAcc = accounts.find((a) => a.type === 'cash');
        if (cashAcc) cashAcc.balance += netProceeds;
      }
    }

    // 5. Withdraw RMD from tax_deferred accounts
    let rmdRemaining = rmdAmount;
    for (const acc of accounts) {
      if (acc.type === 'tax_deferred' && rmdRemaining > 0 && acc.balance > 0) {
        const take = Math.min(acc.balance, rmdRemaining);
        acc.balance -= take;
        rmdRemaining -= take;
      }
    }
    const actualRmd = rmdAmount - rmdRemaining;

    // 5b. Roth conversion (after RMD, since RMDs cannot be converted)
    let rothConversion = 0;
    const rc = plan.rothConversion;
    if (rc?.enabled && age >= rc.startAge && age <= rc.endAge) {
      const availableTaxDeferred = accounts
        .filter((a) => a.type === 'tax_deferred')
        .reduce((s, a) => s + a.balance, 0);

      if (availableTaxDeferred > 0) {
        let desired = 0;
        if (rc.mode === 'fixed_amount') {
          desired = Math.max(0, rc.annualAmount);
        } else {
          const stdDed = computeStandardDeduction(
            profile.filingStatus,
            age,
            generalInfl,
          );
          const itemDed =
            profile.itemizedDeductions * generalInfl + mortgageInterestPaid;
          const baseDed = Math.max(stdDed, itemDed);
          const baseOrdinary = w2AndSideIncome + pensionAndRentalIncome;
          const baseTaxableSs = computeTaxableSocialSecurity(
            baseOrdinary + actualRmd,
            socialSecurityGross,
            profile.filingStatus,
          );
          const baseTaxableOrdinary = Math.max(
            0,
            baseOrdinary + actualRmd + baseTaxableSs - baseDed,
          );
          const ceiling = getFederalBracketCeiling(
            rc.targetBracketRate,
            profile.filingStatus,
            generalInfl,
          );
          desired = Math.max(0, ceiling - baseTaxableOrdinary);
        }

        let toConvert = Math.min(availableTaxDeferred, desired);
        if (toConvert > 0) {
          for (const acc of accounts) {
            if (acc.type === 'tax_deferred' && toConvert > 0 && acc.balance > 0) {
              const take = Math.min(acc.balance, toConvert);
              acc.balance -= take;
              toConvert -= take;
              rothConversion += take;
            }
          }
          let rothAcc = accounts.find((a) => a.type === 'roth');
          if (!rothAcc) {
            rothAcc = {
              id: 'acc-roth-converted',
              name: 'Roth IRA (Converted)',
              type: 'roth',
              assetClass: 'equities',
              balance: 0,
              costBasis: 0,
              annualContribution: 0,
              employerMatch: 0,
              contributionEndAge: profile.retirementAge,
              expectedReturn: 0.075,
              stdDev: 0.15,
            };
            accounts.push(rothAcc);
          }
          rothAcc.balance += rothConversion;
        }
      }
    }

    // 6. IRMAA 2-year MAGI lookback
    const lookbackMagi =
      y >= 2 ? magiHistory[y - 2] : (magiHistory[0] ?? w2AndSideIncome);
    const irmaaSurcharge = computeIrmaaSurcharge(
      age,
      lookbackMagi,
      profile.filingStatus,
      generalInfl,
    );

    const ordinaryNonWithdrawal = w2AndSideIncome + pensionAndRentalIncome;
    const totalInflows =
      ordinaryNonWithdrawal + socialSecurityGross + actualRmd;
    const totalOutflowsBeforeTax =
      mustSpend + likeToSpend + debtPayments + contributions + irmaaSurcharge;

    // 7. Iterative tax + withdrawal solver (2 passes for tax-on-withdrawal convergence)
    const order = WITHDRAWAL_SEQUENCES[plan.withdrawalOrder];
    let withdrawnCash = 0;
    let withdrawnTaxable = 0;
    let withdrawnTaxDeferred = actualRmd;
    let withdrawnRoth = 0;
    let realizedCapGains = 0;
    let shortfall = 0;

    let federalOrdinaryTax = 0;
    let capitalGainsTax = 0;
    let ficaTax = 0;
    let stateTax = 0;
    let totalTax = 0;
    let magi = 0;
    let deductionUsed = 0;
    let taxableSocialSecurity = 0;

    // Snapshot balances before discretionary shortfall withdrawals so 2nd pass is clean
    const preWithdrawalBalances = accounts.map((a) => ({
      balance: a.balance,
      costBasis: a.costBasis,
    }));

    for (let pass = 0; pass < 2; pass++) {
      // Restore balances for pass 2
      accounts.forEach((a, idx) => {
        a.balance = preWithdrawalBalances[idx].balance;
        a.costBasis = preWithdrawalBalances[idx].costBasis;
      });

      withdrawnCash = 0;
      withdrawnTaxable = 0;
      withdrawnTaxDeferred = actualRmd;
      withdrawnRoth = 0;
      realizedCapGains = 0;
      shortfall = 0;

      const netCashNeeded =
        totalOutflowsBeforeTax + totalTax - totalInflows;

      if (netCashNeeded < 0) {
        // Surplus cash flow goes to cash (or first taxable account)
        const surplus = -netCashNeeded;
        const target =
          accounts.find((a) => a.type === 'cash') ??
          accounts.find((a) => a.type === 'taxable');
        if (target) {
          target.balance += surplus;
          if (target.type === 'taxable') target.costBasis += surplus;
        }
      } else if (netCashNeeded > 0) {
        let remainingNeed = netCashNeeded;
        for (const bucketType of order) {
          if (remainingNeed <= 0) break;
          for (const acc of accounts) {
            if (acc.type !== bucketType || acc.balance <= 0 || remainingNeed <= 0) {
              continue;
            }
            const take = Math.min(acc.balance, remainingNeed);
            if (acc.type === 'taxable' && acc.balance > 0) {
              const gainRatio = Math.max(
                0,
                (acc.balance - acc.costBasis) / acc.balance,
              );
              realizedCapGains += take * gainRatio;
              acc.costBasis = Math.max(0, acc.costBasis - take * (1 - gainRatio));
            }
            acc.balance -= take;
            remainingNeed -= take;

            if (bucketType === 'cash') withdrawnCash += take;
            else if (bucketType === 'taxable') withdrawnTaxable += take;
            else if (bucketType === 'tax_deferred') withdrawnTaxDeferred += take;
            else if (bucketType === 'roth') withdrawnRoth += take;
          }
        }
        if (remainingNeed > 1) {
          shortfall = remainingNeed;
        }
      }

      // Compute taxes on resulting withdrawals & Roth conversion
      const nonSsMagi =
        ordinaryNonWithdrawal +
        withdrawnTaxDeferred +
        rothConversion +
        realizedCapGains;
      taxableSocialSecurity = computeTaxableSocialSecurity(
        nonSsMagi,
        socialSecurityGross,
        profile.filingStatus,
      );
      magi = nonSsMagi + taxableSocialSecurity;

      const stdDed = computeStandardDeduction(
        profile.filingStatus,
        age,
        generalInfl,
      );
      const itemDed =
        profile.itemizedDeductions * generalInfl + mortgageInterestPaid;
      deductionUsed = Math.max(stdDed, itemDed);

      const taxableOrdinary = Math.max(
        0,
        ordinaryNonWithdrawal +
          withdrawnTaxDeferred +
          rothConversion +
          taxableSocialSecurity -
          deductionUsed,
      );

      federalOrdinaryTax = computeFederalOrdinaryTax(
        taxableOrdinary,
        profile.filingStatus,
        generalInfl,
      );
      capitalGainsTax = computeCapitalGainsTax(
        taxableOrdinary,
        realizedCapGains,
        profile.filingStatus,
        generalInfl,
      );
      ficaTax = computeFicaTax(ficaWages, profile.filingStatus, generalInfl);
      const stateBase = Math.max(
        0,
        stateTaxableIncome +
          withdrawnTaxDeferred +
          rothConversion +
          realizedCapGains -
          stdDed * 0.5,
      );
      stateTax = stateBase * profile.stateTaxRate;
      totalTax =
        federalOrdinaryTax +
        capitalGainsTax +
        ficaTax +
        stateTax +
        irmaaSurcharge;
    }

    magiHistory.push(magi);
    prevTotalTax = totalTax;

    const endingCash = accounts
      .filter((a) => a.type === 'cash')
      .reduce((s, a) => s + a.balance, 0);
    const endingTaxable = accounts
      .filter((a) => a.type === 'taxable')
      .reduce((s, a) => s + a.balance, 0);
    const endingTaxDeferred = accounts
      .filter((a) => a.type === 'tax_deferred')
      .reduce((s, a) => s + a.balance, 0);
    const endingRoth = accounts
      .filter((a) => a.type === 'roth')
      .reduce((s, a) => s + a.balance, 0);
    const endingRealEstate = accounts
      .filter((a) => a.type === 'real_estate')
      .reduce((s, a) => s + a.balance, 0);
    const endingDebt = liabilities.reduce((s, l) => s + l.balance, 0);

    const totalLiquidPortfolio =
      endingCash + endingTaxable + endingTaxDeferred + endingRoth;
    const netWorth = totalLiquidPortfolio + endingRealEstate - endingDebt;

    rows.push({
      age,
      year,
      w2AndSideIncome,
      pensionAndRentalIncome,
      socialSecurityGross,
      rmdAmount: actualRmd,
      rothConversion,
      totalInflows,
      mustSpend,
      likeToSpend,
      guardrailMultiplier,
      debtPayments,
      contributions,
      federalOrdinaryTax,
      capitalGainsTax,
      ficaTax,
      stateTax,
      irmaaSurcharge,
      totalTax,
      magi,
      deductionUsed,
      taxableSocialSecurity,
      withdrawnCash,
      withdrawnTaxable,
      withdrawnTaxDeferred,
      withdrawnRoth,
      totalWithdrawals:
        withdrawnCash +
        withdrawnTaxable +
        withdrawnTaxDeferred +
        withdrawnRoth,
      shortfall,
      endingCash,
      endingTaxable,
      endingTaxDeferred,
      endingRoth,
      endingRealEstate,
      endingDebt,
      totalLiquidPortfolio,
      netWorth,
    });
  }

  return rows;
}
