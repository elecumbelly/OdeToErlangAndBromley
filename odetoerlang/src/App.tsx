import { useEffect, useState, lazy, Suspense } from 'react';
import InputPanel from './components/InputPanel';
import ResultsDisplay from './components/ResultsDisplay';
import StaffingModelPanel from './components/StaffingModelPanel';
import AssumptionsPanel from './components/AssumptionsPanel';
import ThemeToggle from './components/ui/ThemeToggle';
import { CwfLogo } from './components/ui/CwfLogo';
import MathModelSettings from './components/MathModelSettings';
import SimpleLanding from './components/SimpleLanding';
import PlanningGuide from './components/PlanningGuide';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { useCalculatorStore } from './store/calculatorStore';
import { CommandPalette, type CommandEntry } from './components/CommandPalette';
import { useDatabaseStore, __databaseStoreTabId } from './store/databaseStore';
import { initDatabase } from './lib/database/initDatabase';
import { seedDatabase, isDatabaseSeeded } from './lib/database/seedData';

// Lazy-loaded tabs — code-split so the initial bundle stays small.
const ChartsPanel = lazy(() => import('./components/ChartsPanel'));
const SmartCSVImport = lazy(() => import('./components/SmartCSVImport'));
const ExportPanel = lazy(() => import('./components/ExportPanel'));
const MultiChannelPanel = lazy(() => import('./components/MultiChannelPanel'));
const EducationalMode = lazy(() => import('./components/EducationalMode'));
const ScenarioComparison = lazy(() => import('./components/ScenarioComparison'));
const ModelComparison = lazy(() => import('./components/ModelComparison'));
const ReverseCalculator = lazy(() => import('./components/ReverseCalculator'));
const SimulationTab = lazy(() => import('./components/SimulationTab'));
const CalendarView = lazy(() => import('./components/Calendar/CalendarView'));
const HistoricalAnalysis = lazy(() => import('./components/HistoricalAnalysis'));
const WorkforceTab = lazy(() => import('./components/Workforce/WorkforceTab'));
const BPOTab = lazy(() => import('./components/BPO/BPOTab'));
const SchedulingTab = lazy(() => import('./components/SchedulingTab'));
const Dashboard = lazy(() => import('./components/Dashboard/Dashboard'));

const TAB_DESCRIPTIONS: Record<string, { hub: string; description: string }> = {
  dashboard: { hub: 'Command', description: 'KPI launchpad — at-a-glance metrics and quick actions' },
  calculator: { hub: 'Calculator', description: 'Staffing planner with queueing-model controls' },
  modelcomp: { hub: 'Calculator', description: 'Side-by-side queueing-model comparison' },
  capacity: { hub: 'Calculator', description: 'Reverse calc — what SL can I hit with N agents?' },
  multichannel: { hub: 'Calculator', description: 'Voice/chat/email blended staffing with concurrency' },
  historical: { hub: 'Analytics', description: 'Imported volume trends and forecasting' },
  scenarios: { hub: 'Analytics', description: 'Baseline + variants comparison' },
  charts: { hub: 'Analytics', description: 'Sensitivity and trade-off visualisations' },
  workforce: { hub: 'Planning', description: 'Staff, roles, and recruitment' },
  scheduling: { hub: 'Planning', description: 'Coverage requirements and shift optimisation' },
  calendar: { hub: 'Planning', description: 'Calendar view of shifts and events' },
  bpo: { hub: 'Planning', description: 'Clients and contracts (BPO ops)' },
  import: { hub: 'Data', description: 'Smart CSV / ACD data import' },
  export: { hub: 'Data', description: 'Export results and database backups' },
  assumptions: { hub: 'Data', description: 'Global and per-campaign parameter overrides' },
  simulation: { hub: 'Lab', description: 'Animated discrete-event queue simulation' },
  learn: { hub: 'Lab', description: 'Step-by-step Erlang math walk-through' },
};

type Tab = 'dashboard' | 'calculator' | 'charts' | 'multichannel' | 'scenarios' | 'modelcomp' | 'capacity' | 'assumptions' | 'historical' | 'calendar' | 'scheduling' | 'workforce' | 'bpo' | 'simulation' | 'import' | 'export' | 'learn';
type Mode = 'simple' | 'advanced';
type InitStage = 'idle' | 'loading-wasm' | 'loading-db' | 'seeding' | 'ready' | 'error';

const HUB_GROUPS: Array<{ id: string; name: string; code: string; tabs: Tab[] }> = [
  { id: 'command', name: 'Command', code: '01', tabs: ['dashboard'] },
  { id: 'calculator_hub', name: 'Calculator', code: '02', tabs: ['calculator', 'modelcomp', 'capacity', 'multichannel'] },
  { id: 'analytics_hub', name: 'Analytics', code: '03', tabs: ['historical', 'scenarios', 'charts'] },
  { id: 'planning_hub', name: 'Planning', code: '04', tabs: ['workforce', 'scheduling', 'calendar', 'bpo'] },
  { id: 'data_hub', name: 'Data', code: '05', tabs: ['import', 'export', 'assumptions'] },
  { id: 'lab_hub', name: 'Lab', code: '06', tabs: ['simulation', 'learn'] },
];

const ALL_TABS: Array<{ id: Tab; name: string; code: string }> = [
  { id: 'dashboard', name: 'Overview', code: 'OVER' },
  { id: 'calculator', name: 'Standard', code: 'STD' },
  { id: 'charts', name: 'Visuals', code: 'CHART' },
  { id: 'multichannel', name: 'Multi-Channel', code: 'MULTI' },
  { id: 'scenarios', name: 'What-If', code: 'SCEN' },
  { id: 'modelcomp', name: 'Compare Models', code: 'COMP' },
  { id: 'capacity', name: 'Reverse Calc', code: 'CAP' },
  { id: 'assumptions', name: 'Assumptions', code: 'ASSUM' },
  { id: 'historical', name: 'Historical', code: 'HIST' },
  { id: 'calendar', name: 'Calendar', code: 'CAL' },
  { id: 'scheduling', name: 'Scheduling', code: 'SCHED' },
  { id: 'workforce', name: 'Workforce', code: 'STAFF' },
  { id: 'bpo', name: 'BPO', code: 'BPO' },
  { id: 'simulation', name: 'Simulation', code: 'SIM' },
  { id: 'import', name: 'Import', code: 'IN' },
  { id: 'export', name: 'Export', code: 'OUT' },
  { id: 'learn', name: 'Educational', code: 'EDU' },
];

// Tabs that need the database before they can render meaningful content.
const DB_DEPENDENT_TABS: Tab[] = ['historical', 'calendar', 'scheduling', 'workforce', 'bpo', 'assumptions', 'import'];

// Loading fallback for lazy-loaded components
function TabLoadingFallback() {
  return (
    <div className="flex items-center justify-center p-8 bg-bg-surface border border-border-subtle rounded-lg">
      <div className="flex items-center space-x-3 text-text-secondary">
        <svg className="animate-spin h-5 w-5 text-cyan" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <span className="text-sm">LOADING MODULE...</span>
      </div>
    </div>
  );
}
function DbLoadingState({ stage, error }: { stage: InitStage; error: string | null }) {
  if (stage === 'error') {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-bg-surface border border-red/20 rounded-lg text-center">
        <div className="w-16 h-16 bg-red/10 rounded-full flex items-center justify-center mb-4">
          <svg className="w-8 h-8 text-red" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
        </div>
        <h3 className="text-lg font-bold text-red mb-2">Database Error</h3>
        <p className="text-sm text-text-secondary mb-6 max-w-md">
          {error || 'The database could not be initialized. Please check your browser console.'}
        </p>
        <button 
          onClick={() => window.location.reload()}
          className="px-4 py-2 bg-bg-elevated hover:bg-bg-hover text-text-primary rounded transition-colors"
        >
          Reload Application
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center p-12 bg-bg-surface border border-border-subtle rounded-lg">
      <div className="w-16 h-16 bg-cyan/10 rounded-full flex items-center justify-center mb-4 relative">
        <div className="absolute inset-0 rounded-full border-4 border-cyan/20 animate-ping"></div>
        <svg className="w-8 h-8 text-cyan animate-pulse" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7v10c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0 2.21 3.582 4 8 4s8-1.79 8-4M4 7c0-2.21 3.582-4 8-4s8 1.79 8 4m0 5c0 2.21-3.582 4-8 4s-8-1.79-8-4" />
        </svg>
      </div>
      <h3 className="text-lg font-semibold text-text-primary mb-2">
        {stage === 'loading-wasm' && 'Loading Engine...'}
        {stage === 'loading-db' && 'Opening Database...'}
        {stage === 'seeding' && 'Creating Demo Data...'}
        {stage === 'idle' && 'Initializing...'}
      </h3>
      <p className="text-sm text-text-secondary">
        Setting up the secure browser-based database. This may take a moment.
      </p>
    </div>
  );
}

function App() {
  const calculate = useCalculatorStore((state) => state.calculate);
  const refreshAll = useDatabaseStore((state) => state.refreshAll);
  const [activeTab, setActiveTab] = useState<Tab>('dashboard');
  const [forecastVisits, setForecastVisits] = useState(0);
  const [mode, setMode] = useState<Mode>('simple');
  const [initStage, setInitStage] = useState<InitStage>('idle');
  const [dbError, setDbError] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState<boolean>(false);

  // Cmd+K / Ctrl+K opens the command palette.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(p => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const dbReady = initStage === 'ready';

  // Initialize database on app mount with progress tracking
  useEffect(() => {
    async function setupDatabase() {
      try {
        setInitStage('loading-wasm');
        await initDatabase();
        setInitStage('loading-db');
        if (!isDatabaseSeeded()) {
          setInitStage('seeding');
          await seedDatabase();
        }
        setInitStage('ready');
      } catch (error) {
        console.error('Database initialisation failed:', error);
        setInitStage('error');
        setDbError(error instanceof Error ? error.message : 'Unknown error');
      }
    }
    setupDatabase();
  }, []);

  // Calculate on initial load (after database is ready)
  useEffect(() => {
    if (dbReady) {
      calculate();
      refreshAll();
    }
  }, [dbReady, calculate, refreshAll]);

  // Cross-tab sync: when another tab mutates the calendar, refresh local
  // cache and re-run the calculator. originTabId guards against self-echo.
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('odetoerlangandbromley');
    const onMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; table?: string; originTabId?: string };
      if (msg?.type !== 'invalidate') return;
      if (msg.originTabId === __databaseStoreTabId) return;
      if (msg.table === 'CalendarEvents') {
        const today = new Date();
        const start = new Date(today.getFullYear(), today.getMonth(), 1).toISOString();
        const end = new Date(today.getFullYear(), today.getMonth() + 2, 0).toISOString();
        useDatabaseStore.getState().fetchCalendarEvents(start, end);
        calculate();
      }
    };
    channel.addEventListener('message', onMessage);
    return () => {
      channel.removeEventListener('message', onMessage);
      channel.close();
    };
  }, [calculate]);

  const enterAdvanced = (tab?: Tab) => {
    setMode('advanced');
    if (tab) {
      setActiveTab(tab);
    }
  };

  const enterSimple = () => {
    setMode('simple');
  };

  const openForecast = () => {
    setForecastVisits(visits => visits + 1);
    setActiveTab('historical');
  };

  const navigateFromGuide = (destination: 'import' | 'historical' | 'calculator') => {
    setMode('advanced');
    if (destination === 'historical') openForecast();
    else setActiveTab(destination);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const currentGroup = HUB_GROUPS.find(g => g.tabs.includes(activeTab)) ?? HUB_GROUPS[0]!;
  const activeGroup = currentGroup.id;
  const visibleSubTabs = ALL_TABS.filter(t => currentGroup.tabs.includes(t.id));

  const showDbLoadingBanner = mode === 'advanced' && initStage !== 'ready' && initStage !== 'error';
  const showDbErrorBanner = mode === 'advanced' && initStage === 'error';

  const paletteEntries: CommandEntry[] = ALL_TABS.map(t => {
    const meta = TAB_DESCRIPTIONS[t.id] ?? { hub: 'Other', description: t.name };
    return {
      id: t.id,
      name: t.name,
      icon: t.code,
      hubName: meta.hub,
      description: meta.description,
    };
  });

  return (
    <div className="min-h-screen bg-bg-base">
      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        entries={paletteEntries}
        onSelect={(id) => {
          setActiveTab(id as Tab);
          if (mode === 'simple') setMode('advanced');
        }}
      />
      {/* Skip Link for Accessibility */}
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      {/* Database Status Bar */}
      {showDbLoadingBanner && (
        <div className="bg-bg-surface border-b border-border-muted px-4 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-center space-x-2 text-sm text-cyan">
            <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            <span>INITIALIZING DATABASE...</span>
          </div>
        </div>
      )}
      {showDbErrorBanner && (
        <div className="bg-red/10 border-b border-red/30 px-4 py-2">
          <div className="max-w-7xl mx-auto flex items-center justify-center space-x-2 text-sm text-red">
            <span>DB ERROR: {dbError}</span>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-t-2 border-border-subtle border-t-cyan bg-bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-4">
          <div className="flex flex-wrap items-center justify-between gap-y-2">
            <div className="flex items-center space-x-3 sm:space-x-4 min-w-0">
              {/* CWF concentric mark */}
              <CwfLogo size={40} className="shrink-0" />
              <div>
                <h1 className="text-sm sm:text-xl font-bold text-text-primary tracking-tight">
                  <span className="sm:hidden">OdeToErlang</span>
                  <span className="hidden sm:inline">OdeToErlangAndBromley</span>
                </h1>
                <p className="hidden sm:block text-2xs text-text-muted uppercase tracking-widest">
                  Contact Centre Capacity Planning
                </p>
              </div>
            </div>
            {/* These controls are always present, so their position never changes by mode. */}
            <div className="flex items-center space-x-3 sm:space-x-4">
              <div
                data-testid="mode-toggle"
                className="bg-bg-elevated border border-border-subtle rounded-full p-1 flex items-center shadow-inner text-2xs shrink-0"
              >
                <button
                  onClick={enterSimple}
                  className={`min-h-[44px] border border-transparent px-3 py-1 rounded-full font-semibold transition-colors ${mode === 'simple' ? 'bg-cyan text-bg-base shadow-glow-cyan' : 'text-text-secondary hover:text-text-primary'}`}
                >
                  Simple
                </button>
                <button
                  onClick={() => enterAdvanced('calculator')}
                  className={`min-h-[44px] border px-3 py-1 rounded-full font-semibold transition-colors ${mode === 'advanced' ? 'bg-bg-surface border-border-subtle text-text-primary' : 'border-transparent text-text-secondary hover:text-text-primary'}`}
                >
                  Advanced
                </button>
              </div>
              <ThemeToggle />
            </div>
          </div>
          {mode === 'advanced' && (
            <div className="mt-3 flex items-center justify-between gap-4 border-t border-border-muted pt-3">
              <button
                type="button"
                onClick={enterSimple}
                className="min-h-[44px] rounded-lg border border-border-subtle bg-bg-elevated px-3 py-1.5 text-xs font-semibold text-text-secondary transition-colors hover:border-cyan/40 hover:text-text-primary"
              >
                ← Back to planner
              </button>
              <div className="ml-auto flex items-center gap-4">
                <div className="hidden md:flex items-center space-x-6 text-xs">
                  <div className="flex items-center space-x-2">
                    <span className="status-dot status-dot-success"></span>
                    <span className="text-text-secondary">BROWSER-ONLY</span>
                  </div>
                  <div className="flex items-center space-x-2">
                    <span className="status-dot status-dot-success"></span>
                    <span className="text-text-secondary">NO CLOUD / NO DATA LEAVES</span>
                  </div>
                  <div className="text-text-muted">|</div>
                  <div className="text-text-secondary">MULTIPLE QUEUEING METHODS</div>
                </div>
                <MathModelSettings />
              </div>
            </div>
          )}
        </div>
      </header>

      {mode === 'advanced' && (
        <>
          {/* Mobile navigation uses explicit pickers so destinations are not hidden off-screen. */}
          <nav
            className="sticky top-0 z-20 border-b border-border-subtle bg-bg-surface p-3 sm:hidden"
            aria-label="Mobile advanced navigation"
          >
            <div className="mx-auto grid max-w-7xl grid-cols-2 gap-3">
              <label className="space-y-1 text-2xs font-semibold uppercase tracking-wider text-text-muted">
                Section
                <select
                  aria-label="Choose section"
                  value={activeGroup}
                  onChange={(event) => {
                    const group = HUB_GROUPS.find((candidate) => candidate.id === event.target.value);
                    if (group) setActiveTab(group.tabs[0]!);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-border-subtle bg-bg-elevated px-3 text-sm font-semibold normal-case tracking-normal text-text-primary"
                >
                  {HUB_GROUPS.map((group) => (
                    <option key={group.id} value={group.id}>{group.name}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 text-2xs font-semibold uppercase tracking-wider text-text-muted">
                Tool
                <select
                  aria-label="Choose tool"
                  value={activeTab}
                  onChange={(event) => setActiveTab(event.target.value as Tab)}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-border-subtle bg-bg-elevated px-3 text-sm font-semibold normal-case tracking-normal text-text-primary"
                >
                  {visibleSubTabs.map((tab) => (
                    <option key={tab.id} value={tab.id}>{tab.name}</option>
                  ))}
                </select>
              </label>
            </div>
          </nav>

          <div className="hidden sm:contents">
          {/* Hub Navigation */}
          <nav className="bg-bg-surface border-b border-border-subtle sticky top-0 z-20" role="navigation" aria-label="Hub navigation">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 overflow-x-auto scrollbar-none">
              <div className="flex space-x-1 py-2 min-w-max" role="tablist">
                {HUB_GROUPS.map((group) => (
                  <button
                    key={group.id}
                    onClick={() => setActiveTab(group.tabs[0]!)}
                    className={`
                      px-4 py-2 text-xs font-bold whitespace-nowrap transition-all duration-fast rounded-md
                      flex items-center gap-2 uppercase tracking-widest
                      ${activeGroup === group.id
                        ? 'bg-cyan text-bg-base shadow-glow-cyan'
                        : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                      }
                    `}
                  >
                    <span className={`text-2xs ${activeGroup === group.id ? 'text-bg-base/70' : 'text-text-muted'}`}>
                      {group.code}
                    </span>
                    <span>{group.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </nav>

          {/* Sub-Tab Navigation (Only if group has > 1 tab) */}
          {visibleSubTabs.length > 1 && (
            <nav className="bg-bg-base border-b border-border-muted sticky top-[49px] z-10" role="navigation" aria-label="Sub-tab navigation">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 overflow-x-auto scrollbar-none">
                <div className="flex space-x-4 py-2 min-w-max" role="tablist">
                  {visibleSubTabs.map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id)}
                      role="tab"
                      aria-selected={activeTab === tab.id}
                      className={`
                        flex items-center gap-2 py-1 px-1 text-xs font-medium border-b-2 transition-all
                        ${activeTab === tab.id
                          ? 'border-cyan text-cyan'
                          : 'border-transparent text-text-muted hover:text-text-secondary hover:border-border-subtle'
                        }
                      `}
                    >
                      <span className="text-[9px] font-bold tracking-[0.16em] text-text-muted">{tab.code}</span>
                      <span>{tab.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </nav>
          )}
          </div>
        </>
      )}

      {/* Main Content */}
      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {mode === 'simple' ? (
          <SimpleLanding
            onOpenAdvanced={() => enterAdvanced('calculator')}
            onOpenForecast={() => enterAdvanced('import')}
          />
        ) : (
          <>
            {/* Tab Content */}
            <div className="animate-fade-in" role="tabpanel" id={`panel-${activeTab}`}>
              {activeTab === 'calculator' && (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <StaffingModelPanel />
                  </div>
                  <div>
                    <InputPanel />
                  </div>
                  <div>
                    <ResultsDisplay />
                  </div>
                </div>
              )}

              {/* Lazy-loaded tabs */}
              <ErrorBoundary>
                <Suspense fallback={<TabLoadingFallback />}>
                  {!dbReady && DB_DEPENDENT_TABS.includes(activeTab) ? (
                    <DbLoadingState stage={initStage} error={dbError} />
                  ) : (
                    <>
                      {activeTab === 'dashboard' && <Dashboard />}
                      {activeTab === 'charts' && <ChartsPanel />}
                      {activeTab === 'multichannel' && <MultiChannelPanel />}
                      {activeTab === 'scenarios' && <ScenarioComparison />}
                      {activeTab === 'modelcomp' && <ModelComparison />}
                      {activeTab === 'capacity' && <ReverseCalculator />}
                      {activeTab === 'assumptions' && <AssumptionsPanel />}
                      {activeTab === 'historical' && <HistoricalAnalysis key={forecastVisits} initialView={forecastVisits > 0 ? 'forecast' : 'analysis'} />}
                      {activeTab === 'calendar' && <CalendarView />}
                      {activeTab === 'scheduling' && <SchedulingTab />}
                      {activeTab === 'workforce' && <WorkforceTab />}
                      {activeTab === 'bpo' && <BPOTab />}
                      {activeTab === 'simulation' && <SimulationTab />}
                      {activeTab === 'import' && (
                        <div className="space-y-6">
                          <SmartCSVImport onOpenForecast={openForecast} />
                        </div>
                      )}
                      {activeTab === 'export' && <ExportPanel />}
                      {activeTab === 'learn' && <EducationalMode />}
                    </>
                  )}
                </Suspense>
              </ErrorBoundary>
            </div>

            {/* Feature Cards - Calculator Tab Only */}
            {activeTab === 'calculator' && (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-bg-surface border border-border-subtle rounded-lg p-4 hover:border-cyan/30 transition-colors">
                  <div className="w-10 h-10 bg-cyan/10 border border-cyan/30 rounded-lg flex items-center justify-center mb-3">
                    <svg className="w-5 h-5 text-cyan" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                    </svg>
                  </div>
                  <h3 className="text-sm font-semibold text-text-primary mb-1">Interactive Charts</h3>
                  <p className="text-xs text-text-secondary">
                    Visualize service levels, costs, occupancy trends, and intraday forecasts.
                  </p>
                </div>

                <div className="bg-bg-surface border border-border-subtle rounded-lg p-4 hover:border-green/30 transition-colors">
                  <div className="w-10 h-10 bg-green/10 border border-green/30 rounded-lg flex items-center justify-center mb-3">
                    <svg className="w-5 h-5 text-green" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4" />
                    </svg>
                  </div>
                  <h3 className="text-sm font-semibold text-text-primary mb-1">Multi-Channel</h3>
                  <p className="text-xs text-text-secondary">
                    Voice, chat, email, video. Model blended agents and concurrency.
                  </p>
                </div>

                <div className="bg-bg-surface border border-border-subtle rounded-lg p-4 hover:border-magenta/30 transition-colors">
                  <div className="w-10 h-10 bg-magenta/10 border border-magenta/30 rounded-lg flex items-center justify-center mb-3">
                    <svg className="w-5 h-5 text-magenta" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
                    </svg>
                  </div>
                  <h3 className="text-sm font-semibold text-text-primary mb-1">Educational Mode</h3>
                  <p className="text-xs text-text-secondary">
                    Learn Erlang formulas with step-by-step breakdowns and explanations.
                  </p>
                </div>
              </div>
            )}

            {/* Footer */}
            <footer className="mt-12 pt-6 border-t border-border-muted">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs">
                <div>
                  <h4 className="font-semibold text-text-primary mb-2 uppercase tracking-wide text-2xs">About</h4>
                  <p className="text-text-muted leading-relaxed">
                    Comprehensive contact centre capacity planning platform.
                    Named in tribute to A.K. Erlang and Lester Bromley (creator of Erlang for Excel),
                    pioneers whose work remains the foundation of our industry.
                  </p>
                </div>
                <div>
                  <h4 className="font-semibold text-text-primary mb-2 uppercase tracking-wide text-2xs">Features</h4>
                  <ul className="text-text-muted space-y-1">
                    <li><span className="text-cyan">+</span> Erlang B, C, A formulas</li>
                    <li><span className="text-cyan">+</span> Multi-channel with concurrency</li>
                    <li><span className="text-cyan">+</span> CSV import/export</li>
                    <li><span className="text-cyan">+</span> What-if scenarios</li>
                  </ul>
                </div>
                <div>
                  <h4 className="font-semibold text-text-primary mb-2 uppercase tracking-wide text-2xs">Links</h4>
                  <ul className="text-text-muted space-y-1">
                    <li>
                      <a href="https://github.com/elecumbelly/OdeToErlangAndBromley" className="text-cyan hover:text-cyan-dim transition-colors">
                        GitHub Repository
                      </a>
                    </li>
                  </ul>
                </div>
              </div>
              <div className="mt-6 pt-4 border-t border-border-muted text-center">
                <p className="text-2xs text-text-muted">
                  {new Date().getFullYear()} SteS / MIT License / 100% Browser-Based / No Data Collection
                </p>
              </div>
            </footer>
          </>
        )}
      </main>
      <PlanningGuide mode={mode} activeTab={activeTab} onNavigate={navigateFromGuide} />
    </div>
  );
}

export default App;
