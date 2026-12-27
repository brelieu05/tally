import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { getQueue, enqueue, dequeue, cancelByTempId, updateQueuedPayload, makeTempId, isTempId } from './offlineQueue';
import { FontAwesomeIcon } from '@fortawesome/react-fontawesome';
import { faHouse, faCalendarDays, faArrowRightFromBracket, faScissors, faChevronDown, faCheck, faTrashCan, faGraduationCap, faWallet, faBell, faBellSlash } from '@fortawesome/free-solid-svg-icons';
import { faCalendar, faChartBar } from '@fortawesome/free-regular-svg-icons';
import Login from './components/Login';
import AddExpense from './components/AddExpense';
import ExpenseList from './components/ExpenseList';
// Non-home tabs load on first tap, keeping the initial bundle small
const WeeklyBreakdown  = lazy(() => import('./components/WeeklyBreakdown'));
const MonthlyBreakdown = lazy(() => import('./components/MonthlyBreakdown'));
const BillSplitter     = lazy(() => import('./components/BillSplitter'));
const SplitHistory     = lazy(() => import('./components/SplitHistory'));
const PeopleTab        = lazy(() => import('./components/PeopleTab'));
const DebtTracker      = lazy(() => import('./components/DebtTracker'));
const Budget           = lazy(() => import('./components/Budget'));
import PullToRefresh from './components/PullToRefresh';
import { enablePush, pushSupported } from './push';

function authHeaders(token) {
  return { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' };
}

const IS_LOCAL = window.location.hostname === 'localhost';
const IS_DEMO = window.location.pathname.startsWith('/demo');

export default function App() {
  const [token, setToken]       = useState(() => IS_DEMO ? 'demo' : IS_LOCAL ? 'local' : localStorage.getItem('tally_token'));
  const isSplitPath = /^\/split\/\w+/.test(window.location.pathname);
  const [tab, setTab]           = useState(() => {
    if (isSplitPath) return 'split';
    return new URLSearchParams(window.location.search).get('tab') || 'home';
  });
  const [splitView, setSplitView] = useState('new');
  const [openBillId, setOpenBillId] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [currentAccountId, setCurrentAccountId] = useState(() => {
    const v = localStorage.getItem('tally_account_id');
    return v ? parseInt(v) : null;
  });
  const [balance, setBalance]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const [homeDirty, setHomeDirty]   = useState(false);
  const [splitDirty, setSplitDirty] = useState(false);
  const [pendingTab, setPendingTab] = useState(null);
  const [pendingSplitView, setPendingSplitView] = useState(null);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [newAccountName, setNewAccountName] = useState('');
  const [isOnline, setIsOnline]     = useState(navigator.onLine);
  const [pendingOps, setPendingOps] = useState(() => IS_DEMO ? [] : getQueue());
  const [syncing, setSyncing]       = useState(false);
  const [syncDone, setSyncDone]     = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [notifState, setNotifState] = useState(() => !IS_DEMO && pushSupported() ? Notification.permission : 'unsupported');
  const syncingRef = useRef(false);
  const syncRef    = useRef(null);

  const syncAll = useCallback(async () => {
    const queue = getQueue();
    if (!queue.length || syncingRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setSyncDone(false);
    const idMap = {};
    for (const op of queue) {
      try {
        const hdrs = authHeaders(token);
        if (op.type === 'add_expense') {
          const res = await fetch('/api/expenses', { method: 'POST', headers: hdrs, body: JSON.stringify(op.payload) });
          if (!res.ok) break;
          const real = await res.json();
          idMap[op.tempId] = real.id;
          setExpenses(prev => {
            const i = prev.findIndex(e => e.id === op.tempId);
            return i === -1 ? [real, ...prev] : prev.map(e => e.id === op.tempId ? real : e);
          });
          dequeue(op.id);
        } else if (op.type === 'edit_expense') {
          const realId = idMap[op.payload.id] || op.payload.id;
          if (isTempId(realId)) { dequeue(op.id); continue; }
          const res = await fetch(`/api/expenses/${realId}`, { method: 'PUT', headers: hdrs, body: JSON.stringify(op.payload) });
          if (!res.ok) break;
          const updated = await res.json();
          setExpenses(prev => prev.map(e => e.id === updated.id ? updated : e));
          dequeue(op.id);
        } else if (op.type === 'delete_expense') {
          const realId = idMap[op.payload.id] || op.payload.id;
          if (!isTempId(realId)) {
            const res = await fetch(`/api/expenses/${realId}`, { method: 'DELETE', headers: hdrs });
            if (!res.ok && res.status !== 404) break;
          }
          dequeue(op.id);
        } else if (op.type === 'add_budget') {
          const res = await fetch('/api/budgets', { method: 'POST', headers: hdrs, body: JSON.stringify(op.payload) });
          if (!res.ok) break;
          dequeue(op.id);
        } else if (op.type === 'edit_budget') {
          const res = await fetch(`/api/budgets/${op.payload.id}`, { method: 'PUT', headers: hdrs, body: JSON.stringify(op.payload) });
          if (!res.ok) break;
          dequeue(op.id);
        } else if (op.type === 'delete_budget') {
          if (!isTempId(op.payload.id)) {
            await fetch(`/api/budgets/${op.payload.id}`, { method: 'DELETE', headers: hdrs });
          }
          dequeue(op.id);
        }
        setPendingOps(getQueue());
      } catch {
        break;
      }
    }
    syncingRef.current = false;
    setSyncing(false);
    const remaining = getQueue();
    setPendingOps(remaining);
    if (!remaining.length) {
      setSyncDone(true);
      setTimeout(() => setSyncDone(false), 2500);
    }
  }, [token]);

  syncRef.current = syncAll;

  useEffect(() => {
    const onOnline  = () => { setIsOnline(true);  syncRef.current?.(); };
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online',  onOnline);
    window.addEventListener('offline', onOffline);
    return () => { window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, []);

  // After initial data load, replay any queued ops
  useEffect(() => {
    if (!loading && isOnline && getQueue().length > 0) syncRef.current?.();
  }, [loading]);

  function handleTabChange(newTab) {
    if (newTab === tab) return;
    const dirty = (tab === 'home' && homeDirty) || (tab === 'split' && splitDirty && splitView === 'new');
    if (dirty) { setPendingTab(newTab); return; }
    setTab(newTab);
  }

  function handleSplitViewChange(newView) {
    if (newView === splitView) return;
    if (splitDirty && splitView === 'new') { setPendingSplitView(newView); return; }
    setSplitView(newView);
  }

  function confirmLeave() {
    if (pendingTab) { setTab(pendingTab); setPendingTab(null); }
    if (pendingSplitView) { setSplitView(pendingSplitView); setPendingSplitView(null); }
  }

  function cancelLeave() {
    setPendingTab(null);
    setPendingSplitView(null);
  }

  // Balance is anchored server-side: an amount as of a date, adjusted by
  // entry flow since that date. The daily bank sync re-anchors it to the
  // real net balance; editing it here re-anchors manually as of today.
  async function loadBalanceForAccount(accountId) {
    try {
      const res = await fetch(`/api/accounts/${accountId}/balance`, { headers: authHeaders(token) });
      const data = await res.json();
      setBalance(data.anchor_amount !== null && data.anchor_amount !== undefined ? data : null);
    } catch {
      setBalance(null);
    }
  }

  async function handleBalanceChange(val) {
    if (!currentAccountId || val === null) return;
    const asOf = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD local
    try {
      const res = await fetch(`/api/accounts/${currentAccountId}/balance`, {
        method: 'PUT',
        headers: authHeaders(token),
        body: JSON.stringify({ amount: val, as_of: asOf }),
      });
      const data = await res.json();
      if (!data.error) setBalance({ ...data, current: data.current ?? val });
    } catch (e) {
      console.error(e);
    }
  }

  useEffect(() => { if (token) fetchAll(currentAccountId); }, [token]);

  async function fetchAll(forAccountId, force = false) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (forAccountId) params.set('account_id', forAccountId);
      if (force) params.set('_', Date.now()); // bypass SW cache on pull-to-refresh
      const res = await fetch(`/api/bootstrap?${params}`, { headers: authHeaders(token) });
      if (res.status === 401) { handleLogout(); return; }
      const data = await res.json();
      setAccounts(data.accounts);
      setCategories(data.categories);
      if (data.account_id !== currentAccountId) {
        setCurrentAccountId(data.account_id);
        if (data.account_id) localStorage.setItem('tally_account_id', data.account_id);
      }
      setExpenses(data.expenses);
      setBalance(data.balance?.anchor_amount !== null && data.balance?.anchor_amount !== undefined ? data.balance : null);
    } catch (e) {
      console.error(e);
      if (!navigator.onLine) {
        const pendingAdds = getQueue()
          .filter(op => op.type === 'add_expense')
          .map(op => ({ ...op.payload, id: op.tempId }));
        if (pendingAdds.length) setExpenses(pendingAdds);
      }
    } finally {
      setLoading(false);
    }
  }

  async function switchAccount(accountId) {
    setCurrentAccountId(accountId);
    localStorage.setItem('tally_account_id', accountId);
    loadBalanceForAccount(accountId);
    setExpenses([]);
    setShowAccountModal(false);
    setLoading(true);
    try {
      const eRes = await fetch(`/api/expenses?account_id=${accountId}`, { headers: authHeaders(token) });
      setExpenses(await eRes.json());
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  async function handleAddAccount() {
    if (!newAccountName.trim()) return;
    const res = await fetch('/api/accounts', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify({ name: newAccountName.trim() }),
    });
    const newAccount = await res.json();
    if (!newAccount.error) {
      setAccounts(prev => [...prev, newAccount]);
      setNewAccountName('');
    }
  }

  async function handleDeleteAccount(id) {
    const res = await fetch(`/api/accounts/${id}`, { method: 'DELETE', headers: authHeaders(token) });
    const data = await res.json();
    if (!data.error) {
      setAccounts(prev => prev.filter(a => a.id !== id));
    }
  }

  function handleLogin(newToken) {
    if (!IS_LOCAL) localStorage.setItem('tally_token', newToken);
    setToken(newToken);
  }

  function handleLogout() {
    localStorage.removeItem('tally_token');
    if (window.caches) caches.delete('tally-api').catch(() => {});
    setToken(null);
  }

  async function handleAdd(expense) {
    const payload = { ...expense, account_id: currentAccountId };
    if (!navigator.onLine) {
      const tempId = makeTempId();
      const optimistic = { id: tempId, ...payload };
      setExpenses(prev => [optimistic, ...prev]);
      enqueue({ type: 'add_expense', tempId, payload });
      setPendingOps(getQueue());
      return optimistic;
    }
    const res = await fetch('/api/expenses', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify(payload),
    });
    const newExp = await res.json();
    setExpenses(prev => [newExp, ...prev]);
    loadBalanceForAccount(currentAccountId);
    return newExp;
  }

  async function handleDelete(id) {
    setExpenses(prev => prev.filter(e => e.id !== id));
    if (isTempId(id)) {
      cancelByTempId(id);
      setPendingOps(getQueue());
      return;
    }
    if (!navigator.onLine) {
      enqueue({ type: 'delete_expense', payload: { id } });
      setPendingOps(getQueue());
      return;
    }
    await fetch(`/api/expenses/${id}`, { method: 'DELETE', headers: authHeaders(token) });
    loadBalanceForAccount(currentAccountId);
  }

  async function handleEdit(id, updates) {
    if (isTempId(id)) {
      updateQueuedPayload(id, updates);
      setExpenses(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e));
      return { id, ...updates };
    }
    setExpenses(prev => prev.map(e => e.id === id ? { ...e, ...updates } : e));
    if (!navigator.onLine) {
      enqueue({ type: 'edit_expense', payload: { id, ...updates } });
      setPendingOps(getQueue());
      return { id, ...updates };
    }
    const res = await fetch(`/api/expenses/${id}`, {
      method: 'PUT',
      headers: authHeaders(token),
      body: JSON.stringify(updates),
    });
    const updated = await res.json();
    setExpenses(prev => prev.map(e => e.id === id ? updated : e));
    loadBalanceForAccount(currentAccountId);
    return updated;
  }

  async function handleAddCategory(cat) {
    const res = await fetch('/api/categories', {
      method: 'POST',
      headers: authHeaders(token),
      body: JSON.stringify(cat),
    });
    const newCat = await res.json();
    if (!newCat.error) setCategories(prev => [...prev, newCat].sort((a, b) => a.name.localeCompare(b.name)));
    return newCat;
  }

  if (!token) return <Login onLogin={handleLogin} />;

  const tabs = [
    { id: 'home',    label: 'Home',    icon: faHouse,          activeIcon: faHouse },
    { id: 'weekly',  label: 'Weekly',  icon: faCalendar,       activeIcon: faCalendarDays },
    { id: 'monthly', label: 'Monthly', icon: faChartBar,       activeIcon: faChartBar },
    { id: 'budget',  label: 'Budget',  icon: faWallet,         activeIcon: faWallet },
    { id: 'debt',    label: 'Debt',    icon: faGraduationCap,  activeIcon: faGraduationCap },
    { id: 'split',   label: 'Split',   icon: faScissors,       activeIcon: faScissors },
  ];

  const titles = { home: 'tally', weekly: 'weekly', monthly: 'monthly', budget: 'budget', debt: 'debt', split: 'split' };
  const currentAccount = accounts.find(a => a.id === currentAccountId);

  async function handlePullRefresh() {
    setRefreshKey(k => k + 1); // remount tab content so it refetches
    if (token) await fetchAll(currentAccountId, true);
  }

  return (
    <div className="app">
    <PullToRefresh onRefresh={handlePullRefresh}>
      <header className="app-header">
        <span className="app-title">
          <button className="header-home-btn" onClick={() => handleTabChange('home')}>
            <img src="/favicon.svg" className="header-logo" alt="" />
            <span className="header-accent">tally</span>
          </button>
          {tab !== 'home' && (
            <>
              <span className="header-divider">/</span>
              {tab === 'split'
                ? <button className="header-section-btn" onClick={() => handleTabChange('split')}>{titles[tab]}</button>
                : <span>{titles[tab]}</span>
              }
            </>
          )}
        </span>
        <div className="header-right">
          {currentAccount && (
            <button className="account-pill" onClick={() => setShowAccountModal(true)}>
              {currentAccount.name}
              <FontAwesomeIcon icon={faChevronDown} style={{ fontSize: 10 }} />
            </button>
          )}
          {notifState !== 'unsupported' && (
            <button
              className="logout-btn"
              title={notifState === 'granted' ? 'Notifications on' : 'Enable notifications'}
              onClick={async () => setNotifState(await enablePush(token))}
            >
              <FontAwesomeIcon icon={notifState === 'granted' ? faBell : faBellSlash} />
            </button>
          )}
          {!IS_LOCAL && !IS_DEMO && (
            <button className="logout-btn" onClick={handleLogout} title="Sign out">
              <FontAwesomeIcon icon={faArrowRightFromBracket} />
            </button>
          )}
        </div>
      </header>

      {IS_DEMO && (
        <div className="demo-banner">
          Demo with sample data — changes reset on refresh. <a href="/demo">About this project</a>
        </div>
      )}

      {(!isOnline || syncing || pendingOps.length > 0 || syncDone) && (
        <div className={`sync-banner${syncDone ? ' sync-banner--done' : ''}`}>
          {syncing
            ? 'Syncing changes...'
            : syncDone
            ? 'All changes synced'
            : pendingOps.length > 0
            ? `${!isOnline ? 'Offline · ' : ''}${pendingOps.length} change${pendingOps.length !== 1 ? 's' : ''} queued`
            : 'Offline'}
        </div>
      )}

      <main className="app-main" key={refreshKey}>
        <Suspense fallback={<div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>Loading…</div>}>
        {tab === 'home' && (
          <>
            <AddExpense
              categories={categories}
              onAdd={handleAdd}
              onAddCategory={handleAddCategory}
              onDirtyChange={setHomeDirty}
            />
            <ExpenseList
              expenses={expenses}
              categories={categories}
              onDelete={handleDelete}
              onEdit={handleEdit}
              loading={loading && expenses.length === 0}
              balance={balance}
              onBalanceChange={handleBalanceChange}
            />
          </>
        )}
        {tab === 'weekly'  && <WeeklyBreakdown  categories={categories} token={token} balance={balance} expenses={expenses} accountId={currentAccountId} />}
        {tab === 'monthly' && <MonthlyBreakdown categories={categories} token={token} balance={balance} expenses={expenses} accountId={currentAccountId} />}
        {tab === 'budget'  && <Budget categories={categories} token={token} accountId={currentAccountId} expenses={expenses} />}
        {tab === 'debt'    && <DebtTracker token={token} />}
        {tab === 'split' && (
          <>
            <div className="split-subtabs">
              <button className={`split-subtab ${splitView === 'new' ? 'active' : ''}`} onClick={() => handleSplitViewChange('new')}>New</button>
              <button className={`split-subtab ${splitView === 'history' ? 'active' : ''}`} onClick={() => handleSplitViewChange('history')}>History</button>
              <button className={`split-subtab ${splitView === 'people' ? 'active' : ''}`} onClick={() => handleSplitViewChange('people')}>People</button>
            </div>
            {splitView === 'new'     && <BillSplitter key={openBillId || 'new'} initialShareId={openBillId} embedded onDirtyChange={setSplitDirty} categories={categories} token={token} accountId={currentAccountId} onExpenseAdded={exp => setExpenses(prev => prev.some(e => e.id === exp.id) ? prev.map(e => e.id === exp.id ? exp : e) : [exp, ...prev])} onBillLoaded={() => { if (!IS_DEMO) window.history.replaceState(null, '', '/'); }} />}
            {splitView === 'history' && <SplitHistory token={token} onOpen={id => { setOpenBillId(id); setSplitView('new'); }} />}
            {splitView === 'people'  && <PeopleTab token={token} />}
          </>
        )}
              </Suspense>
      </main>

      {(pendingTab || pendingSplitView) && (
        <div className="modal-overlay" onClick={cancelLeave}>
          <div className="modal-sheet" onClick={e => e.stopPropagation()}>
            <span className="modal-title">Leave tab?</span>
            <p style={{ margin: '8px 0 0', fontSize: 14, color: 'var(--text-muted)' }}>
              You have unsaved input. If you leave, it will be cleared.
            </p>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={cancelLeave}>Stay</button>
              <button className="btn-primary" onClick={confirmLeave}>Leave</button>
            </div>
          </div>
        </div>
      )}

      {showAccountModal && (
        <div className="modal-overlay" onClick={() => setShowAccountModal(false)}>
          <div className="modal-sheet" onClick={e => e.stopPropagation()}>
            <span className="modal-title">Accounts</span>
            <div className="account-list">
              {accounts.map(account => (
                <div key={account.id} className={`account-item ${account.id === currentAccountId ? 'active' : ''}`}>
                  <button className="account-item-btn" onClick={() => switchAccount(account.id)}>
                    <span className="account-item-name">{account.name}</span>
                    {account.id === currentAccountId && <FontAwesomeIcon icon={faCheck} className="account-item-check" />}
                  </button>
                  {accounts.length > 1 && account.id !== currentAccountId && (
                    <button className="account-item-delete" onClick={() => handleDeleteAccount(account.id)} title="Delete account">
                      <FontAwesomeIcon icon={faTrashCan} />
                    </button>
                  )}
                </div>
              ))}
            </div>
            <div className="account-new-row">
              <input
                className="text-input"
                placeholder="New account name"
                value={newAccountName}
                onChange={e => setNewAccountName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddAccount()}
              />
              <button className="btn-primary" onClick={handleAddAccount} disabled={!newAccountName.trim()}>
                Add
              </button>
            </div>
          </div>
        </div>
      )}

    </PullToRefresh>
      <nav className="bottom-nav">
        {tabs.map(({ id, label, icon, activeIcon }) => (
          <button
            key={id}
            className={`nav-btn ${tab === id ? 'active' : ''}`}
            onClick={() => handleTabChange(id)}
          >
            <span className="nav-icon">
              <FontAwesomeIcon icon={tab === id ? activeIcon : icon} />
            </span>
            <span className="nav-label">{label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
