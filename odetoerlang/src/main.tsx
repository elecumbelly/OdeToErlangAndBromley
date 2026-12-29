import { Component, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ToastProvider } from './components/ui/Toast'
import { setProductivityProvider } from './store/calculatorStore'
import { useDatabaseStore } from './store/databaseStore'

setProductivityProvider((date) => useDatabaseStore.getState().getProductivityForDate(date));

// Simple error boundary that doesn't depend on any UI components
class RootErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <div style={{
          minHeight: '100vh',
          background: '#000000',
          color: '#E6E6E9',
          padding: '2rem',
          fontFamily: 'Helvetica, "Helvetica Neue", Arial, sans-serif',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center'
        }}>
          <h1 style={{ color: '#FFEF00', marginBottom: '1rem', fontSize: '1.5rem', fontWeight: 'bold' }}>Application Error</h1>
          <div style={{ background: '#0a0a0a', padding: '1.5rem', border: '1px solid rgba(230, 230, 233, 0.18)', maxWidth: '40rem', width: '100%' }}>
            <p style={{ marginBottom: '1rem', color: '#E6E6E9' }}>{this.state.error.message}</p>
            <button
              onClick={() => window.location.reload()}
              style={{
                marginTop: '1rem',
                padding: '0.5rem 1rem',
                background: '#FFEF00',
                color: '#000000',
                border: 'none',
                borderRadius: '0.25rem',
                cursor: 'pointer',
                fontWeight: '600'
              }}
            >
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Application root element was not found.');
}

const root = (import.meta.hot?.data.root as Root | undefined) ?? createRoot(rootElement);
if (import.meta.hot) {
  import.meta.hot.data.root = root;
}

root.render(
  <RootErrorBoundary>
    <ToastProvider>
      <App />
    </ToastProvider>
  </RootErrorBoundary>
)
