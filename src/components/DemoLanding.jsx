const FEATURES = [
  {
    title: 'Bank auto-sync',
    body: 'Card and checking activity syncs in daily via Plaid — expenses, Zelle, and Venmo categorized automatically, deduped on transaction ID, with the balance re-anchored to the real net position (checking + savings − cards owed).',
  },
  {
    title: 'Split bills, exact to the cent',
    body: 'Itemized splits with tax, tip, and discounts distributed proportionally and rounded by largest remainder so shares always sum to the total. Share links sync live with versioned saves and conflict detection.',
  },
  {
    title: 'Who owes me',
    body: 'Unpaid split shares and manual IOUs net into one balance per person. Incoming Zelle payments auto-match to open shares — exact matches settle a split, partials reduce the balance.',
  },
  {
    title: 'Budget pace alerts',
    body: 'A weekly variable-spending budget with a midweek check: if spending is trending more than 10% over, tally sends a Web Push notification with the projected total and per-day allowance left.',
  },
  {
    title: 'Receipts via chat',
    body: 'Snap a receipt and share it to an AI assistant, which reads the items, tax, and tip and creates the split — no manual line-item entry.',
  },
  {
    title: 'PWA + home-screen widgets',
    body: 'Installable PWA with offline queueing, pull-to-refresh, and push notifications, plus Scriptable iOS widgets for balance and budget pace fed by a read-only API key.',
  },
];

export default function DemoLanding() {
  return (
    <div className="demo-landing">
      <header className="demo-hero">
        <img src="/favicon.svg" className="demo-logo" alt="" />
        <h1>tally</h1>
        <p className="demo-tagline">
          A personal finance app I built and use every day — bank auto-sync,
          bill splitting, and a weekly budget that keeps me honest.
        </p>
        <div className="demo-cta-row">
          <a className="demo-cta" href="/demo/app">Try the live demo</a>
          <a className="demo-cta-secondary" href="https://github.com/brelieu05/tally" target="_blank" rel="noreferrer">
            View on GitHub
          </a>
        </div>
        <p className="demo-note">
          The demo runs the real app on sample data, entirely in your browser.
          Click around, add expenses, split a bill — refresh to reset.
        </p>
      </header>

      <section className="demo-features">
        {FEATURES.map(f => (
          <div key={f.title} className="demo-feature card">
            <h2>{f.title}</h2>
            <p>{f.body}</p>
          </div>
        ))}
      </section>

      <section className="demo-stack card">
        <h2>Under the hood</h2>
        <p>
          React + Vite frontend, Express API, Postgres, deployed on Railway.
          JWT auth with scoped API keys for sync and widgets, a service worker
          with stale-while-revalidate caching, gzip and code-split bundles, and
          optimistic offline writes that replay when connectivity returns.
        </p>
      </section>

      <footer className="demo-footer">
        Built by <a href="https://brendanlieu.com" target="_blank" rel="noreferrer">Brendan Lieu</a>
      </footer>
    </div>
  );
}
