import { useEffect, useRef, useState } from 'react';
import type { Anomaly } from '../shared/insights';
import type { MeterSummary, Summary } from '../shared/types';
import { daysLeft } from '../shared/stats';
import type { HistoryState } from './App';
import { addDays, bruneiToday } from '../shared/time';
import { maskMeter, money, num, shortDay, UTILITY } from './format';

const remainingDays = (meter: MeterSummary, state?: HistoryState) =>
  state?.status === 'ready' ? daysLeft(meter.remainingUnits, state.data.days) : undefined;

const daysText = (left: number) => (left < 1 ? 'Less than a day' : `${Math.round(left)} ${Math.round(left) === 1 ? 'day' : 'days'}`);

/** Something that needs the household's attention. `urgent` ones need a top-up. */
export interface Note {
  id: string;
  meter: MeterSummary;
  urgent: boolean;
  title: string;
  detail: string;
  action: 'plan' | 'view' | 'ask';
  question?: string;
}

/**
 * Debits, credit running low and unusual use, across every home. Other homes are named so nothing
 * urgent hides behind the home picker.
 */
export function notifications(summary: Summary, histories: Record<string, HistoryState>, anomalies: Anomaly[], currentHome: string, canAsk: boolean): Note[] {
  const notes: Note[] = [];
  const several = new Set(summary.meters.map((m) => m.home)).size > 1;
  for (const m of summary.meters) {
    const u = UTILITY[m.utility];
    const what = several && m.home !== currentHome ? `${u.name} at ${m.label}` : u.name;
    const left = remainingDays(m, histories[m.number]);
    if (m.balance !== undefined && m.balance < 0) {
      notes.push({
        id: `${m.number}-debit`,
        meter: m,
        urgent: true,
        title: `${what} is ${money(-m.balance)} in debit`,
        detail: m.utility === 'water' ? 'If it stays negative for 48 hours, USMS takes it from your electricity credit.' : 'Top up through USMS to keep the supply on.',
        action: 'plan',
      });
    } else if (m.utility === 'electricity' && m.remainingUnits === 0) {
      notes.push({ id: `${m.number}-empty`, meter: m, urgent: true, title: `${what} has no units left`, detail: 'Top up through USMS to keep the supply on.', action: 'plan' });
    } else if (left !== undefined && left > 0 && left < 5) {
      notes.push({
        id: `${m.number}-low`,
        meter: m,
        urgent: true,
        title: `${what} runs out in about ${daysText(left).toLowerCase()}`,
        detail: m.utility === 'electricity' ? 'At your recent pace. Top up through USMS to keep the supply on.' : 'At your recent pace.',
        action: 'plan',
      });
    }
  }
  for (const a of anomalies) {
    const meter = summary.meters.find((m) => m.number === a.meter);
    if (meter) notes.push({ id: a.id, meter, urgent: false, title: a.title, detail: a.detail, action: canAsk ? 'ask' : 'view', question: a.question });
  }
  return notes;
}

const SHOWN = 3;

/**
 * The household's notifications. Some can only be worked out once every meter's history has arrived, so
 * while `checking` the card holds `slots` rows (as many as last time) and then resizes smoothly, rather than
 * appearing late and pushing the page down.
 */
export function Notifications({
  notes,
  seen,
  expanded,
  checking,
  slots,
  onExpand,
  onAction,
}: {
  notes: Note[];
  seen: Set<string>;
  expanded: boolean;
  checking: boolean;
  slots: number;
  onExpand: (on: boolean) => void;
  onAction: (note: Note) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const fresh = notes.filter((n) => !seen.has(n.id)).length;
  const shown = expanded ? notes : notes.slice(0, SHOWN);
  const waiting = checking && !expanded ? Math.max(0, Math.min(SHOWN, Math.max(1, slots)) - shown.length) : 0;
  return (
    <section className="card notes" id="notifications" aria-labelledby="notes-title" aria-busy={checking}>
      <div className="notes-head">
        <h2 id="notes-title">
          Notifications {fresh > 0 && <span className="muted-2">· {fresh} new</span>}
        </h2>
        {checking ? (
          <span className="notes-checking">Checking your readings…</span>
        ) : (
          notes.length > SHOWN && (
            <button className="text-button quiet" onClick={() => onExpand(!expanded)}>
              {expanded ? 'Show fewer' : `See all ${notes.length}`}
            </button>
          )
        )}
      </div>
      <div className="notes-frame" style={{ height }}>
        <div ref={body}>
          {shown.length > 0 || waiting > 0 ? (
            <ul className="note-list">
              {shown.map((n) => (
                <li key={n.id} className="note">
                  <span className={`note-icon ${n.urgent ? 'urgent' : n.meter.utility}`} aria-hidden="true">
                    <i />
                  </span>
                  <div className="note-body">
                    <p className="note-title">{n.title}</p>
                    <p className="note-detail">{n.detail}</p>
                  </div>
                  <button className={`pill ${n.action === 'plan' ? n.meter.utility : 'quiet'}`} onClick={() => onAction(n)}>
                    {n.action === 'plan' ? 'Top up' : n.action === 'ask' ? 'Ask Wattson' : 'View'}
                  </button>
                </li>
              ))}
              {Array.from({ length: waiting }, (_, i) => (
                <li key={`waiting-${i}`} className="note loading" aria-hidden="true">
                  <span className="note-icon" />
                  <div className="note-body">
                    <span className="sk sk-title" />
                    <span className="sk sk-detail" />
                  </div>
                  <span className="sk sk-pill" />
                </li>
              ))}
            </ul>
          ) : (
            <p className="notes-empty">Nothing needs your attention right now.</p>
          )}
        </div>
      </div>
    </section>
  );
}

/** One home's prepaid balances. On phones they stack like cards in a wallet; tap one behind to bring it forward. */
export function Balances({
  meters,
  histories,
  onPlan,
  onOpen,
}: {
  meters: MeterSummary[];
  histories: Record<string, HistoryState>;
  onPlan: (meter: MeterSummary) => void;
  /** Opens the meter's usage. */
  onOpen: (meter: MeterSummary) => void;
}) {
  // Phones fit two cards side by side.
  return (
    <div className="balances" style={{ ['--cards' as string]: Math.min(meters.length, 3), ['--phone-cards' as string]: Math.min(meters.length, 2) }}>
      {meters.map((m) => (
        <BalanceCard key={m.number} meter={m} state={histories[m.number]} onPlan={() => onPlan(m)} onOpen={() => onOpen(m)} />
      ))}
    </div>
  );
}

function BalanceCard({
  meter,
  state,
  onPlan,
  onOpen,
}: {
  meter: MeterSummary;
  state?: HistoryState;
  onPlan: () => void;
  onOpen: () => void;
}) {
  const u = UTILITY[meter.utility];
  const today = bruneiToday();
  const left = remainingDays(meter, state);
  const debit = meter.balance !== undefined && meter.balance < 0;
  const empty = !debit && meter.utility === 'electricity' && meter.remainingUnits === 0;
  const units = meter.remainingUnits === undefined ? undefined : `${num(meter.remainingUnits, 1)} ${u.unit}`;
  const sub = debit
    ? meter.utility === 'water'
      ? 'Taken from electricity after 48 h in debit'
      : 'Top up through USMS to keep the supply on'
    : empty
      ? 'Top up through USMS to keep the supply on'
      : meter.remainingUnits === 0
        ? 'No credit left'
        : left !== undefined
          ? `${daysText(left)} left${left < 30 ? `, until ${shortDay(addDays(today, Math.floor(left)))}` : ''}${units ? ` · ${units}` : ''}`
          : state?.status === 'loading'
            ? `${units ? `${units} · ` : ''}working out days left…`
            : units
              ? `${units} left`
              : (meter.error ?? 'Details unavailable');
  const amount = meter.balance === undefined ? '—' : money(meter.balance);
  return (
    <article className={`balance-card ${meter.utility}`} aria-label={`${u.name}, meter ${maskMeter(meter.number)}`}>
      {/* Covers the card so any click on it opens the usage; buttons inside sit above it. */}
      <button className="bc-open" onClick={onOpen} aria-label={`See ${u.name.toLowerCase()} usage`} />
      <div className="bc-top">
        <span className="bc-name">
          {u.name}
          {(debit || empty) && <span className="debit-pill">{debit ? 'In debit' : 'No units'}</span>}
        </span>
        <span className="mono">{maskMeter(meter.number)}</span>
      </div>
      <div>
        <p className="bc-amount">{amount}</p>
        <p className="bc-sub" title="Days left blends your last 7 days with this month so far">
          {sub}
        </p>
      </div>
      {/* An action only when one is needed: in debit, out of units, or running out within 5 days. */}
      {(debit || empty || (left !== undefined && left < 5)) && (
        <button className="bc-cta" onClick={onPlan}>
          Top up
        </button>
      )}
    </article>
  );
}
