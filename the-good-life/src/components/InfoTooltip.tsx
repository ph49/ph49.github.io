import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export const HELP_COPY = {
  mcSuccess:
    'Percentage of 1,000 correlated stochastic trials with zero lifetime cash shortfall through the second-to-die longevity year.',
  longevityNetWorth:
    'Projected total net worth (liquid portfolio + real estate minus remaining debt) at the final second-to-die simulation year. Shown for Monte Carlo P50 median, deterministic baseline, and P10 stress case.',
  retirementSpend:
    'First full-retirement year annual spending in today’s dollars, split between essential Must Spend and flexible Like to Spend tiers.',
  rothTaxDelta:
    'Difference in total deterministic lifetime taxes (Federal, LTCG, FICA, State, IRMAA) compared to running the exact same plan with Roth conversions disabled. Negative values mean lifetime tax savings.',
  survivorTransition:
    'Under IRC §6013(a)(3) / IRS Pub 559, a couple files Married Filing Jointly (MFJ) in the calendar year of the first death, then switches to Single in all subsequent survivor years—compressing tax brackets, standard deduction, and IRMAA thresholds ("widow’s tax penalty").',
  rmdStartAge:
    'SECURE 2.0 Act Section 107 sets Required Minimum Distribution start age by birth year: 72 (born ≤1950), 73 (1951–1959), or 75 (1960+). Each spouse’s tax-deferred accounts use their own birth year while alive and roll over to the surviving spouse on first death.',
  stepUpBasis:
    'When enabled, deceased-owned taxable accounts receive a 100% cost-basis step-up to market value and joint taxable accounts receive a 50% step-up upon the first spouse’s death, reducing future capital gains taxes.',
  withdrawalOrder:
    'Order in which liquid account buckets are tapped when annual outflows exceed inflows and mandatory RMDs.',
  samplingMethod:
    'Log-Normal (default) models geometric volatility drag without clamping below -100%. Normal uses linear returns clamped at -95%. Fat-Tail Student-t (df=5) stresses extreme crashes. Historical Bootstrap resamples 12–36 month market regimes.',
  ownerTag:
    'Assigns who owns the account, income, or expense. Individual items follow that spouse’s age and alive status; Joint items follow Spouse A’s timeline through second-to-die.',
  costBasis:
    'Original after-tax investment cost. Taxable brokerage withdrawals only trigger capital gains tax on the gain portion: (balance - costBasis) / balance.',
  plannedSaleAge:
    'Optional age (on Spouse A’s timeline) to liquidate this property. Applies IRS Section 121 exclusion ($500k MFJ / $250k Single) before capital gains tax.',
  ficaTaxable:
    'Applies per-earner 6.2% OASDI Social Security tax (capped separately per spouse at $176,100 indexed), 1.45% Medicare, and 0.9% Additional Medicare above $250k MFJ / $200k Single.',
  survivorBenefitPct:
    'For pensions and annuities, percentage of the benefit that continues to the surviving spouse after the owner passes away. Social Security automatically applies the SSA higher-of-two survivor rule.',
  expenseTier:
    'Must Spend covers non-negotiable living, healthcare, and LTC obligations. Like to Spend covers flexible lifestyle goals that Guardrails and Goal-Seek can scale.',
  survivorReductionPct:
    'Percentage reduction applied to this joint expense in survivor years after the first spouse passes away (e.g., 20% lower household food/travel costs for one person).',
  rothMode:
    'Fixed Amount converts a set dollar figure annually post-RMD. Fill Target Bracket fills remaining headroom up to the chosen Federal bracket ceiling under the year’s effective filing status (MFJ vs Single).',
  guardrailBounds:
    'Guyton-Klinger guardrails engage once all alive spouses are retired. If the withdrawal rate exceeds the Upper Guardrail, spending trims; if below the Lower Guardrail, spending boosts (clamped 0.65x–1.50x).',
  guardrailScope:
    'Like to Spend Only protects essential Must Spend obligations while scaling discretionary spending. All Spending scales both tiers proportionally.',
  guardrailNumerator:
    'When checked, scheduled debt payments and prior-year total taxes (including IRMAA) are included alongside living expenses in the annual portfolio withdrawal-rate numerator.',
  goalSeek:
    'Binary-searches the maximum additional annual Like to Spend funded from full retirement through second-to-die longevity at your target Monte Carlo success rate, verified across 1,000 trials.',
  ledgerFiling:
    'Effective Federal filing status for the year: MFJ while both spouses are alive and in the year of first death; automatically switches to Single in subsequent survivor years.',
  ledgerMagi:
    'Modified Adjusted Gross Income (ordinary income + taxable Social Security + realized capital gains). Used with a 2-year lookback to determine Medicare Part B & D IRMAA surcharges.',
  ledgerIrmaa:
    'Medicare Part B & D Income-Related Monthly Adjustment Amount calculated from household MAGI two years prior, scaled by active Medicare enrollees (alive spouses aged 65+) and effective filing status.',
  ledgerDed:
    'Greater of the inflation-indexed Standard Deduction (including age 65+ senior bonus per alive spouse) or Base Itemized Deductions + Mortgage Interest.',
  ledgerGrMult:
    'Active Guyton-Klinger spending multiplier applied to discretionary (or all) spending during full retirement.',
} as const;

export interface InfoTooltipProps {
  text: string;
  label?: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({
  text,
  label = 'More information',
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; above: boolean }>({
    top: 0,
    left: 0,
    above: true,
  });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const tooltipId = useId();

  const updatePosition = () => {
    const el = btnRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const tooltipW = 280;
    const margin = 12;
    const centerX = rect.left + rect.width / 2;
    const clampedLeft = Math.max(
      margin + tooltipW / 2,
      Math.min(window.innerWidth - margin - tooltipW / 2, centerX),
    );
    const showAbove = rect.top > 150;
    setCoords({
      top: showAbove ? rect.top - 8 : rect.bottom + 8,
      left: clampedLeft,
      above: showAbove,
    });
  };

  useEffect(() => {
    if (!open) return;
    updatePosition();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScrollOrResize = () => updatePosition();
    const onDocClick = (e: MouseEvent) => {
      if (btnRef.current && !btnRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScrollOrResize, true);
    window.addEventListener('resize', onScrollOrResize);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, [open]);

  return (
    <span className="info-tooltip-wrap">
      <button
        ref={btnRef}
        type="button"
        className="info-tooltip-trigger"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={() => {
          updatePosition();
          setOpen(true);
        }}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => {
          updatePosition();
          setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          updatePosition();
          setOpen((v) => !v);
        }}
      >
        ?
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            className={`info-tooltip-popover ${coords.above ? 'above' : 'below'}`}
            style={{ top: coords.top, left: coords.left }}
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
};
