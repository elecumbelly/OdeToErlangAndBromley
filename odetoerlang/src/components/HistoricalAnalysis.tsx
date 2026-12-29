/**
 * HistoricalAnalysis Component
 *
 * Displays analysis of imported historical data including:
 * - Volume trends and patterns
 * - Day-of-week analysis
 * - Monthly seasonality
 * - Statistical summaries
 * - Volume forecasting with multiple algorithms
 */

import { useState, useEffect, useMemo } from 'react';
import { useToast } from './ui/Toast';
import {
  getHistoricalData,
  getHistoricalDateRange,
  type HistoricalData
} from '../lib/database/dataAccess';
import {
  analyzeHistoricalData,
  describeIntervals
} from '../lib/forecasting/historicalAnalysis';
import {
  planDailyForecast,
  type ForecastPoint,
  type ForecastResult,
} from '../lib/forecasting/advancedForecasting';
import { useApplyDemand } from '../hooks/useApplyDemand';
import { useDatabaseStore } from '../store/databaseStore';
import { toLocalDateString } from '../lib/dateUtils';
import { MetricCard } from './ui/MetricCard';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  LineChart,
  Line,
} from 'recharts';

type TooltipEntry = { name?: string | number; value?: number | string | number[]; color?: string };
type CustomTooltipProps = {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
};

// ============================================================================
// HELPERS
// ============================================================================

const CHART_THEME = {
  bg: 'transparent',
  grid: 'rgba(255,255,255,0.1)',
  text: '#94a3b8',
  tooltipBg: '#0f172a',
  tooltipBorder: '#1e293b',
  colors: {
    cyan: '#06b6d4',
    purple: '#a855f7',
    green: '#22c55e',
    amber: '#f59e0b',
    red: '#ef4444',
  }
};

const trendDirectionToIndicator = (direction: string): 'up' | 'down' | 'neutral' => {
  switch (direction) {
    case 'increasing':
      return 'up';
    case 'decreasing':
      return 'down';
    default:
      return 'neutral';
  }
};

const CustomTooltip = ({ active, payload, label }: CustomTooltipProps) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-bg-elevated border border-border-subtle rounded-lg p-3 shadow-xl">
        <p className="text-sm font-semibold text-text-primary mb-1">{label}</p>
        {payload.map((entry, index) => (
          <p key={index} className="text-xs" style={{ color: entry.color }}>
            {entry.name}: {[entry.value].flat().map(value => value?.toLocaleString()).join(' to ')}
          </p>
        ))}
      </div>
    );
  }
  return null;
};

// ============================================================================
// MAIN COMPONENT
// ============================================================================

type HistoricalView = 'analysis' | 'forecast';

export default function HistoricalAnalysis({ initialView = 'analysis' }: { initialView?: HistoricalView }) {
  const { addToast } = useToast();
  const { campaigns, selectedCampaignId, selectCampaign, refreshCampaigns } = useDatabaseStore();
  const applyDemand = useApplyDemand();

  const [dbDateRange, setDbDateRange] = useState<{ start: string; end: string } | null>(null);
  const [rangeFilter, setRangeFilter] = useState<number>(30); // Days to look back, 0 = All
  const [historicalData, setHistoricalData] = useState<HistoricalData[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(initialView);
  const [forecastDays, setForecastDays] = useState(14);

  // Fetch campaigns on mount
  useEffect(() => {
    refreshCampaigns();
  }, [refreshCampaigns]);

  useEffect(() => {
    if (selectedCampaignId === null) {
      setDbDateRange(null);
      setHistoricalData([]);
      return;
    }

    const range = getHistoricalDateRange(selectedCampaignId);
    if (range.minDate && range.maxDate) {
      setLoading(true);
      setDbDateRange({ start: range.minDate, end: range.maxDate });

      try {
        let start = range.minDate;
        const end = range.maxDate;

        if (rangeFilter > 0) {
          const endDate = new Date(`${range.maxDate}T00:00:00`);
          const startDate = new Date(endDate);
          startDate.setDate(endDate.getDate() - rangeFilter);
          const isoStart = toLocalDateString(startDate);
          start = isoStart > range.minDate ? isoStart : range.minDate;
        }

        const data = getHistoricalData(selectedCampaignId, start, end);
        setHistoricalData(data);
      } catch (error) {
        console.error('Failed to load historical data:', error);
        addToast('Failed to load historical data', 'error');
      } finally {
        setLoading(false);
      }
    } else {
      setDbDateRange(null);
      setHistoricalData([]);
    }
  }, [addToast, rangeFilter, selectedCampaignId]);

  const handleApplyForecast = ({ forecast, startDate }: { forecast: ForecastResult; startDate: string }) => {
    const totalVolume = forecast.forecasts.reduce((sum, point) => sum + point.value, 0);
    const usedRows = historicalData.filter(row => row.date >= startDate);
    applyDemand(
      totalVolume / forecast.forecasts.length,
      analyzeHistoricalData(usedRows)?.ahtStats.mean ?? 0,
      describeIntervals(usedRows),
    );
  };

  // Analyze data
  const insights = useMemo(() => {
    if (historicalData.length === 0) return null;
    return analyzeHistoricalData(historicalData);
  }, [historicalData]);

  // A recommendation is earned on rolling hold-out windows, rather than from
  // an in-sample fit or a heuristic about the shape of the data.
  const forecastPlan = useMemo(() => {
    if (!insights) return null;

    return planDailyForecast(
      insights.dailyAggregates.map(d => d.date),
      insights.dailyAggregates.map(d => d.totalVolume),
      forecastDays,
    );
  }, [insights, forecastDays]);

  const handleCampaignChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value ? Number(e.target.value) : null;
    selectCampaign(val);
  };

  if (campaigns.length === 0) {
    return (
      <div className="p-8 text-center text-text-muted bg-bg-surface border border-border-muted rounded-xl">
        No campaigns available. Please create a campaign first.
      </div>
    );
  }

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header & Controls */}
      <div className="relative overflow-hidden rounded-xl border border-border-subtle/30 bg-gradient-to-b from-bg-surface to-bg-base p-6">
        <div className="absolute inset-0 bg-gradient-to-br from-cyan/[0.02] to-transparent pointer-events-none" />
        
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div>
            <h2 className="text-xl font-bold text-text-primary tracking-tight">Historical Analysis</h2>
            <p className="text-sm text-text-secondary mt-1">
              {dbDateRange 
                ? `Analyzing ${historicalData.length} records from ${dbDateRange.start} to ${dbDateRange.end}`
                : 'Select a campaign to begin analysis'}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="flex flex-col gap-1">
              <label htmlFor="historical-active-campaign" className="text-2xs font-semibold text-text-secondary uppercase tracking-widest">Active Campaign</label>
              <select
                id="historical-active-campaign"
                value={selectedCampaignId ?? ''}
                onChange={handleCampaignChange}
                className="bg-bg-elevated border border-border-subtle rounded-lg px-3 py-2 text-sm text-text-primary focus:ring-2 focus:ring-cyan/20 focus:border-cyan outline-none min-w-[200px]"
              >
                <option value="">Select Campaign...</option>
                {campaigns.map(c => (
                  <option key={c.id} value={c.id}>{c.campaign_name}</option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor="historical-analysis-range" className="text-2xs font-semibold text-text-secondary uppercase tracking-widest">Analysis Range</label>
              <select
                id="historical-analysis-range"
                value={rangeFilter}
                onChange={e => setRangeFilter(Number(e.target.value))}
                disabled={!selectedCampaignId}
                className="bg-bg-elevated border border-border-subtle rounded-lg px-3 py-2 text-sm text-text-primary focus:ring-2 focus:ring-cyan/20 focus:border-cyan outline-none"
              >
                <option value={7}>Last 7 Days</option>
                <option value={30}>Last 30 Days</option>
                <option value={90}>Last 90 Days</option>
                <option value={0}>All Time</option>
              </select>
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        {insights && (
          <div className="flex gap-2 mt-6 border-b border-border-muted/30">
            <button
              onClick={() => setActiveTab('analysis')}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                activeTab === 'analysis'
                  ? 'border-cyan text-cyan'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Trends & Patterns
            </button>
            <button
              onClick={() => setActiveTab('forecast')}
              className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
                activeTab === 'forecast'
                  ? 'border-cyan text-cyan'
                  : 'border-transparent text-text-secondary hover:text-text-primary'
              }`}
            >
              Volume Forecasting
            </button>
          </div>
        )}
      </div>

      {loading && (
        <div className="p-12 text-center text-text-muted animate-pulse">
          Loading analysis data...
        </div>
      )}

      {selectedCampaignId === null && !loading && (
        <div className="p-12 text-center border-2 border-dashed border-border-muted rounded-xl bg-bg-surface/30">
          <p className="text-text-secondary font-medium">No campaign selected</p>
          <p className="text-sm text-text-muted mt-2">Choose a campaign above to view historical insights</p>
        </div>
      )}

      {selectedCampaignId !== null && !loading && historicalData.length === 0 && (
        <div className="p-12 text-center border-2 border-dashed border-border-muted rounded-xl bg-bg-surface/30">
          <p className="text-text-secondary font-medium">No data found</p>
          <p className="text-sm text-text-muted mt-2">Try adjusting the date range or import new data</p>
        </div>
      )}

      {/* DASHBOARD CONTENT */}
      {insights && !loading && activeTab === 'analysis' && (
        <div className="space-y-6 animate-fade-in">
          {/* Top Level Metrics */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricCard
              label="Total Volume"
              value={insights.totalVolume}
              unit="calls"
              decimals={0}
              status="info"
              glow
            />
            <MetricCard
              label="Avg Daily Volume"
              value={insights.volumeStats.mean}
              decimals={0}
              trend={trendDirectionToIndicator(insights.volumeTrend.direction)}
              description={`Trending ${insights.volumeTrend.direction}`}
            />
            <MetricCard
              label="Avg AHT"
              value={insights.ahtStats.mean}
              unit="sec"
              decimals={0}
              status="neutral"
            />
            <MetricCard
              label="Avg Service Level"
              value={insights.slaStats.mean * 100}
              unit="%"
              decimals={1}
              status={insights.slaStats.mean >= 0.8 ? 'success' : 'warning'}
            />
          </div>

          {/* Volume Trend Chart */}
          <div className="bg-bg-surface border border-border-subtle rounded-xl p-5 shadow-sm">
            <h3 className="text-base font-bold text-text-primary mb-4">Volume History</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 640, height: 256 }}>
                <AreaChart data={insights.dailyAggregates}>
                  <defs>
                    <linearGradient id="colorVolume" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_THEME.colors.cyan} stopOpacity={0.3}/>
                      <stop offset="95%" stopColor={CHART_THEME.colors.cyan} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis 
                    dataKey="date" 
                    stroke={CHART_THEME.text} 
                    fontSize={11} 
                    tickFormatter={(val) => val.slice(5)} // Show MM-DD
                  />
                  <YAxis stroke={CHART_THEME.text} fontSize={11} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area 
                    type="monotone" 
                    dataKey="totalVolume" 
                    name="Volume"
                    stroke={CHART_THEME.colors.cyan} 
                    fillOpacity={1} 
                    fill="url(#colorVolume)" 
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            {/* Day of Week Pattern */}
            <div className="bg-bg-surface border border-border-subtle rounded-xl p-5 shadow-sm">
              <h3 className="text-base font-bold text-text-primary mb-4">Weekly Volume Pattern</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 256 }}>
                  <BarChart data={insights.dayOfWeekPatterns}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="dayName" stroke={CHART_THEME.text} fontSize={11} tickFormatter={(val) => val.slice(0, 3)} />
                    <YAxis stroke={CHART_THEME.text} fontSize={11} />
                    <Tooltip content={<CustomTooltip />} />
                    <Bar dataKey="avgVolume" name="Avg Volume" fill={CHART_THEME.colors.purple} radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* AHT Trend */}
            <div className="bg-bg-surface border border-border-subtle rounded-xl p-5 shadow-sm">
              <h3 className="text-base font-bold text-text-primary mb-4">AHT Distribution (Daily)</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 256 }}>
                  <LineChart data={insights.dailyAggregates}>
                    <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                    <XAxis dataKey="date" stroke={CHART_THEME.text} fontSize={11} tickFormatter={(val) => val.slice(5)} />
                    <YAxis stroke={CHART_THEME.text} fontSize={11} domain={['auto', 'auto']} />
                    <Tooltip content={<CustomTooltip />} />
                    <Line type="monotone" dataKey="avgAht" name="AHT (s)" stroke={CHART_THEME.colors.amber} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* FORECAST CONTENT */}
      {insights && !loading && activeTab === 'forecast' && forecastPlan && (
        <div className="space-y-6 animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-bg-surface border border-border-subtle rounded-xl p-4">
            <div>
              <h3 className="text-base font-bold text-text-primary">Forecast you can trust</h3>
              <p className="mt-1 text-xs text-text-secondary">
                We tested suitable models against unseen historical periods and selected the most accurate one.
              </p>
            </div>
            <div className="flex items-center gap-3">
              <label htmlFor="forecast-horizon-days" className="text-sm text-text-secondary">Horizon:</label>
              <select
                id="forecast-horizon-days"
                value={forecastDays}
                onChange={e => setForecastDays(Number(e.target.value))}
                className="bg-bg-elevated border border-border-subtle rounded-lg px-3 py-1.5 text-sm text-text-primary outline-none focus:ring-1 focus:ring-cyan"
              >
                <option value={14}>14 Days</option>
                <option value={30}>30 Days</option>
                <option value={60}>60 Days</option>
              </select>
            </div>
          </div>

          <div className="bg-bg-surface border border-cyan/30 rounded-xl p-5 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-text-primary">{forecastPlan.forecast.method}</h4>
                  <span className="text-xs font-bold text-cyan bg-cyan/10 border border-cyan/30 rounded px-2 py-1 uppercase tracking-wide">
                    Backtested winner
                  </span>
                </div>
                <p className="mt-2 text-sm text-text-secondary">
                  Lowest error over {forecastPlan.selection.evaluations[0]!.folds} rolling hold-out tests.
                  The shaded range reflects model error and widens further into the future.
                  {forecastPlan.filledDays > 0 && (
                    ` Days without data: ${forecastPlan.filledDays}, each filled in with the same weekday one week earlier.`
                  )}
                  {forecastPlan.startDate > insights!.dailyAggregates[0]!.date && (
                    ` Only data from ${forecastPlan.startDate} on is used; earlier days are ignored because of a gap of more than four weeks.`
                  )}
                </p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  <span className="rounded bg-bg-elevated px-2 py-1 text-text-secondary">
                    WAPE <strong className="text-text-primary">{forecastPlan.selection.evaluations[0]!.wape.toFixed(1)}%</strong>
                  </span>
                  <span className="rounded bg-bg-elevated px-2 py-1 text-text-secondary">
                    Bias <strong className="text-text-primary">{forecastPlan.selection.evaluations[0]!.bias.toFixed(1)}%</strong>
                  </span>
                </div>
              </div>
              <button
                onClick={() => handleApplyForecast(forecastPlan)}
                className="shrink-0 px-3 py-1.5 bg-cyan hover:bg-cyan/90 text-bg-base rounded-lg text-xs font-bold transition-all"
              >
                Apply to Calculator
              </button>
            </div>

            <div className="mt-5 h-64">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 640, height: 256 }}>
                <AreaChart data={forecastPlan.forecast.forecasts}>
                  <defs>
                    <linearGradient id="colorForecastWinner" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={CHART_THEME.colors.green} stopOpacity={0.2}/>
                      <stop offset="95%" stopColor={CHART_THEME.colors.green} stopOpacity={0}/>
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART_THEME.grid} vertical={false} />
                  <XAxis dataKey="date" stroke={CHART_THEME.text} fontSize={11} tickFormatter={(val) => val.slice(5)} />
                  <YAxis stroke={CHART_THEME.text} fontSize={11} />
                  <Tooltip content={<CustomTooltip />} />
                  <Area
                    type="monotone"
                    dataKey={(point: ForecastPoint) => [point.lower ?? 0, point.upper ?? 0]}
                    name="Likely range"
                    stroke="none"
                    fill={CHART_THEME.colors.green}
                    fillOpacity={0.15}
                  />
                  <Area type="monotone" dataKey="value" name="Forecast volume" stroke={CHART_THEME.colors.green} fill="url(#colorForecastWinner)" />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            <details className="mt-4 rounded-lg border border-border-muted bg-bg-base/40 p-3">
              <summary className="cursor-pointer text-xs font-semibold text-text-secondary">
                See the model tournament
              </summary>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="text-text-muted"><tr><th className="pb-2">Model</th><th className="pb-2">WAPE</th><th className="pb-2">Bias</th></tr></thead>
                  <tbody>
                    {forecastPlan.selection.evaluations.map((evaluation) => (
                      <tr key={evaluation.method} className="border-t border-border-muted text-text-secondary">
                        <td className="py-2">{evaluation.label}</td>
                        <td className="py-2">{evaluation.wape.toFixed(1)}%</td>
                        <td className="py-2">{evaluation.bias.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </div>
        </div>
      )}

      {insights && !loading && activeTab === 'forecast' && !forecastPlan && (
        <div className="rounded-xl border border-amber/30 bg-amber/5 p-5">
          <h3 className="font-bold text-text-primary">More history needed for a trustworthy forecast</h3>
          <p className="mt-2 text-sm text-text-secondary">
            Import at least 21 daily observations (three weeks) without a gap of more than four weeks. We need two weeks to train seasonal models
            and one separate week to test them on data they have not seen. If you have imported more,
            choose a longer Analysis Range above.
          </p>
        </div>
      )}
    </div>
  );
}
