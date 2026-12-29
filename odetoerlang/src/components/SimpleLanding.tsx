import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { useCalculatorStore } from '../store/calculatorStore';
import { NumberInput } from './ui/NumberInput';
import { CwfLogo } from './ui/CwfLogo';
import type { CalculationInputs, ErlangVariant } from '../types';

interface SimpleLandingProps {
  onOpenAdvanced: () => void;
  onOpenForecast?: () => void;
}

type Preset = {
  label: string;
  summary: string;
  volume: number;
  intervalMinutes: number;
  aht: number;
  targetSLPercent: number;
  thresholdSeconds: number;
  shrinkagePercent: number;
  maxOccupancy: number;
};

type InfoTipProps = {
  label: string;
  body: string;
};

type NumberFieldProps = {
  label: string;
  hint: string;
  tip?: string | undefined;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (nextValue: number) => void;
  error?: string | undefined;
};

type MetricTileProps = {
  label: string;
  value: string;
  note: string;
};

type PillProps = {
  active: boolean;
  label: string;
  onClick: () => void;
};

type StepBadgeProps = {
  n: number;
  title: string;
};

const presets: Preset[] = [
  {
    label: 'Small team',
    summary: '80 contacts in 30 mins',
    volume: 80,
    intervalMinutes: 30,
    aht: 210,
    targetSLPercent: 80,
    thresholdSeconds: 20,
    shrinkagePercent: 25,
    maxOccupancy: 90,
  },
  {
    label: 'Typical queue',
    summary: '180 contacts in 30 mins',
    volume: 180,
    intervalMinutes: 30,
    aht: 260,
    targetSLPercent: 80,
    thresholdSeconds: 20,
    shrinkagePercent: 30,
    maxOccupancy: 85,
  },
  {
    label: 'Busy hour',
    summary: '320 contacts in 60 mins',
    volume: 320,
    intervalMinutes: 60,
    aht: 320,
    targetSLPercent: 85,
    thresholdSeconds: 30,
    shrinkagePercent: 32,
    maxOccupancy: 82,
  },
];

const intervalOptions = [15, 30, 60];

const queueMethods: Array<{ value: ErlangVariant; label: string; description: string; method: string }> = [
  {
    value: 'C',
    label: 'Customers wait in a queue',
    description: 'Best for a standard contact queue where customers usually stay until answered.',
    method: 'Queue model',
  },
  {
    value: 'A',
    label: 'Customers may abandon',
    description: 'Use when callers leave after waiting and you know their typical patience.',
    method: 'Abandonment model',
  },
  {
    value: 'B',
    label: 'No queue is available',
    description: 'Use for fixed-capacity services where a blocked contact cannot wait.',
    method: 'Loss model',
  },
];

// Matches store DEFAULT_INPUTS exactly. If the persisted state still matches
// these defaults, the user has never touched the form and we apply the
// beginner-friendly "Start here" preset automatically.
const STORE_DEFAULT_FINGERPRINT = {
  volume: 100,
  aht: 240,
  intervalMinutes: 30,
  targetSLPercent: 80,
  thresholdSeconds: 20,
  shrinkagePercent: 25,
  maxOccupancy: 90,
} as const;

function isPristineDefault(inputs: CalculationInputs): boolean {
  return (
    inputs.volume === STORE_DEFAULT_FINGERPRINT.volume &&
    inputs.aht === STORE_DEFAULT_FINGERPRINT.aht &&
    inputs.intervalMinutes === STORE_DEFAULT_FINGERPRINT.intervalMinutes &&
    inputs.targetSLPercent === STORE_DEFAULT_FINGERPRINT.targetSLPercent &&
    inputs.thresholdSeconds === STORE_DEFAULT_FINGERPRINT.thresholdSeconds &&
    inputs.shrinkagePercent === STORE_DEFAULT_FINGERPRINT.shrinkagePercent &&
    inputs.maxOccupancy === STORE_DEFAULT_FINGERPRINT.maxOccupancy
  );
}

function InfoTip({ label, body }: InfoTipProps): ReactElement {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  const wrapperRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (event: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <span ref={wrapperRef} className="relative inline-flex">
      <button
        type="button"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        onClick={() => setOpen((v) => !v)}
        onBlur={(event) => {
          if (!wrapperRef.current?.contains(event.relatedTarget as Node)) {
            setOpen(false);
          }
        }}
        className="ml-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full border border-border-subtle bg-bg-base text-2xs font-bold leading-none text-text-secondary transition-colors hover:border-cyan/60 hover:text-cyan focus:outline-none focus-visible:ring-2 focus-visible:ring-cyan/50"
      >
        i
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          className="absolute left-1/2 top-6 z-20 w-64 -translate-x-1/2 rounded-xl border border-border-subtle bg-bg-surface px-3 py-2 text-xs leading-relaxed text-text-secondary shadow-lg"
        >
          {body}
        </span>
      )}
    </span>
  );
}

function NumberField({
  label,
  hint,
  tip,
  min,
  max,
  step,
  value,
  onChange,
  error,
}: NumberFieldProps): ReactElement {
  return (
    <label className="space-y-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex items-baseline text-sm font-semibold text-text-primary">
          {label}
          {tip && <InfoTip label={label} body={tip} />}
        </span>
        <span className="text-2xs uppercase tracking-[0.18em] text-text-muted">{hint}</span>
      </div>
      <NumberInput
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : ''}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          if (Number.isFinite(parsed)) {
            onChange(parsed);
          }
        }}
        className={`w-full rounded-xl border px-4 py-3 text-base font-semibold text-text-primary ${
          error
            ? 'border-red/50 bg-red/5 focus:border-red focus:ring-red/20'
            : 'border-border-subtle bg-bg-base'
        }`}
        containerClassName="gap-3"
      />
      <div className="min-h-4 text-2xs text-text-muted">{error ?? ' '}</div>
    </label>
  );
}

function MetricTile({
  label,
  value,
  note,
}: MetricTileProps): ReactElement {
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-base p-4">
      <p className="text-2xs uppercase tracking-[0.2em] text-text-muted">{label}</p>
      <p className="mt-2 text-2xl font-black tracking-tight text-text-primary">{value}</p>
      <p className="mt-1 text-xs text-text-secondary">{note}</p>
    </div>
  );
}

function Pill({
  active,
  label,
  onClick,
}: PillProps): ReactElement {
  return (
    <button
      onClick={onClick}
      className={`rounded-full border px-4 py-2 text-xs font-semibold transition-colors ${
        active
          ? 'border-cyan bg-cyan text-bg-base shadow-glow-cyan'
          : 'border-border-subtle bg-bg-base text-text-secondary hover:border-cyan/40 hover:text-text-primary'
      }`}
    >
      {label}
    </button>
  );
}

function StepBadge({ n, title }: StepBadgeProps): ReactElement {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cyan text-xs font-black text-bg-base shadow-glow-cyan">
        {n}
      </span>
      <p className="text-sm font-semibold uppercase tracking-[0.16em] text-text-primary">{title}</p>
    </div>
  );
}

function formatWholeNumber(value: number | null | undefined): string {
  return Math.max(0, Math.round(value ?? 0)).toLocaleString();
}

function formatDecimal(value: number | null | undefined): string {
  return (value ?? 0).toFixed(2);
}

function formatSeconds(value: number | null | undefined): string {
  const safeValue = Math.max(0, Math.round(value ?? 0));
  return `${safeValue}s`;
}

function getResultNarrative(canAchieveTarget: boolean | undefined): string {
  if (canAchieveTarget === undefined) {
    return 'Calculating staffing from the current inputs…';
  }

  if (canAchieveTarget) {
    return 'Target service level is achievable with the calculated staffing.';
  }

  return 'The engine had to trade off target service and occupancy constraints.';
}

function fieldError(
  errors: Array<{ field: keyof CalculationInputs; message: string }>,
  field: keyof CalculationInputs
): string | undefined {
  return errors.find((error) => error.field === field)?.message;
}

const tooltips = {
  volume:
    'How many contacts (calls, chats, etc.) arrive in this interval. Use a forecast for a single 15/30/60-minute period — not the daily total.',
  aht: 'Average Handle Time: how long an agent typically spends per contact, including talk time and after-call work. Counted in seconds.',
  serviceLevel:
    'The percentage of contacts you want answered within the answer-time target. Industry default is 80% answered in 20s.',
  thresholdSeconds:
    'The "by when" half of your service-level promise. Pairs with the % above (e.g. 80% answered within 20 seconds).',
  shrinkage:
    'Paid time agents are NOT taking contacts — breaks, training, meetings, sick days. Most centres run 25-35%. This is what turns "agents on the phones" into "people on payroll".',
  maxOccupancy:
    'A safety cap. If utilisation goes above this, the model adds more agents to prevent burnout. 85-90% is typical.',
  averagePatience:
    'How long customers typically wait before leaving the queue. Only needed when customers can abandon.',
} as const;

function SimpleLanding({ onOpenAdvanced, onOpenForecast }: SimpleLandingProps): ReactElement {
  const inputs = useCalculatorStore((state) => state.inputs);
  const results = useCalculatorStore((state) => state.results);
  const validation = useCalculatorStore((state) => state.validation);
  const setInput = useCalculatorStore((state) => state.setInput);

  function applyPreset(preset: Preset): void {
    setInput('volume', preset.volume);
    setInput('intervalMinutes', preset.intervalMinutes);
    setInput('aht', preset.aht);
    setInput('targetSLPercent', preset.targetSLPercent);
    setInput('thresholdSeconds', preset.thresholdSeconds);
    setInput('shrinkagePercent', preset.shrinkagePercent);
    setInput('maxOccupancy', preset.maxOccupancy);
    setInput('solveFor', 'agents');
    setInput('concurrency', 1);
  }

  const mountedRef = useRef(false);
  useEffect(() => {
    // Guard against React 18 StrictMode dev double-invoke: the captured
    // `inputs` reflects pre-write state, so a naive re-run would re-detect
    // the defaults and re-apply the preset after the first run already
    // changed them. Read fresh state to make the decision.
    if (mountedRef.current) return;
    mountedRef.current = true;

    const state = useCalculatorStore.getState();
    state.setInput('solveFor', 'agents');
    state.setInput('concurrency', 1);
    if (isPristineDefault(state.inputs)) {
      applyPreset(presets[0]!);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resultNarrative = getResultNarrative(results?.canAchieveTarget);

  const agentsValue = Math.max(0, Math.round(results?.requiredAgents ?? 0));
  const fteValue = Math.max(0, Math.round(results?.totalFTE ?? 0));

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-border-subtle bg-bg-surface">
        <div className="grid lg:grid-cols-[1.2fr_0.8fr]">
          <div className="flex flex-col justify-center p-6 sm:p-10 lg:p-12">
            <div className="border-l-2 border-cyan pl-4">
              <p className="text-2xs font-semibold uppercase tracking-[0.26em] text-cyan">Forecast &amp; Staffing Planner</p>
              <h2 className="mt-4 max-w-3xl text-3xl font-black tracking-[-0.035em] text-text-primary sm:text-5xl">
                Plan staffing from your demand.
              </h2>
              <p className="mt-4 max-w-2xl text-sm leading-6 text-text-secondary sm:text-base">
                Test forecasts against your own history, apply the winner to staffing, or calculate a single interval when demand is already known.
              </p>
            </div>

            <p className="mt-5 flex items-center gap-2 text-xs text-text-secondary">
              <span className="h-2 w-2 rounded-full bg-cyan" aria-hidden="true" />
              Browser-only. No login. Your data stays local.
            </p>

            {onOpenForecast && (
              <button
                onClick={onOpenForecast}
                className="group mt-6 flex min-h-[64px] max-w-xl items-center justify-between gap-5 bg-cyan px-5 py-4 text-left text-bg-base shadow-glow-cyan transition-colors hover:bg-cyan/90"
              >
                <span>
                  <span className="block text-sm font-bold">Import data and build a forecast</span>
                  <span className="mt-1 block text-xs leading-5 text-bg-base/75">
                    Upload a CSV or paste from Excel. We’ll check the data and compare suitable forecast methods.
                  </span>
                </span>
                <span className="text-xl transition-transform group-hover:translate-x-1" aria-hidden="true">→</span>
              </button>
            )}
          </div>

          <div className="relative flex min-h-[280px] flex-col justify-center overflow-hidden border-t border-border-subtle bg-bg-base p-6 lg:border-l lg:border-t-0">
            <CwfLogo
              size={320}
              className="pointer-events-none absolute -right-14 top-1/2 -translate-y-1/2 opacity-30"
              role="presentation"
              aria-label={undefined}
              aria-hidden="true"
            />
            <div className="relative">
              <p className="text-2xs font-semibold uppercase tracking-[0.24em] text-cyan">Required now</p>
              <div className="mt-2 flex items-end gap-3">
                <span className="text-7xl font-black leading-none tracking-[-0.08em] text-text-primary tabular-nums">
                  {results ? formatWholeNumber(results.requiredAgents) : '—'}
                </span>
                <span className="pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-text-secondary">Agents</span>
              </div>
              <p className="mt-3 max-w-xs text-xs leading-5 text-text-secondary">
                Needed in each {inputs.intervalMinutes}-minute period to meet the current target.
              </p>
              <div className="mt-7 grid grid-cols-2 border-t border-border-subtle pt-4">
                <div>
                  <p className="text-2xs uppercase tracking-[0.18em] text-text-muted">FTE</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-text-primary">
                    {results ? formatWholeNumber(results.totalFTE) : '—'}
                  </p>
                </div>
                <div className="border-l border-border-subtle pl-4">
                  <p className="text-2xs uppercase tracking-[0.18em] text-text-muted">Workload</p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-text-primary">
                    {results ? formatDecimal(results.trafficIntensity) : '—'}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="border-t border-border-subtle bg-bg-base/60 p-4 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-text-primary">Try an example</p>
              <p className="hidden text-xs text-text-muted sm:block">Use these as an optional quick starting point.</p>
            </div>
            <span className="text-2xs uppercase tracking-[0.18em] text-text-muted">Optional</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            {presets.map((preset) => (
              <button
                key={preset.label}
                onClick={() => applyPreset(preset)}
                className="min-h-[56px] border border-border-subtle bg-bg-surface px-3 py-2 text-left transition-colors hover:border-cyan/50 hover:bg-bg-hover"
              >
                <span className="block text-xs font-semibold text-text-primary sm:text-sm">{preset.label}</span>
                <span className="mt-1 hidden text-2xs uppercase tracking-[0.12em] text-text-muted sm:block">{preset.summary}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-5 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="rounded-2xl border border-border-subtle bg-bg-surface p-5 sm:p-6">
          <div className="flex flex-col gap-4 border-b border-border-muted pb-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-2xs uppercase tracking-[0.2em] text-text-muted">Staffing inputs</p>
              <h3 className="mt-2 text-2xl font-bold tracking-tight text-text-primary">Quick staffing estimate</h3>
              <p className="mt-2 max-w-2xl text-sm text-text-secondary">
                Start with volume and handle time. Choose the queue behaviour only when it matters;
                targets and availability assumptions have sensible defaults.
              </p>
            </div>
            <button
              onClick={onOpenAdvanced}
              className="min-h-[44px] rounded-lg border border-cyan/50 px-5 py-3 text-sm font-bold text-cyan transition-colors hover:bg-cyan hover:text-bg-base"
            >
              Open advanced planner
            </button>
          </div>

          <div className="mt-6 space-y-7">
            <div className="space-y-4">
              <StepBadge n={1} title="How many contacts?" />
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border-subtle bg-bg-base/50 px-4 py-3">
                <span className="text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">
                  Interval length
                </span>
                <div className="flex flex-wrap gap-2">
                  {intervalOptions.map((minutes) => (
                    <Pill
                      key={minutes}
                      active={inputs.intervalMinutes === minutes}
                      label={`${minutes} min`}
                      onClick={() => setInput('intervalMinutes', minutes)}
                    />
                  ))}
                </div>
              </div>

              <NumberField
                label={`Contacts arriving in ${inputs.intervalMinutes} minutes`}
                hint="Volume"
                tip={tooltips.volume}
                min={0}
                max={5000}
                step={1}
                value={inputs.volume}
                onChange={(value) => setInput('volume', value)}
                error={fieldError(validation.errors, 'volume')}
              />

              <NumberField
                label="Average handle time"
                hint="Seconds"
                tip={tooltips.aht}
                min={1}
                max={3600}
                step={1}
                value={inputs.aht}
                onChange={(value) => setInput('aht', value)}
                error={fieldError(validation.errors, 'aht')}
              />
            </div>

            <div className="space-y-4">
              <StepBadge n={2} title="How fast do you need to answer?" />
              <div className="grid gap-4 sm:grid-cols-2">
                <NumberField
                  label="Service level target"
                  hint="Percent"
                  tip={tooltips.serviceLevel}
                  min={1}
                  max={99}
                  step={1}
                  value={inputs.targetSLPercent}
                  onChange={(value) => setInput('targetSLPercent', value)}
                  error={fieldError(validation.errors, 'targetSLPercent')}
                />

                <NumberField
                  label="Answer time target"
                  hint="Seconds"
                  tip={tooltips.thresholdSeconds}
                  min={1}
                  max={600}
                  step={1}
                  value={inputs.thresholdSeconds}
                  onChange={(value) => setInput('thresholdSeconds', value)}
                  error={fieldError(validation.errors, 'thresholdSeconds')}
                />
              </div>
            </div>

            <div className="space-y-4">
              <StepBadge n={3} title="Who's actually available?" />
              <details className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-base">
                <summary className="cursor-pointer px-4 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">
                  How does this queue behave?
                </summary>
                <div className="space-y-3 border-t border-border-muted px-4 py-4">
                  <p className="text-xs leading-5 text-text-secondary">
                    Pick the behaviour that best matches reality. The planner uses the appropriate queueing method underneath.
                  </p>
                  <div className="grid gap-2">
                    {queueMethods.map((method) => (
                      <button
                        key={method.value}
                        type="button"
                        aria-pressed={inputs.model === method.value}
                        onClick={() => setInput('model', method.value)}
                        className={`rounded-xl border p-3 text-left transition-colors ${
                          inputs.model === method.value
                            ? 'border-cyan bg-cyan/10 shadow-glow-cyan'
                            : 'border-border-subtle bg-bg-surface hover:border-cyan/40'
                        }`}
                      >
                        <span className="block text-sm font-semibold text-text-primary">{method.label}</span>
                        <span className="mt-1 block text-xs leading-5 text-text-secondary">{method.description}</span>
                        <span className="mt-2 block text-2xs uppercase tracking-[0.15em] text-text-muted">{method.method}</span>
                      </button>
                    ))}
                  </div>
                  {inputs.model === 'A' && (
                    <NumberField
                      label="Typical customer patience"
                      hint="Seconds"
                      tip={tooltips.averagePatience}
                      min={1}
                      max={3600}
                      step={1}
                      value={inputs.averagePatience}
                      onChange={(value) => setInput('averagePatience', value)}
                      error={fieldError(validation.errors, 'averagePatience')}
                    />
                  )}
                </div>
              </details>
              <details open className="overflow-hidden rounded-2xl border border-border-subtle bg-bg-base">
                <summary className="cursor-pointer px-4 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">
                  Staffing assumptions
                </summary>
                <div className="grid gap-4 border-t border-border-muted px-4 py-4 sm:grid-cols-2">
                  <NumberField
                    label="Shrinkage"
                    hint="Percent"
                    tip={tooltips.shrinkage}
                    min={0}
                    max={95}
                    step={1}
                    value={inputs.shrinkagePercent}
                    onChange={(value) => setInput('shrinkagePercent', value)}
                    error={fieldError(validation.errors, 'shrinkagePercent')}
                  />

                  <NumberField
                    label="Maximum occupancy"
                    hint="Percent"
                    tip={tooltips.maxOccupancy}
                    min={50}
                    max={99}
                    step={1}
                    value={inputs.maxOccupancy}
                    onChange={(value) => setInput('maxOccupancy', value)}
                    error={fieldError(validation.errors, 'maxOccupancy')}
                  />
                </div>
              </details>
            </div>

            {!validation.valid && (
              <div className="rounded-2xl border border-red/30 bg-red/10 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-red">Check inputs</p>
                <p className="mt-1 text-sm text-text-secondary">{validation.errors[0]?.message}</p>
              </div>
            )}

            <details className="rounded-2xl border border-border-subtle bg-bg-base">
              <summary className="cursor-pointer px-4 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-text-secondary">
                What do these terms mean?
              </summary>
              <dl className="space-y-3 border-t border-border-muted px-4 py-4 text-sm text-text-secondary">
                <div>
                  <dt className="font-semibold text-text-primary">Erlang C</dt>
                  <dd>The classic queueing formula for call centres: assumes callers wait in a queue rather than hang up. The math behind the agent number.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-text-primary">AHT (Average Handle Time)</dt>
                  <dd>Talk time plus after-call work, per contact. The single biggest lever on staffing — a 30-second AHT bump can add several agents.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-text-primary">Service Level</dt>
                  <dd>"% of contacts answered within N seconds." Always quoted as a pair: 80/20 means 80% answered within 20s.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-text-primary">Occupancy</dt>
                  <dd>What share of logged-in time an agent is actually handling contacts. Above ~90% sustained, burnout and errors climb sharply.</dd>
                </div>
                <div>
                  <dt className="font-semibold text-text-primary">Shrinkage</dt>
                  <dd>Paid time agents aren't on contacts: breaks, training, sick days, meetings. Typical 25-35%. Drives the gap between "agents needed" and "people to hire".</dd>
                </div>
                <div>
                  <dt className="font-semibold text-text-primary">FTE (Full-Time Equivalent)</dt>
                  <dd>Headcount you actually pay for, after adding shrinkage and converting part-timers to full-time units. Always &gt; agents-on-the-floor.</dd>
                </div>
              </dl>
            </details>
          </div>
        </div>

        <aside className="rounded-2xl border border-border-subtle bg-bg-surface p-5 sm:p-6 xl:sticky xl:top-24 xl:self-start">
          <div className="border-t-2 border-cyan bg-bg-base p-5">
            <p className="text-2xs uppercase tracking-[0.2em] text-cyan">Calculated result</p>
            {results ? (
              <p className="mt-3 text-base leading-7 text-text-secondary">
                You need{' '}
                <span className="text-2xl font-black tracking-tight text-text-primary">
                  {agentsValue.toLocaleString()} agent{agentsValue === 1 ? '' : 's'}
                </span>{' '}
                on the floor — about{' '}
                <span className="text-2xl font-black tracking-tight text-text-primary">
                  {fteValue.toLocaleString()}{' '}
                  {fteValue === 1 ? 'person' : 'people'} on payroll
                </span>{' '}
                to cover breaks and shrinkage.
              </p>
            ) : (
              <p className="mt-3 text-base leading-7 text-text-secondary">Calculating your staffing requirement…</p>
            )}
            <p className="mt-3 text-sm text-text-secondary">
              Based on {inputs.volume.toLocaleString()} contacts in {inputs.intervalMinutes} minutes at{' '}
              {inputs.aht.toLocaleString()}s AHT, with {inputs.shrinkagePercent}% shrinkage.
            </p>
            <p className="mt-4 border-l-2 border-cyan bg-bg-elevated px-4 py-3 text-sm text-text-secondary">
              {resultNarrative}
            </p>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            <MetricTile
              label="Service Level"
              value={results ? `${formatWholeNumber(results.serviceLevel)}%` : '—'}
              note={`Target: ${inputs.targetSLPercent}% in ${inputs.thresholdSeconds}s`}
            />
            <MetricTile
              label="Occupancy"
              value={results ? `${formatWholeNumber(results.occupancy)}%` : '—'}
              note={`Cap set to ${inputs.maxOccupancy}%`}
            />
            <MetricTile
              label="ASA"
              value={results ? formatSeconds(results.asa) : '—'}
              note="Average speed of answer"
            />
            <MetricTile
              label="Shrinkage"
              value={`${inputs.shrinkagePercent}%`}
              note="Applied to convert queue agents to FTE"
            />
          </div>

        </aside>
      </section>
    </div>
  );
}

export default SimpleLanding;
