import React, { useEffect, useState } from 'react';

export interface NumericInputProps {
  value: number | undefined;
  onChange: (nextValue: number | undefined) => void;
  scale?: number; // e.g. 100 for decimal percentages stored as 0.05 and displayed as 5
  decimals?: number; // max display decimals when formatting external value
  min?: number; // in display units
  max?: number; // in display units
  allowEmpty?: boolean; // true for optional fields like plannedSaleAge
  placeholder?: string;
  integer?: boolean;
  className?: string;
}

function formatDisplay(
  value: number | undefined,
  scale: number,
  decimals: number,
): string {
  if (value === undefined || !Number.isFinite(value)) return '';
  const scaled = value * scale;
  const rounded = Number(scaled.toFixed(decimals));
  return String(rounded);
}

/**
 * Type-friendly numeric input that never snaps, clamps, or overwrites text while typing.
 * Commits valid in-range numbers live without mutating the text buffer, and only clamps
 * or restores fallback formatting on blur / Enter.
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onChange,
  scale = 1,
  decimals = 3,
  min,
  max,
  allowEmpty = false,
  placeholder,
  integer = false,
  className,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatDisplay(value, scale, decimals));

  useEffect(() => {
    if (!focused) {
      setDraft(formatDisplay(value, scale, decimals));
    }
  }, [value, scale, decimals, focused]);

  const parseRaw = (raw: string): number | null => {
    const cleaned = raw.replace(/[$,%\s,]/g, '').trim();
    if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
      return null;
    }
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed)) return null;
    return integer ? Math.round(parsed) : parsed;
  };

  const clampDisplay = (num: number): number => {
    let n = num;
    if (min !== undefined && n < min) n = min;
    if (max !== undefined && n > max) n = max;
    return n;
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);

    const cleaned = raw.trim();
    if (cleaned === '') {
      if (allowEmpty) {
        onChange(undefined);
      }
      return;
    }

    const parsed = parseRaw(raw);
    if (parsed === null) return;

    // Only propagate live when within bounds; out-of-range typing waits for blur
    const withinMin = min === undefined || parsed >= min;
    const withinMax = max === undefined || parsed <= max;
    if (withinMin && withinMax) {
      onChange(parsed / scale);
    }
  };

  const commitDraft = () => {
    const cleaned = draft.trim();
    if (cleaned === '') {
      if (allowEmpty) {
        onChange(undefined);
        setDraft('');
      } else {
        // Restore current value cleanly if required field left empty
        setDraft(formatDisplay(value, scale, decimals));
      }
      return;
    }

    const parsed = parseRaw(draft);
    if (parsed === null) {
      setDraft(formatDisplay(value, scale, decimals));
      return;
    }

    const clamped = clampDisplay(parsed);
    onChange(clamped / scale);
    setDraft(String(Number(clamped.toFixed(decimals))));
  };

  return (
    <input
      type="text"
      inputMode={integer ? 'numeric' : 'decimal'}
      value={draft}
      placeholder={placeholder}
      className={className ? `mono ${className}` : 'mono'}
      onFocus={() => setFocused(true)}
      onChange={handleChange}
      onBlur={() => {
        setFocused(false);
        commitDraft();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
    />
  );
};
