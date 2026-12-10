import React, { useMemo, useState } from 'react';
import { getHouseholdMilestones } from '../data/defaultPlan';
import type {
  AnnualLedgerRow,
  ExpenseItem,
  GuardrailSpendingStats,
  MonteCarloResult,
  UserProfile,
} from '../types/plan';
import { formatCompactCurrency, formatCurrency, formatPctPoints } from '../utils/format';

interface ChartBounds {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
}

const DEFAULT_BOUNDS: ChartBounds = {
  width: 780,
  height: 330,
  padLeft: 66,
  padRight: 20,
  padTop: 28,
  padBottom: 38,
};

function niceMax(value: number): number {
  if (value <= 0) return 100000;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalized = value / magnitude;
  if (normalized <= 1.2) return 1.2 * magnitude;
  if (normalized <= 1.5) return 1.5 * magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 2.5) return 2.5 * magnitude;
  if (normalized <= 3) return 3 * magnitude;
  if (normalized <= 4) return 4 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  if (normalized <= 6) return 6 * magnitude;
  if (normalized <= 8) return 8 * magnitude;
  return 10 * magnitude;
}

function buildLinePath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  return points
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
}

function buildBandPath(
  upper: Array<[number, number]>,
  lower: Array<[number, number]>,
): string {
  if (upper.length === 0 || lower.length === 0) return '';
  const top = upper
    .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  const bottom = [...lower]
    .reverse()
    .map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`)
    .join(' ');
  return `${top} ${bottom} Z`;
}

function formatAgeLabel(row: AnnualLedgerRow): string {
  const p = row.primaryAlive ? `${row.primaryAge}` : '†';
  if (row.spouseAge === null) return `Age ${p}`;
  const s = row.spouseAlive ? `${row.spouseAge}` : '†';
  return `${p} / ${s}`;
}

interface MilestoneMarker {
  idx: number;
  label: string;
  color: string;
  yOffset: number;
}

function buildMilestoneMarkers(profile: UserProfile, totalLen: number): MilestoneMarker[] {
  const m = getHouseholdMilestones(profile);
  const markers: MilestoneMarker[] = [];
  const pName = profile.primary.name || 'A';
  const sName = profile.spouse?.name || 'B';

  if (m.primaryRetireIdx >= 0 && m.primaryRetireIdx < totalLen) {
    markers.push({
      idx: m.primaryRetireIdx,
      label:
        m.spouseRetireIdx === m.primaryRetireIdx
          ? 'Both Retire'
          : `${pName} Retires`,
      color: '#4E7A6B',
      yOffset: 0,
    });
  }

  if (
    m.spouseRetireIdx !== null &&
    m.spouseRetireIdx !== m.primaryRetireIdx &&
    m.spouseRetireIdx < totalLen
  ) {
    markers.push({
      idx: m.spouseRetireIdx,
      label: `${sName} Retires`,
      color: '#1B4D3E',
      yOffset: 13,
    });
  }

  if (m.firstDeathIdx !== null && m.firstDeathIdx + 1 < totalLen) {
    markers.push({
      idx: m.firstDeathIdx + 1,
      label: 'MFJ → Single',
      color: '#B84A39',
      yOffset: 0,
    });
  }

  return markers;
}

export interface NetWorthChartProps {
  ledger: AnnualLedgerRow[];
  profile: UserProfile;
}

export const NetWorthChart: React.FC<NetWorthChartProps> = ({ ledger, profile }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const b = DEFAULT_BOUNDS;
  const innerW = b.width - b.padLeft - b.padRight;
  const innerH = b.height - b.padTop - b.padBottom;

  const { maxVal, yTicks, xTicks, stacks, netWorthLine, markers } = useMemo(() => {
    const grossMax = ledger.reduce((m, r) => {
      const assets =
        r.endingCash +
        r.endingTaxable +
        r.endingTaxDeferred +
        r.endingRoth +
        r.endingRealEstate;
      return Math.max(m, assets, r.endingNetWorth);
    }, 100000);
    const maxV = niceMax(grossMax * 1.05);

    const xAt = (i: number) =>
      b.padLeft + (ledger.length <= 1 ? 0 : (i / (ledger.length - 1)) * innerW);
    const yAt = (v: number) => b.padTop + innerH - (Math.max(0, v) / maxV) * innerH;

    const layers: Array<{
      key: string;
      label: string;
      color: string;
      path: string;
    }> = [];

    const seriesDefs: Array<{
      key: string;
      label: string;
      color: string;
      get: (r: AnnualLedgerRow) => number;
    }> = [
      { key: 'cash', label: 'Cash', color: '#A3B8AE', get: (r) => r.endingCash },
      { key: 'taxable', label: 'Taxable', color: '#4E7A6B', get: (r) => r.endingTaxable },
      { key: 'taxDeferred', label: 'Tax-Deferred', color: '#1B4D3E', get: (r) => r.endingTaxDeferred },
      { key: 'roth', label: 'Roth', color: '#C28E36', get: (r) => r.endingRoth },
      { key: 'realEstate', label: 'Real Estate', color: '#D7C7B2', get: (r) => r.endingRealEstate },
    ];

    let runningLower = ledger.map(() => 0);
    for (const def of seriesDefs) {
      const upperVals = ledger.map((r, i) => runningLower[i] + def.get(r));
      const upperPts = upperVals.map((v, i): [number, number] => [xAt(i), yAt(v)]);
      const lowerPts = runningLower.map((v, i): [number, number] => [xAt(i), yAt(v)]);
      layers.push({
        key: def.key,
        label: def.label,
        color: def.color,
        path: buildBandPath(upperPts, lowerPts),
      });
      runningLower = upperVals;
    }

    const nwPts = ledger.map((r, i): [number, number] => [xAt(i), yAt(r.endingNetWorth)]);
    const yT = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: maxV * t,
      y: yAt(maxV * t),
    }));

    const step = Math.max(1, Math.ceil(ledger.length / 8));
    const xT = ledger
      .map((r, i) => ({ label: String(r.year), x: xAt(i), idx: i }))
      .filter((_, i) => i % step === 0 || i === ledger.length - 1);

    const ms = buildMilestoneMarkers(profile, ledger.length).map((m) => ({
      ...m,
      x: xAt(m.idx),
    }));

    return {
      maxVal: maxV,
      yTicks: yT,
      xTicks: xT,
      stacks: layers,
      netWorthLine: buildLinePath(nwPts),
      markers: ms,
    };
  }, [ledger, profile, b.padLeft, b.padTop, innerH, innerW]);

  const hovered = hoverIdx !== null ? ledger[hoverIdx] : null;
  const hoverX =
    hoverIdx !== null && ledger.length > 1
      ? b.padLeft + (hoverIdx / (ledger.length - 1)) * innerW
      : null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * b.width;
    const ratio = (svgX - b.padLeft) / innerW;
    const idx = Math.round(ratio * (ledger.length - 1));
    if (idx >= 0 && idx < ledger.length) {
      setHoverIdx(idx);
    }
  };

  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3 className="chart-title">Deterministic Balance Sheet Trajectory</h3>
          <p className="chart-subtitle">
            Stacked household assets through second-to-die longevity ({ledger[0]?.year}–
            {ledger[ledger.length - 1]?.year})
          </p>
        </div>
        <div className="chart-legend">
          {stacks.map((s) => (
            <span key={s.key} className="legend-item">
              <span className="legend-swatch" style={{ background: s.color }} />
              {s.label}
            </span>
          ))}
          <span className="legend-item">
            <span className="legend-line" style={{ background: '#1E2421' }} />
            Net Worth
          </span>
        </div>
      </div>

      <div className="chart-stage">
        <svg
          viewBox={`0 0 ${b.width} ${b.height}`}
          className="chart-svg"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Deterministic Net Worth Chart"
        >
          {yTicks.map((t) => (
            <g key={t.val}>
              <line
                x1={b.padLeft}
                x2={b.width - b.padRight}
                y1={t.y}
                y2={t.y}
                className="chart-grid-line"
              />
              <text x={b.padLeft - 10} y={t.y + 4} textAnchor="end" className="chart-axis-text">
                {formatCompactCurrency(t.val)}
              </text>
            </g>
          ))}

          {stacks.map((layer) => (
            <path key={layer.key} d={layer.path} fill={layer.color} fillOpacity={0.86} />
          ))}

          <path d={netWorthLine} fill="none" stroke="#1E2421" strokeWidth={2.2} />

          {markers.map((m) => (
            <g key={m.label}>
              <line
                x1={m.x}
                x2={m.x}
                y1={b.padTop}
                y2={b.height - b.padBottom}
                stroke={m.color}
                strokeWidth={1.2}
                strokeDasharray="4 4"
              />
              <text
                x={Math.min(b.width - 80, m.x + 4)}
                y={b.padTop + 10 + m.yOffset}
                fill={m.color}
                className="chart-marker-label"
              >
                {m.label}
              </text>
            </g>
          ))}

          {ledger.map((row, idx) => {
            if (row.shortfall <= 1) return null;
            const x = b.padLeft + (idx / Math.max(1, ledger.length - 1)) * innerW;
            return (
              <circle
                key={row.year}
                cx={x}
                cy={b.height - b.padBottom - 5}
                r={3.5}
                fill="#B84A39"
              />
            );
          })}

          {hoverX !== null && (
            <line
              x1={hoverX}
              x2={hoverX}
              y1={b.padTop}
              y2={b.height - b.padBottom}
              stroke="#1E2421"
              strokeWidth={1}
              strokeOpacity={0.45}
            />
          )}

          {xTicks.map((t) => (
            <text
              key={t.idx}
              x={t.x}
              y={b.height - 12}
              textAnchor="middle"
              className="chart-axis-text"
            >
              {t.label}
            </text>
          ))}
        </svg>

        {hovered && (
          <div className="chart-readout">
            <div className="readout-head">
              <strong>
                {hovered.year} • Ages {formatAgeLabel(hovered)} •{' '}
                {hovered.effectiveFilingStatus === 'married_joint' ? 'MFJ' : 'Single'}
              </strong>
              <span className="mono">{formatCurrency(hovered.endingNetWorth)} Net Worth</span>
            </div>
            <div className="readout-grid mono">
              <span>Cash: {formatCompactCurrency(hovered.endingCash)}</span>
              <span>Taxable: {formatCompactCurrency(hovered.endingTaxable)}</span>
              <span>Tax-Def: {formatCompactCurrency(hovered.endingTaxDeferred)}</span>
              <span>Roth: {formatCompactCurrency(hovered.endingRoth)}</span>
              <span>Real Est: {formatCompactCurrency(hovered.endingRealEstate)}</span>
              <span>Debt: {formatCompactCurrency(hovered.endingDebt)}</span>
              {hovered.shortfall > 1 && (
                <span className="text-danger">
                  Shortfall: {formatCurrency(hovered.shortfall)}
                </span>
              )}
            </div>
          </div>
        )}
      </div>
      <div className="sr-only">Max asset scale: {formatCurrency(maxVal)}</div>
    </div>
  );
};

const MUST_SPEND_PALETTE = [
  '#1B4D3E',
  '#356859',
  '#5A8778',
  '#87A99C',
  '#B84A39',
  '#9E624F',
  '#63747C',
  '#7D8F69',
];

const LIKE_SPEND_PALETTE = [
  '#C28E36',
  '#DDA84B',
  '#E7C278',
  '#9C6D1E',
  '#C89E68',
];

export interface BudgetBreakdownChartProps {
  ledger: AnnualLedgerRow[];
  expenses: ExpenseItem[];
  profile: UserProfile;
  generalInflation: number;
}

export const BudgetBreakdownChart: React.FC<BudgetBreakdownChartProps> = ({
  ledger,
  expenses,
  profile,
  generalInflation,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [basis, setBasis] = useState<'nominal' | 'real'>('nominal');
  const b = DEFAULT_BOUNDS;
  const innerW = b.width - b.padLeft - b.padRight;
  const innerH = b.height - b.padTop - b.padBottom;

  const series = useMemo(() => {
    // Group Must Spend first (bottom of stack), then Like to Spend (top of stack)
    const ordered = [
      ...expenses.filter((e) => e.tier === 'must_spend'),
      ...expenses.filter((e) => e.tier === 'like_to_spend'),
    ];
    let mustIdx = 0;
    let likeIdx = 0;
    return ordered.map((exp) => {
      const color =
        exp.tier === 'must_spend'
          ? MUST_SPEND_PALETTE[mustIdx++ % MUST_SPEND_PALETTE.length]
          : LIKE_SPEND_PALETTE[likeIdx++ % LIKE_SPEND_PALETTE.length];
      return {
        id: exp.id,
        name: exp.name,
        tier: exp.tier,
        color,
      };
    });
  }, [expenses]);

  const computed = useMemo(() => {
    const n = ledger.length;
    if (n === 0) return null;

    const deflate = (yearIndex: number) =>
      basis === 'real' ? Math.pow(1 + generalInflation, yearIndex) : 1;

    const yearTotals = ledger.map((row) => {
      const d = deflate(row.yearIndex);
      return (row.mustSpend + row.likeToSpend) / d;
    });

    const maxV = niceMax(Math.max(...yearTotals, 25000) * 1.08);
    const barSlot = innerW / Math.max(1, n);
    const barW = Math.max(3, Math.min(18, barSlot * 0.78));

    const xCenterAt = (i: number) => b.padLeft + (i + 0.5) * barSlot;
    const yAt = (v: number) => b.padTop + innerH - (Math.max(0, v) / maxV) * innerH;

    const bars = ledger.map((row, idx) => {
      const d = deflate(row.yearIndex);
      const x = xCenterAt(idx) - barW / 2;
      let cursor = 0;
      const segments: Array<{
        id: string;
        color: string;
        y: number;
        height: number;
      }> = [];

      for (const s of series) {
        const rawAmt = (row.expenseBreakdown[s.id] ?? 0) / d;
        if (rawAmt <= 0) continue;
        const yTop = yAt(cursor + rawAmt);
        const yBot = yAt(cursor);
        segments.push({
          id: s.id,
          color: s.color,
          y: yTop,
          height: Math.max(0.5, yBot - yTop),
        });
        cursor += rawAmt;
      }

      return { idx, x, segments };
    });

    const yT = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: maxV * t,
      y: yAt(maxV * t),
    }));

    const step = Math.max(1, Math.ceil(n / 8));
    const xT = ledger
      .map((r, i) => ({ label: String(r.year), x: xCenterAt(i), idx: i }))
      .filter((_, i) => i % step === 0 || i === n - 1);

    const ms = buildMilestoneMarkers(profile, n).map((m) => ({
      ...m,
      x: xCenterAt(m.idx),
    }));

    return {
      bars,
      barW,
      barSlot,
      yTicks: yT,
      xTicks: xT,
      markers: ms,
      xCenterAt,
    };
  }, [ledger, series, basis, generalInflation, profile, b.padLeft, b.padTop, innerH, innerW]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!computed || ledger.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * b.width;
    const idx = Math.floor((svgX - b.padLeft) / computed.barSlot);
    if (idx >= 0 && idx < ledger.length) {
      setHoverIdx(idx);
    }
  };

  const hovered = hoverIdx !== null ? ledger[hoverIdx] : null;
  const hoverDeflate =
    hovered && basis === 'real'
      ? Math.pow(1 + generalInflation, hovered.yearIndex)
      : 1;

  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3 className="chart-title">Annual Budget by Spending Category</h3>
          <p className="chart-subtitle">
            {basis === 'nominal'
              ? 'Inflation-adjusted annual spending broken down by every category in Tiered Spending (Must Spend bottom, Like to Spend top)'
              : 'Real spending expressed in today’s dollars (deflated by General CPI; medical costs still grow above CPI)'}
          </p>
        </div>

        <div className="segmented">
          <button
            type="button"
            className={basis === 'nominal' ? 'active' : ''}
            onClick={() => setBasis('nominal')}
          >
            Inflation-Adjusted ($)
          </button>
          <button
            type="button"
            className={basis === 'real' ? 'active' : ''}
            onClick={() => setBasis('real')}
          >
            Today’s Dollars
          </button>
        </div>
      </div>

      <div className="chart-legend budget-legend">
        {series.map((s) => (
          <span key={s.id} className="legend-item">
            <span className="legend-swatch" style={{ background: s.color }} />
            <span>
              {s.name}
              <em className="legend-tier-tag">
                {s.tier === 'must_spend' ? 'Must' : 'Like'}
              </em>
            </span>
          </span>
        ))}
      </div>

      {computed ? (
        <div className="chart-stage">
          <svg
            viewBox={`0 0 ${b.width} ${b.height}`}
            className="chart-svg"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label="Inflation-Adjusted Annual Budget by Category Chart"
          >
            {computed.yTicks.map((t) => (
              <g key={t.val}>
                <line
                  x1={b.padLeft}
                  x2={b.width - b.padRight}
                  y1={t.y}
                  y2={t.y}
                  className="chart-grid-line"
                />
                <text x={b.padLeft - 10} y={t.y + 4} textAnchor="end" className="chart-axis-text">
                  {formatCompactCurrency(t.val)}
                </text>
              </g>
            ))}

            {computed.bars.map((bar) => (
              <g
                key={bar.idx}
                opacity={hoverIdx === null || hoverIdx === bar.idx ? 1 : 0.55}
              >
                {bar.segments.map((seg) => (
                  <rect
                    key={seg.id}
                    x={bar.x}
                    y={seg.y}
                    width={computed.barW}
                    height={seg.height}
                    fill={seg.color}
                    rx={1}
                  />
                ))}
              </g>
            ))}

            {computed.markers.map((m) => (
              <g key={m.label}>
                <line
                  x1={m.x}
                  x2={m.x}
                  y1={b.padTop}
                  y2={b.height - b.padBottom}
                  stroke={m.color}
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
                <text
                  x={Math.min(b.width - 80, m.x + 4)}
                  y={b.padTop + 10 + m.yOffset}
                  fill={m.color}
                  className="chart-marker-label"
                >
                  {m.label}
                </text>
              </g>
            ))}

            {computed.xTicks.map((t) => (
              <text
                key={t.idx}
                x={t.x}
                y={b.height - 12}
                textAnchor="middle"
                className="chart-axis-text"
              >
                {t.label}
              </text>
            ))}
          </svg>

          {hovered && (
            <div className="chart-readout">
              <div className="readout-head">
                <strong>
                  {hovered.year} • Ages {formatAgeLabel(hovered)} •{' '}
                  {hovered.effectiveFilingStatus === 'married_joint' ? 'MFJ' : 'Single'}
                </strong>
                <span className="mono">
                  Total:{' '}
                  {formatCurrency((hovered.mustSpend + hovered.likeToSpend) / hoverDeflate)}{' '}
                  (Must {formatCompactCurrency(hovered.mustSpend / hoverDeflate)} + Like{' '}
                  {formatCompactCurrency(hovered.likeToSpend / hoverDeflate)})
                </span>
              </div>
              <div className="readout-grid mono">
                {series.map((s) => {
                  const val = (hovered.expenseBreakdown[s.id] ?? 0) / hoverDeflate;
                  if (val <= 0) return null;
                  return (
                    <span key={s.id} className="legend-item">
                      <span className="legend-swatch" style={{ background: s.color }} />
                      {s.name}: {formatCurrency(val)}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="chart-placeholder">No expense categories configured.</div>
      )}
    </div>
  );
};

export interface MonteCarloChartProps {
  result: MonteCarloResult | null;
  deterministicLedger: AnnualLedgerRow[];
  profile: UserProfile;
  loading: boolean;
}

export const MonteCarloChart: React.FC<MonteCarloChartProps> = ({
  result,
  deterministicLedger,
  profile,
  loading,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const b = DEFAULT_BOUNDS;
  const innerW = b.width - b.padLeft - b.padRight;
  const innerH = b.height - b.padTop - b.padBottom;

  const computed = useMemo(() => {
    if (!result || result.ages.length === 0) return null;
    const maxV = niceMax(
      Math.max(
        ...result.p90,
        ...deterministicLedger.map((r) => r.endingNetWorth),
        100000,
      ) * 1.05,
    );

    const n = result.ages.length;
    const xAt = (i: number) => b.padLeft + (n <= 1 ? 0 : (i / (n - 1)) * innerW);
    const yAt = (v: number) => b.padTop + innerH - (Math.max(0, v) / maxV) * innerH;

    const pts = (arr: number[]) => arr.map((v, i): [number, number] => [xAt(i), yAt(v)]);

    const band1090 = buildBandPath(pts(result.p90), pts(result.p10));
    const band2575 = buildBandPath(pts(result.p75), pts(result.p25));
    const lineP50 = buildLinePath(pts(result.p50));
    const lineP10 = buildLinePath(pts(result.p10));
    const lineDet = buildLinePath(
      deterministicLedger.slice(0, n).map((r, i): [number, number] => [
        xAt(i),
        yAt(r.endingNetWorth),
      ]),
    );

    const yT = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: maxV * t,
      y: yAt(maxV * t),
    }));

    const step = Math.max(1, Math.ceil(n / 8));
    const xT = result.years
      .map((yr, i) => ({ label: String(yr), x: xAt(i), idx: i }))
      .filter((_, i) => i % step === 0 || i === n - 1);

    const ms = buildMilestoneMarkers(profile, n).map((m) => ({
      ...m,
      x: xAt(m.idx),
    }));

    return {
      band1090,
      band2575,
      lineP50,
      lineP10,
      lineDet,
      yTicks: yT,
      xTicks: xT,
      markers: ms,
    };
  }, [result, deterministicLedger, profile, b.padLeft, b.padTop, innerH, innerW]);

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!result) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * b.width;
    const ratio = (svgX - b.padLeft) / innerW;
    const idx = Math.round(ratio * (result.ages.length - 1));
    if (idx >= 0 && idx < result.ages.length) {
      setHoverIdx(idx);
    }
  };

  const hoverX =
    result && hoverIdx !== null && result.ages.length > 1
      ? b.padLeft + (hoverIdx / (result.ages.length - 1)) * innerW
      : null;

  const hoverRow = hoverIdx !== null ? deterministicLedger[hoverIdx] : null;

  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3 className="chart-title">
            Monte Carlo Stress Test{' '}
            {loading && <span className="pill-subtle">Computing 1,000 trials…</span>}
          </h3>
          <p className="chart-subtitle">
            {result
              ? `${result.trials.toLocaleString()} correlated trials (${result.samplingMethod.replace('_', ' ')}) • ${formatPctPoints(result.chanceOfSuccess)} chance of success`
              : 'Running stochastic net worth percentile bands…'}
          </p>
        </div>
        <div className="chart-legend">
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: 'rgba(27, 77, 62, 0.14)' }} />
            P10–P90
          </span>
          <span className="legend-item">
            <span className="legend-swatch" style={{ background: 'rgba(27, 77, 62, 0.28)' }} />
            P25–P75
          </span>
          <span className="legend-item">
            <span className="legend-line" style={{ background: '#1B4D3E' }} />
            P50 Median
          </span>
          <span className="legend-item">
            <span className="legend-line dashed" style={{ borderColor: '#C28E36' }} />
            Deterministic
          </span>
        </div>
      </div>

      {computed && result ? (
        <div className="chart-stage">
          <svg
            viewBox={`0 0 ${b.width} ${b.height}`}
            className="chart-svg"
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            role="img"
            aria-label="Monte Carlo Percentile Bands Chart"
          >
            {computed.yTicks.map((t) => (
              <g key={t.val}>
                <line
                  x1={b.padLeft}
                  x2={b.width - b.padRight}
                  y1={t.y}
                  y2={t.y}
                  className="chart-grid-line"
                />
                <text x={b.padLeft - 10} y={t.y + 4} textAnchor="end" className="chart-axis-text">
                  {formatCompactCurrency(t.val)}
                </text>
              </g>
            ))}

            <path d={computed.band1090} fill="#1B4D3E" fillOpacity={0.13} />
            <path d={computed.band2575} fill="#1B4D3E" fillOpacity={0.22} />
            <path
              d={computed.lineP10}
              fill="none"
              stroke="#B84A39"
              strokeWidth={1.3}
              strokeOpacity={0.75}
            />
            <path d={computed.lineP50} fill="none" stroke="#1B4D3E" strokeWidth={2.5} />
            <path
              d={computed.lineDet}
              fill="none"
              stroke="#C28E36"
              strokeWidth={1.8}
              strokeDasharray="5 4"
            />

            {computed.markers.map((m) => (
              <g key={m.label}>
                <line
                  x1={m.x}
                  x2={m.x}
                  y1={b.padTop}
                  y2={b.height - b.padBottom}
                  stroke={m.color}
                  strokeWidth={1.2}
                  strokeDasharray="4 4"
                />
                <text
                  x={Math.min(b.width - 80, m.x + 4)}
                  y={b.padTop + 10 + m.yOffset}
                  fill={m.color}
                  className="chart-marker-label"
                >
                  {m.label}
                </text>
              </g>
            ))}

            {hoverX !== null && (
              <line
                x1={hoverX}
                x2={hoverX}
                y1={b.padTop}
                y2={b.height - b.padBottom}
                stroke="#1E2421"
                strokeWidth={1}
                strokeOpacity={0.45}
              />
            )}

            {computed.xTicks.map((t) => (
              <text
                key={t.idx}
                x={t.x}
                y={b.height - 12}
                textAnchor="middle"
                className="chart-axis-text"
              >
                {t.label}
              </text>
            ))}
          </svg>

          {hoverIdx !== null && (
            <div className="chart-readout">
              <div className="readout-head">
                <strong>
                  {result.years[hoverIdx]}
                  {hoverRow ? ` • Ages ${formatAgeLabel(hoverRow)}` : ''}
                </strong>
                <span className="mono">
                  P50 Median: {formatCurrency(result.p50[hoverIdx])}
                </span>
              </div>
              <div className="readout-grid mono">
                <span>P10: {formatCompactCurrency(result.p10[hoverIdx])}</span>
                <span>P25: {formatCompactCurrency(result.p25[hoverIdx])}</span>
                <span>P75: {formatCompactCurrency(result.p75[hoverIdx])}</span>
                <span>P90: {formatCompactCurrency(result.p90[hoverIdx])}</span>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="chart-placeholder">Running Monte Carlo worker…</div>
      )}
    </div>
  );
};

export interface GuardrailSpendingChartProps {
  stats: GuardrailSpendingStats;
  profile: UserProfile;
}

export const GuardrailSpendingChart: React.FC<GuardrailSpendingChartProps> = ({
  stats,
  profile,
}) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const b = { ...DEFAULT_BOUNDS, height: 270 };
  const innerW = b.width - b.padLeft - b.padRight;
  const innerH = b.height - b.padTop - b.padBottom;

  const milestones = useMemo(() => getHouseholdMilestones(profile), [profile]);

  const retiredIndices = useMemo(() => {
    return stats.years
      .map((year, idx) => ({ year, idx }))
      .filter((item) => item.idx >= milestones.fullRetirementIdx);
  }, [stats.years, milestones.fullRetirementIdx]);

  const computed = useMemo(() => {
    if (retiredIndices.length === 0) return null;
    const slice = (arr: number[]) => retiredIndices.map((r) => arr[r.idx]);
    const years = retiredIndices.map((r) => r.year);
    const p10 = slice(stats.p10LikeToSpend);
    const p50 = slice(stats.p50LikeToSpend);
    const p90 = slice(stats.p90LikeToSpend);
    const target = slice(stats.targetLikeToSpend);

    const maxV = niceMax(Math.max(...p90, ...target, 10000) * 1.1);
    const n = years.length;
    const xAt = (i: number) => b.padLeft + (n <= 1 ? 0 : (i / (n - 1)) * innerW);
    const yAt = (v: number) => b.padTop + innerH - (Math.max(0, v) / maxV) * innerH;
    const pts = (arr: number[]) => arr.map((v, i): [number, number] => [xAt(i), yAt(v)]);

    const yT = [0, 0.25, 0.5, 0.75, 1].map((t) => ({
      val: maxV * t,
      y: yAt(maxV * t),
    }));
    const step = Math.max(1, Math.ceil(n / 8));
    const xT = years
      .map((year, i) => ({ year, x: xAt(i), idx: i }))
      .filter((_, i) => i % step === 0 || i === n - 1);

    return {
      years,
      p10,
      p50,
      p90,
      target,
      band1090: buildBandPath(pts(p90), pts(p10)),
      lineP50: buildLinePath(pts(p50)),
      lineTarget: buildLinePath(pts(target)),
      yTicks: yT,
      xTicks: xT,
    };
  }, [retiredIndices, stats, b.padLeft, b.padTop, innerH, innerW]);

  if (!computed) return null;

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * b.width;
    const ratio = (svgX - b.padLeft) / innerW;
    const idx = Math.round(ratio * (computed.years.length - 1));
    if (idx >= 0 && idx < computed.years.length) setHoverIdx(idx);
  };

  return (
    <div className="chart-card">
      <div className="chart-header">
        <div>
          <h3 className="chart-title">Guardrail "Like to Spend" Realization</h3>
          <p className="chart-subtitle">
            P10 / P50 / P90 realized discretionary spending vs. baseline target across full retirement
          </p>
        </div>
        <div className="guardrail-kpi-pills mono">
          <span className="pill-warn">
            Cuts: {stats.pctTrialsWithCut.toFixed(0)}% of trials ({stats.avgCutYears.toFixed(1)} yrs avg)
          </span>
          <span className="pill-good">
            Boosts: {stats.pctTrialsWithBoost.toFixed(0)}% of trials ({stats.avgBoostYears.toFixed(1)} yrs avg)
          </span>
        </div>
      </div>

      <div className="chart-stage">
        <svg
          viewBox={`0 0 ${b.width} ${b.height}`}
          className="chart-svg"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => setHoverIdx(null)}
          role="img"
          aria-label="Guardrail Like to Spend Realization Chart"
        >
          {computed.yTicks.map((t) => (
            <g key={t.val}>
              <line
                x1={b.padLeft}
                x2={b.width - b.padRight}
                y1={t.y}
                y2={t.y}
                className="chart-grid-line"
              />
              <text x={b.padLeft - 10} y={t.y + 4} textAnchor="end" className="chart-axis-text">
                {formatCompactCurrency(t.val)}
              </text>
            </g>
          ))}

          <path d={computed.band1090} fill="#C28E36" fillOpacity={0.22} />
          <path d={computed.lineP50} fill="none" stroke="#9A6B1C" strokeWidth={2.4} />
          <path
            d={computed.lineTarget}
            fill="none"
            stroke="#1B4D3E"
            strokeWidth={1.6}
            strokeDasharray="5 4"
          />

          {computed.xTicks.map((t) => (
            <text
              key={t.idx}
              x={t.x}
              y={b.height - 12}
              textAnchor="middle"
              className="chart-axis-text"
            >
              {t.year}
            </text>
          ))}
        </svg>

        {hoverIdx !== null && (
          <div className="chart-readout">
            <div className="readout-head">
              <strong>Year {computed.years[hoverIdx]}</strong>
              <span className="mono">
                Target: {formatCurrency(computed.target[hoverIdx])}
              </span>
            </div>
            <div className="readout-grid mono">
              <span>P10 Realized: {formatCurrency(computed.p10[hoverIdx])}</span>
              <span>P50 Realized: {formatCurrency(computed.p50[hoverIdx])}</span>
              <span>P90 Realized: {formatCurrency(computed.p90[hoverIdx])}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
