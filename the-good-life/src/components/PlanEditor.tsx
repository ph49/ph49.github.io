import React from 'react';
import {
  ASSUMPTION_PRESETS,
  GOAL_SEEK_EXPENSE_ID,
  WITHDRAWAL_SEQUENCES,
  createAssumptionsFromPreset,
  getHouseholdMilestones,
} from '../data/defaultPlan';
import { FEDERAL_BRACKET_RATES, getRmdStartAge } from '../engine/taxRules';
import type {
  Account,
  AccountType,
  AssetClass,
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
  PersonProfile,
  Plan,
  SamplingMethod,
  WithdrawalSequenceId,
} from '../types/plan';
import { formatSignedCurrency } from '../utils/format';
import { HELP_COPY, InfoTooltip } from './InfoTooltip';
import { NumericInput } from './NumericInput';

export type EditorSection =
  | 'profile'
  | 'accounts'
  | 'liabilities'
  | 'incomes'
  | 'expenses'
  | 'strategies';

export interface PlanEditorProps {
  plan: Plan;
  onChange: (nextPlan: Plan) => void;
  rothTaxDelta: number;
  activeSection: EditorSection;
  onSectionChange: (sec: EditorSection) => void;
}

function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export const PlanEditor: React.FC<PlanEditorProps> = ({
  plan,
  onChange,
  rothTaxDelta,
  activeSection,
  onSectionChange,
}) => {
  const isCouple = plan.profile.householdMode === 'couple' && Boolean(plan.profile.spouse);
  const primaryName = plan.profile.primary.name || 'Spouse A';
  const spouseName = plan.profile.spouse?.name || 'Spouse B';
  const milestones = getHouseholdMilestones(plan.profile);

  const updateProfile = (patch: Partial<Plan['profile']>) => {
    onChange({
      ...plan,
      profile: { ...plan.profile, ...patch },
    });
  };

  const updatePerson = (which: 'primary' | 'spouse', patch: Partial<PersonProfile>) => {
    if (which === 'primary') {
      updateProfile({
        primary: { ...plan.profile.primary, ...patch },
      });
    } else if (plan.profile.spouse) {
      updateProfile({
        spouse: { ...plan.profile.spouse, ...patch },
      });
    }
  };

  const setHouseholdMode = (mode: HouseholdMode) => {
    if (mode === 'couple') {
      const currentYear = new Date().getFullYear();
      const existingSpouse = plan.profile.spouse ?? {
        name: 'Spouse B',
        currentAge: Math.max(18, plan.profile.primary.currentAge - 2),
        retirementAge: Math.min(80, plan.profile.primary.retirementAge + 2),
        longevityAge: Math.min(115, plan.profile.primary.longevityAge + 5),
        birthYear: currentYear - Math.max(18, plan.profile.primary.currentAge - 2),
      };
      updateProfile({
        householdMode: 'couple',
        spouse: existingSpouse,
        filingStatus: 'married_joint',
      });
    } else {
      updateProfile({
        householdMode: 'individual',
        filingStatus:
          plan.profile.filingStatus === 'married_joint'
            ? 'single'
            : plan.profile.filingStatus,
      });
    }
  };

  const updateAssumptions = (patch: Partial<Plan['assumptions']>) => {
    onChange({
      ...plan,
      assumptions: { ...plan.assumptions, ...patch },
    });
  };

  const updateRoth = (patch: Partial<Plan['rothConversion']>) => {
    onChange({
      ...plan,
      rothConversion: { ...plan.rothConversion, ...patch },
    });
  };

  const updateGuardrails = (patch: Partial<Plan['guardrails']>) => {
    onChange({
      ...plan,
      guardrails: { ...plan.guardrails, ...patch },
    });
  };

  const updateAccount = (id: string, patch: Partial<Account>) => {
    onChange({
      ...plan,
      accounts: plan.accounts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    });
  };

  const addAccount = () => {
    const next: Account = {
      id: uid('acct'),
      name: 'New Account',
      owner: isCouple ? 'joint' : 'primary',
      type: 'taxable',
      assetClass: 'equities',
      balance: 25000,
      costBasis: 25000,
      annualContribution: 0,
      employerMatch: 0,
      contributionEndAge: plan.profile.primary.retirementAge,
      expectedReturn: 0.07,
      stdDev: 0.14,
    };
    onChange({ ...plan, accounts: [...plan.accounts, next] });
  };

  const removeAccount = (id: string) => {
    onChange({ ...plan, accounts: plan.accounts.filter((a) => a.id !== id) });
  };

  const updateLiability = (id: string, patch: Partial<Liability>) => {
    onChange({
      ...plan,
      liabilities: plan.liabilities.map((l) => (l.id === id ? { ...l, ...patch } : l)),
    });
  };

  const addLiability = () => {
    const next: Liability = {
      id: uid('debt'),
      name: 'New Liability',
      owner: isCouple ? 'joint' : 'primary',
      type: 'other',
      balance: 15000,
      interestRate: 0.06,
      monthlyPayment: 350,
    };
    onChange({ ...plan, liabilities: [...plan.liabilities, next] });
  };

  const removeLiability = (id: string) => {
    onChange({ ...plan, liabilities: plan.liabilities.filter((l) => l.id !== id) });
  };

  const updateIncome = (id: string, patch: Partial<IncomeStream>) => {
    onChange({
      ...plan,
      incomes: plan.incomes.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });
  };

  const addIncome = () => {
    const next: IncomeStream = {
      id: uid('inc'),
      name: 'Consulting / Pension',
      owner: 'primary',
      type: 'other',
      annualAmount: 24000,
      startAge: plan.profile.primary.retirementAge,
      endAge: plan.profile.primary.retirementAge + 5,
      growthType: 'general',
      ficaTaxable: false,
      stateTaxable: true,
      survivorBenefitPct: 0,
    };
    onChange({ ...plan, incomes: [...plan.incomes, next] });
  };

  const removeIncome = (id: string) => {
    onChange({ ...plan, incomes: plan.incomes.filter((i) => i.id !== id) });
  };

  const updateExpense = (id: string, patch: Partial<ExpenseItem>) => {
    onChange({
      ...plan,
      expenses: plan.expenses.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    });
  };

  const addExpense = (tier: ExpenseTier) => {
    const next: ExpenseItem = {
      id: uid('exp'),
      name: tier === 'must_spend' ? 'Essential Expense' : 'Lifestyle Experience',
      owner: isCouple ? 'joint' : 'primary',
      tier,
      annualAmount: 10000,
      startAge: plan.profile.primary.retirementAge,
      endAge: milestones.secondDeathAgeOnPrimaryTimeline,
      inflationType: 'general',
      survivorReductionPct: isCouple ? 0.2 : 0,
    };
    onChange({ ...plan, expenses: [...plan.expenses, next] });
  };

  const removeExpense = (id: string) => {
    onChange({ ...plan, expenses: plan.expenses.filter((e) => e.id !== id) });
  };

  const primaryRmdAge = getRmdStartAge(plan.profile.primary.birthYear);
  const spouseRmdAge = plan.profile.spouse
    ? getRmdStartAge(plan.profile.spouse.birthYear)
    : null;

  const survivorYearsCount =
    isCouple && milestones.firstDeathIdx !== null
      ? milestones.horizonYears - milestones.firstDeathIdx
      : 0;

  return (
    <div className="editor-shell">
      <nav className="editor-subnav" aria-label="Plan sections">
        {(
          [
            ['profile', 'Profile & Assumptions'],
            ['accounts', `Accounts (${plan.accounts.length})`],
            ['liabilities', `Liabilities (${plan.liabilities.length})`],
            ['incomes', `Incomes (${plan.incomes.length})`],
            ['expenses', `Expenses (${plan.expenses.length})`],
            ['strategies', 'Roth & Guardrails'],
          ] as Array<[EditorSection, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            className={`subnav-btn ${activeSection === key ? 'active' : ''}`}
            onClick={() => onSectionChange(key)}
          >
            {label}
          </button>
        ))}
      </nav>

      {activeSection === 'profile' && (
        <div className="editor-grid-2" data-tour="editor-profile">
          <section className="editor-panel">
            <div className="panel-head-row">
              <div>
                <h3 className="panel-heading">Household Spouses &amp; Tax Rules</h3>
                <p className="chart-subtitle">
                  Configure distinct retirement &amp; longevity ages for each spouse.
                </p>
              </div>
              <div className="segmented">
                <button
                  type="button"
                  className={isCouple ? 'active' : ''}
                  onClick={() => setHouseholdMode('couple')}
                >
                  Two-Income Couple
                </button>
                <button
                  type="button"
                  className={!isCouple ? 'active' : ''}
                  onClick={() => setHouseholdMode('individual')}
                >
                  Individual
                </button>
              </div>
            </div>

            <div className="spouse-cards-grid">
              {/* Primary Spouse */}
              <div className="spouse-card">
                <div className="spouse-card-head">
                  <strong>Primary ({primaryName})</strong>
                  <span className="pill-subtle mono">
                    RMD Age {primaryRmdAge}
                    <InfoTooltip text={HELP_COPY.rmdStartAge} label="SECURE 2.0 RMD age" />
                  </span>
                </div>
                <div className="form-grid">
                  <label className="field field-span-2">
                    <span>Name / Label</span>
                    <input
                      type="text"
                      value={plan.profile.primary.name}
                      onChange={(e) => updatePerson('primary', { name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Current Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={100}
                      value={plan.profile.primary.currentAge}
                      onChange={(val) => {
                        if (val === undefined) return;
                        updatePerson('primary', {
                          currentAge: val,
                          birthYear: new Date().getFullYear() - val,
                        });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Retirement Age</span>
                    <NumericInput
                      integer
                      min={plan.profile.primary.currentAge}
                      max={plan.profile.primary.longevityAge}
                      value={plan.profile.primary.retirementAge}
                      onChange={(val) => {
                        if (val === undefined) return;
                        updatePerson('primary', { retirementAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Longevity Age (100+ OK)</span>
                    <NumericInput
                      integer
                      min={plan.profile.primary.retirementAge}
                      max={115}
                      value={plan.profile.primary.longevityAge}
                      onChange={(val) => {
                        if (val === undefined) return;
                        updatePerson('primary', { longevityAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Birth Year</span>
                    <NumericInput
                      integer
                      min={1925}
                      max={2010}
                      value={plan.profile.primary.birthYear}
                      onChange={(val) => {
                        if (val === undefined) return;
                        updatePerson('primary', { birthYear: val });
                      }}
                    />
                  </label>
                </div>
              </div>

              {/* Second Spouse */}
              {isCouple && plan.profile.spouse && (
                <div className="spouse-card">
                  <div className="spouse-card-head">
                    <strong>Spouse ({spouseName})</strong>
                    <span className="pill-subtle mono">
                      RMD Age {spouseRmdAge}
                      <InfoTooltip text={HELP_COPY.rmdStartAge} label="SECURE 2.0 RMD age" />
                    </span>
                  </div>
                  <div className="form-grid">
                    <label className="field field-span-2">
                      <span>Name / Label</span>
                      <input
                        type="text"
                        value={plan.profile.spouse.name}
                        onChange={(e) => updatePerson('spouse', { name: e.target.value })}
                      />
                    </label>
                    <label className="field">
                      <span>Current Age</span>
                      <NumericInput
                        integer
                        min={18}
                        max={100}
                        value={plan.profile.spouse.currentAge}
                        onChange={(val) => {
                          if (val === undefined) return;
                          updatePerson('spouse', {
                            currentAge: val,
                            birthYear: new Date().getFullYear() - val,
                          });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>Retirement Age</span>
                      <NumericInput
                        integer
                        min={plan.profile.spouse.currentAge}
                        max={plan.profile.spouse.longevityAge}
                        value={plan.profile.spouse.retirementAge}
                        onChange={(val) => {
                          if (val === undefined) return;
                          updatePerson('spouse', { retirementAge: val });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>Longevity Age (100+ OK)</span>
                      <NumericInput
                        integer
                        min={plan.profile.spouse.retirementAge}
                        max={115}
                        value={plan.profile.spouse.longevityAge}
                        onChange={(val) => {
                          if (val === undefined) return;
                          updatePerson('spouse', { longevityAge: val });
                        }}
                      />
                    </label>
                    <label className="field">
                      <span>Birth Year</span>
                      <NumericInput
                        integer
                        min={1925}
                        max={2010}
                        value={plan.profile.spouse.birthYear}
                        onChange={(val) => {
                          if (val === undefined) return;
                          updatePerson('spouse', { birthYear: val });
                        }}
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {isCouple && (
              <div className="survivor-banner">
                <div>
                  <strong>
                    Survivor Filing Transition (MFJ → Single)
                    <InfoTooltip
                      text={HELP_COPY.survivorTransition}
                      label="About MFJ to Single transition"
                    />
                  </strong>
                  <p>
                    {survivorYearsCount > 0 && milestones.firstDeathOwner
                      ? `${
                          milestones.firstDeathOwner === 'primary' ? primaryName : spouseName
                        } reaches longevity first (files MFJ in year of death); ${
                          milestones.firstDeathOwner === 'primary' ? spouseName : primaryName
                        } files Single for ${survivorYearsCount} survivor year${
                          survivorYearsCount === 1 ? '' : 's'
                        }.`
                      : 'Both spouses reach longevity in the same calendar year (0 Single survivor years). Adjust either longevity age to stress-test the widow’s tax penalty.'}
                  </p>
                </div>
              </div>
            )}

            <div className="form-grid">
              <label className="field">
                <span>Plan Title</span>
                <input
                  type="text"
                  value={plan.name}
                  onChange={(e) => onChange({ ...plan, name: e.target.value })}
                />
              </label>

              <label className="field">
                <span>Initial Filing Status</span>
                <select
                  value={plan.profile.filingStatus}
                  onChange={(e) =>
                    updateProfile({ filingStatus: e.target.value as FilingStatus })
                  }
                >
                  {isCouple && (
                    <option value="married_joint">
                      Married Filing Jointly (→ Single after 1st death)
                    </option>
                  )}
                  <option value="single">Single</option>
                  <option value="head_of_household">Head of Household</option>
                </select>
              </label>

              <label className="field">
                <span>Flat State Tax Rate (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={0}
                  max={20}
                  value={plan.profile.stateTaxRate}
                  onChange={(val) => {
                    if (val !== undefined) updateProfile({ stateTaxRate: val });
                  }}
                />
              </label>

              <label className="field">
                <span>Base Itemized Deductions ($)</span>
                <NumericInput
                  integer
                  min={0}
                  value={plan.profile.itemizedDeductions}
                  onChange={(val) => {
                    if (val !== undefined) updateProfile({ itemizedDeductions: val });
                  }}
                />
              </label>

              <label className="field field-span-2">
                <span>
                  Withdrawal Sequence
                  <InfoTooltip text={HELP_COPY.withdrawalOrder} label="Withdrawal sequence" />
                </span>
                <select
                  value={plan.profile.withdrawalOrder}
                  onChange={(e) =>
                    updateProfile({
                      withdrawalOrder: e.target.value as WithdrawalSequenceId,
                    })
                  }
                >
                  {Object.values(WITHDRAWAL_SEQUENCES).map((seq) => (
                    <option key={seq.id} value={seq.id}>
                      {seq.label} — {seq.description}
                    </option>
                  ))}
                </select>
              </label>

              {isCouple && (
                <label className="checkbox-field field-span-2">
                  <input
                    type="checkbox"
                    checked={plan.profile.stepUpTaxableBasisOnFirstDeath}
                    onChange={(e) =>
                      updateProfile({ stepUpTaxableBasisOnFirstDeath: e.target.checked })
                    }
                  />
                  <span>
                    Step up taxable cost basis on first spouse’s death (100% deceased / 50% joint)
                    <InfoTooltip text={HELP_COPY.stepUpBasis} label="Taxable cost basis step-up" />
                  </span>
                </label>
              )}
            </div>
          </section>

          <section className="editor-panel">
            <h3 className="panel-heading">Economic Presets &amp; Stochastic Sampling</h3>

            <div className="preset-row">
              {(['pessimistic', 'average', 'optimistic'] as const).map((presetKey) => {
                const def = ASSUMPTION_PRESETS[presetKey];
                const active = plan.assumptions.preset === presetKey;
                return (
                  <button
                    key={presetKey}
                    type="button"
                    className={`preset-chip ${active ? 'active' : ''}`}
                    onClick={() =>
                      onChange({
                        ...plan,
                        assumptions: createAssumptionsFromPreset(
                          presetKey,
                          plan.assumptions.samplingMethod,
                        ),
                      })
                    }
                  >
                    <strong>{def.label}</strong>
                    <span>CPI {(def.generalInflation * 100).toFixed(1)}%</span>
                  </button>
                );
              })}
            </div>

            <div className="form-grid">
              <label className="field">
                <span>General CPI (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={-5}
                  max={25}
                  value={plan.assumptions.generalInflation}
                  onChange={(val) => {
                    if (val !== undefined) {
                      updateAssumptions({ preset: 'custom', generalInflation: val });
                    }
                  }}
                />
              </label>

              <label className="field">
                <span>Medical Inflation (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={-5}
                  max={25}
                  value={plan.assumptions.medicalInflation}
                  onChange={(val) => {
                    if (val !== undefined) {
                      updateAssumptions({ preset: 'custom', medicalInflation: val });
                    }
                  }}
                />
              </label>

              <label className="field">
                <span>Wage Growth (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={-5}
                  max={25}
                  value={plan.assumptions.wageGrowth}
                  onChange={(val) => {
                    if (val !== undefined) {
                      updateAssumptions({ preset: 'custom', wageGrowth: val });
                    }
                  }}
                />
              </label>

              <label className="field">
                <span>Housing Appreciation (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={-10}
                  max={25}
                  value={plan.assumptions.housingAppreciation}
                  onChange={(val) => {
                    if (val !== undefined) {
                      updateAssumptions({ preset: 'custom', housingAppreciation: val });
                    }
                  }}
                />
              </label>

              <label className="field">
                <span>Social Security COLA (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={0}
                  max={15}
                  value={plan.assumptions.ssCola}
                  onChange={(val) => {
                    if (val !== undefined) {
                      updateAssumptions({ preset: 'custom', ssCola: val });
                    }
                  }}
                />
              </label>

              <label className="field">
                <span>
                  Monte Carlo Sampling Method
                  <InfoTooltip text={HELP_COPY.samplingMethod} label="Sampling method" />
                </span>
                <select
                  value={plan.assumptions.samplingMethod}
                  onChange={(e) =>
                    updateAssumptions({
                      samplingMethod: e.target.value as SamplingMethod,
                    })
                  }
                >
                  <option value="log_normal">Log-Normal (Recommended Default)</option>
                  <option value="normal">Normal (Linear Clamped -95%)</option>
                  <option value="fat_tail_t">Fat-Tail Student-t (df = 5)</option>
                  <option value="historical_bootstrap">Historical Block Bootstrap</option>
                </select>
              </label>
            </div>
          </section>
        </div>
      )}

      {activeSection === 'accounts' && (
        <section className="editor-panel" data-tour="editor-accounts">
          <div className="panel-head-row">
            <div>
              <h3 className="panel-heading">Accounts &amp; Real Assets</h3>
              <p className="chart-subtitle">
                Tag each account by owner so RMDs use each spouse’s birth year and roll over automatically on first death.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={addAccount}>
              + Add Account
            </button>
          </div>

          <div className="item-stack">
            {plan.accounts.map((acct) => (
              <div key={acct.id} className="item-card">
                <div className="item-card-grid">
                  <label className="field">
                    <span>Name</span>
                    <input
                      type="text"
                      value={acct.name}
                      onChange={(e) => updateAccount(acct.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>
                      Owner
                      <InfoTooltip text={HELP_COPY.ownerTag} label="Account owner" />
                    </span>
                    <select
                      value={acct.owner}
                      onChange={(e) =>
                        updateAccount(acct.id, { owner: e.target.value as OwnerRole })
                      }
                    >
                      <option value="primary">{primaryName}</option>
                      {isCouple && <option value="spouse">{spouseName}</option>}
                      {isCouple && <option value="joint">Joint</option>}
                    </select>
                  </label>
                  <label className="field">
                    <span>Bucket Type</span>
                    <select
                      value={acct.type}
                      onChange={(e) =>
                        updateAccount(acct.id, { type: e.target.value as AccountType })
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="taxable">Taxable Brokerage</option>
                      <option value="tax_deferred">Tax-Deferred (401k/IRA)</option>
                      <option value="roth">Roth</option>
                      <option value="real_estate">Real Estate</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Asset Class</span>
                    <select
                      value={acct.assetClass}
                      onChange={(e) =>
                        updateAccount(acct.id, { assetClass: e.target.value as AssetClass })
                      }
                    >
                      <option value="cash">Cash</option>
                      <option value="equities">Equities</option>
                      <option value="bonds">Bonds</option>
                      <option value="balanced">Balanced</option>
                      <option value="real_estate">Real Estate</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Balance ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={acct.balance}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { balance: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>
                      Cost Basis ($)
                      <InfoTooltip text={HELP_COPY.costBasis} label="Cost basis" />
                    </span>
                    <NumericInput
                      integer
                      min={0}
                      value={acct.costBasis}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { costBasis: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Return (%)</span>
                    <NumericInput
                      scale={100}
                      decimals={2}
                      min={-20}
                      max={40}
                      value={acct.expectedReturn}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { expectedReturn: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Std Dev (%)</span>
                    <NumericInput
                      scale={100}
                      decimals={2}
                      min={0}
                      max={80}
                      value={acct.stdDev}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { stdDev: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Annual Contrib ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={acct.annualContribution}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { annualContribution: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Employer Match ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={acct.employerMatch}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { employerMatch: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Contrib End Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={115}
                      value={acct.contributionEndAge}
                      onChange={(val) => {
                        if (val !== undefined) updateAccount(acct.id, { contributionEndAge: val });
                      }}
                    />
                  </label>
                  {acct.type === 'real_estate' && (
                    <label className="field">
                      <span>
                        Planned Sale Age
                        <InfoTooltip text={HELP_COPY.plannedSaleAge} label="Planned sale age" />
                      </span>
                      <NumericInput
                        integer
                        allowEmpty
                        min={18}
                        max={115}
                        placeholder="Never"
                        value={acct.plannedSaleAge}
                        onChange={(val) => updateAccount(acct.id, { plannedSaleAge: val })}
                      />
                    </label>
                  )}
                </div>
                <div className="item-card-actions">
                  <button
                    type="button"
                    className="btn-link-danger"
                    onClick={() => removeAccount(acct.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeSection === 'liabilities' && (
        <section className="editor-panel" data-tour="editor-liabilities">
          <div className="panel-head-row">
            <div>
              <h3 className="panel-heading">Liabilities &amp; Debt Amortization</h3>
              <p className="chart-subtitle">
                Amortized monthly; mortgage interest feeds itemized deduction selection automatically.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={addLiability}>
              + Add Liability
            </button>
          </div>

          <div className="item-stack">
            {plan.liabilities.length === 0 && (
              <p className="empty-hint">No active liabilities in this plan.</p>
            )}
            {plan.liabilities.map((debt) => (
              <div key={debt.id} className="item-card">
                <div className="item-card-grid">
                  <label className="field">
                    <span>Name</span>
                    <input
                      type="text"
                      value={debt.name}
                      onChange={(e) => updateLiability(debt.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>Owner</span>
                    <select
                      value={debt.owner}
                      onChange={(e) =>
                        updateLiability(debt.id, { owner: e.target.value as OwnerRole })
                      }
                    >
                      <option value="primary">{primaryName}</option>
                      {isCouple && <option value="spouse">{spouseName}</option>}
                      {isCouple && <option value="joint">Joint</option>}
                    </select>
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <select
                      value={debt.type}
                      onChange={(e) =>
                        updateLiability(debt.id, { type: e.target.value as LiabilityType })
                      }
                    >
                      <option value="mortgage">Mortgage</option>
                      <option value="student_loan">Student Loan</option>
                      <option value="credit_card">Credit Card</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Balance ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={debt.balance}
                      onChange={(val) => {
                        if (val !== undefined) updateLiability(debt.id, { balance: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Interest Rate (% APR)</span>
                    <NumericInput
                      scale={100}
                      decimals={3}
                      min={0}
                      max={40}
                      value={debt.interestRate}
                      onChange={(val) => {
                        if (val !== undefined) updateLiability(debt.id, { interestRate: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Monthly Payment ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={debt.monthlyPayment}
                      onChange={(val) => {
                        if (val !== undefined) updateLiability(debt.id, { monthlyPayment: val });
                      }}
                    />
                  </label>
                </div>
                <div className="item-card-actions">
                  <button
                    type="button"
                    className="btn-link-danger"
                    onClick={() => removeLiability(debt.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeSection === 'incomes' && (
        <section className="editor-panel" data-tour="editor-incomes">
          <div className="panel-head-row">
            <div>
              <h3 className="panel-heading">Two-Income Streams &amp; Social Security</h3>
              <p className="chart-subtitle">
                FICA caps apply separately per earner; Social Security automatically applies the SSA higher-of-two survivor rule after first death.
              </p>
            </div>
            <button type="button" className="btn btn-primary" onClick={addIncome}>
              + Add Income Stream
            </button>
          </div>

          <div className="item-stack">
            {plan.incomes.map((inc) => (
              <div key={inc.id} className="item-card">
                <div className="item-card-grid">
                  <label className="field">
                    <span>Name</span>
                    <input
                      type="text"
                      value={inc.name}
                      onChange={(e) => updateIncome(inc.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>
                      Owner
                      <InfoTooltip text={HELP_COPY.ownerTag} label="Income owner" />
                    </span>
                    <select
                      value={inc.owner}
                      onChange={(e) =>
                        updateIncome(inc.id, { owner: e.target.value as OwnerRole })
                      }
                    >
                      <option value="primary">{primaryName}</option>
                      {isCouple && <option value="spouse">{spouseName}</option>}
                      {isCouple && <option value="joint">Joint</option>}
                    </select>
                  </label>
                  <label className="field">
                    <span>Type</span>
                    <select
                      value={inc.type}
                      onChange={(e) =>
                        updateIncome(inc.id, { type: e.target.value as IncomeType })
                      }
                    >
                      <option value="salary">W-2 Salary</option>
                      <option value="self_employed">Self-Employed</option>
                      <option value="social_security">Social Security</option>
                      <option value="pension">Pension</option>
                      <option value="rental">Rental</option>
                      <option value="annuity">Annuity</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Annual Amount ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={inc.annualAmount}
                      onChange={(val) => {
                        if (val !== undefined) updateIncome(inc.id, { annualAmount: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Start Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={115}
                      value={inc.startAge}
                      onChange={(val) => {
                        if (val !== undefined) updateIncome(inc.id, { startAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>End Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={115}
                      value={inc.endAge}
                      onChange={(val) => {
                        if (val !== undefined) updateIncome(inc.id, { endAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Growth Index</span>
                    <select
                      value={inc.growthType}
                      onChange={(e) =>
                        updateIncome(inc.id, {
                          growthType: e.target.value as IncomeGrowthType,
                        })
                      }
                    >
                      <option value="wage">Wage Growth</option>
                      <option value="ss_cola">SS COLA</option>
                      <option value="general">General CPI</option>
                      <option value="fixed">Fixed (0%)</option>
                    </select>
                  </label>
                  {(inc.type === 'pension' || inc.type === 'annuity') && isCouple && (
                    <label className="field">
                      <span>
                        Survivor Benefit (%)
                        <InfoTooltip
                          text={HELP_COPY.survivorBenefitPct}
                          label="Survivor continuation percentage"
                        />
                      </span>
                      <NumericInput
                        scale={100}
                        decimals={1}
                        min={0}
                        max={100}
                        value={inc.survivorBenefitPct ?? 0}
                        onChange={(val) => {
                          if (val !== undefined) updateIncome(inc.id, { survivorBenefitPct: val });
                        }}
                      />
                    </label>
                  )}
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={inc.ficaTaxable}
                      onChange={(e) => updateIncome(inc.id, { ficaTaxable: e.target.checked })}
                    />
                    <span>
                      FICA Taxable
                      <InfoTooltip text={HELP_COPY.ficaTaxable} label="Per-earner FICA cap" />
                    </span>
                  </label>
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={inc.stateTaxable}
                      onChange={(e) => updateIncome(inc.id, { stateTaxable: e.target.checked })}
                    />
                    <span>State Taxable</span>
                  </label>
                </div>
                <div className="item-card-actions">
                  <button
                    type="button"
                    className="btn-link-danger"
                    onClick={() => removeIncome(inc.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeSection === 'expenses' && (
        <section className="editor-panel" data-tour="editor-expenses">
          <div className="panel-head-row">
            <div>
              <h3 className="panel-heading">Tiered Spending &amp; Healthcare</h3>
              <p className="chart-subtitle">
                Owner-tagged healthcare ends when that spouse passes; Joint expenses can scale down via Survivor Reduction %.
              </p>
            </div>
            <div className="btn-group">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => addExpense('must_spend')}
              >
                + Must Spend
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => addExpense('like_to_spend')}
              >
                + Like to Spend
              </button>
            </div>
          </div>

          <div className="item-stack">
            {plan.expenses.map((exp) => (
              <div
                key={exp.id}
                className={`item-card ${exp.id === GOAL_SEEK_EXPENSE_ID ? 'item-card-goalseek' : ''}`}
              >
                <div className="item-card-grid">
                  <label className="field">
                    <span>
                      Name{' '}
                      {exp.id === GOAL_SEEK_EXPENSE_ID && (
                        <em className="badge-gold">Goal-Seek</em>
                      )}
                    </span>
                    <input
                      type="text"
                      value={exp.name}
                      onChange={(e) => updateExpense(exp.id, { name: e.target.value })}
                    />
                  </label>
                  <label className="field">
                    <span>
                      Owner
                      <InfoTooltip text={HELP_COPY.ownerTag} label="Expense owner" />
                    </span>
                    <select
                      value={exp.owner}
                      onChange={(e) =>
                        updateExpense(exp.id, { owner: e.target.value as OwnerRole })
                      }
                    >
                      <option value="primary">{primaryName}</option>
                      {isCouple && <option value="spouse">{spouseName}</option>}
                      {isCouple && <option value="joint">Joint</option>}
                    </select>
                  </label>
                  <label className="field">
                    <span>
                      Tier
                      <InfoTooltip text={HELP_COPY.expenseTier} label="Expense tier" />
                    </span>
                    <select
                      value={exp.tier}
                      onChange={(e) =>
                        updateExpense(exp.id, { tier: e.target.value as ExpenseTier })
                      }
                    >
                      <option value="must_spend">Must Spend</option>
                      <option value="like_to_spend">Like to Spend</option>
                    </select>
                  </label>
                  <label className="field">
                    <span>Annual Amount ($)</span>
                    <NumericInput
                      integer
                      min={0}
                      value={exp.annualAmount}
                      onChange={(val) => {
                        if (val !== undefined) updateExpense(exp.id, { annualAmount: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Start Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={115}
                      value={exp.startAge}
                      onChange={(val) => {
                        if (val !== undefined) updateExpense(exp.id, { startAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>End Age</span>
                    <NumericInput
                      integer
                      min={18}
                      max={115}
                      value={exp.endAge}
                      onChange={(val) => {
                        if (val !== undefined) updateExpense(exp.id, { endAge: val });
                      }}
                    />
                  </label>
                  <label className="field">
                    <span>Inflation Index</span>
                    <select
                      value={exp.inflationType}
                      onChange={(e) =>
                        updateExpense(exp.id, {
                          inflationType: e.target.value as ExpenseInflationType,
                        })
                      }
                    >
                      <option value="general">General CPI</option>
                      <option value="medical">Medical Inflation</option>
                      <option value="housing">Housing Appreciation</option>
                      <option value="fixed">Fixed (0%)</option>
                    </select>
                  </label>
                  {exp.owner === 'joint' && isCouple && (
                    <label className="field">
                      <span>
                        Survivor Reduction (%)
                        <InfoTooltip
                          text={HELP_COPY.survivorReductionPct}
                          label="Survivor expense reduction"
                        />
                      </span>
                      <NumericInput
                        scale={100}
                        decimals={1}
                        min={0}
                        max={80}
                        value={exp.survivorReductionPct ?? 0}
                        onChange={(val) => {
                          if (val !== undefined) {
                            updateExpense(exp.id, { survivorReductionPct: val });
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
                <div className="item-card-actions">
                  <button
                    type="button"
                    className="btn-link-danger"
                    onClick={() => removeExpense(exp.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeSection === 'strategies' && (
        <div className="editor-grid-2" data-tour="editor-strategies">
          <section className="editor-panel">
            <div className="panel-head-row">
              <div>
                <h3 className="panel-heading">Roth Conversion Ladder (EXT-01)</h3>
                <p className="chart-subtitle">
                  Post-RMD Tax-Deferred → Roth transfers to defuse future Single-bracket RMDs.
                </p>
              </div>
              <label className="toggle-pill">
                <input
                  type="checkbox"
                  checked={plan.rothConversion.enabled}
                  onChange={(e) => updateRoth({ enabled: e.target.checked })}
                />
                <span>{plan.rothConversion.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className="strategy-callout">
              <span>
                Deterministic Lifetime Tax Delta vs. No Conversions
                <InfoTooltip text={HELP_COPY.rothTaxDelta} label="Lifetime Roth tax delta" />
              </span>
              <strong
                className={`mono ${rothTaxDelta <= 0 ? 'text-emerald' : 'text-danger'}`}
              >
                {formatSignedCurrency(rothTaxDelta)}
              </strong>
            </div>

            <div className="form-grid">
              <label className="field field-span-2">
                <span>
                  Conversion Mode
                  <InfoTooltip text={HELP_COPY.rothMode} label="Roth conversion mode" />
                </span>
                <select
                  value={plan.rothConversion.mode}
                  onChange={(e) =>
                    updateRoth({
                      mode: e.target.value as Plan['rothConversion']['mode'],
                    })
                  }
                >
                  <option value="fill_bracket">Fill Target Federal Bracket</option>
                  <option value="fixed_amount">Fixed Annual Amount</option>
                </select>
              </label>

              {plan.rothConversion.mode === 'fixed_amount' ? (
                <label className="field field-span-2">
                  <span>Annual Conversion Amount ($)</span>
                  <NumericInput
                    integer
                    min={0}
                    value={plan.rothConversion.annualAmount}
                    onChange={(val) => {
                      if (val !== undefined) updateRoth({ annualAmount: val });
                    }}
                  />
                </label>
              ) : (
                <label className="field field-span-2">
                  <span>Target Federal Tax Bracket Ceiling</span>
                  <select
                    value={plan.rothConversion.targetBracketRate}
                    onChange={(e) =>
                      updateRoth({ targetBracketRate: Number(e.target.value) })
                    }
                  >
                    {FEDERAL_BRACKET_RATES.map((rate) => (
                      <option key={rate} value={rate}>
                        Fill up to {(rate * 100).toFixed(0)}% Bracket
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="field">
                <span>Start Age ({primaryName} timeline)</span>
                <NumericInput
                  integer
                  min={18}
                  max={115}
                  value={plan.rothConversion.startAge}
                  onChange={(val) => {
                    if (val !== undefined) updateRoth({ startAge: val });
                  }}
                />
              </label>

              <label className="field">
                <span>End Age ({primaryName} timeline)</span>
                <NumericInput
                  integer
                  min={18}
                  max={115}
                  value={plan.rothConversion.endAge}
                  onChange={(val) => {
                    if (val !== undefined) updateRoth({ endAge: val });
                  }}
                />
              </label>
            </div>
          </section>

          <section className="editor-panel">
            <div className="panel-head-row">
              <div>
                <h3 className="panel-heading">
                  Guyton-Klinger Guardrails (EXT-03)
                  <InfoTooltip text={HELP_COPY.guardrailBounds} label="Guardrails overview" />
                </h3>
                <p className="chart-subtitle">
                  Dynamic spending adjustments engaged once all alive spouses are retired.
                </p>
              </div>
              <label className="toggle-pill">
                <input
                  type="checkbox"
                  checked={plan.guardrails.enabled}
                  onChange={(e) => updateGuardrails({ enabled: e.target.checked })}
                />
                <span>{plan.guardrails.enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className="form-grid">
              <label className="field">
                <span>Initial Withdrawal Rate (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={0.5}
                  max={15}
                  value={plan.guardrails.initialWithdrawalRate}
                  onChange={(val) => {
                    if (val !== undefined) updateGuardrails({ initialWithdrawalRate: val });
                  }}
                />
              </label>

              <label className="field">
                <span>Spending Adjustment Step (%)</span>
                <NumericInput
                  scale={100}
                  decimals={1}
                  min={1}
                  max={40}
                  value={plan.guardrails.spendingAdjustmentPct}
                  onChange={(val) => {
                    if (val !== undefined) updateGuardrails({ spendingAdjustmentPct: val });
                  }}
                />
              </label>

              <label className="field">
                <span>Upper Guardrail — Cut Trigger (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={1}
                  max={20}
                  value={plan.guardrails.upperGuardrailPct}
                  onChange={(val) => {
                    if (val !== undefined) updateGuardrails({ upperGuardrailPct: val });
                  }}
                />
              </label>

              <label className="field">
                <span>Lower Guardrail — Boost Trigger (%)</span>
                <NumericInput
                  scale={100}
                  decimals={2}
                  min={0.5}
                  max={15}
                  value={plan.guardrails.lowerGuardrailPct}
                  onChange={(val) => {
                    if (val !== undefined) updateGuardrails({ lowerGuardrailPct: val });
                  }}
                />
              </label>

              <label className="field field-span-2">
                <span>
                  Adjustment Scope
                  <InfoTooltip text={HELP_COPY.guardrailScope} label="Guardrail scope" />
                </span>
                <select
                  value={plan.guardrails.scope}
                  onChange={(e) =>
                    updateGuardrails({ scope: e.target.value as GuardrailScope })
                  }
                >
                  <option value="like_to_spend_only">
                    Like to Spend Only (Protect Must Spend, clamp 0.65x–1.50x)
                  </option>
                  <option value="all_spending">
                    All Spending (Scale Must Spend &amp; Like to Spend proportionally)
                  </option>
                </select>
              </label>

              <label className="checkbox-field field-span-2">
                <input
                  type="checkbox"
                  checked={plan.guardrails.includeDebtAndTaxesInRate}
                  onChange={(e) =>
                    updateGuardrails({ includeDebtAndTaxesInRate: e.target.checked })
                  }
                />
                <span>
                  Include scheduled debt payments &amp; prior-year taxes (incl. IRMAA) in withdrawal-rate numerator
                  <InfoTooltip
                    text={HELP_COPY.guardrailNumerator}
                    label="Withdrawal rate numerator"
                  />
                </span>
              </label>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
