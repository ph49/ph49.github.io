const currencyFmt = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

export function formatCurrency(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  return currencyFmt.format(Math.round(value));
}

export function formatSignedCurrency(value: number): string {
  if (!Number.isFinite(value) || Math.round(value) === 0) return '$0';
  const sign = value > 0 ? '+' : '-';
  return `${sign}${currencyFmt.format(Math.abs(Math.round(value)))}`;
}

export function formatCompactCurrency(value: number): string {
  if (!Number.isFinite(value)) return '$0';
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(1)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(0)}k`;
  return `${sign}$${Math.round(abs)}`;
}

export function formatPercent(decimalValue: number, digits = 1): string {
  if (!Number.isFinite(decimalValue)) return '0.0%';
  return `${(decimalValue * 100).toFixed(digits)}%`;
}

export function formatPctPoints(pctValue: number, digits = 1): string {
  if (!Number.isFinite(pctValue)) return '0.0%';
  return `${pctValue.toFixed(digits)}%`;
}
