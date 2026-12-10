import React, { useEffect, useState } from 'react';
import type { EditorSection } from './PlanEditor';

export type WorkspaceTab = 'overview' | 'editor' | 'ledger';

export interface WalkthroughStep {
  id: string;
  title: string;
  body: string;
  tab: WorkspaceTab;
  editorSection?: EditorSection;
  targetSelector: string;
  actionHint: string;
}

export const WALKTHROUGH_STEPS: WalkthroughStep[] = [
  {
    id: 'welcome-kpis',
    title: 'Welcome to the.good.life',
    body: 'A realistic two-income couple sample plan is pre-loaded so you can see how the charts and Monte Carlo engine work. Let’s take a quick tour of the tabs and forms where you’ll replace these defaults with your own household details.',
    tab: 'overview',
    targetSelector: '[data-tour="kpi-ribbon"]',
    actionHint: 'You can skip or dismiss this walkthrough at any time.',
  },
  {
    id: 'profile-spouses',
    title: '1. Enter Both Spouses & Tax Profile',
    body: 'Start in Plan Studio → Profile & Assumptions. Enter each spouse’s current age, retirement age, longevity horizon, state tax rate, and economic preset. Filing status automatically switches from Married Filing Jointly to Single after the year of the first death.',
    tab: 'editor',
    editorSection: 'profile',
    targetSelector: '[data-tour="editor-profile"]',
    actionHint: 'Tip: Hover or click any (?) icon for plain-English explanations.',
  },
  {
    id: 'accounts',
    title: '2. Add Your Accounts & Balances',
    body: 'Enter your real Cash, Taxable Brokerage (including Cost Basis for capital gains), Traditional 401(k)/IRA, Roth, and Real Estate accounts. Tag each account by owner so SECURE 2.0 RMDs and spousal rollovers calculate accurately.',
    tab: 'editor',
    editorSection: 'accounts',
    targetSelector: '[data-tour="editor-accounts"]',
    actionHint: 'Tax-deferred accounts automatically roll over to the surviving spouse.',
  },
  {
    id: 'liabilities',
    title: '3. Enter Mortgages & Debts',
    body: 'Add your mortgage balance, APR, and monthly payment. Interest amortizes monthly and automatically feeds your itemized vs. standard deduction comparison.',
    tab: 'editor',
    editorSection: 'liabilities',
    targetSelector: '[data-tour="editor-liabilities"]',
    actionHint: 'Remove the sample mortgage if your home is already paid off.',
  },
  {
    id: 'incomes',
    title: '4. Configure Two-Income Streams & Social Security',
    body: 'Enter each spouse’s salary, start/end ages, pensions (with optional survivor continuation %), and Social Security claiming ages. FICA caps apply per earner, and after the first death the surviving spouse retains the higher Social Security benefit.',
    tab: 'editor',
    editorSection: 'incomes',
    targetSelector: '[data-tour="editor-incomes"]',
    actionHint: 'Staggered retirement dates are supported automatically.',
  },
  {
    id: 'expenses',
    title: '5. Set Must Spend & Like to Spend Goals',
    body: 'Separate essential Must Spend costs (living, healthcare, Medicare, LTC) from flexible Like to Spend goals (travel, hobbies). Owner-tagged healthcare ends automatically when that spouse passes away, and joint expenses can step down via Survivor Reduction %.',
    tab: 'editor',
    editorSection: 'expenses',
    targetSelector: '[data-tour="editor-expenses"]',
    actionHint: 'Like to Spend items power both Guardrails and Goal-Seek.',
  },
  {
    id: 'strategies',
    title: '6. Explore Roth Conversions & Guardrails',
    body: 'Test bracket-filling Roth conversions (especially valuable during MFJ years before the widow’s tax transition) and Guyton-Klinger withdrawal guardrails that dynamically trim or boost retirement spending.',
    tab: 'editor',
    editorSection: 'strategies',
    targetSelector: '[data-tour="editor-strategies"]',
    actionHint: 'Check the live Lifetime Tax Delta as you toggle conversions.',
  },
  {
    id: 'overview-and-help',
    title: '7. Stress-Test, Goal-Seek & Inspect the Ledger',
    body: 'Return to Overview to run 95% Max Spend Goal-Seek and inspect Monte Carlo bands, or open Full Annual Ledger to see every tax line item and export CSV/JSON. Need a refresher anytime? Click Help / User Guide in the header.',
    tab: 'overview',
    targetSelector: '[data-tour="goalseek-card"]',
    actionHint: 'All data stays 100% local in your browser’s IndexedDB.',
  },
];

export interface GuidedWalkthroughProps {
  active: boolean;
  stepIndex: number;
  onStepChange: (nextIndex: number) => void;
  onNavigate: (tab: WorkspaceTab, editorSection?: EditorSection) => void;
  onDismiss: () => void;
}

export const GuidedWalkthrough: React.FC<GuidedWalkthroughProps> = ({
  active,
  stepIndex,
  onStepChange,
  onNavigate,
  onDismiss,
}) => {
  const step = WALKTHROUGH_STEPS[stepIndex] ?? WALKTHROUGH_STEPS[0];
  const [highlightRect, setHighlightRect] = useState<DOMRect | null>(null);

  // Sync workspace tab & editor sub-section when step changes
  useEffect(() => {
    if (!active) return;
    onNavigate(step.tab, step.editorSection);
  }, [active, step.tab, step.editorSection, onNavigate]);

  // Highlight and scroll target element into view
  useEffect(() => {
    if (!active) {
      setHighlightRect(null);
      return;
    }

    const measure = () => {
      const target = document.querySelector(step.targetSelector);
      if (target) {
        const rect = target.getBoundingClientRect();
        setHighlightRect(rect);
      } else {
        setHighlightRect(null);
      }
    };

    const scrollAndMeasure = () => {
      const target = document.querySelector(step.targetSelector);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
      window.setTimeout(measure, 160);
    };

    const raf = window.requestAnimationFrame(scrollAndMeasure);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [active, step.targetSelector, onDismiss]);

  if (!active) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === WALKTHROUGH_STEPS.length - 1;

  return (
    <>
      {highlightRect && (
        <div
          className="tour-highlight-ring"
          aria-hidden="true"
          style={{
            top: Math.max(4, highlightRect.top - 6),
            left: Math.max(4, highlightRect.left - 6),
            width: Math.min(window.innerWidth - 8, highlightRect.width + 12),
            height: highlightRect.height + 12,
          }}
        />
      )}

      <aside
        className="tour-coachmark"
        role="dialog"
        aria-label={`Guided walkthrough step ${stepIndex + 1} of ${WALKTHROUGH_STEPS.length}`}
      >
        <div className="tour-coachmark-top">
          <span className="tour-progress mono">
            Guided Setup • Step {stepIndex + 1} / {WALKTHROUGH_STEPS.length}
          </span>
          <button
            type="button"
            className="tour-close-btn"
            onClick={onDismiss}
            aria-label="Dismiss guided walkthrough"
          >
            ×
          </button>
        </div>

        <h3 className="tour-title">{step.title}</h3>
        <p className="tour-body">{step.body}</p>
        <p className="tour-hint">{step.actionHint}</p>

        <div className="tour-dots" aria-hidden="true">
          {WALKTHROUGH_STEPS.map((s, idx) => (
            <button
              key={s.id}
              type="button"
              className={`tour-dot ${idx === stepIndex ? 'active' : idx < stepIndex ? 'done' : ''}`}
              onClick={() => onStepChange(idx)}
              aria-label={`Jump to step ${idx + 1}`}
            />
          ))}
        </div>

        <div className="tour-actions">
          <button type="button" className="btn btn-subtle" onClick={onDismiss}>
            Skip Tour
          </button>
          <div className="btn-group">
            {!isFirst && (
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => onStepChange(stepIndex - 1)}
              >
                Back
              </button>
            )}
            {!isLast ? (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onStepChange(stepIndex + 1)}
              >
                Next →
              </button>
            ) : (
              <button type="button" className="btn btn-gold" onClick={onDismiss}>
                Finish &amp; Start Planning
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
