import React, { useState } from 'react';
import { AnnualLedgerRow, MonteCarloResult } from '../types/plan';

function fmtCurrency(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${Math.round(abs / 1_000)}k`;
  return `${sign}$${Math.round(abs)}`;
}

function fmtFull(val: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(val);
}

export const NetWorthChart: React.FC<{ rows: AnnualLedgerRow[] }> = ({
  rows,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (rows.length === 0) return null;

  const width = 620;
  const height = 270;
  const pad = { top: 16, right: 16, bottom: 28, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    100000,
    ...rows.map(
      (r) =>
        r.endingCash +
        r.endingTaxable +
        r.endingTaxDeferred +
        r.endingRoth +
        r.endingRealEstate,
    ),
  );
  const minVal = Math.min(0, ...rows.map((r) => r.netWorth));
  const range = maxVal - minVal || 1;

  const xAt = (i: number) =>
    pad.left + (i / Math.max(1, rows.length - 1)) * plotW;
  const yAt = (v: number) =>
    pad.top + plotH - ((v - minVal) / range) * plotH;

  const buildLine = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)},${yAt(v)}`).join(' ');

  const netWorthPath = buildLine(rows.map((r) => r.netWorth));
  const liquidPath = buildLine(rows.map((r) => r.totalLiquidPortfolio));
  const active = hoverIdx !== null ? rows[hoverIdx] : null;

  return (
    <div className="card">
      <div className="card-header">
        <h3 className="card-title">Deterministic Net Worth &amp; Liquid Portfolio</h3>
        {active && (
          <span className="topbar-sub">
            Age {active.age}: Net Worth {fmtFull(active.netWorth)} | Liquid{' '}
            {fmtFull(active.totalLiquidPortfolio)}
          </span>
        )}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = minVal + range * t;
          const y = yAt(v);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={pad.left - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {fmtCurrency(v)}
              </text>
            </g>
          );
        })}

        <path
          d={netWorthPath}
          fill="none"
          stroke="#0f766e"
          strokeWidth={2.5}
        />
        <path
          d={liquidPath}
          fill="none"
          stroke="#2563eb"
          strokeWidth={2}
          strokeDasharray="5 3"
        />

        {rows.map((r, i) => {
          const showTick =
            i === 0 || i === rows.length - 1 || r.age % 10 === 0;
          return (
            <g key={r.age}>
              {showTick && (
                <text
                  x={xAt(i)}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                >
                  {r.age}
                </text>
              )}
              <rect
                x={xAt(i) - plotW / Math.max(1, rows.length) / 2}
                y={pad.top}
                width={plotW / Math.max(1, rows.length)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={xAt(hoverIdx)}
            x2={xAt(hoverIdx)}
            y1={pad.top}
            y2={pad.top + plotH}
            stroke="#94a3b8"
            strokeWidth={1}
          />
        )}
      </svg>
      <div className="legend-row">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#0f766e' }} />
          Total Net Worth (incl. Real Estate - Debt)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#2563eb' }} />
          Liquid Portfolio (Cash + Taxable + 401k/IRA + Roth)
        </span>
      </div>
    </div>
  );
};

export const MonteCarloChart: React.FC<{
  mc: MonteCarloResult | null;
  running: boolean;
  guardrailsEnabled: boolean;
  onToggleGuardrails: (enabled: boolean) => void;
}> = ({ mc, running, guardrailsEnabled, onToggleGuardrails }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  if (!mc) {
    return (
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Monte Carlo Liquid Portfolio Fan (1,000 Trials)</h3>
        </div>
        <div className="topbar-sub">Running 1,000 trials...</div>
      </div>
    );
  }

  const width = 620;
  const height = 270;
  const pad = { top: 16, right: 16, bottom: 28, left: 58 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(100000, ...mc.p90);
  const xAt = (i: number) =>
    pad.left + (i / Math.max(1, mc.ages.length - 1)) * plotW;
  const yAt = (v: number) => pad.top + plotH - (v / maxVal) * plotH;

  const buildBand = (upper: number[], lower: number[]) => {
    const top = upper
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)},${yAt(v)}`)
      .join(' ');
    const bot = [...lower]
      .reverse()
      .map((v, idx) => {
        const i = lower.length - 1 - idx;
        return `L${xAt(i)},${yAt(v)}`;
      })
      .join(' ');
    return `${top} ${bot} Z`;
  };

  const p50Path = mc.p50
    .map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)},${yAt(v)}`)
    .join(' ');

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">
            Monte Carlo Liquid Portfolio ({mc.trials} trials{running ? ', updating...' : ''})
          </h3>
          {hoverIdx !== null && (
            <span className="topbar-sub">
              Age {mc.ages[hoverIdx]}: P10 {fmtCurrency(mc.p10[hoverIdx])} | P50{' '}
              {fmtCurrency(mc.p50[hoverIdx])} | P90 {fmtCurrency(mc.p90[hoverIdx])}
            </span>
          )}
        </div>
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.82rem',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={guardrailsEnabled}
            onChange={(e) => onToggleGuardrails(e.target.checked)}
          />
          Withdrawal Guardrails
        </label>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = maxVal * t;
          const y = yAt(v);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={pad.left - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {fmtCurrency(v)}
              </text>
            </g>
          );
        })}

        <path d={buildBand(mc.p90, mc.p10)} fill="#dbeafe" opacity={0.7} />
        <path d={buildBand(mc.p75, mc.p25)} fill="#93c5fd" opacity={0.65} />
        <path d={p50Path} fill="none" stroke="#1d4ed8" strokeWidth={2.5} />

        {mc.ages.map((age, i) => {
          const showTick =
            i === 0 || i === mc.ages.length - 1 || age % 10 === 0;
          return (
            <g key={age}>
              {showTick && (
                <text
                  x={xAt(i)}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                >
                  {age}
                </text>
              )}
              <rect
                x={xAt(i) - plotW / Math.max(1, mc.ages.length) / 2}
                y={pad.top}
                width={plotW / Math.max(1, mc.ages.length)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={xAt(hoverIdx)}
            x2={xAt(hoverIdx)}
            y1={pad.top}
            y2={pad.top + plotH}
            stroke="#94a3b8"
            strokeWidth={1}
          />
        )}
      </svg>
      <div className="legend-row">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#1d4ed8' }} />
          P50 Median
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#93c5fd' }} />
          P25–P75
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#dbeafe' }} />
          P10–P90
        </span>
      </div>
    </div>
  );
};

export const GuardrailSpendingChart: React.FC<{
  mc: MonteCarloResult;
}> = ({ mc }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const stats = mc.guardrailStats;
  if (!stats || stats.retirementAges.length === 0) return null;

  const width = 960;
  const height = 240;
  const pad = { top: 16, right: 20, bottom: 28, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(
    10000,
    ...stats.spendP90,
    ...stats.plannedLikeToSpend,
  );
  const xAt = (i: number) =>
    pad.left +
    (i / Math.max(1, stats.retirementAges.length - 1)) * plotW;
  const yAt = (v: number) => pad.top + plotH - (v / maxVal) * plotH;

  const buildBand = (upper: number[], lower: number[]) => {
    const top = upper
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)},${yAt(v)}`)
      .join(' ');
    const bot = [...lower]
      .reverse()
      .map((v, idx) => {
        const i = lower.length - 1 - idx;
        return `L${xAt(i)},${yAt(v)}`;
      })
      .join(' ');
    return `${top} ${bot} Z`;
  };

  const buildLine = (vals: number[]) =>
    vals.map((v, i) => `${i === 0 ? 'M' : 'L'}${xAt(i)},${yAt(v)}`).join(' ');

  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h3 className="card-title">
            Guardrail &ldquo;Like to Spend&rdquo; Realization (Retirement Years)
          </h3>
          {hoverIdx !== null ? (
            <span className="topbar-sub">
              Age {stats.retirementAges[hoverIdx]}: Planned{' '}
              {fmtFull(stats.plannedLikeToSpend[hoverIdx])} | P10{' '}
              {fmtFull(stats.spendP10[hoverIdx])} | P50{' '}
              {fmtFull(stats.spendP50[hoverIdx])} | P90{' '}
              {fmtFull(stats.spendP90[hoverIdx])}
            </span>
          ) : (
            <span className="topbar-sub">
              Shows how guardrails cut or boost discretionary spending across{' '}
              {mc.trials} trials vs. your planned baseline
            </span>
          )}
        </div>
        <div className="toolbar" style={{ fontSize: '0.82rem' }}>
          <span className="kpi-card" style={{ padding: '6px 10px' }}>
            <strong className="text-warn">{stats.pctYearsCut.toFixed(1)}%</strong>{' '}
            years cut (&lt;98%)
          </span>
          <span className="kpi-card" style={{ padding: '6px 10px' }}>
            <strong className="text-success">
              {stats.pctYearsBoosted.toFixed(1)}%
            </strong>{' '}
            years boosted (&gt;102%)
          </span>
          <span className="kpi-card" style={{ padding: '6px 10px' }}>
            Avg P10–P90:{' '}
            <strong>
              {fmtCurrency(stats.avgP10Spend)} – {fmtCurrency(stats.avgP90Spend)}
            </strong>
            /yr
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const v = maxVal * t;
          const y = yAt(v);
          return (
            <g key={t}>
              <line
                x1={pad.left}
                x2={width - pad.right}
                y1={y}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray="3 3"
              />
              <text
                x={pad.left - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {fmtCurrency(v)}
              </text>
            </g>
          );
        })}

        <path
          d={buildBand(stats.spendP90, stats.plannedLikeToSpend)}
          fill="#bbf7d0"
          opacity={0.55}
        />
        <path
          d={buildBand(stats.plannedLikeToSpend, stats.spendP10)}
          fill="#fde68a"
          opacity={0.55}
        />
        <path
          d={buildLine(stats.plannedLikeToSpend)}
          fill="none"
          stroke="#475569"
          strokeWidth={2}
          strokeDasharray="5 4"
        />
        <path
          d={buildLine(stats.spendP50)}
          fill="none"
          stroke="#0f766e"
          strokeWidth={2.5}
        />

        {stats.retirementAges.map((age, i) => {
          const showTick =
            i === 0 ||
            i === stats.retirementAges.length - 1 ||
            age % 5 === 0;
          return (
            <g key={age}>
              {showTick && (
                <text
                  x={xAt(i)}
                  y={height - 8}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#64748b"
                >
                  {age}
                </text>
              )}
              <rect
                x={
                  xAt(i) -
                  plotW / Math.max(1, stats.retirementAges.length) / 2
                }
                y={pad.top}
                width={plotW / Math.max(1, stats.retirementAges.length)}
                height={plotH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {hoverIdx !== null && (
          <line
            x1={xAt(hoverIdx)}
            x2={xAt(hoverIdx)}
            y1={pad.top}
            y2={pad.top + plotH}
            stroke="#94a3b8"
            strokeWidth={1}
          />
        )}
      </svg>

      <div className="legend-row">
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#0f766e' }} />
          P50 Realized Like-to-Spend
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#475569' }} />
          Planned Baseline (100%)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#bbf7d0' }} />
          Prosperity Exceeding Plan (up to P90)
        </span>
        <span className="legend-item">
          <span className="legend-swatch" style={{ background: '#fde68a' }} />
          Guardrail Cuts Below Plan (down to P10)
        </span>
      </div>
    </div>
  );
};
