import type { ReactElement } from 'react';
import { useCalculatorStore } from '../../store/calculatorStore';
import { useDatabaseStore } from '../../store/databaseStore';
import { MetricCard } from '../ui/MetricCard';

const workspaces = [
  {
    code: 'CAL',
    name: 'Calculator',
    description: 'Run queueing models and optimise staffing.',
  },
  {
    code: 'HIST',
    name: 'Historical Analysis',
    description: 'Review trends and generate volume forecasts.',
  },
  {
    code: 'PLAN',
    name: 'Scheduling',
    description: 'Build rosters and manage staff availability.',
  },
] as const;

export default function Dashboard(): ReactElement {
  const { campaigns, selectedCampaignId, selectCampaign } = useDatabaseStore();
  const { inputs, results } = useCalculatorStore();
  const currentCampaign = campaigns.find((campaign) => campaign.id === selectedCampaignId);

  return (
    <div className="animate-fade-in space-y-6">
      <section className="relative overflow-hidden rounded-2xl border border-border-subtle bg-bg-surface p-5 sm:p-6">
        <div className="absolute inset-y-0 left-0 w-1 bg-cyan" aria-hidden="true" />
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-2xs font-semibold uppercase tracking-[0.24em] text-cyan">Live planning view</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-text-primary">Command Centre</h1>
            <p className="mt-1 text-xs text-text-muted">
              {currentCampaign?.campaign_name ?? 'Global Overview'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-border-subtle bg-bg-elevated text-text-secondary transition-colors hover:border-cyan/50 hover:text-cyan"
              aria-label="Print report"
              title="Print report"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2M6 14h12v8H6z" />
              </svg>
            </button>
            <select
              aria-label="Choose campaign"
              value={selectedCampaignId ?? ''}
              onChange={(event) => selectCampaign(event.target.value ? Number(event.target.value) : null)}
              className="min-h-[44px] min-w-[150px] rounded-lg border border-border-subtle bg-bg-elevated px-3 text-sm text-text-primary outline-none focus:ring-1 focus:ring-cyan/30"
            >
              <option value="">All Campaigns</option>
              {campaigns.map((campaign) => (
                <option key={campaign.id} value={campaign.id}>{campaign.campaign_name}</option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Planning metrics">
        <MetricCard
          label="Staffing"
          value={results?.requiredAgents ?? 0}
          unit="agents"
          status={results?.canAchieveTarget ? 'neutral' : 'warning'}
        />
        <MetricCard label="Forecast" value={inputs.volume} unit="calls" status="info" />
        <MetricCard
          label="Service Level"
          value={results?.serviceLevel ?? 0}
          unit="%"
          decimals={1}
          status={results && results.serviceLevel >= inputs.targetSLPercent ? 'success' : 'error'}
        />
        <MetricCard
          label="Occupancy"
          value={results?.occupancy ?? 0}
          unit="%"
          decimals={1}
          status={results && results.occupancy > inputs.maxOccupancy ? 'warning' : 'neutral'}
        />
      </section>

      <section>
        <div className="mb-3 flex items-center gap-3">
          <span className="h-px flex-1 bg-border-muted" aria-hidden="true" />
          <h2 className="text-2xs font-semibold uppercase tracking-[0.24em] text-text-muted">Planning workspaces</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {workspaces.map((workspace) => (
            <article
              key={workspace.code}
              className="group border-l-2 border-border-subtle bg-bg-surface p-5 transition-colors hover:border-cyan"
            >
              <span className="inline-flex h-9 min-w-12 items-center justify-center border border-border-subtle px-2 text-2xs font-bold tracking-[0.18em] text-cyan transition-colors group-hover:border-cyan">
                {workspace.code}
              </span>
              <h3 className="mt-5 font-bold text-text-primary">{workspace.name}</h3>
              <p className="mt-2 text-xs leading-5 text-text-muted">{workspace.description}</p>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
