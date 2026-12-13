import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { daysLeft } from '../shared/stats';
import type { MeterSummary } from '../shared/types';
import { api } from './api';
import type { HistoryState } from './App';
import type { Note } from './Balances';
import { calendarDate, money, num, placeLine, readingTime, tidy, UTILITY } from './format';
import { UtilityIcon } from './icons';
import type { Home } from './Overview';
import { useStuck } from './sticky';

/** "3_phase", "3", "THREE PHASE" and the like. */
const phase = (p: string) => (/^(1|single)\b|^1_/i.test(p) ? 'Single phase' : /^(3|three)\b|^3_/i.test(p) ? 'Three phase' : tidy(p));
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What the switcher says under a home's name: how many meters, and the most pressing problem. */
function homeStatus(home: Home, notes: Note[]) {
  const count = `${home.meters.length} ${home.meters.length === 1 ? 'meter' : 'meters'}`;
  const urgent = notes.find((n) => n.urgent && n.meter.home === home.home);
  if (!urgent) return { text: `${count} · all good`, alert: false };
  const what = UTILITY[urgent.meter.utility].name.toLowerCase();
  const problem = urgent.id.endsWith('-debit') ? `${what} in debit` : urgent.id.endsWith('-empty') ? `${what} has no units` : `${what} running low`;
  return { text: `${count} · ${problem}`, alert: true };
}

/** Your homes and meters: everything USMS records about each meter, a name for each home, and the account. */
export function Meters({
  live,
  active,
  homes,
  home,
  histories,
  notes,
  synced,
  busy,
  shareNames,
  banners,
  onPickHome,
  onShareNames,
  onRefresh,
  onConnect,
  onDisconnect,
  onPlan,
  onSaved,
}: {
  live: boolean;
  /** Whether this screen is showing, so it only follows the page's scrolling then. */
  active: boolean;
  homes: Home[];
  home: Home;
  histories: Record<string, HistoryState>;
  notes: Note[];
  synced?: string;
  busy: boolean;
  shareNames: boolean;
  banners: ReactNode;
  onPickHome: (home: string) => void;
  onShareNames: (on: boolean) => void;
  onRefresh: () => void;
  onConnect: () => void;
  onDisconnect: () => void;
  onPlan: (meter: MeterSummary) => void;
  onSaved: (nicknames: Record<string, string>) => void;
}) {
  // Once the switcher sticks under the header, its subtitles fold away and the home's balances take their place.
  const sentinel = useRef<HTMLDivElement>(null);
  const stuck = useStuck(sentinel, active);

  const places = [...new Set(home.meters.map((m) => placeLine(m.place)).filter(Boolean))];
  const meterCount = homes.reduce((n, h) => n + h.meters.length, 0);

  return (
    <>
      <div className="meters-wrap meters-title">
        <div>
          <h1>Your homes</h1>
          <p className="lede wide-only">Your properties and meters as USMS records them. Give each home a name you'll recognise.</p>
        </div>
        <div className="sync">
          <span className={`sync-state ${live ? 'live' : ''}`}>
            <i aria-hidden="true" />
            {live ? `Synced with USMS ${synced ?? ''}` : 'Example data'}
          </span>
          {live && (
            <button className="button soft wide-only" onClick={onRefresh} disabled={busy}>
              {busy ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
      </div>
      {banners && <div className="meters-wrap meters-banners">{banners}</div>}

      <div ref={sentinel} className="switcher-sentinel" aria-hidden="true" />
      <div className={`switcher ${stuck ? 'stuck' : ''}`}>
        <div className="meters-wrap switcher-inner">
          <div className="home-tabs" role="tablist" aria-label="Homes">
            {homes.map((h) => {
              const status = homeStatus(h, notes);
              const on = h.home === home.home;
              return (
                <button key={h.home} role="tab" aria-selected={on} className={`home-tab ${on ? 'on' : ''}`} onClick={() => onPickHome(h.home)}>
                  <span className="home-initial" aria-hidden="true">
                    {h.label.trim().charAt(0).toUpperCase()}
                  </span>
                  <span className="home-tab-text">
                    <span className="home-tab-name">
                      {h.label}
                      {status.alert && <i className="alert-dot" aria-hidden="true" />}
                    </span>
                    <span className="home-tab-sub">{status.text}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="mini-balances" aria-hidden={!stuck}>
            {home.meters.map((m) => (
              <span key={m.number}>
                <span className="muted">{UTILITY[m.utility].name}</span>{' '}
                <b className={m.balance !== undefined && m.balance < 0 ? 'debit' : undefined}>{m.balance === undefined ? '—' : money(m.balance)}</b>
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="meters-wrap meters-body" role="tabpanel" aria-label={home.label}>
        <section className="card home-card" aria-labelledby="home-name">
          <div className="home-card-place">
            <h2 id="home-name">{home.label}</h2>
            {places.length === 1 && <p className="place">{places[0]}</p>}
          </div>
          <HomeName key={home.home} live={live} homes={homes} home={home} onSaved={onSaved} />
        </section>

        <div className="meter-cards">
          {home.meters.map((m) => (
            <MeterCard key={m.number} meter={m} state={histories[m.number]} address={places.length > 1 ? placeLine(m.place) : undefined} onPlan={() => onPlan(m)} />
          ))}
        </div>

        <section className="card account-card" aria-label="USMS account">
          <div className="account-row">
            <span className="muted">Access</span>
            <span>Read-only</span>
          </div>
          <div className="account-row">
            <span className="muted">Homes found</span>
            <span>
              {homes.length} {homes.length === 1 ? 'home' : 'homes'} · {meterCount} {meterCount === 1 ? 'meter' : 'meters'}
            </span>
          </div>
          {live && (
            <label className="account-row switch-row">
              <span>
                <span className="switch-label">Send home names to the AI</span>
                <span className="switch-help">
                  Off: the AI provider only sees "Home A" and "Home B", and the app puts your names back into Wattson's answers. On: it sees "{home.label}",
                  so charts Wattson draws show your names too. Addresses, meter numbers and your IC are never sent. Saved on this device.
                </span>
              </span>
              <input type="checkbox" role="switch" className="switch" checked={shareNames} onChange={(e) => onShareNames(e.target.checked)} />
            </label>
          )}
          {live ? (
            <button className="account-row account-action danger" onClick={onDisconnect} disabled={busy}>
              Disconnect USMS
            </button>
          ) : (
            <button className="account-row account-action" onClick={onConnect}>
              Connect USMS
            </button>
          )}
        </section>
        <p className="fine meters-note">
          Names are saved with this app, not with USMS. {shareNames && live ? 'Wattson sees these names, but never your addresses.' : 'Wattson never sees them or your addresses; it gets Home A, Home B and so on.'}
        </p>
      </div>
    </>
  );
}

/** The household's name for one home. The whole set is saved at once, so the other homes keep theirs. */
function HomeName({ live, homes, home, onSaved }: { live: boolean; homes: Home[]; home: Home; onSaved: (nicknames: Record<string, string>) => void }) {
  const saved = (h: Home) => (h.label === h.home ? '' : h.label);
  const [value, setValue] = useState(saved(home));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changed = value.trim() !== saved(home);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!changed) return;
    setBusy(true);
    setError('');
    try {
      const { nicknames } = await api.saveHomeNames(Object.fromEntries(homes.map((h) => [h.home, h.home === home.home ? value.trim() : saved(h)])));
      onSaved(nicknames);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="home-name" onSubmit={save}>
      <label htmlFor="home-name-input">Name</label>
      <div className="name-field">
        <input
          id="home-name-input"
          zps-mask=""
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={home.home}
          maxLength={32}
          autoComplete="off"
          disabled={!live || busy}
        />
        {changed ? (
          <span className="name-actions">
            <button type="button" className="text-button quiet" onClick={() => setValue(saved(home))} disabled={busy}>
              Cancel
            </button>
            <button className="button primary small" disabled={busy}>
              {busy ? 'Saving…' : 'Save'}
            </button>
          </span>
        ) : (
          live && (
            <span className="name-hint" aria-hidden="true">
              Edit
            </span>
          )
        )}
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : (
        <p className="name-help">{live ? `USMS calls this home "${home.home}". Leave the name blank to use that.` : 'Connect USMS to name your own homes.'}</p>
      )}
    </form>
  );
}

function MeterCard({ meter, state, address, onPlan }: { meter: MeterSummary; state?: HistoryState; address?: string; onPlan: () => void }) {
  const u = UTILITY[meter.utility];
  const left = state?.status === 'ready' ? daysLeft(meter.remainingUnits, state.data.days) : undefined;
  const debit = meter.balance !== undefined && meter.balance < 0;
  const empty = !debit && meter.utility === 'electricity' && meter.remainingUnits === 0;
  const active = !meter.status || /^active$/i.test(meter.status);
  const sub = debit
    ? meter.utility === 'water'
      ? 'In debit · taken from electricity after 48 h'
      : 'In debit · top up to keep the supply on'
    : empty
      ? 'No units left · top up to keep the supply on'
      : meter.remainingUnits === 0
        ? 'No credit left'
        : left !== undefined
          ? left < 1
            ? 'Less than a day at your current pace'
            : `About ${Math.round(left)} ${Math.round(left) === 1 ? 'day' : 'days'} at your current pace`
          : state?.status === 'loading'
            ? 'Working out days left…'
            : (meter.error ?? '');
  const reading = readingTime(meter.lastReadingAt);
  const facts: [string, string | undefined][] = [
    ['Units left', meter.remainingUnits === undefined ? undefined : `${num(meter.remainingUnits, 1)} ${u.unit}`],
    ['Last reading', reading && capital(reading)],
    ['Supply', meter.utility === 'electricity' && meter.phase ? phase(meter.phase) : undefined],
    ['Customer type', meter.customerType && tidy(meter.customerType)],
    ['Active since', calendarDate(meter.since)],
    ['Address', address],
  ];
  return (
    <article className={`card meter-card ${meter.utility} ${debit || empty ? 'debit' : ''}`} aria-label={`${u.name}, meter ${meter.number}`}>
      <div className="meter-card-head">
        <span className="meter-tile" aria-hidden="true">
          <UtilityIcon utility={meter.utility} size={18} />
        </span>
        <div className="meter-card-title">
          <h3>{u.name}</h3>
          <p className="mono">Meter {meter.number}</p>
        </div>
        {meter.status && (
          <span className={`status-pill ${active ? '' : 'off'}`}>
            <i aria-hidden="true" />
            {tidy(meter.status)}
          </span>
        )}
      </div>
      <div className="meter-balance">
        <div>
          <p className="meter-balance-label">Balance</p>
          <p className="meter-balance-amount">{meter.balance === undefined ? '—' : money(meter.balance)}</p>
          {sub && <p className="meter-balance-sub">{sub}</p>}
        </div>
        <button className={`pill ${debit || empty ? meter.utility : 'outline'}`} onClick={onPlan}>
          Top up
        </button>
      </div>
      <dl className="meter-facts">
        {facts
          .filter((f): f is [string, string] => Boolean(f[1]))
          .map(([k, v]) => (
            <div key={k} className={k === 'Address' ? 'wide' : undefined}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
      {meter.error && meter.balance !== undefined && <p className="fine">{meter.error}</p>}
    </article>
  );
}

