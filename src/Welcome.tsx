import type { ReactNode } from 'react';

const POINTS = [
  { title: 'Read-only', text: 'It reads your balances and usage, and can’t change anything. Top up in the official USMS app.' },
  { title: 'Your password isn’t kept', text: 'It’s passed to USMS to sign you in, and never stored.' },
  { title: 'Unofficial', text: 'An independent app, not affiliated with USMS Sdn Bhd, DST Network Sdn Bhd or the Government of Brunei.' },
];

/** What visitors see before connecting: what the app does, and a choice of connecting or trying the demo. */
export function Welcome({ banners, busy, onConnect, onDemo }: { banners: ReactNode; busy: boolean; onConnect: () => void; onDemo: () => void }) {
  return (
    <section className="welcome-screen" aria-labelledby="welcome-title">
      <p className="eyebrow">An unofficial companion for your USMS meters</p>
      <h1 id="welcome-title">Know what’s left on your meters</h1>
      <p className="welcome-lede">
        See your electricity and water balances, how long your credit will last, and how you use power and water through the day. Ask Wattson, the built-in assistant, about
        anything in your figures.
      </p>
      {banners}
      <div className="welcome-start">
        <button className="button primary" onClick={onConnect} disabled={busy}>
          {busy ? 'Connecting…' : 'Connect USMS'}
        </button>
        <button className="button" onClick={onDemo} disabled={busy}>
          Try the demo
        </button>
        <p className="fine">
          There’s no Watt’s Left account to create. Connecting signs you in to USMS. Your credentials are never stored or logged, and your balances are shown to you,
          not saved. Prefer to look first? The demo uses made-up figures and needs no sign-in.
        </p>
      </div>
      <ul className="welcome-points">
        {POINTS.map((p) => (
          <li key={p.title}>
            <h2>{p.title}</h2>
            <p>{p.text}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
