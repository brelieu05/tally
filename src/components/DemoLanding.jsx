import { useEffect, useRef } from 'react';
import { homeShot, weeklyShot, splitShot, peopleShot, budgetShot } from '../demoShots.js';

function Phone({ src, alt, className = '' }) {
  return (
    <div className={`demo-phone ${className}`}>
      <div className="demo-phone-notch" />
      <div className="demo-phone-screen">
        <img src={src} alt={alt} loading="lazy" />
      </div>
    </div>
  );
}

function Reveal({ children, className = '' }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      entries => entries.forEach(e => {
        if (e.isIntersecting) {
          el.classList.add('demo-revealed');
          obs.disconnect();
        }
      }),
      { threshold: 0.18 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return <div ref={ref} className={`demo-reveal ${className}`}>{children}</div>;
}

const SECTIONS = [
  {
    eyebrow: 'Split bills',
    title: 'Every dish.\nEvery cent.',
    body: 'Itemized splits with tax, tip, and discounts distributed proportionally, rounded by largest remainder so shares always sum to the total. Share a link and everyone sees the same live bill — versioned saves mean edits never clobber each other. Snap a receipt and share it to an AI assistant to have the items read for you.',
    img: splitShot,
    alt: 'tally split bill screen with itemized dishes assigned per person',
  },
  {
    eyebrow: 'Who owes me',
    title: 'No more\nmental ledger.',
    body: 'Unpaid split shares and manual IOUs net into one balance per person, with how long each has been outstanding. Incoming Zelle payments auto-match to open shares — exact matches settle a split, partials reduce the balance. One tap opens iMessage with a reminder pre-filled and pre-addressed.',
    img: peopleShot,
    alt: 'tally People screen showing who owes whom',
    flip: true,
  },
  {
    eyebrow: 'Weekly budget',
    title: 'Know where\nthe week stands.',
    body: 'A weekly variable-spending budget with daily and category breakdowns. Midweek, tally checks the pace: trending more than 10% over, and a push notification lands with the projected total and the per-day allowance left to land on budget.',
    img: weeklyShot,
    alt: 'tally weekly spending breakdown with daily chart',
  },
  {
    eyebrow: 'Budgets',
    title: 'Limits that\ntalk back.',
    body: 'Per-category budgets with live progress against actual synced spending — remaining when you are on track, overage called out the moment you cross the line.',
    img: budgetShot,
    alt: 'tally budget screen with per-category progress bars',
    flip: true,
  },
];

const MORE = [
  {
    title: 'Bank auto-sync',
    body: 'Card and checking activity syncs daily via Plaid — expenses, Zelle, and Venmo categorized automatically, deduped on transaction ID, balance re-anchored to the real net position.',
  },
  {
    title: 'PWA + widgets',
    body: 'Installable PWA with offline queueing, pull-to-refresh, and Web Push, plus Scriptable iOS home-screen widgets for balance and budget pace fed by a read-only API key.',
  },
  {
    title: 'Under the hood',
    body: 'React + Vite, Express, Postgres on Railway. JWT auth with scoped API keys, service-worker caching, gzip and code-split bundles, optimistic offline writes that replay on reconnect.',
  },
];

export default function DemoLanding() {
  return (
    <div className="demo-landing">
      <header className="demo-hero">
        <img src="/favicon.svg" className="demo-logo" alt="" />
        <p className="demo-eyebrow">tally</p>
        <h1>Your money,<br />tallied.</h1>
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
        <div className="demo-hero-phones">
          <Phone src={peopleShot} alt="tally People screen" className="demo-phone-side demo-phone-left" />
          <Phone src={homeShot} alt="tally home screen with balance and recent transactions" className="demo-phone-center" />
          <Phone src={splitShot} alt="tally split bill screen" className="demo-phone-side demo-phone-right" />
        </div>
      </header>

      {SECTIONS.map(s => (
        <Reveal key={s.eyebrow}>
          <section className={`demo-section ${s.flip ? 'demo-section-flip' : ''}`}>
            <div className="demo-section-copy">
              <p className="demo-eyebrow">{s.eyebrow}</p>
              <h2>{s.title}</h2>
              <p>{s.body}</p>
            </div>
            <Phone src={s.img} alt={s.alt} />
          </section>
        </Reveal>
      ))}

      <Reveal>
        <section className="demo-features">
          {MORE.map(f => (
            <div key={f.title} className="demo-feature card">
              <h2>{f.title}</h2>
              <p>{f.body}</p>
            </div>
          ))}
        </section>
      </Reveal>

      <Reveal>
        <section className="demo-final">
          <h2>See it in motion.</h2>
          <a className="demo-cta" href="/demo/app">Try the live demo</a>
        </section>
      </Reveal>

      <footer className="demo-footer">
        Built by <a href="https://brendanlieu.com" target="_blank" rel="noreferrer">Brendan Lieu</a>
      </footer>
    </div>
  );
}
