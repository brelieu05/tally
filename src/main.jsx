import { StrictMode, Component, useState, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import BillSplitter from './components/BillSplitter.jsx';
import PullToRefresh from './components/PullToRefresh.jsx';
const DemoLanding = lazy(() => import('./components/DemoLanding.jsx'));
import { installDemoMock } from './demo.js';
import './App.css';

// A render crash used to leave a blank beige page with no clue why.
// Show the error instead so it can be reported and fixed.
class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'system-ui, sans-serif', color: '#2D2A26' }}>
        <h2 style={{ margin: '0 0 8px' }}>tally hit an error</h2>
        <p style={{ margin: '0 0 16px', color: '#8A8278' }}>
          Screenshot this and send it to Brendan/Muse so it can be fixed.
        </p>
        <pre style={{
          whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12,
          background: '#fff', border: '1px solid #E8E0D4', borderRadius: 8, padding: 12,
        }}>
          {String(this.state.error && this.state.error.stack || this.state.error)}
        </pre>
        <button
          onClick={() => window.location.reload()}
          style={{
            marginTop: 16, padding: '10px 18px', borderRadius: 8, border: 'none',
            background: '#F97316', color: '#fff', fontSize: 15, cursor: 'pointer',
          }}
        >
          Reload
        </button>
      </div>
    );
  }
}

window.__tallyMounted = true;
const root = createRoot(document.getElementById('root'));

// Standalone split page (shared link, not logged in): pull-to-refresh
// remounts the splitter so it reloads the bill from the server.
function StandaloneSplit() {
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <PullToRefresh onRefresh={() => setRefreshKey(k => k + 1)}>
      <BillSplitter key={refreshKey} />
    </PullToRefresh>
  );
}

const isSplitPath = window.location.pathname.startsWith('/split/');
const isDemoLanding = window.location.pathname === '/demo' || window.location.pathname === '/demo/';
const isDemoApp = window.location.pathname.startsWith('/demo/app');
if (isDemoApp) installDemoMock();
const isLoggedIn  = !!localStorage.getItem('tally_token') || window.location.hostname === 'localhost';

root.render(
  <StrictMode>
    <ErrorBoundary>
      {isDemoLanding ? <Suspense fallback={null}><DemoLanding /></Suspense> : isSplitPath && !isLoggedIn ? <StandaloneSplit /> : <App />}
    </ErrorBoundary>
  </StrictMode>
);
