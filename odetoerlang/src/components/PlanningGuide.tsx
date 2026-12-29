import { useState } from 'react';

type GuideDestination = 'import' | 'historical' | 'calculator';

interface PlanningGuideProps {
  mode: 'simple' | 'advanced';
  activeTab: string;
  onNavigate: (destination: GuideDestination) => void;
}

type GuideStep = {
  id: GuideDestination;
  number: number;
  label: string;
  title: string;
  body: string;
  action: string;
};

const GUIDE_STEPS: GuideStep[] = [
  {
    id: 'import',
    number: 1,
    label: 'Import',
    title: 'Bring in your demand history',
    body: 'Upload a CSV or paste rows from Excel. Map Date, Volume and AHT first; add Interval Start if you have it, because the calculator works per interval.',
    action: 'Import data',
  },
  {
    id: 'historical',
    number: 2,
    label: 'Forecast',
    title: 'Choose a forecast you can defend',
    body: 'We test suitable models on unseen history and show the winner, its error and its uncertainty range.',
    action: 'Review forecast',
  },
  {
    id: 'calculator',
    number: 3,
    label: 'Staff',
    title: 'Turn demand into a staffing decision',
    body: 'Apply the forecast, confirm your service target and shrinkage, then use the required agents and FTE.',
    action: 'Open staffing calculator',
  },
];

/**
 * A deliberately small, non-modal guide. It is available whenever someone
 * needs it, but never interrupts calculation or data entry.
 */
export default function PlanningGuide({ mode, activeTab, onNavigate }: PlanningGuideProps) {
  const [open, setOpen] = useState(false);
  // -1 on the front page and on screens that aren't one of the steps.
  const reached = mode === 'simple' ? -1 : GUIDE_STEPS.findIndex(guideStep => guideStep.id === activeTab);
  const stepIndex = Math.max(reached, 0);
  const step = GUIDE_STEPS[stepIndex]!;
  const nextStep = GUIDE_STEPS[Math.min(reached + 1, GUIDE_STEPS.length - 1)]!;
  const sitsAboveStickyResults = mode === 'advanced' && activeTab === 'calculator';

  return (
    <div className={`fixed right-4 z-30 sm:bottom-6 sm:right-6 ${sitsAboveStickyResults ? 'bottom-[76px]' : 'bottom-4'}`}>
      {open && (
        <section
          aria-label="Planning guide"
          className="mb-3 max-h-[calc(100dvh-10rem)] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-cyan/30 bg-bg-surface p-4 shadow-2xl"
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-2xs font-bold uppercase tracking-[0.18em] text-cyan">Planning guide</p>
              <h2 className="mt-1 text-lg font-bold text-text-primary">{step.title}</h2>
            </div>
            <button
              type="button"
              aria-label="Close planning guide"
              onClick={() => setOpen(false)}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded text-text-muted hover:bg-bg-hover hover:text-text-primary"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>

          <ol className="mt-4 grid grid-cols-3 gap-2" aria-label="Planning progress">
            {GUIDE_STEPS.map((guideStep, index) => {
              const isCurrent = index === stepIndex;
              const isComplete = index <= reached;
              return (
                <li key={guideStep.id}>
                  <button
                    type="button"
                    onClick={() => onNavigate(guideStep.id)}
                    className={`min-h-[44px] w-full rounded-lg border px-2 py-2 text-left transition-colors ${
                      isCurrent
                        ? 'border-cyan bg-cyan/10 text-text-primary'
                        : isComplete
                          ? 'border-green/30 bg-green/5 text-text-secondary'
                          : 'border-border-subtle bg-bg-base text-text-muted hover:border-cyan/40'
                    }`}
                  >
                    <span className="block text-2xs font-bold">{guideStep.number}. {guideStep.label}</span>
                  </button>
                </li>
              );
            })}
          </ol>

          <p className="mt-4 text-sm leading-6 text-text-secondary">{step.body}</p>

          <button
            type="button"
            onClick={() => {
              onNavigate(nextStep.id);
              setOpen(false);
            }}
            className="mt-4 min-h-[44px] w-full rounded-lg bg-cyan px-4 py-2.5 text-sm font-bold text-bg-base shadow-glow-cyan transition-colors hover:bg-cyan/90"
          >
            {nextStep.action}
          </button>
          <p className="mt-3 text-center text-2xs text-text-muted">You can reopen this guide whenever you need it.</p>
        </section>
      )}

      <button
        type="button"
        aria-label="Open planning guide"
        aria-expanded={open}
        onClick={() => setOpen(value => !value)}
        className="ml-auto flex min-h-[44px] items-center gap-2 rounded-full border border-cyan/50 bg-bg-surface px-4 py-3 text-sm font-bold text-text-primary shadow-lg transition-all hover:border-cyan hover:bg-bg-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan"
      >
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan text-xs font-black text-bg-base">?</span>
        <span className="hidden sm:inline">Guide me</span>
      </button>
    </div>
  );
}
