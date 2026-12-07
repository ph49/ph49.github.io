import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, RotateCcw, Target, Upload } from 'lucide-react';
import {
  GuardrailSpendingChart,
  MonteCarloChart,
  NetWorthChart,
} from './components/Charts';
import { LedgerTable } from './components/LedgerTable';
import { PlanEditor } from './components/PlanEditor';
import { createDefaultPlan } from './data/defaultPlan';
import { GoalSeekResult, withAdditionalLikeToSpend } from './engine/goalSeek';
import { simulatePlan } from './engine/simulate';
import {
  downloadTextFile,
  exportLedgerCsv,
  exportPlanJson,
  parsePlanJson,
} from './storage/exportUtils';
import { clearPlanDb, loadPlanFromDb, savePlanToDb } from './storage/indexedDb';
import { MonteCarloResult, Plan } from './types/plan';
import type {
  GoalSeekWorkerRequest,
  GoalSeekWorkerResponse,
} from './workers/goalSeek.worker';
import type {
  MonteCarloWorkerRequest,
  MonteCarloWorkerResponse,
} from './workers/monteCarlo.worker';

type Tab = 'overview' | 'profile' | 'accounts' | 'cashflow';

function usd(v: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(v);
}

export const App: React.FC = () => {
  const [plan, setPlan] = useState<Plan | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [mc, setMc] = useState<MonteCarloResult | null>(null);
  const [mcRunning, setMcRunning] = useState(false);
  const [goalSeek, setGoalSeek] = useState<GoalSeekResult | null>(null);
  const [goalSeekRunning, setGoalSeekRunning] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const reqIdRef = useRef(0);
  const goalSeekWorkerRef = useRef<Worker | null>(null);
  const goalSeekReqIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadPlanFromDb()
      .then((loaded) => {
        if (!cancelled) setPlan(loaded ?? createDefaultPlan());
      })
      .catch(() => {
        if (!cancelled) setPlan(createDefaultPlan());
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/monteCarlo.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (event: MessageEvent<MonteCarloWorkerResponse>) => {
      if (event.data.requestId === reqIdRef.current) {
        setMc(event.data.result);
        setMcRunning(false);
      }
    };
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  useEffect(() => {
    const worker = new Worker(
      new URL('./workers/goalSeek.worker.ts', import.meta.url),
      { type: 'module' },
    );
    worker.onmessage = (event: MessageEvent<GoalSeekWorkerResponse>) => {
      if (event.data.requestId === goalSeekReqIdRef.current) {
        setGoalSeek(event.data.result);
        setGoalSeekRunning(false);
      }
    };
    goalSeekWorkerRef.current = worker;
    return () => worker.terminate();
  }, []);

  useEffect(() => {
    if (!plan) return;
    savePlanToDb(plan).catch(() => {});
    setMcRunning(true);
    const timer = window.setTimeout(() => {
      if (!workerRef.current) return;
      const nextId = ++reqIdRef.current;
      const payload: MonteCarloWorkerRequest = {
        requestId: nextId,
        plan,
        trials: 1000,
      };
      workerRef.current.postMessage(payload);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [plan]);

  const rows = useMemo(() => (plan ? simulatePlan(plan) : []), [plan]);
  const noRothRows = useMemo(() => {
    if (!plan || !plan.rothConversion?.enabled) return null;
    return simulatePlan({
      ...plan,
      rothConversion: { ...plan.rothConversion, enabled: false },
    });
  }, [plan]);

  if (!plan) {
    return <div className="app-shell">Loading plan from browser storage...</div>;
  }

  const lastRow = rows[rows.length - 1];
  const lifetimeTaxes = rows.reduce((s, r) => s + r.totalTax, 0);
  const lifetimeIrmaa = rows.reduce((s, r) => s + r.irmaaSurcharge, 0);
  const lifetimeRothConverted = rows.reduce((s, r) => s + r.rothConversion, 0);
  const noRothTaxes = noRothRows
    ? noRothRows.reduce((s, r) => s + r.totalTax, 0)
    : null;
  const taxDelta = noRothTaxes !== null ? lifetimeTaxes - noRothTaxes : null;
  const firstShortfall = rows.find((r) => r.shortfall > 1);

  const successPct = mc ? mc.chanceOfSuccess : null;
  const successClass =
    successPct === null
      ? ''
      : successPct >= 85
        ? 'text-success'
        : successPct >= 70
          ? 'text-warn'
          : 'text-danger';

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parsePlanJson(text);
      setPlan(parsed);
      setImportError(null);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : 'Failed to import JSON file.',
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleReset = async () => {
    await clearPlanDb().catch(() => {});
    setGoalSeek(null);
    setPlan(createDefaultPlan());
  };

  const handleGoalSeek = () => {
    if (!goalSeekWorkerRef.current || !plan) return;
    setGoalSeekRunning(true);
    const nextId = ++goalSeekReqIdRef.current;
    const payload: GoalSeekWorkerRequest = {
      requestId: nextId,
      plan,
      targetSuccessPct: 95,
    };
    goalSeekWorkerRef.current.postMessage(payload);
  };

  const handleApplyGoalSeek = () => {
    if (!goalSeek || !goalSeek.feasible || !plan) return;
    setPlan(withAdditionalLikeToSpend(plan, goalSeek.additionalAnnualSpend));
    setGoalSeek(null);
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Retirement Planner (Self-Hosted MVP)</h1>
          <div className="topbar-sub">
            Local-only IndexedDB storage · Monthly cash-flow, tax, RMD &amp; IRMAA
            engine · 1,000-trial Monte Carlo
          </div>
        </div>
        <div className="toolbar">
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={handleImportJson}
          />
          <button onClick={() => fileInputRef.current?.click()}>
            <Upload size={14} /> Import JSON
          </button>
          <button
            onClick={() =>
              downloadTextFile(
                'retirement-plan.json',
                exportPlanJson(plan),
                'application/json',
              )
            }
          >
            <Download size={14} /> Export JSON
          </button>
          <button
            className="primary"
            onClick={() =>
              downloadTextFile(
                'retirement-ledger.csv',
                exportLedgerCsv(rows),
                'text/csv',
              )
            }
          >
            <Download size={14} /> Export CSV
          </button>
          <button onClick={handleGoalSeek} disabled={goalSeekRunning}>
            <Target size={14} />{' '}
            {goalSeekRunning ? 'Goal Seeking...' : 'Max Spend (95%)'}
          </button>
          <button onClick={handleReset}>
            <RotateCcw size={14} /> Reset Sample
          </button>
        </div>
      </header>

      {importError && (
        <div
          className="card text-danger"
          style={{ marginBottom: 16, borderColor: '#fecaca', background: '#fef2f2' }}
        >
          {importError}
        </div>
      )}

      {goalSeek && (
        <div
          className={`card ${goalSeek.feasible ? '' : 'text-danger'}`}
          style={{
            marginBottom: 16,
            borderColor: goalSeek.feasible ? '#99f6e4' : '#fecaca',
            background: goalSeek.feasible ? '#f0fdfa' : '#fef2f2',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          {goalSeek.feasible ? (
            <>
              <div>
                <strong>
                  95% Success Max Spend: {usd(goalSeek.recommendedMaxSpend)}/yr
                </strong>
                <div className="topbar-sub">
                  Adds +{usd(goalSeek.additionalAnnualSpend)}/yr &ldquo;Like to
                  Spend&rdquo; on top of current {usd(goalSeek.currentAnnualSpend)}
                  /yr · Verified: {goalSeek.achievedSuccessPct.toFixed(1)}%
                  success in {goalSeek.durationMs} ms
                </div>
              </div>
              <div className="toolbar">
                {goalSeek.additionalAnnualSpend > 0 && (
                  <button className="primary" onClick={handleApplyGoalSeek}>
                    Add &ldquo;Like to Spend&rdquo; Row
                  </button>
                )}
                <button onClick={() => setGoalSeek(null)}>Dismiss</button>
              </div>
            </>
          ) : (
            <>
              <div>
                <strong>Goal Seek Failed (95% Target Unreachable)</strong>
                <div className="topbar-sub text-danger">
                  {goalSeek.errorMessage}
                </div>
              </div>
              <div className="toolbar">
                <button onClick={() => setGoalSeek(null)}>Dismiss</button>
              </div>
            </>
          )}
        </div>
      )}

      <section className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Chance of Success</div>
          <div className={`kpi-value ${successClass}`}>
            {mc ? `${mc.chanceOfSuccess.toFixed(1)}%` : 'Running...'}
          </div>
          <div className="kpi-sub">
            {mc
              ? `${mc.trials - mc.failedTrials}/${mc.trials} trials ≥ $0 (${mc.durationMs} ms)`
              : 'Computing 1,000 trials'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">
            Net Worth at Age {plan.profile.longevityAge}
          </div>
          <div className="kpi-value">
            {lastRow ? usd(lastRow.netWorth) : '—'}
          </div>
          <div className="kpi-sub">
            Median MC liquid: {mc ? usd(mc.medianEndingNetWorth) : '—'}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Lifetime Taxes &amp; IRMAA</div>
          <div className="kpi-value">{usd(lifetimeTaxes)}</div>
          <div className="kpi-sub">
            IRMAA: {usd(lifetimeIrmaa)}
            {taxDelta !== null
              ? ` · Roth Conv (${usd(lifetimeRothConverted)}): ${taxDelta <= 0 ? 'saves' : 'adds'} ${usd(Math.abs(taxDelta))} tax`
              : ''}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Deterministic Shortfall</div>
          <div
            className={`kpi-value ${
              firstShortfall ? 'text-danger' : 'text-success'
            }`}
          >
            {firstShortfall ? `Age ${firstShortfall.age}` : 'None'}
          </div>
          <div className="kpi-sub">
            {firstShortfall
              ? `First shortfall: ${usd(firstShortfall.shortfall)}`
              : `Funded through age ${plan.profile.longevityAge}`}
          </div>
        </div>
      </section>

      <nav className="main-tabs">
        {(
          [
            ['overview', 'View Full Plan'],
            ['profile', 'Profile & Assumptions'],
            ['accounts', 'Accounts & Debts'],
            ['cashflow', 'Income & Expenses'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            className={`tab-btn ${tab === id ? 'active' : ''}`}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === 'overview' && (
        <>
          <div className="charts-grid">
            <NetWorthChart rows={rows} />
            <MonteCarloChart
              mc={mc}
              running={mcRunning}
              guardrailsEnabled={plan.guardrails?.enabled ?? false}
              onToggleGuardrails={(enabled) =>
                setPlan({
                  ...plan,
                  guardrails: {
                    enabled,
                    initialWithdrawalRate:
                      plan.guardrails?.initialWithdrawalRate ?? 0.045,
                    upperGuardrailPct: plan.guardrails?.upperGuardrailPct ?? 0.2,
                    lowerGuardrailPct: plan.guardrails?.lowerGuardrailPct ?? 0.2,
                    spendingAdjustmentPct:
                      plan.guardrails?.spendingAdjustmentPct ?? 0.1,
                  },
                })
              }
            />
          </div>
          {plan.guardrails?.enabled && mc?.guardrailStats && (
            <GuardrailSpendingChart mc={mc} />
          )}
          <div className="card-header" style={{ marginBottom: 8 }}>
            <h3 className="card-title">Annual Cash-Flow &amp; Tax Ledger</h3>
            <span className="topbar-sub">
              {rows.length} years ({plan.profile.currentAge}–
              {plan.profile.longevityAge})
            </span>
          </div>
          <LedgerTable rows={rows} />
        </>
      )}

      {tab !== 'overview' && (
        <PlanEditor plan={plan} section={tab} onChange={setPlan} />
      )}
    </div>
  );
};
