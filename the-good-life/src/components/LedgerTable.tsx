import React, { useMemo, useState } from 'react';
import type { AnnualLedgerRow } from '../types/plan';
import { formatCurrency } from '../utils/format';
import { HELP_COPY, InfoTooltip } from './InfoTooltip';

export interface LedgerTableProps {
  ledger: AnnualLedgerRow[];
  onExportCsv: () => void;
  primaryName: string;
  spouseName?: string;
}

type LedgerFilter = 'all' | 'retired' | 'survivor' | 'rmd_roth' | 'shortfalls';

export const LedgerTable: React.FC<LedgerTableProps> = ({
  ledger,
  onExportCsv,
  primaryName,
  spouseName,
}) => {
  const [filter, setFilter] = useState<LedgerFilter>('all');

  const hasCouple = ledger.some((r) => r.spouseAge !== null);

  const survivorCount = useMemo(
    () =>
      ledger.filter(
        (r) =>
          r.spouseAge !== null &&
          ((r.primaryAlive && !r.spouseAlive) || (!r.primaryAlive && r.spouseAlive)),
      ).length,
    [ledger],
  );

  const rows = useMemo(() => {
    switch (filter) {
      case 'retired':
        return ledger.filter((r) => r.isRetired);
      case 'survivor':
        return ledger.filter(
          (r) =>
            r.spouseAge !== null &&
            ((r.primaryAlive && !r.spouseAlive) || (!r.primaryAlive && r.spouseAlive)),
        );
      case 'rmd_roth':
        return ledger.filter((r) => r.rmdAmount > 0 || r.rothConversion > 0);
      case 'shortfalls':
        return ledger.filter((r) => r.shortfall > 1);
      case 'all':
      default:
        return ledger;
    }
  }, [ledger, filter]);

  const totals = useMemo(() => {
    return ledger.reduce(
      (acc, r) => ({
        rmd: acc.rmd + r.rmdAmount,
        totalTax: acc.totalTax + r.totalTax,
        irmaa: acc.irmaa + r.irmaaSurcharge,
      }),
      { rmd: 0, totalTax: 0, irmaa: 0 },
    );
  }, [ledger]);

  const shortfallCount = useMemo(
    () => ledger.filter((r) => r.shortfall > 1).length,
    [ledger],
  );

  return (
    <div className="ledger-card">
      <div className="ledger-toolbar">
        <div>
          <h3 className="chart-title">Full Annual Cash Flow &amp; Tax Ledger</h3>
          <p className="chart-subtitle">
            {ledger.length} projected years • Lifetime Taxes:{' '}
            <strong className="mono">{formatCurrency(totals.totalTax)}</strong> • Lifetime IRMAA:{' '}
            <strong className="mono">{formatCurrency(totals.irmaa)}</strong> • Lifetime RMDs:{' '}
            <strong className="mono">{formatCurrency(totals.rmd)}</strong>
          </p>
        </div>

        <div className="ledger-controls">
          <div className="segmented">
            <button
              type="button"
              className={filter === 'all' ? 'active' : ''}
              onClick={() => setFilter('all')}
            >
              All ({ledger.length})
            </button>
            <button
              type="button"
              className={filter === 'retired' ? 'active' : ''}
              onClick={() => setFilter('retired')}
            >
              Retired
            </button>
            {hasCouple && (
              <button
                type="button"
                className={filter === 'survivor' ? 'active' : ''}
                onClick={() => setFilter('survivor')}
              >
                Survivor ({survivorCount})
              </button>
            )}
            <button
              type="button"
              className={filter === 'rmd_roth' ? 'active' : ''}
              onClick={() => setFilter('rmd_roth')}
            >
              RMD &amp; Roth
            </button>
            <button
              type="button"
              className={filter === 'shortfalls' ? 'active' : ''}
              onClick={() => setFilter('shortfalls')}
            >
              Shortfalls ({shortfallCount})
            </button>
          </div>
          <button type="button" className="btn btn-secondary" onClick={onExportCsv}>
            Export CSV
          </button>
        </div>
      </div>

      <div className="table-scroll">
        <table className="ledger-table mono">
          <thead>
            <tr>
              <th className="sticky-col">
                Yr / {hasCouple ? `${primaryName.slice(0, 8)} / ${(spouseName ?? 'B').slice(0, 8)}` : 'Age'}
              </th>
              <th>
                Filing
                <InfoTooltip text={HELP_COPY.ledgerFiling} label="Effective filing status" />
              </th>
              <th>Inflows</th>
              <th>Must Spend</th>
              <th>Like to Spend</th>
              <th>Debt</th>
              <th>
                GR Mult
                <InfoTooltip text={HELP_COPY.ledgerGrMult} label="Guardrail multiplier" />
              </th>
              <th>
                RMD
                <InfoTooltip text={HELP_COPY.rmdStartAge} label="RMD rules" />
              </th>
              <th>Roth Conv</th>
              <th>Fed Ord</th>
              <th>Cap Gains</th>
              <th>FICA</th>
              <th>State</th>
              <th>
                IRMAA
                <InfoTooltip text={HELP_COPY.ledgerIrmaa} label="IRMAA 2-year lookback" />
              </th>
              <th>
                MAGI
                <InfoTooltip text={HELP_COPY.ledgerMagi} label="Modified Adjusted Gross Income" />
              </th>
              <th>
                Ded. Used
                <InfoTooltip text={HELP_COPY.ledgerDed} label="Deduction used" />
              </th>
              <th>Wd: Cash</th>
              <th>Wd: Tax</th>
              <th>Wd: Def</th>
              <th>Wd: Roth</th>
              <th>Shortfall</th>
              <th>End Liquid</th>
              <th>End Net Worth</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={23} className="empty-table-cell">
                  No rows match this filter.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const isSingleSurvivor =
                  hasCouple && r.effectiveFilingStatus === 'single';
                const ageCell = hasCouple
                  ? `${r.primaryAlive ? r.primaryAge : '†'} / ${
                      r.spouseAlive && r.spouseAge !== null ? r.spouseAge : '†'
                    }`
                  : `${r.primaryAge}`;
                return (
                  <tr
                    key={r.year}
                    className={
                      r.shortfall > 1
                        ? 'row-shortfall'
                        : isSingleSurvivor
                          ? 'row-survivor'
                          : r.isRetired
                            ? 'row-retired'
                            : ''
                    }
                  >
                    <td className="sticky-col">
                      <strong>{r.year}</strong>
                      <span className="muted-yr"> ({ageCell})</span>
                    </td>
                    <td>
                      <span
                        className={
                          r.effectiveFilingStatus === 'married_joint'
                            ? 'filing-pill filing-mfj'
                            : 'filing-pill filing-single'
                        }
                      >
                        {r.effectiveFilingStatus === 'married_joint'
                          ? 'MFJ'
                          : r.effectiveFilingStatus === 'head_of_household'
                            ? 'HOH'
                            : 'Single'}
                      </span>
                    </td>
                    <td>{formatCurrency(r.inflows)}</td>
                    <td>{formatCurrency(r.mustSpend)}</td>
                    <td>{formatCurrency(r.likeToSpend)}</td>
                    <td>{formatCurrency(r.debtPayments)}</td>
                    <td
                      className={
                        r.guardrailAction === 'cut'
                          ? 'text-danger'
                          : r.guardrailAction === 'boost'
                            ? 'text-emerald'
                            : ''
                      }
                    >
                      {r.guardrailMultiplier.toFixed(2)}x
                    </td>
                    <td>{r.rmdAmount > 0 ? formatCurrency(r.rmdAmount) : '—'}</td>
                    <td className={r.rothConversion > 0 ? 'text-gold' : ''}>
                      {r.rothConversion > 0 ? formatCurrency(r.rothConversion) : '—'}
                    </td>
                    <td>{formatCurrency(r.federalOrdinaryTax)}</td>
                    <td>{r.capitalGainsTax > 0 ? formatCurrency(r.capitalGainsTax) : '—'}</td>
                    <td>{r.ficaTax > 0 ? formatCurrency(r.ficaTax) : '—'}</td>
                    <td>{formatCurrency(r.stateTax)}</td>
                    <td className={r.irmaaSurcharge > 0 ? 'text-danger' : ''}>
                      {r.irmaaSurcharge > 0 ? formatCurrency(r.irmaaSurcharge) : '—'}
                    </td>
                    <td>{formatCurrency(r.magi)}</td>
                    <td>{formatCurrency(r.deductionUsed)}</td>
                    <td>{r.withdrawals.cash > 0 ? formatCurrency(r.withdrawals.cash) : '—'}</td>
                    <td>{r.withdrawals.taxable > 0 ? formatCurrency(r.withdrawals.taxable) : '—'}</td>
                    <td>
                      {r.withdrawals.taxDeferred > 0
                        ? formatCurrency(r.withdrawals.taxDeferred)
                        : '—'}
                    </td>
                    <td>{r.withdrawals.roth > 0 ? formatCurrency(r.withdrawals.roth) : '—'}</td>
                    <td className={r.shortfall > 1 ? 'text-danger strong' : ''}>
                      {r.shortfall > 1 ? formatCurrency(r.shortfall) : '—'}
                    </td>
                    <td>{formatCurrency(r.endingLiquidPortfolio)}</td>
                    <td className="strong">{formatCurrency(r.endingNetWorth)}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};
