import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BudgetBreakdownChart,
  GuardrailSpendingChart,
  MonteCarloChart,
  NetWorthChart,
} from './components/Charts';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import {
  GuidedWalkthrough,
  type WorkspaceTab,
} from './components/GuidedWalkthrough';
import { HelpGuideModal } from './components/HelpGuideModal';
import { HELP_COPY, InfoTooltip } from './components/InfoTooltip';
import { LedgerTable } from './components/LedgerTable';
import { NumericInput } from './components/NumericInput';
import { type EditorSection, PlanEditor } from './components/PlanEditor';
import { createDefaultPlan, getHouseholdMilestones } from './data/defaultPlan';
import { withAdditionalLikeToSpend } from './engine/goalSeek';
import { simulatePlan } from './engine/simulate';
import {
  exportLedgerCsv,
  exportPlanJson,
  parsePlanJson,
  triggerFileDownload,
} from './storage/exportUtils';
import {
  clearPlanDb,
  loadPlanFromDb,
  loadWalkthroughSeen,
  savePlanToDb,
  saveWalkthroughSeen,
} from './storage/indexedDb';
import type { GoalSeekResult, MonteCarloResult, Plan } from './types/plan';
import {
  formatCompactCurrency,
  formatCurrency,
  formatPctPoints,
  formatSignedCurrency,
} from './utils/format';
import type {
  GoalSeekWorkerRequest,
  GoalSeekWorkerResponse,
} from './workers/goalSeek.worker';
import type {
  MonteCarloWorkerRequest,
  MonteCarloWorkerResponse,
} from './workers/monteCarlo.worker';

export const App: React.FC = () => {
  const [plan, setPlan] = useState<Plan>(() => createDefaultPlan());
  const [hydrated, setHydrated] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saved' | 'error'>('idle');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [editorSection, setEditorSection] = useState<EditorSection>('profile');
  const [importError, setImportError] = useState<string | null>(null);

  const [helpOpen, setHelpOpen] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [walkthroughActive, setWalkthroughActive] = useState(false);
  const [walkthroughStep, setWalkthroughStep] = useState(0);

  const [mcResult, setMcResult] = useState<MonteCarloResult | null>(null);
  const [mcLoading, setMcLoading] = useState(false);

  const [goalSeekResult, setGoalSeekResult] = useState<GoalSeekResult | null>(null);
  const [goalSeekLoading, setGoalSeekLoading] = useState(false);
  const [goalSeekTarget, setGoalSeekTarget] = useState<number>(95);

  const mcWorkerRef = useRef<Worker | null>(null);
  const mcReqIdRef = useRef(0);
  const gsWorkerRef = useRef<Worker | null>(null);
  const gsReqIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate plan and first-run walkthrough flag from IndexedDB
  useEffect(() => {
    let mounted = true;
    Promise.all([loadPlanFromDb(), loadWalkthroughSeen()]).then(
      ([savedPlan, seenWalkthrough]) => {
        if (!mounted) return;
        if (savedPlan) {
          setPlan(savedPlan);
          setSaveState('saved');
        }
        if (!seenWalkthrough) {
          setWalkthroughStep(0);
          setWalkthroughActive(true);
        }
        setHydrated(true);
      },
    );
    return () => {
      mounted = false;
    };
  }, []);

  // Auto-save to IndexedDB whenever plan changes after hydration
  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      savePlanToDb(plan)
        .then(() => setSaveState('saved'))
        .catch(() => setSaveState('error'));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [plan, hydrated]);

  // Initialize Web Workers once
  useEffect(() => {
    const mcWorker = new Worker(
      new URL('./workers/monteCarlo.worker.ts', import.meta.url),
      { type: 'module' },
    );
    mcWorker.onmessage = (e: MessageEvent<MonteCarloWorkerResponse>) => {
      if (e.data.requestId !== mcReqIdRef.current) return;
      if (e.data.result) {
        setMcResult(e.data.result);
      }
      setMcLoading(false);
    };
    mcWorkerRef.current = mcWorker;

    const gsWorker = new Worker(
      new URL('./workers/goalSeek.worker.ts', import.meta.url),
      { type: 'module' },
    );
    gsWorker.onmessage = (e: MessageEvent<GoalSeekWorkerResponse>) => {
      if (e.data.requestId !== gsReqIdRef.current) return;
      if (e.data.result) {
        setGoalSeekResult(e.data.result);
      }
      setGoalSeekLoading(false);
    };
    gsWorkerRef.current = gsWorker;

    return () => {
      mcWorker.terminate();
      gsWorker.terminate();
    };
  }, []);

  // Trigger Monte Carlo worker on plan updates (debounced)
  useEffect(() => {
    if (!hydrated) return;
    setMcLoading(true);
    setGoalSeekResult(null);

    const timer = window.setTimeout(() => {
      const worker = mcWorkerRef.current;
      if (!worker) return;
      const requestId = ++mcReqIdRef.current;
      const msg: MonteCarloWorkerRequest = { requestId, plan, trials: 1000 };
      worker.postMessage(msg);
    }, 180);

    return () => window.clearTimeout(timer);
  }, [plan, hydrated]);

  // Deterministic projection + baseline no-Roth comparison for lifetime tax delta
  const ledger = useMemo(() => simulatePlan(plan), [plan]);

  const rothTaxDelta = useMemo(() => {
    const currentTax = ledger.reduce((sum, r) => sum + r.totalTax, 0);
    if (!plan.rothConversion.enabled) return 0;
    const withoutRoth: Plan = {
      ...plan,
      rothConversion: { ...plan.rothConversion, enabled: false },
    };
    const baseLedger = simulatePlan(withoutRoth);
    const baseTax = baseLedger.reduce((sum, r) => sum + r.totalTax, 0);
    return currentTax - baseTax;
  }, [plan, ledger]);

  const milestones = useMemo(
    () => getHouseholdMilestones(plan.profile),
    [plan.profile],
  );

  const summary = useMemo(() => {
    const finalRow = ledger[ledger.length - 1];
    const lifetimeTax = ledger.reduce((s, r) => s + r.totalTax, 0);
    const survivorSingleYears = ledger.filter(
      (r) => r.spouseAge !== null && r.effectiveFilingStatus === 'single',
    ).length;

    const fullRetIdx = milestones.fullRetirementIdx;
    const primaryAgeAtRet = plan.profile.primary.currentAge + fullRetIdx;
    const spouseAgeAtRet =
      plan.profile.householdMode === 'couple' && plan.profile.spouse
        ? plan.profile.spouse.currentAge + fullRetIdx
        : null;

    let retMustSpend = 0;
    let retLikeSpend = 0;
    for (const exp of plan.expenses) {
      const active =
        exp.owner === 'spouse'
          ? spouseAgeAtRet !== null &&
            spouseAgeAtRet >= exp.startAge &&
            spouseAgeAtRet <= exp.endAge
          : primaryAgeAtRet >= exp.startAge && primaryAgeAtRet <= exp.endAge;
      if (!active) continue;
      if (exp.tier === 'must_spend') retMustSpend += exp.annualAmount;
      else retLikeSpend += exp.annualAmount;
    }

    return {
      endingYear: finalRow?.year ?? new Date().getFullYear(),
      endingNetWorth: finalRow?.endingNetWorth ?? 0,
      lifetimeTax,
      survivorSingleYears,
      retMustSpend,
      retLikeSpend,
    };
  }, [ledger, plan, milestones.fullRetirementIdx]);

  const handleDismissWalkthrough = useCallback(() => {
    setWalkthroughActive(false);
    saveWalkthroughSeen(true);
  }, []);

  const handleWalkthroughNavigate = useCallback(
    (tab: WorkspaceTab, section?: EditorSection) => {
      setActiveTab(tab);
      if (section) setEditorSection(section);
    },
    [],
  );

  const handleRestartWalkthrough = useCallback(() => {
    setWalkthroughStep(0);
    setWalkthroughActive(true);
  }, []);

  const handleRunGoalSeek = () => {
    const worker = gsWorkerRef.current;
    if (!worker) return;
    setGoalSeekLoading(true);
    const requestId = ++gsReqIdRef.current;
    const msg: GoalSeekWorkerRequest = {
      requestId,
      plan,
      targetSuccessPct: goalSeekTarget,
    };
    worker.postMessage(msg);
  };

  const handleApplyGoalSeek = () => {
    if (!goalSeekResult?.feasible || goalSeekResult.additionalAnnualSpend <= 0) return;
    setPlan((prev) =>
      withAdditionalLikeToSpend(prev, goalSeekResult.additionalAnnualSpend),
    );
  };

  const handleExportJson = () => {
    const slug =
      plan.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'plan';
    triggerFileDownload(
      exportPlanJson(plan),
      `the-good-life-${slug}.json`,
      'application/json',
    );
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parsePlanJson(text);
      setPlan(imported);
      setImportError(null);
      if (walkthroughActive) {
        handleDismissWalkthrough();
      }
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Unable to parse plan JSON.');
    } finally {
      e.target.value = '';
    }
  };

  const handleExportCsv = () => {
    triggerFileDownload(
      exportLedgerCsv(ledger),
      'the-good-life-annual-ledger.csv',
      'text/csv;charset=utf-8;',
    );
  };

  const handleResetDefault = async () => {
    try {
      await clearPlanDb();
    } catch {
      // Ignore if IndexedDB unavailable
    }
    setPlan(createDefaultPlan());
    setGoalSeekResult(null);
    setImportError(null);
    setActiveTab('overview');
    setEditorSection('profile');
    setWalkthroughStep(0);
    setWalkthroughActive(true);
  };

  const successClass = !mcResult
    ? ''
    : mcResult.chanceOfSuccess >= 90
      ? 'kpi-emerald'
      : mcResult.chanceOfSuccess >= 75
        ? 'kpi-gold'
        : 'kpi-danger';

  const isCouple =
    plan.profile.householdMode === 'couple' && Boolean(plan.profile.spouse);
  const primary = plan.profile.primary;
  const spouse = plan.profile.spouse;

  return (
    <div className="app-shell">
      <header className="masthead">
        <div className="masthead-inner">
          <div className="brand-block">
            <div className="brand-eyebrow">
              <span>Local-Only Longevity Atelier</span>
              <span className="dot">•</span>
              <span className="save-indicator">
                {saveState === 'saved'
                  ? 'IndexedDB Synced'
                  : saveState === 'error'
                    ? 'Storage Offline'
                    : 'Local Session'}
              </span>
            </div>
            <h1 className="wordmark">the.good.life</h1>
            <p className="brand-tagline">
              {plan.name} —{' '}
              {isCouple && spouse
                ? `${primary.name} (${primary.currentAge}→${primary.retirementAge}→${primary.longevityAge}) & ${spouse.name} (${spouse.currentAge}→${spouse.retirementAge}→${spouse.longevityAge})`
                : `${primary.name} (${primary.currentAge}→${primary.retirementAge}→${primary.longevityAge})`}
              {summary.survivorSingleYears > 0 &&
                ` • ${summary.survivorSingleYears} Single survivor yrs`}
            </p>
          </div>

          <div className="masthead-actions">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden-input"
              onChange={handleImportJson}
            />
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSheetsOpen(true)}
            >
              Google Sheets
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setHelpOpen(true)}
            >
              Help / User Guide
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => fileInputRef.current?.click()}
            >
              Import JSON
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleExportJson}>
              Export JSON
            </button>
            <button type="button" className="btn btn-ghost" onClick={handleExportCsv}>
              Export CSV
            </button>
            <button type="button" className="btn btn-subtle" onClick={handleResetDefault}>
              Reset Default
            </button>
          </div>
        </div>

        <div className="nav-strip">
          <div className="nav-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'overview'}
              className={`nav-tab ${activeTab === 'overview' ? 'active' : ''}`}
              onClick={() => setActiveTab('overview')}
            >
              Overview &amp; Stress Tests
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              className={`nav-tab ${activeTab === 'editor' ? 'active' : ''}`}
              onClick={() => setActiveTab('editor')}
            >
              Plan Studio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ledger'}
              className={`nav-tab ${activeTab === 'ledger' ? 'active' : ''}`}
              onClick={() => setActiveTab('ledger')}
            >
              Full Annual Ledger
            </button>
          </div>
          <div className="nav-meta mono">
            Preset: <strong>{plan.assumptions.preset}</strong> • Sampling:{' '}
            <strong>{plan.assumptions.samplingMethod}</strong>
          </div>
        </div>
      </header>

      <main className="main-container">
        {importError && (
          <div className="alert-error" role="alert">
            <span>{importError}</span>
            <button
              type="button"
              className="btn-link-danger"
              onClick={() => setImportError(null)}
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Executive KPI Ribbon */}
        <section
          className="kpi-ribbon"
          aria-label="Plan key indicators"
          data-tour="kpi-ribbon"
        >
          <article className={`kpi-card ${successClass}`}>
            <span className="kpi-label">
              Monte Carlo Success
              <InfoTooltip text={HELP_COPY.mcSuccess} label="Monte Carlo chance of success" />
            </span>
            <strong className="kpi-value mono">
              {mcResult ? formatPctPoints(mcResult.chanceOfSuccess) : '—'}
            </strong>
            <span className="kpi-meta">
              {mcLoading
                ? 'Running 1,000 trials…'
                : mcResult
                  ? `${mcResult.failedTrials} failed of ${mcResult.trials.toLocaleString()} trials`
                  : 'Pending'}
            </span>
          </article>

          <article className="kpi-card">
            <span className="kpi-label">
              Horizon ({summary.endingYear}) Net Worth
              <InfoTooltip text={HELP_COPY.longevityNetWorth} label="Horizon net worth" />
            </span>
            <strong className="kpi-value mono">
              {formatCompactCurrency(mcResult?.medianEndingNetWorth ?? summary.endingNetWorth)}
            </strong>
            <span className="kpi-meta mono">
              Det: {formatCompactCurrency(summary.endingNetWorth)} • P10:{' '}
              {mcResult ? formatCompactCurrency(mcResult.p10EndingNetWorth) : '—'}
            </span>
          </article>

          <article className="kpi-card">
            <span className="kpi-label">
              Full-Retirement Spend
              <InfoTooltip text={HELP_COPY.retirementSpend} label="Annual retirement spend" />
            </span>
            <strong className="kpi-value mono">
              {formatCurrency(summary.retMustSpend + summary.retLikeSpend)}
            </strong>
            <span className="kpi-meta mono">
              Must {formatCompactCurrency(summary.retMustSpend)} + Like{' '}
              {formatCompactCurrency(summary.retLikeSpend)}
            </span>
          </article>

          <article className="kpi-card">
            <span className="kpi-label">
              Lifetime Taxes &amp; Roth Delta
              <InfoTooltip text={HELP_COPY.rothTaxDelta} label="Lifetime Roth tax delta" />
            </span>
            <strong className="kpi-value mono">
              {formatCompactCurrency(summary.lifetimeTax)}
            </strong>
            <span className="kpi-meta mono">
              {plan.rothConversion.enabled ? (
                <>
                  Roth Delta:{' '}
                  <span className={rothTaxDelta <= 0 ? 'text-emerald' : 'text-danger'}>
                    {formatSignedCurrency(rothTaxDelta)}
                  </span>
                </>
              ) : summary.survivorSingleYears > 0 ? (
                `Includes ${summary.survivorSingleYears} Single survivor yrs`
              ) : (
                'Roth conversions disabled'
              )}
            </span>
          </article>
        </section>

        {activeTab === 'overview' && (
          <div className="overview-stack">
            {/* Goal-Seek Studio Card (EXT-02) */}
            <section className="goalseek-card" data-tour="goalseek-card">
              <div className="goalseek-header">
                <div>
                  <span className="eyebrow-tag">Goal-Seek Engine • EXT-02</span>
                  <h2 className="section-serif">
                    How much more can you enjoy?
                    <InfoTooltip text={HELP_COPY.goalSeek} label="Goal-Seek methodology" />
                  </h2>
                  <p className="chart-subtitle">
                    Binary-searches maximum additional annual <strong>"Like to Spend"</strong>{' '}
                    funded from full retirement through {summary.endingYear} (second-to-die) at
                    your target Monte Carlo success rate.
                  </p>
                </div>

                <div className="goalseek-controls">
                  <label className="target-input">
                    <span>Target Success</span>
                    <div className="target-input-box">
                      <NumericInput
                        integer
                        min={50}
                        max={99}
                        value={goalSeekTarget}
                        onChange={(val) => {
                          if (val !== undefined) setGoalSeekTarget(val);
                        }}
                      />
                      <span>%</span>
                    </div>
                  </label>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleRunGoalSeek}
                    disabled={goalSeekLoading}
                  >
                    {goalSeekLoading
                      ? 'Solving in Worker…'
                      : `Goal-Seek ${goalSeekTarget}% Max Spend`}
                  </button>
                </div>
              </div>

              {goalSeekResult && !goalSeekResult.feasible && (
                <div className="goalseek-error" role="alert">
                  <strong>Goal-Seek Unavailable Below {goalSeekResult.targetSuccessPct}%</strong>
                  <p>{goalSeekResult.errorMessage}</p>
                </div>
              )}

              {goalSeekResult && goalSeekResult.feasible && (
                <div className="goalseek-success">
                  <div className="goalseek-metrics mono">
                    <div>
                      <span className="metric-k">Current Retirement Spend</span>
                      <strong>{formatCurrency(goalSeekResult.currentAnnualSpend)}/yr</strong>
                    </div>
                    <div>
                      <span className="metric-k">Additional Like to Spend</span>
                      <strong className="text-emerald">
                        +{formatCurrency(goalSeekResult.additionalAnnualSpend)}/yr
                      </strong>
                    </div>
                    <div>
                      <span className="metric-k">Recommended Max Spend</span>
                      <strong>{formatCurrency(goalSeekResult.recommendedMaxSpend)}/yr</strong>
                    </div>
                    <div>
                      <span className="metric-k">Verified Success (1,000 trials)</span>
                      <strong>{formatPctPoints(goalSeekResult.achievedSuccessPct)}</strong>
                    </div>
                  </div>
                  {goalSeekResult.additionalAnnualSpend > 0 && (
                    <button
                      type="button"
                      className="btn btn-gold"
                      onClick={handleApplyGoalSeek}
                    >
                      Apply +{formatCurrency(goalSeekResult.additionalAnnualSpend)}/yr to Plan
                    </button>
                  )}
                </div>
              )}
            </section>

            {/* Primary Charts */}
            <MonteCarloChart
              result={mcResult}
              deterministicLedger={ledger}
              profile={plan.profile}
              loading={mcLoading}
            />

            {plan.guardrails.enabled && mcResult?.guardrailStats && (
              <GuardrailSpendingChart
                stats={mcResult.guardrailStats}
                profile={plan.profile}
              />
            )}

            <NetWorthChart ledger={ledger} profile={plan.profile} />

            <BudgetBreakdownChart
              ledger={ledger}
              expenses={plan.expenses}
              profile={plan.profile}
              generalInflation={plan.assumptions.generalInflation}
            />
          </div>
        )}

        {activeTab === 'editor' && (
          <PlanEditor
            plan={plan}
            onChange={setPlan}
            rothTaxDelta={rothTaxDelta}
            activeSection={editorSection}
            onSectionChange={setEditorSection}
          />
        )}

        {activeTab === 'ledger' && (
          <LedgerTable
            ledger={ledger}
            onExportCsv={handleExportCsv}
            primaryName={primary.name || 'Spouse A'}
            spouseName={isCouple && spouse ? spouse.name || 'Spouse B' : undefined}
          />
        )}
      </main>

      <footer className="editorial-footer">
        <p>
          <strong>the.good.life</strong> — 100% client-side browser simulation. All balances,
          assumptions, and projections stay strictly in your local IndexedDB. Tax tables reflect
          2025 IRS Rev. Proc. 2024-40, Pub 559, Pub 915, Pub 590-B, SECURE 2.0, and CMS IRMAA
          schedules, indexed forward by your chosen inflation assumptions.
        </p>
      </footer>

      <HelpGuideModal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        onRestartWalkthrough={handleRestartWalkthrough}
      />

      <GoogleSheetsModal
        open={sheetsOpen}
        onClose={() => setSheetsOpen(false)}
        plan={plan}
        ledger={ledger}
        onPlanPulled={(pulledPlan) => {
          setPlan(pulledPlan);
          if (walkthroughActive) {
            handleDismissWalkthrough();
          }
        }}
      />

      <GuidedWalkthrough
        active={walkthroughActive}
        stepIndex={walkthroughStep}
        onStepChange={setWalkthroughStep}
        onNavigate={handleWalkthroughNavigate}
        onDismiss={handleDismissWalkthrough}
      />
    </div>
  );
};

export default App;
