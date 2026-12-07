import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { ASSUMPTION_PRESETS } from '../data/defaultPlan';
import {
  Account,
  AccountType,
  AssetClass,
  AssumptionPreset,
  ExpenseItem,
  ExpenseTier,
  FilingStatus,
  GrowthType,
  GuardrailScope,
  GuardrailsConfig,
  IncomeStream,
  IncomeType,
  InflationType,
  Liability,
  LiabilityType,
  MonteCarloSamplingMethod,
  Plan,
  RothConversionConfig,
  RothConversionMode,
  WithdrawalOrder,
} from '../types/plan';

interface PlanEditorProps {
  plan: Plan;
  section: 'profile' | 'accounts' | 'cashflow';
  onChange: (next: Plan) => void;
}

export const PlanEditor: React.FC<PlanEditorProps> = ({
  plan,
  section,
  onChange,
}) => {
  const num = (val: string, fallback = 0) => {
    const n = Number(val);
    return Number.isFinite(n) ? n : fallback;
  };

  if (section === 'profile') {
    const { profile, assumptions } = plan;
    const setPreset = (preset: AssumptionPreset) => {
      if (preset === 'custom') {
        onChange({ ...plan, assumptions: { ...assumptions, preset } });
        return;
      }
      onChange({
        ...plan,
        assumptions: { preset, ...ASSUMPTION_PRESETS[preset] },
      });
    };

    return (
      <div className="item-list">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Household &amp; Tax Profile</h3>
          </div>
          <div className="form-grid">
            <div className="field">
              <label>Current Age</label>
              <input
                type="number"
                value={profile.currentAge}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: { ...profile, currentAge: num(e.target.value, 45) },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Retirement Age</label>
              <input
                type="number"
                value={profile.retirementAge}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: {
                      ...profile,
                      retirementAge: num(e.target.value, 62),
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Longevity Age</label>
              <input
                type="number"
                value={profile.longevityAge}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: {
                      ...profile,
                      longevityAge: Math.max(
                        profile.currentAge + 1,
                        num(e.target.value, 95),
                      ),
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Birth Year (for RMD)</label>
              <input
                type="number"
                value={profile.birthYear}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: { ...profile, birthYear: num(e.target.value, 1980) },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Filing Status</label>
              <select
                value={profile.filingStatus}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: {
                      ...profile,
                      filingStatus: e.target.value as FilingStatus,
                    },
                  })
                }
              >
                <option value="married_joint">Married Filing Jointly</option>
                <option value="single">Single</option>
              </select>
            </div>
            <div className="field">
              <label>Flat State Tax Rate (%)</label>
              <input
                type="number"
                step="0.1"
                value={(profile.stateTaxRate * 100).toFixed(1)}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: {
                      ...profile,
                      stateTaxRate: num(e.target.value, 5) / 100,
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Base Itemized Deductions ($)</label>
              <input
                type="number"
                value={profile.itemizedDeductions}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    profile: {
                      ...profile,
                      itemizedDeductions: num(e.target.value, 0),
                    },
                  })
                }
              />
            </div>
            <div className="field">
              <label>Withdrawal Order</label>
              <select
                value={plan.withdrawalOrder}
                onChange={(e) =>
                  onChange({
                    ...plan,
                    withdrawalOrder: e.target.value as WithdrawalOrder,
                  })
                }
              >
                <option value="cash_taxable_deferred_roth">
                  Cash → Taxable → Tax-Deferred → Roth
                </option>
                <option value="cash_deferred_taxable_roth">
                  Cash → Tax-Deferred → Taxable → Roth
                </option>
                <option value="cash_taxable_roth_deferred">
                  Cash → Taxable → Roth → Tax-Deferred
                </option>
              </select>
            </div>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Economic Assumptions</h3>
            <div className="toolbar">
              {(['pessimistic', 'average', 'optimistic'] as const).map((p) => (
                <button
                  key={p}
                  className={assumptions.preset === p ? 'primary' : undefined}
                  onClick={() => setPreset(p)}
                >
                  {p.charAt(0).toUpperCase() + p.slice(1)}
                </button>
              ))}
            </div>
          </div>
          <div className="form-grid">
            {(
              [
                ['generalInflation', 'General Inflation (%)'],
                ['medicalInflation', 'Medical Inflation (%)'],
                ['wageGrowth', 'Wage Growth (%)'],
                ['housingAppreciation', 'Housing Appreciation (%)'],
                ['ssCola', 'Social Security COLA (%)'],
              ] as const
            ).map(([key, label]) => (
              <div className="field" key={key}>
                <label>{label}</label>
                <input
                  type="number"
                  step="0.1"
                  value={(assumptions[key] * 100).toFixed(1)}
                  onChange={(e) =>
                    onChange({
                      ...plan,
                      assumptions: {
                        ...assumptions,
                        preset: 'custom',
                        [key]: num(e.target.value, 2.5) / 100,
                      },
                    })
                  }
                />
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Roth Conversion Strategy</h3>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={plan.rothConversion?.enabled ?? false}
                onChange={(e) => {
                  const base: RothConversionConfig = plan.rothConversion ?? {
                    enabled: false,
                    mode: 'fill_bracket',
                    annualAmount: 50000,
                    targetBracketRate: 0.22,
                    startAge: plan.profile.retirementAge,
                    endAge: 74,
                  };
                  onChange({
                    ...plan,
                    rothConversion: { ...base, enabled: e.target.checked },
                  });
                }}
              />
              Enable Roth Conversions
            </label>
          </div>
          {(() => {
            const rc: RothConversionConfig = plan.rothConversion ?? {
              enabled: false,
              mode: 'fill_bracket',
              annualAmount: 50000,
              targetBracketRate: 0.22,
              startAge: plan.profile.retirementAge,
              endAge: 74,
            };
            const updateRc = (patch: Partial<RothConversionConfig>) =>
              onChange({ ...plan, rothConversion: { ...rc, ...patch } });
            return (
              <div className="form-grid">
                <div className="field">
                  <label>Strategy Mode</label>
                  <select
                    value={rc.mode}
                    onChange={(e) =>
                      updateRc({ mode: e.target.value as RothConversionMode })
                    }
                  >
                    <option value="fill_bracket">Fill Federal Tax Bracket</option>
                    <option value="fixed_amount">Fixed Annual Amount</option>
                  </select>
                </div>
                {rc.mode === 'fill_bracket' ? (
                  <div className="field">
                    <label>Target Marginal Bracket</label>
                    <select
                      value={rc.targetBracketRate}
                      onChange={(e) =>
                        updateRc({
                          targetBracketRate: num(e.target.value, 0.22),
                        })
                      }
                    >
                      <option value={0.1}>10% Bracket</option>
                      <option value={0.12}>12% Bracket</option>
                      <option value={0.22}>22% Bracket</option>
                      <option value={0.24}>24% Bracket</option>
                      <option value={0.32}>32% Bracket</option>
                    </select>
                  </div>
                ) : (
                  <div className="field">
                    <label>Annual Conversion ($)</label>
                    <input
                      type="number"
                      value={rc.annualAmount}
                      onChange={(e) =>
                        updateRc({ annualAmount: num(e.target.value, 50000) })
                      }
                    />
                  </div>
                )}
                <div className="field">
                  <label>Start Age</label>
                  <input
                    type="number"
                    value={rc.startAge}
                    onChange={(e) =>
                      updateRc({ startAge: num(e.target.value, 62) })
                    }
                  />
                </div>
                <div className="field">
                  <label>End Age</label>
                  <input
                    type="number"
                    value={rc.endAge}
                    onChange={(e) =>
                      updateRc({ endAge: num(e.target.value, 74) })
                    }
                  />
                </div>
              </div>
            );
          })()}
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Monte Carlo Withdrawal Guardrails</h3>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.88rem',
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={plan.guardrails?.enabled ?? false}
                onChange={(e) => {
                  const base: GuardrailsConfig = plan.guardrails ?? {
                    enabled: false,
                    initialWithdrawalRate: 0.045,
                    upperGuardrailPct: 0.2,
                    lowerGuardrailPct: 0.2,
                    spendingAdjustmentPct: 0.1,
                  };
                  onChange({
                    ...plan,
                    guardrails: { ...base, enabled: e.target.checked },
                  });
                }}
              />
              Enable Guardrails in Monte Carlo
            </label>
          </div>
          {(() => {
            const gr: GuardrailsConfig = plan.guardrails ?? {
              enabled: false,
              initialWithdrawalRate: 0.045,
              upperGuardrailPct: 0.2,
              lowerGuardrailPct: 0.2,
              spendingAdjustmentPct: 0.1,
            };
            const updateGr = (patch: Partial<GuardrailsConfig>) =>
              onChange({ ...plan, guardrails: { ...gr, ...patch } });
            return (
              <div className="form-grid">
                <div className="field">
                  <label>Target Withdrawal Rate (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    value={(gr.initialWithdrawalRate * 100).toFixed(1)}
                    onChange={(e) =>
                      updateGr({
                        initialWithdrawalRate: num(e.target.value, 4.5) / 100,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Upper Trigger (+% above target)</label>
                  <input
                    type="number"
                    step="1"
                    value={(gr.upperGuardrailPct * 100).toFixed(0)}
                    onChange={(e) =>
                      updateGr({
                        upperGuardrailPct: num(e.target.value, 20) / 100,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Lower Trigger (-% below target)</label>
                  <input
                    type="number"
                    step="1"
                    value={(gr.lowerGuardrailPct * 100).toFixed(0)}
                    onChange={(e) =>
                      updateGr({
                        lowerGuardrailPct: num(e.target.value, 20) / 100,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Spending Adjustment (%)</label>
                  <input
                    type="number"
                    step="1"
                    value={(gr.spendingAdjustmentPct * 100).toFixed(0)}
                    onChange={(e) =>
                      updateGr({
                        spendingAdjustmentPct: num(e.target.value, 10) / 100,
                      })
                    }
                  />
                </div>
                <div className="field">
                  <label>Guardrail Scope</label>
                  <select
                    value={gr.scope ?? 'like_to_spend_only'}
                    onChange={(e) =>
                      updateGr({ scope: e.target.value as GuardrailScope })
                    }
                  >
                    <option value="like_to_spend_only">
                      Like to Spend Only (Protect Essentials)
                    </option>
                    <option value="all_spending">All Spending</option>
                  </select>
                </div>
                <div className="field">
                  <label>Monte Carlo Sampling</label>
                  <select
                    value={plan.samplingMethod ?? 'log_normal'}
                    onChange={(e) =>
                      onChange({
                        ...plan,
                        samplingMethod: e.target.value as MonteCarloSamplingMethod,
                      })
                    }
                  >
                    <option value="log_normal">
                      Log-Normal (Recommended)
                    </option>
                    <option value="normal">Normal (Linear)</option>
                  </select>
                </div>
                <div className="field" style={{ justifyContent: 'flex-end' }}>
                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={gr.includeDebtAndTaxesInRate ?? true}
                      onChange={(e) =>
                        updateGr({
                          includeDebtAndTaxesInRate: e.target.checked,
                        })
                      }
                    />
                    Include Debt &amp; Taxes in Rate
                  </label>
                </div>
              </div>
            );
          })()}
        </div>
      </div>
    );
  }

  if (section === 'accounts') {
    const addAccount = () => {
      const next: Account = {
        id: `acc-${Date.now()}`,
        name: 'New Account',
        type: 'taxable',
        assetClass: 'equities',
        balance: 50000,
        costBasis: 50000,
        annualContribution: 0,
        employerMatch: 0,
        contributionEndAge: plan.profile.retirementAge,
        expectedReturn: 0.07,
        stdDev: 0.15,
      };
      onChange({ ...plan, accounts: [...plan.accounts, next] });
    };

    const addLiability = () => {
      const next: Liability = {
        id: `debt-${Date.now()}`,
        name: 'New Liability',
        type: 'other',
        balance: 25000,
        interestRate: 0.05,
        monthlyPayment: 500,
        remainingTermMonths: 60,
      };
      onChange({ ...plan, liabilities: [...plan.liabilities, next] });
    };

    return (
      <div className="item-list">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Accounts &amp; Real Estate</h3>
            <button className="primary" onClick={addAccount}>
              <Plus size={14} /> Add Account
            </button>
          </div>
          <div className="item-list">
            {plan.accounts.map((acc, idx) => {
              const update = (patch: Partial<Account>) => {
                const accounts = [...plan.accounts];
                accounts[idx] = { ...acc, ...patch };
                onChange({ ...plan, accounts });
              };
              return (
                <div className="item-row" key={acc.id}>
                  <div className="form-grid">
                    <div className="field">
                      <label>Name</label>
                      <input
                        value={acc.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Account Type</label>
                      <select
                        value={acc.type}
                        onChange={(e) =>
                          update({ type: e.target.value as AccountType })
                        }
                      >
                        <option value="cash">Cash</option>
                        <option value="taxable">Taxable Brokerage</option>
                        <option value="tax_deferred">Tax-Deferred (401k/IRA)</option>
                        <option value="roth">Roth</option>
                        <option value="real_estate">Real Estate</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Asset Class</label>
                      <select
                        value={acc.assetClass}
                        onChange={(e) =>
                          update({ assetClass: e.target.value as AssetClass })
                        }
                      >
                        <option value="equities">Equities</option>
                        <option value="bonds">Bonds</option>
                        <option value="cash">Cash</option>
                        <option value="real_estate">Real Estate</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Balance ($)</label>
                      <input
                        type="number"
                        value={acc.balance}
                        onChange={(e) =>
                          update({ balance: num(e.target.value, 0) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Annual Contrib ($)</label>
                      <input
                        type="number"
                        value={acc.annualContribution}
                        onChange={(e) =>
                          update({ annualContribution: num(e.target.value, 0) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Expected Return (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={(acc.expectedReturn * 100).toFixed(1)}
                        onChange={(e) =>
                          update({ expectedReturn: num(e.target.value, 7) / 100 })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Std Dev (%)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={(acc.stdDev * 100).toFixed(1)}
                        onChange={(e) =>
                          update({ stdDev: num(e.target.value, 15) / 100 })
                        }
                      />
                    </div>
                    <div className="field" style={{ justifyContent: 'flex-end' }}>
                      <button
                        className="danger"
                        onClick={() =>
                          onChange({
                            ...plan,
                            accounts: plan.accounts.filter((a) => a.id !== acc.id),
                          })
                        }
                      >
                        <Trash2 size={14} /> Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Liabilities &amp; Debt</h3>
            <button className="primary" onClick={addLiability}>
              <Plus size={14} /> Add Liability
            </button>
          </div>
          <div className="item-list">
            {plan.liabilities.map((debt, idx) => {
              const update = (patch: Partial<Liability>) => {
                const liabilities = [...plan.liabilities];
                liabilities[idx] = { ...debt, ...patch };
                onChange({ ...plan, liabilities });
              };
              return (
                <div className="item-row" key={debt.id}>
                  <div className="form-grid">
                    <div className="field">
                      <label>Name</label>
                      <input
                        value={debt.name}
                        onChange={(e) => update({ name: e.target.value })}
                      />
                    </div>
                    <div className="field">
                      <label>Type</label>
                      <select
                        value={debt.type}
                        onChange={(e) =>
                          update({ type: e.target.value as LiabilityType })
                        }
                      >
                        <option value="mortgage">Mortgage</option>
                        <option value="student_loan">Student Loan</option>
                        <option value="credit_card">Credit Card</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="field">
                      <label>Balance ($)</label>
                      <input
                        type="number"
                        value={debt.balance}
                        onChange={(e) =>
                          update({ balance: num(e.target.value, 0) })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>APR (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={(debt.interestRate * 100).toFixed(2)}
                        onChange={(e) =>
                          update({ interestRate: num(e.target.value, 4) / 100 })
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Monthly Payment ($)</label>
                      <input
                        type="number"
                        value={debt.monthlyPayment}
                        onChange={(e) =>
                          update({ monthlyPayment: num(e.target.value, 0) })
                        }
                      />
                    </div>
                    <div className="field" style={{ justifyContent: 'flex-end' }}>
                      <button
                        className="danger"
                        onClick={() =>
                          onChange({
                            ...plan,
                            liabilities: plan.liabilities.filter(
                              (l) => l.id !== debt.id,
                            ),
                          })
                        }
                      >
                        <Trash2 size={14} /> Remove
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // cashflow section (Incomes & Expenses)
  const addIncome = () => {
    const next: IncomeStream = {
      id: `inc-${Date.now()}`,
      name: 'New Income',
      type: 'side_income',
      annualAmount: 20000,
      startAge: plan.profile.currentAge,
      endAge: plan.profile.retirementAge,
      growthType: 'wage',
      fixedGrowthRate: 0.03,
      ficaTaxable: true,
      stateTaxable: true,
    };
    onChange({ ...plan, incomes: [...plan.incomes, next] });
  };

  const addExpense = () => {
    const next: ExpenseItem = {
      id: `exp-${Date.now()}`,
      name: 'New Expense',
      tier: 'must_spend',
      category: 'Living',
      annualAmount: 12000,
      startAge: plan.profile.currentAge,
      endAge: plan.profile.longevityAge,
      inflationType: 'general',
    };
    onChange({ ...plan, expenses: [...plan.expenses, next] });
  };

  return (
    <div className="item-list">
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Income Streams</h3>
          <button className="primary" onClick={addIncome}>
            <Plus size={14} /> Add Income
          </button>
        </div>
        <div className="item-list">
          {plan.incomes.map((inc, idx) => {
            const update = (patch: Partial<IncomeStream>) => {
              const incomes = [...plan.incomes];
              incomes[idx] = { ...inc, ...patch };
              onChange({ ...plan, incomes });
            };
            return (
              <div className="item-row" key={inc.id}>
                <div className="form-grid">
                  <div className="field">
                    <label>Name</label>
                    <input
                      value={inc.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Type</label>
                    <select
                      value={inc.type}
                      onChange={(e) =>
                        update({ type: e.target.value as IncomeType })
                      }
                    >
                      <option value="w2_salary">W-2 Salary</option>
                      <option value="side_income">Side Income</option>
                      <option value="pension">Pension</option>
                      <option value="rental">Rental</option>
                      <option value="social_security">Social Security</option>
                      <option value="other">Other</option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Annual Amount ($)</label>
                    <input
                      type="number"
                      value={inc.annualAmount}
                      onChange={(e) =>
                        update({ annualAmount: num(e.target.value, 0) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Start Age</label>
                    <input
                      type="number"
                      value={inc.startAge}
                      onChange={(e) =>
                        update({ startAge: num(e.target.value, 45) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>End Age</label>
                    <input
                      type="number"
                      value={inc.endAge}
                      onChange={(e) =>
                        update({ endAge: num(e.target.value, 65) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Growth Rule</label>
                    <select
                      value={inc.growthType}
                      onChange={(e) =>
                        update({ growthType: e.target.value as GrowthType })
                      }
                    >
                      <option value="wage">Wage Growth</option>
                      <option value="cola">SS COLA</option>
                      <option value="fixed">Fixed %</option>
                    </select>
                  </div>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <button
                      className="danger"
                      onClick={() =>
                        onChange({
                          ...plan,
                          incomes: plan.incomes.filter((i) => i.id !== inc.id),
                        })
                      }
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Expenses (Must Spend &amp; Like to Spend)</h3>
          <button className="primary" onClick={addExpense}>
            <Plus size={14} /> Add Expense
          </button>
        </div>
        <div className="item-list">
          {plan.expenses.map((exp, idx) => {
            const update = (patch: Partial<ExpenseItem>) => {
              const expenses = [...plan.expenses];
              expenses[idx] = { ...exp, ...patch };
              onChange({ ...plan, expenses });
            };
            return (
              <div className="item-row" key={exp.id}>
                <div className="form-grid">
                  <div className="field">
                    <label>Name</label>
                    <input
                      value={exp.name}
                      onChange={(e) => update({ name: e.target.value })}
                    />
                  </div>
                  <div className="field">
                    <label>Tier</label>
                    <select
                      value={exp.tier}
                      onChange={(e) =>
                        update({ tier: e.target.value as ExpenseTier })
                      }
                    >
                      <option value="must_spend">Must Spend (Essential)</option>
                      <option value="like_to_spend">
                        Like to Spend (Discretionary)
                      </option>
                    </select>
                  </div>
                  <div className="field">
                    <label>Annual Amount ($)</label>
                    <input
                      type="number"
                      value={exp.annualAmount}
                      onChange={(e) =>
                        update({ annualAmount: num(e.target.value, 0) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Start Age</label>
                    <input
                      type="number"
                      value={exp.startAge}
                      onChange={(e) =>
                        update({ startAge: num(e.target.value, 45) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>End Age</label>
                    <input
                      type="number"
                      value={exp.endAge}
                      onChange={(e) =>
                        update({ endAge: num(e.target.value, 95) })
                      }
                    />
                  </div>
                  <div className="field">
                    <label>Inflation Rule</label>
                    <select
                      value={exp.inflationType}
                      onChange={(e) =>
                        update({
                          inflationType: e.target.value as InflationType,
                        })
                      }
                    >
                      <option value="general">General CPI</option>
                      <option value="medical">Medical Inflation</option>
                      <option value="fixed">Fixed Nominal</option>
                    </select>
                  </div>
                  <div className="field" style={{ justifyContent: 'flex-end' }}>
                    <button
                      className="danger"
                      onClick={() =>
                        onChange({
                          ...plan,
                          expenses: plan.expenses.filter((x) => x.id !== exp.id),
                        })
                      }
                    >
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
