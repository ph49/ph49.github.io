import React from 'react';
import { AnnualLedgerRow } from '../types/plan';

function usd(v: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(v);
}

export const LedgerTable: React.FC<{ rows: AnnualLedgerRow[] }> = ({ rows }) => {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Age (Year)</th>
            <th>Inflows</th>
            <th>Must Spend</th>
            <th>Like Spend</th>
            <th>Debt Pmt</th>
            <th>RMD</th>
            <th>Roth Conv</th>
            <th>Fed Tax</th>
            <th>Cap Gains</th>
            <th>FICA</th>
            <th>State Tax</th>
            <th>IRMAA</th>
            <th>Withdrawals</th>
            <th>Shortfall</th>
            <th>Liquid Portfolio</th>
            <th>Net Worth</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.age}
              className={r.shortfall > 1 ? 'shortfall-row' : undefined}
            >
              <td>
                <strong>{r.age}</strong> ({r.year})
              </td>
              <td>{usd(r.totalInflows)}</td>
              <td>{usd(r.mustSpend)}</td>
              <td>{usd(r.likeToSpend)}</td>
              <td>{usd(r.debtPayments)}</td>
              <td>{usd(r.rmdAmount)}</td>
              <td>{r.rothConversion > 1 ? usd(r.rothConversion) : '—'}</td>
              <td>{usd(r.federalOrdinaryTax)}</td>
              <td>{usd(r.capitalGainsTax)}</td>
              <td>{usd(r.ficaTax)}</td>
              <td>{usd(r.stateTax)}</td>
              <td>{usd(r.irmaaSurcharge)}</td>
              <td>{usd(r.totalWithdrawals)}</td>
              <td className={r.shortfall > 1 ? 'text-danger' : undefined}>
                {r.shortfall > 1 ? usd(r.shortfall) : '—'}
              </td>
              <td>{usd(r.totalLiquidPortfolio)}</td>
              <td>
                <strong>{usd(r.netWorth)}</strong>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};
