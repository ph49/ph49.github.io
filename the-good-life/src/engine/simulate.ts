import {
  WITHDRAWAL_SEQUENCES,
  getHouseholdMilestones,
} from '../data/defaultPlan';
import type {
  Account,
  AccountType,
  AnnualLedgerRow,
  ExpenseInflationType,
  IncomeGrowthType,
  OwnerRole,
  Plan,
  WithdrawalsByBucket,
} from '../types/plan';
import {
  computeCapitalGainsTax,
  computeFederalOrdinaryTax,
  computeHouseholdFicaTax,
  computeIrmaaSurcharge,
  computeRmd,
  computeTaxableSocialSecurity,
  getEffectiveFilingStatus,
  getFederalBracketCeiling,
  getHouseholdStandardDeduction,
} from './taxRules';

export interface MonthlyReturnProvider {
  (yearIndex: number, monthIndex: number, account: Account): number;
}

export interface SimulationOptions {
  startYear?: number;
  applyGuardrails?: boolean;
  monthlyReturnProvider?: MonthlyReturnProvider;
}

interface WorkingAccount {
  id: string;
  name: string;
  owner: OwnerRole;
  type: AccountType;
  assetClass: Account['assetClass'];
  balance: number;
  costBasis: number;
  annualContribution: number;
  employerMatch: number;
  contributionEndAge: number;
  expectedReturn: number;
  stdDev: number;
  plannedSaleAge?: number;
}

interface WorkingLiability {
  id: string;
  type: Plan['liabilities'][number]['type'];
  balance: number;
  interestRate: number;
  monthlyPayment: number;
}

interface PassResult {
  accounts: WorkingAccount[];
  primaryRmd: number;
  spouseRmd: number;
  rmdAmount: number;
  rothConversion: number;
  withdrawals: WithdrawalsByBucket;
  shortfall: number;
  federalOrdinaryTax: number;
  capitalGainsTax: number;
  ficaTax: number;
  stateTax: number;
  irmaaSurcharge: number;
  totalTax: number;
  magi: number;
  deductionUsed: number;
}

function cloneAccounts(accounts: WorkingAccount[]): WorkingAccount[] {
  return accounts.map((a) => ({ ...a }));
}

function sumByType(accounts: WorkingAccount[], type: AccountType): number {
  let total = 0;
  for (const a of accounts) {
    if (a.type === type) total += a.balance;
  }
  return total;
}

function sumTaxDeferredByOwner(
  accounts: WorkingAccount[],
  owners: OwnerRole[],
): number {
  let total = 0;
  for (const a of accounts) {
    if (a.type === 'tax_deferred' && owners.includes(a.owner)) {
      total += a.balance;
    }
  }
  return total;
}

function sumLiquid(accounts: WorkingAccount[]): number {
  let total = 0;
  for (const a of accounts) {
    if (a.type !== 'real_estate') total += a.balance;
  }
  return total;
}

function depositSurplus(accounts: WorkingAccount[], amount: number): void {
  if (amount <= 0) return;
  const cashAcct = accounts.find((a) => a.type === 'cash');
  if (cashAcct) {
    cashAcct.balance += amount;
    cashAcct.costBasis += amount;
    return;
  }
  const taxableAcct = accounts.find((a) => a.type === 'taxable');
  if (taxableAcct) {
    taxableAcct.balance += amount;
    taxableAcct.costBasis += amount;
    return;
  }
  accounts.push({
    id: '__surplus_cash__',
    name: 'Cash Surplus',
    owner: 'joint',
    type: 'cash',
    assetClass: 'cash',
    balance: amount,
    costBasis: amount,
    annualContribution: 0,
    employerMatch: 0,
    contributionEndAge: 0,
    expectedReturn: 0.03,
    stdDev: 0.01,
  });
}

function depositToRoth(accounts: WorkingAccount[], amount: number): void {
  if (amount <= 0) return;
  const rothAcct = accounts.find((a) => a.type === 'roth');
  if (rothAcct) {
    rothAcct.balance += amount;
    rothAcct.costBasis += amount;
    return;
  }
  accounts.push({
    id: '__converted_roth__',
    name: 'Converted Roth',
    owner: 'joint',
    type: 'roth',
    assetClass: 'equities',
    balance: amount,
    costBasis: amount,
    annualContribution: 0,
    employerMatch: 0,
    contributionEndAge: 0,
    expectedReturn: 0.07,
    stdDev: 0.15,
  });
}

function withdrawFromBucket(
  accounts: WorkingAccount[],
  bucket: 'cash' | 'taxable' | 'tax_deferred' | 'roth',
  requested: number,
  allowedOwners?: OwnerRole[],
): { taken: number; realizedCapGains: number } {
  if (requested <= 0) return { taken: 0, realizedCapGains: 0 };
  let remaining = requested;
  let taken = 0;
  let realizedCapGains = 0;

  for (const acct of accounts) {
    if (acct.type !== bucket || acct.balance <= 0 || remaining <= 0) continue;
    if (allowedOwners && !allowedOwners.includes(acct.owner)) continue;
    const take = Math.min(acct.balance, remaining);
    if (bucket === 'taxable') {
      const gainRatio =
        acct.balance > 0 ? Math.max(0, (acct.balance - acct.costBasis) / acct.balance) : 0;
      realizedCapGains += take * gainRatio;
      acct.costBasis = Math.max(0, acct.costBasis - take * (1 - gainRatio));
    } else if (bucket === 'cash' || bucket === 'roth') {
      acct.costBasis = Math.max(0, acct.costBasis - take);
    }
    acct.balance = Math.max(0, acct.balance - take);
    taken += take;
    remaining -= take;
  }

  return { taken, realizedCapGains };
}

function getIncomeGrowthFactor(
  growthType: IncomeGrowthType,
  yearIndex: number,
  assumptions: Plan['assumptions'],
): number {
  switch (growthType) {
    case 'wage':
      return Math.pow(1 + assumptions.wageGrowth, yearIndex);
    case 'ss_cola':
      return Math.pow(1 + assumptions.ssCola, yearIndex);
    case 'general':
      return Math.pow(1 + assumptions.generalInflation, yearIndex);
    case 'fixed':
    default:
      return 1;
  }
}

function getExpenseInflationFactor(
  inflationType: ExpenseInflationType,
  yearIndex: number,
  assumptions: Plan['assumptions'],
): number {
  switch (inflationType) {
    case 'medical':
      return Math.pow(1 + assumptions.medicalInflation, yearIndex);
    case 'housing':
      return Math.pow(1 + assumptions.housingAppreciation, yearIndex);
    case 'general':
      return Math.pow(1 + assumptions.generalInflation, yearIndex);
    case 'fixed':
    default:
      return 1;
  }
}

/**
 * Two-income couple & individual month-by-month simulation engine through second-to-die longevity.
 * Implements:
 * - Distinct spouse retirement & longevity ages
 * - Automatic MFJ -> Single filing status transition after year of first death (IRC §6013(a)(3))
 * - Per-earner FICA OASDI wage cap & combined Additional Medicare Tax
 * - SSA higher-of-two survivor benefit rule & spousal tax-deferred RMD rollover (IRC §408(d)(3))
 * - Optional taxable step-up in basis on first death & survivor expense reduction
 * - Guyton-Klinger guardrails (engaged at full retirement), post-RMD Roth conversions & two-pass tax convergence
 */
export function simulatePlan(plan: Plan, options: SimulationOptions = {}): AnnualLedgerRow[] {
  const { profile, assumptions, rothConversion, guardrails } = plan;
  const startYear = options.startYear ?? new Date().getFullYear();
  const applyGuardrails = options.applyGuardrails ?? guardrails.enabled;

  const isCouple = profile.householdMode === 'couple' && Boolean(profile.spouse);
  const spouse = isCouple ? profile.spouse! : null;
  const milestones = getHouseholdMilestones(profile);
  const totalYears = milestones.horizonYears + 1;

  let accounts: WorkingAccount[] = plan.accounts.map((a) => ({ ...a }));
  const liabilities: WorkingLiability[] = plan.liabilities.map((l) => ({
    id: l.id,
    type: l.type,
    balance: l.balance,
    interestRate: l.interestRate,
    monthlyPayment: l.monthlyPayment,
  }));

  const ledger: AnnualLedgerRow[] = [];
  const magiHistory: number[] = [];

  let guardrailMultiplier = 1.0;
  let priorYearTotalTax = 0;

  for (let yearIndex = 0; yearIndex < totalYears; yearIndex++) {
    const year = startYear + yearIndex;
    const primaryAge = profile.primary.currentAge + yearIndex;
    const spouseAge = spouse ? spouse.currentAge + yearIndex : null;
    const primaryAlive = primaryAge <= profile.primary.longevityAge;
    const spouseAlive = spouse && spouseAge !== null ? spouseAge <= spouse.longevityAge : false;

    const isYearOfFirstDeath =
      isCouple && milestones.firstDeathIdx !== null && yearIndex === milestones.firstDeathIdx;
    const isFirstSurvivorYear =
      isCouple && milestones.firstDeathIdx !== null && yearIndex === milestones.firstDeathIdx + 1;
    const isSurvivorYear =
      isCouple && milestones.firstDeathIdx !== null && yearIndex > milestones.firstDeathIdx;

    const effectiveFilingStatus = getEffectiveFilingStatus(
      profile.filingStatus,
      primaryAlive,
      spouseAlive,
      isYearOfFirstDeath,
    );

    // Spousal rollover (IRC §408(d)(3)) & optional taxable basis step-up on first death
    if (isFirstSurvivorYear && milestones.firstDeathOwner) {
      const deceased: OwnerRole = milestones.firstDeathOwner;
      const survivor: OwnerRole = deceased === 'primary' ? 'spouse' : 'primary';

      for (const acct of accounts) {
        if (acct.type === 'tax_deferred' && acct.owner === deceased) {
          acct.owner = survivor;
        }
        if (profile.stepUpTaxableBasisOnFirstDeath && acct.type === 'taxable') {
          if (acct.owner === deceased) {
            acct.costBasis = Math.max(acct.costBasis, acct.balance);
            acct.owner = survivor;
          } else if (acct.owner === 'joint') {
            const unrealized = Math.max(0, acct.balance - acct.costBasis);
            acct.costBasis = Math.min(acct.balance, acct.costBasis + 0.5 * unrealized);
          }
        }
      }
    }

    const primaryRetired = !primaryAlive || primaryAge >= profile.primary.retirementAge;
    const spouseRetired =
      !spouse || !spouseAlive || (spouseAge !== null && spouseAge >= spouse.retirementAge);
    const isRetired = primaryRetired && spouseRetired;

    const generalFactor = Math.pow(1 + assumptions.generalInflation, yearIndex);
    const ssFactor = Math.pow(1 + assumptions.ssCola, yearIndex);

    // Prior-year-end balances (after rollover if this is the first survivor year)
    const priorPrimaryTaxDeferred = sumTaxDeferredByOwner(accounts, ['primary', 'joint']);
    const priorSpouseTaxDeferred = sumTaxDeferredByOwner(accounts, ['spouse']);
    const priorLiquidPortfolio = sumLiquid(accounts);

    // 1. Monthly account contributions, compounding & debt amortization
    let employeeContributions = 0;
    let taxDeferredEmployeeContrib = 0;
    let annualDebtPayments = 0;
    let annualMortgageInterest = 0;

    for (let monthIndex = 0; monthIndex < 12; monthIndex++) {
      for (const acct of accounts) {
        const contribActive =
          acct.type !== 'real_estate' &&
          (acct.owner === 'primary'
            ? primaryAlive && primaryAge <= acct.contributionEndAge
            : acct.owner === 'spouse'
              ? Boolean(spouse && spouseAlive && spouseAge !== null && spouseAge <= acct.contributionEndAge)
              : (primaryAlive || spouseAlive) && primaryAge <= acct.contributionEndAge);

        if (contribActive) {
          const monthlyEmployee = Math.max(0, acct.annualContribution) / 12;
          const monthlyMatch = Math.max(0, acct.employerMatch) / 12;

          if (monthlyEmployee > 0) {
            acct.balance += monthlyEmployee;
            employeeContributions += monthlyEmployee;
            if (acct.type === 'tax_deferred') {
              taxDeferredEmployeeContrib += monthlyEmployee;
            } else {
              acct.costBasis += monthlyEmployee;
            }
          }
          if (monthlyMatch > 0) {
            acct.balance += monthlyMatch;
          }
        }

        const monthlyReturn = options.monthlyReturnProvider
          ? options.monthlyReturnProvider(yearIndex, monthIndex, acct)
          : Math.pow(1 + acct.expectedReturn, 1 / 12) - 1;

        acct.balance = Math.max(0, acct.balance * (1 + monthlyReturn));
      }

      for (const debt of liabilities) {
        if (debt.balance <= 0) continue;
        const monthlyRate = debt.interestRate / 12;
        const interest = debt.balance * monthlyRate;
        const payment = Math.min(debt.balance + interest, debt.monthlyPayment);
        const principal = Math.max(0, payment - interest);
        debt.balance = Math.max(0, debt.balance - principal);
        annualDebtPayments += payment;
        if (debt.type === 'mortgage') {
          annualMortgageInterest += interest;
        }
      }
    }

    // 2. Planned Real Estate Sales (anchored to primary timeline)
    let plannedSaleProceeds = 0;
    let plannedSaleCapGains = 0;
    const section121Exclusion =
      effectiveFilingStatus === 'married_joint' ? 500000 : 250000;

    for (const acct of accounts) {
      if (
        acct.type === 'real_estate' &&
        acct.plannedSaleAge !== undefined &&
        acct.plannedSaleAge === primaryAge &&
        acct.balance > 0
      ) {
        const proceeds = acct.balance;
        const rawGain = Math.max(0, proceeds - acct.costBasis);
        const taxableGain = Math.max(0, rawGain - section121Exclusion);
        plannedSaleProceeds += proceeds;
        plannedSaleCapGains += taxableGain;
        acct.balance = 0;
        acct.costBasis = 0;
      }
    }

    // 3. Two-Income Streams & SSA Survivor Benefit Step-Up
    let socialSecurityInflow = 0;
    let otherInflows = 0;
    let primaryFicaWages = 0;
    let spouseFicaWages = 0;
    let stateTaxableIncome = 0;

    let primaryIndexedSsBase = 0;
    let spouseIndexedSsBase = 0;
    let primarySsStartAge = Infinity;
    let spouseSsStartAge = Infinity;

    for (const inc of plan.incomes) {
      const factor = getIncomeGrowthFactor(inc.growthType, yearIndex, assumptions);
      const indexedAmt = inc.annualAmount * factor;

      if (inc.type === 'social_security') {
        if (inc.owner === 'spouse') {
          spouseIndexedSsBase += inc.annualAmount * ssFactor;
          spouseSsStartAge = Math.min(spouseSsStartAge, inc.startAge);
        } else {
          primaryIndexedSsBase += inc.annualAmount * ssFactor;
          primarySsStartAge = Math.min(primarySsStartAge, inc.startAge);
        }

        if (!isSurvivorYear) {
          const active =
            inc.owner === 'spouse'
              ? Boolean(
                  spouse &&
                    spouseAlive &&
                    spouseAge !== null &&
                    spouseAge >= inc.startAge &&
                    spouseAge <= inc.endAge,
                )
              : primaryAlive && primaryAge >= inc.startAge && primaryAge <= inc.endAge;
          if (active) {
            socialSecurityInflow += indexedAmt;
          }
        }
        continue;
      }

      // Non-Social-Security income streams
      let activeAmt = 0;
      if (inc.owner === 'primary') {
        if (primaryAlive && primaryAge >= inc.startAge && primaryAge <= inc.endAge) {
          activeAmt = indexedAmt;
        } else if (
          !primaryAlive &&
          spouseAlive &&
          (inc.type === 'pension' || inc.type === 'annuity') &&
          (inc.survivorBenefitPct ?? 0) > 0
        ) {
          activeAmt = indexedAmt * (inc.survivorBenefitPct ?? 0);
        }
      } else if (inc.owner === 'spouse') {
        if (
          spouse &&
          spouseAlive &&
          spouseAge !== null &&
          spouseAge >= inc.startAge &&
          spouseAge <= inc.endAge
        ) {
          activeAmt = indexedAmt;
        } else if (
          spouse &&
          !spouseAlive &&
          primaryAlive &&
          (inc.type === 'pension' || inc.type === 'annuity') &&
          (inc.survivorBenefitPct ?? 0) > 0
        ) {
          activeAmt = indexedAmt * (inc.survivorBenefitPct ?? 0);
        }
      } else {
        // Joint income anchored to primary timeline
        if ((primaryAlive || spouseAlive) && primaryAge >= inc.startAge && primaryAge <= inc.endAge) {
          activeAmt = indexedAmt;
        }
      }

      if (activeAmt > 0) {
        otherInflows += activeAmt;
        if (inc.ficaTaxable) {
          if (inc.owner === 'spouse') spouseFicaWages += activeAmt;
          else primaryFicaWages += activeAmt;
        }
        if (inc.stateTaxable) {
          stateTaxableIncome += activeAmt;
        }
      }
    }

    // SSA Survivor Rule: after first death, surviving spouse retains max(primarySs, spouseSs)
    if (isSurvivorYear) {
      const survivorAge = primaryAlive ? primaryAge : spouseAge ?? 0;
      const survivorStartAge = primaryAlive
        ? Number.isFinite(primarySsStartAge)
          ? primarySsStartAge
          : 67
        : Number.isFinite(spouseSsStartAge)
          ? spouseSsStartAge
          : 67;
      if (survivorAge >= survivorStartAge) {
        socialSecurityInflow = Math.max(primaryIndexedSsBase, spouseIndexedSsBase);
      }
    }

    const nonPortfolioInflows = socialSecurityInflow + otherInflows + plannedSaleProceeds;

    // 4. Tiered Expenses (Owner-specific + Joint Survivor Reduction) + Guardrails
    let baseMustSpend = 0;
    let baseLikeToSpend = 0;
    const baseExpenseById: Array<{ id: string; tier: 'must_spend' | 'like_to_spend'; amount: number }> = [];

    for (const exp of plan.expenses) {
      const factor = getExpenseInflationFactor(exp.inflationType, yearIndex, assumptions);
      let amt = 0;

      if (exp.owner === 'primary') {
        if (primaryAlive && primaryAge >= exp.startAge && primaryAge <= exp.endAge) {
          amt = exp.annualAmount * factor;
        }
      } else if (exp.owner === 'spouse') {
        if (
          spouse &&
          spouseAlive &&
          spouseAge !== null &&
          spouseAge >= exp.startAge &&
          spouseAge <= exp.endAge
        ) {
          amt = exp.annualAmount * factor;
        }
      } else {
        // Joint expense anchored to primary timeline; reduced in survivor years
        if ((primaryAlive || spouseAlive) && primaryAge >= exp.startAge && primaryAge <= exp.endAge) {
          const reduction = isSurvivorYear
            ? Math.min(1, Math.max(0, exp.survivorReductionPct ?? 0))
            : 0;
          amt = exp.annualAmount * factor * (1 - reduction);
        }
      }

      if (amt > 0) {
        baseExpenseById.push({ id: exp.id, tier: exp.tier, amount: amt });
        if (exp.tier === 'must_spend') baseMustSpend += amt;
        else baseLikeToSpend += amt;
      }
    }

    let guardrailAction: 'none' | 'cut' | 'boost' = 'none';
    if (applyGuardrails && isRetired && priorLiquidPortfolio > 0) {
      const estSpending =
        guardrails.scope === 'like_to_spend_only'
          ? baseMustSpend + baseLikeToSpend * guardrailMultiplier
          : (baseMustSpend + baseLikeToSpend) * guardrailMultiplier;

      const debtAndTaxPortion = guardrails.includeDebtAndTaxesInRate
        ? annualDebtPayments + priorYearTotalTax
        : 0;

      const numerator = Math.max(
        0,
        estSpending + debtAndTaxPortion - (socialSecurityInflow + otherInflows),
      );
      const withdrawalRate = numerator / Math.max(1, priorLiquidPortfolio);

      if (withdrawalRate > guardrails.upperGuardrailPct) {
        guardrailMultiplier = Math.max(
          0.65,
          guardrailMultiplier * (1 - guardrails.spendingAdjustmentPct),
        );
        guardrailAction = 'cut';
      } else if (withdrawalRate < guardrails.lowerGuardrailPct) {
        guardrailMultiplier = Math.min(
          1.5,
          guardrailMultiplier * (1 + guardrails.spendingAdjustmentPct),
        );
        guardrailAction = 'boost';
      }
    }

    const mustScale =
      guardrails.scope === 'all_spending' && applyGuardrails && isRetired
        ? guardrailMultiplier
        : 1;
    const likeScale = applyGuardrails && isRetired ? guardrailMultiplier : 1;

    const mustSpend = baseMustSpend * mustScale;
    const likeToSpend = baseLikeToSpend * likeScale;

    const expenseBreakdown: Record<string, number> = {};
    for (const item of baseExpenseById) {
      const scaled = item.amount * (item.tier === 'must_spend' ? mustScale : likeScale);
      expenseBreakdown[item.id] = (expenseBreakdown[item.id] ?? 0) + scaled;
    }

    // 5. Per-Owner Required Minimum Distributions (SECURE 2.0)
    const primaryRmdRequired = primaryAlive
      ? computeRmd(priorPrimaryTaxDeferred, primaryAge, profile.primary.birthYear)
      : 0;
    const spouseRmdRequired =
      spouse && spouseAlive && spouseAge !== null
        ? computeRmd(priorSpouseTaxDeferred, spouseAge, spouse.birthYear)
        : 0;

    // 6. Two-Pass Tax, Withdrawal, Roth Conversion & Surplus Solver
    const preWithdrawalSnapshot = cloneAccounts(accounts);
    const seniors65PlusCount =
      (primaryAlive && primaryAge >= 65 ? 1 : 0) +
      (spouse && spouseAlive && spouseAge !== null && spouseAge >= 65 ? 1 : 0);

    const stdDed = getHouseholdStandardDeduction(
      effectiveFilingStatus,
      seniors65PlusCount,
      generalFactor,
    );
    const itemizedDed = profile.itemizedDeductions * generalFactor + annualMortgageInterest;
    const deductionUsed = Math.max(stdDed, itemizedDed);

    const runPass = (estimatedTaxForPass: number): PassResult => {
      const passAccounts = cloneAccounts(preWithdrawalSnapshot);
      const withdrawals: WithdrawalsByBucket = {
        cash: 0,
        taxable: 0,
        taxDeferred: 0,
        roth: 0,
        total: 0,
      };
      let realizedCapGains = plannedSaleCapGains;

      // 6a. Mandatory RMDs per owner
      let primaryRmdActual = 0;
      if (primaryRmdRequired > 0) {
        const res = withdrawFromBucket(
          passAccounts,
          'tax_deferred',
          primaryRmdRequired,
          ['primary', 'joint'],
        );
        primaryRmdActual = res.taken;
        withdrawals.taxDeferred += res.taken;
        withdrawals.total += res.taken;
      }

      let spouseRmdActual = 0;
      if (spouseRmdRequired > 0) {
        const res = withdrawFromBucket(
          passAccounts,
          'tax_deferred',
          spouseRmdRequired,
          ['spouse'],
        );
        spouseRmdActual = res.taken;
        withdrawals.taxDeferred += res.taken;
        withdrawals.total += res.taken;
      }

      const rmdActual = primaryRmdActual + spouseRmdActual;

      // 6b. Post-RMD Roth Conversion (anchored to primary timeline, using effectiveFilingStatus)
      let rothConv = 0;
      if (
        rothConversion.enabled &&
        primaryAge >= rothConversion.startAge &&
        primaryAge <= rothConversion.endAge
      ) {
        const remainingDeferred = sumByType(passAccounts, 'tax_deferred');
        if (remainingDeferred > 0) {
          let desiredConv = 0;
          if (rothConversion.mode === 'fixed_amount') {
            desiredConv = Math.max(0, rothConversion.annualAmount);
          } else {
            const ceiling = getFederalBracketCeiling(
              rothConversion.targetBracketRate,
              effectiveFilingStatus,
              generalFactor,
            );
            const baseOrd = Math.max(0, otherInflows - taxDeferredEmployeeContrib) + rmdActual;
            const estTaxableSs = computeTaxableSocialSecurity(
              socialSecurityInflow,
              baseOrd + realizedCapGains,
              effectiveFilingStatus,
            );
            const currentTaxableOrd = Math.max(0, baseOrd + estTaxableSs - deductionUsed);
            desiredConv = Math.max(0, ceiling - currentTaxableOrd);
          }

          if (desiredConv > 0) {
            const convRes = withdrawFromBucket(passAccounts, 'tax_deferred', desiredConv);
            rothConv = convRes.taken;
            depositToRoth(passAccounts, rothConv);
          }
        }
      }

      // 6c. Net cash needed after non-portfolio inflows and RMDs
      const totalOutflows =
        mustSpend + likeToSpend + annualDebtPayments + employeeContributions + estimatedTaxForPass;
      const availableInflows = nonPortfolioInflows + rmdActual;
      let netCashNeeded = totalOutflows - availableInflows;
      let shortfall = 0;

      if (netCashNeeded > 0) {
        if (profile.withdrawalOrder === 'pro_rata_liquid') {
          const totalLiq = sumLiquid(passAccounts);
          if (totalLiq > 0) {
            const target = Math.min(netCashNeeded, totalLiq);
            const buckets: Array<'cash' | 'taxable' | 'tax_deferred' | 'roth'> = [
              'cash',
              'taxable',
              'tax_deferred',
              'roth',
            ];
            for (const b of buckets) {
              const bBal = sumByType(passAccounts, b);
              if (bBal <= 0) continue;
              const share = (bBal / totalLiq) * target;
              const res = withdrawFromBucket(passAccounts, b, share);
              realizedCapGains += res.realizedCapGains;
              if (b === 'cash') withdrawals.cash += res.taken;
              else if (b === 'taxable') withdrawals.taxable += res.taken;
              else if (b === 'tax_deferred') withdrawals.taxDeferred += res.taken;
              else withdrawals.roth += res.taken;
              withdrawals.total += res.taken;
              netCashNeeded -= res.taken;
            }
          }
          if (netCashNeeded > 0.01) {
            shortfall = netCashNeeded;
          }
        } else {
          const seq =
            WITHDRAWAL_SEQUENCES[profile.withdrawalOrder]?.order ??
            WITHDRAWAL_SEQUENCES.cash_taxable_deferred_roth.order;

          for (const bucket of seq) {
            if (netCashNeeded <= 0) break;
            const res = withdrawFromBucket(passAccounts, bucket, netCashNeeded);
            realizedCapGains += res.realizedCapGains;
            if (bucket === 'cash') withdrawals.cash += res.taken;
            else if (bucket === 'taxable') withdrawals.taxable += res.taken;
            else if (bucket === 'tax_deferred') withdrawals.taxDeferred += res.taken;
            else withdrawals.roth += res.taken;
            withdrawals.total += res.taken;
            netCashNeeded -= res.taken;
          }
          if (netCashNeeded > 0.01) {
            shortfall = netCashNeeded;
          }
        }
      } else if (netCashNeeded < 0) {
        depositSurplus(passAccounts, -netCashNeeded);
      }

      // 6d. Exact Taxes under effectiveFilingStatus
      const ordinaryNonSs =
        Math.max(0, otherInflows - taxDeferredEmployeeContrib) +
        withdrawals.taxDeferred +
        rothConv;

      const taxableSs = computeTaxableSocialSecurity(
        socialSecurityInflow,
        ordinaryNonSs + realizedCapGains,
        effectiveFilingStatus,
      );

      const magi = ordinaryNonSs + taxableSs + realizedCapGains;
      const taxableOrdinary = Math.max(0, ordinaryNonSs + taxableSs - deductionUsed);

      const federalOrdinaryTax = computeFederalOrdinaryTax(
        taxableOrdinary,
        effectiveFilingStatus,
        generalFactor,
      );
      const capitalGainsTax = computeCapitalGainsTax(
        realizedCapGains,
        taxableOrdinary,
        effectiveFilingStatus,
        generalFactor,
      );
      const ficaTax = computeHouseholdFicaTax(
        primaryFicaWages,
        spouseFicaWages,
        effectiveFilingStatus,
        generalFactor,
      );

      const stateBase = Math.max(
        0,
        Math.max(0, stateTaxableIncome - taxDeferredEmployeeContrib) +
          withdrawals.taxDeferred +
          rothConv +
          realizedCapGains -
          0.5 * stdDed,
      );
      const stateTax = stateBase * profile.stateTaxRate;

      const magiTwoYearsPrior = yearIndex >= 2 ? magiHistory[yearIndex - 2] : magi;
      const irmaaSurcharge = computeIrmaaSurcharge(
        magiTwoYearsPrior,
        65,
        effectiveFilingStatus,
        generalFactor,
        seniors65PlusCount,
      );

      const totalTax =
        federalOrdinaryTax + capitalGainsTax + ficaTax + stateTax + irmaaSurcharge;

      return {
        accounts: passAccounts,
        primaryRmd: primaryRmdActual,
        spouseRmd: spouseRmdActual,
        rmdAmount: rmdActual,
        rothConversion: rothConv,
        withdrawals,
        shortfall,
        federalOrdinaryTax,
        capitalGainsTax,
        ficaTax,
        stateTax,
        irmaaSurcharge,
        totalTax,
        magi,
        deductionUsed,
      };
    };

    const pass1 = runPass(priorYearTotalTax);
    const pass2 = runPass(pass1.totalTax);

    accounts = pass2.accounts;
    magiHistory.push(pass2.magi);
    priorYearTotalTax = pass2.totalTax;

    const endingCash = sumByType(accounts, 'cash');
    const endingTaxable = sumByType(accounts, 'taxable');
    const endingTaxDeferred = sumByType(accounts, 'tax_deferred');
    const endingRoth = sumByType(accounts, 'roth');
    const endingRealEstate = sumByType(accounts, 'real_estate');
    const endingDebt = liabilities.reduce((s, d) => s + d.balance, 0);
    const endingLiquidPortfolio = endingCash + endingTaxable + endingTaxDeferred + endingRoth;
    const endingNetWorth = endingLiquidPortfolio + endingRealEstate - endingDebt;

    ledger.push({
      yearIndex,
      year,
      age: primaryAge,
      primaryAge,
      spouseAge,
      primaryAlive,
      spouseAlive,
      effectiveFilingStatus,
      isRetired,
      inflows: nonPortfolioInflows,
      socialSecurityInflow,
      otherInflows,
      plannedSaleProceeds,
      mustSpend,
      likeToSpend,
      targetLikeToSpend: baseLikeToSpend,
      expenseBreakdown,
      debtPayments: annualDebtPayments,
      guardrailMultiplier,
      guardrailAction,
      primaryRmd: pass2.primaryRmd,
      spouseRmd: pass2.spouseRmd,
      rmdAmount: pass2.rmdAmount,
      rothConversion: pass2.rothConversion,
      federalOrdinaryTax: pass2.federalOrdinaryTax,
      capitalGainsTax: pass2.capitalGainsTax,
      ficaTax: pass2.ficaTax,
      stateTax: pass2.stateTax,
      irmaaSurcharge: pass2.irmaaSurcharge,
      totalTax: pass2.totalTax,
      magi: pass2.magi,
      deductionUsed: pass2.deductionUsed,
      withdrawals: pass2.withdrawals,
      shortfall: pass2.shortfall,
      endingCash,
      endingTaxable,
      endingTaxDeferred,
      endingRoth,
      endingRealEstate,
      endingDebt,
      endingLiquidPortfolio,
      endingNetWorth,
    });
  }

  return ledger;
}
