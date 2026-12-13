import { useState, type ReactNode } from 'react';
import { periodStats } from '../shared/stats';
import { addDays, bruneiToday } from '../shared/time';
import type { History, MeterSummary, Utility } from '../shared/types';
import type { HistoryState } from './App';
import { Balances, Notifications, type Note } from './Balances';
import { BarChart, BarDetail, dayNote, type Bar } from './charts';
import { dayMonth, greeting, longDay, maskMeter, money, monthLabel, monthName, num, quantity, shortDay, UTILITY } from './format';
import { LensOrb } from './Lens';
import { useAddKey } from './aiKey';

export interface Home {
  home: string;
  label: string;
  meters: MeterSummary[];
}


/** Questions worth one tap: the home's highest recent day, if it stands out, and a forecast. */
function questionsFor(home: Home, several: boolean, histories: Record<string, HistoryState>) {
  const out: { label: string; question: string }[] = [];
  const meter = home.meters.find((m) => m.utility === 'electricity');
  const state = meter && histories[meter.number];
  const where = several ? ` at ${home.label}` : '';
  if (state?.status === 'ready') {
    const end = state.data.days.at(-1)?.date;
    const s = end ? periodStats(state.data.days, 30, end) : undefined;
    if (s?.peak && !s.peak.partial && s.peak.value > s.average * 1.25) {
      out.push({ label: `Why was ${dayMonth(s.peak.date)} so high?`, question: `Why was electricity${where} so high on ${shortDay(s.peak.date)}?` });
    }
  }
  const today = bruneiToday();
  // Late in the month, next month is the useful one to forecast.
  const month = Number(today.slice(8)) >= 20 ? addDays(`${today.slice(0, 7)}-28`, 7).slice(0, 7) : today.slice(0, 7);
  const name = monthName(month);
  out.push({ label: `Forecast ${name}`, question: `What will electricity${where} cost in ${name} at my current pace?` });
  return out;
}

export function Overview({
  live,
  homes,
  home,
  histories,
  notes,
  seen,
  notesExpanded,
  checking,
  noteSlots,
  latest,
  lensOpen,
  canAsk,
  banners,
  homePicker,
  summary,
  lens,
  onExpandNotes,
  onNote,
  onPlan,
  onUsage,
  onLens,
}: {
  live: boolean;
  homes: Home[];
  home: Home;
  histories: Record<string, HistoryState>;
  notes: Note[];
  seen: Set<string>;
  notesExpanded: boolean;
  /** Whether meter histories are still arriving, so some notifications aren't known yet. */
  checking: boolean;
  /** How many notification rows to hold while checking: as many as last time. */
  noteSlots: number;
  latest?: string;
  lensOpen: boolean;
  canAsk: boolean;
  banners: ReactNode;
  homePicker: ReactNode;
  summary: ReactNode;
  lens: (recentTarget: HTMLElement | null) => ReactNode;
  onExpandNotes: (on: boolean) => void;
  onNote: (note: Note) => void;
  onPlan: (meter: MeterSummary) => void;
  /** Opens Usage, at a meter when one is given. */
  onUsage: (meter?: MeterSummary) => void;
  onLens: (question?: string) => void;
}) {
  const [recentTarget, setRecentTarget] = useState<HTMLDivElement | null>(null);
  const addKey = useAddKey();
  const chips = canAsk ? questionsFor(home, homes.length > 1, histories) : [];

  return (
    <div className={`overview ${lensOpen ? 'lens-open' : ''}`}>
      <div className="ov-top">
        <div className="ov-top-inner">
          <div className="welcome">
            <div className="welcome-text">
              <p className="eyebrow">{longDay(bruneiToday()).toUpperCase()}</p>
              <h1>{greeting()}</h1>
              <p className="lede wide-only">{latest ? `Readings up to ${latest}. USMS meters report about every 30 minutes.` : 'Waiting for the first meter reading.'}</p>
              <p className="lede narrow-only">
                {homePicker}
                {latest && <span> · updated {latest}</span>}
              </p>
            </div>
            <span className={`source ${live ? 'live' : ''}`}>
              <i aria-hidden="true" />
              {live ? 'LIVE FROM USMS' : 'EXAMPLE DATA'}
            </span>
          </div>
          {banners}
          <Notifications notes={notes} seen={seen} expanded={notesExpanded} checking={checking} slots={noteSlots} onExpand={onExpandNotes} onAction={onNote} />
        </div>
      </div>

      <div className="ov-row">
        <div className="ov-left">
          <div className="ov-dash">
            <Balances key={home.home} meters={home.meters} histories={histories} onPlan={onPlan} onOpen={onUsage} />
            <TrendCard meters={home.meters} histories={histories} where={homes.length > 1 ? ` at ${home.label}` : ''} onAsk={canAsk ? onLens : undefined} />
          </div>
          <aside className="ov-side" aria-label="What Wattson can see">
            <LookingAt homes={homes} histories={histories} latest={latest} />
            <div ref={setRecentTarget} />
          </aside>
        </div>

        <div className="ov-panel">
          <div className="ov-summary">
            {summary}
            <div className="ov-ask">
              {chips.length > 0 && (
                <div className="suggestions">
                  {chips.map((c) => (
                    <button key={c.label} className="chip" onClick={() => onLens(c.question)}>
                      {c.label}
                    </button>
                  ))}
                </div>
              )}
              <button className={`ask-field${addKey ? ' off' : ''}`} onClick={() => (addKey ? addKey() : onLens())} aria-label={addKey ? 'Add an AI key to ask Wattson' : 'Ask Wattson anything'}>
                <span>{addKey ? 'Add an AI key to ask Wattson' : 'Ask anything'}</span>
                <span className="orb-slot">
                  <LensOrb size={44} />
                </span>
              </button>
            </div>
          </div>
          <div className="ov-lens">
            {lens(recentTarget)}
          </div>
        </div>
      </div>

      <button className="card usage-link narrow-only" onClick={() => onUsage()}>
        <span>
          <strong>Usage &amp; analysis</strong>
          <span className="muted"> · charts, patterns, top-up plan</span>
        </span>
        <span aria-hidden="true">›</span>
      </button>
    </div>
  );
}

type Range = 7 | 30 | 'months';
const RANGES: { value: Range; label: string }[] = [
  { value: 7, label: 'Week' },
  { value: 30, label: 'Month' },
  { value: 'months', label: '6 months' },
];

/**
 * One chart for the home: daily use for a week or a month, or USMS monthly totals, for electricity or water.
 * Clicking a bar shows its figures beside it, with a way to ask Wattson about it.
 */
function TrendCard({ meters, histories, where, onAsk }: { meters: MeterSummary[]; histories: Record<string, HistoryState>; where: string; onAsk?: (question: string) => void }) {
  const [range, setRange] = useState<Range>(30);
  const utilities = (['electricity', 'water'] as Utility[]).filter((x) => meters.some((m) => m.utility === x));
  const [choice, setChoice] = useState<Utility>('electricity');
  const utility = utilities.includes(choice) ? choice : utilities[0];
  const meter = meters.find((m) => m.utility === utility);
  if (!meter) return null;
  const state = histories[meter.number];
  const u = UTILITY[meter.utility];
  const controls = (
    <div className="trend-controls">
      {utilities.length > 1 && (
        <div className="utility-toggle small on-card" role="group" aria-label="Utility">
          {utilities.map((x) => (
            <button key={x} className={x} aria-pressed={x === utility} onClick={() => setChoice(x)}>
              {x !== utility && <i aria-hidden="true" />}
              {UTILITY[x].name}
            </button>
          ))}
        </div>
      )}
      <div className="segmented on-card" role="group" aria-label="Period">
        {RANGES.map((r) => (
          <button key={r.label} aria-pressed={r.value === range} onClick={() => setRange(r.value)}>
            {r.label}
          </button>
        ))}
      </div>
    </div>
  );
  let body: ReactNode;
  if (!state || state.status === 'loading') body = <p className="trend-empty">Loading readings for meter {maskMeter(meter.number)}…</p>;
  else if (state.status === 'error') body = <p className="trend-empty error-text">{state.message}</p>;
  else if (!state.data.days.length) body = <p className="trend-empty">USMS didn't send any readings for this meter. Try refreshing in a minute.</p>;
  // Keyed so a clicked bar closes when the period or utility changes.
  else return <Trend key={`${meter.number}-${range}`} history={state.data} range={range} controls={controls} where={where} onAsk={onAsk} />;
  return (
    <section className="card trend" aria-label={`${u.name} use`}>
      <div className="trend-head">
        <p className="trend-label">{u.name} used</p>
        {controls}
      </div>
      {body}
    </section>
  );
}

function Trend({ history, range, controls, where, onAsk }: { history: History; range: Range; controls: ReactNode; where: string; onAsk?: (question: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const u = UTILITY[history.utility];
  const what = history.utility;
  const end = history.days.at(-1)!.date;
  const close = () => setPicked(null);
  let title: string;
  let total: number;
  let change: number | null = null;
  let average: number;
  let bars: Bar[];
  let ticks: string[];
  let detail: ReactNode = null;
  if (range === 'months') {
    const current = history.today?.date.slice(0, 7);
    const months = history.monthly;
    const complete = months.filter((m) => m.month !== current);
    title = `${u.name} used, last ${months.length} months`;
    total = months.reduce((a, m) => a + m.consumption, 0);
    average = complete.length ? complete.reduce((a, m) => a + m.consumption, 0) / complete.length : 0;
    bars = months.map((m) => ({
      key: m.month,
      value: m.consumption,
      tip: `${monthLabel(m.month)} · ${quantity(m.consumption, u.unit)}${m.month === current ? ' so far' : ''}`,
      tone: m.month === current ? 'faint' : 'strong',
    }));
    ticks = months.length ? [months[0], months[Math.floor(months.length / 2)], months[months.length - 1]].map((m) => monthLabel(m.month).split(' ')[0]) : [];
    const m = picked === null ? undefined : months[picked];
    if (m) {
      const name = monthName(m.month);
      const versus = average > 0 ? ((m.consumption - average) / average) * 100 : 0;
      const cost = m.cost !== undefined ? ` USMS charged ${money(m.cost)}.` : '';
      detail = (
        <BarDetail
          title={`${monthLabel(m.month)} · ${quantity(m.consumption, u.unit)}`}
          note={
            m.month === current
              ? `So far this month; it's still in progress.${cost}`
              : `${Math.abs(versus) < 5 ? 'About your monthly average' : `${num(Math.abs(versus), 0)}% ${versus > 0 ? 'above' : 'below'} your monthly average`} of ${quantity(average, u.unit)}.${cost}`
          }
          onAsk={onAsk && m.month !== current ? () => onAsk(`Why was ${what}${where} ${versus >= 0 ? 'higher' : 'lower'} in ${name} than in other months?`) : undefined}
          onClose={close}
        />
      );
    }
  } else {
    const s = periodStats(history.days, range, end);
    const byDate = new Map(s.days.map((d) => [d.date, d]));
    title = `${u.name} used, last ${range} days`;
    total = s.total;
    change = s.change;
    average = s.average;
    bars = [];
    const dates: string[] = [];
    for (let date = s.start, i = 0; date <= end; date = addDays(date, 1), i++) {
      const d = byDate.get(date);
      dates.push(date);
      bars.push({
        key: date,
        value: d?.value ?? null,
        tip: d ? `${shortDay(date)} · ${quantity(d.value, u.unit)}${d.partial ? ' (some readings missing)' : ''}` : `${shortDay(date)} · no readings`,
        tone: !d || d.partial ? 'muted' : range === 30 && i < range - 7 ? 'faint' : 'strong',
      });
    }
    ticks = [s.start, addDays(s.start, Math.floor(range / 2)), end].map(dayMonth);
    const day = picked === null ? undefined : byDate.get(dates[picked]);
    if (day) {
      detail = (
        <BarDetail
          title={`${shortDay(day.date)} · ${quantity(day.value, u.unit)}`}
          note={dayNote(day, s.average, `${range}-day`, u.unit, s.peak?.date === day.date)}
          onAsk={onAsk && (() => onAsk(`Why was ${what}${where} ${day.value >= s.average ? 'so high' : 'lower than usual'} on ${shortDay(day.date)}?`))}
          onClose={close}
        />
      );
    }
  }
  const avgText = num(average, average < 10 ? 2 : 1);
  return (
    <section className="card trend" aria-label={title}>
      <div className="trend-head">
        <div>
          <p className="trend-label">{title}</p>
          <p className="trend-kpi">
            {quantity(total, u.unit)}{' '}
            {change !== null && Math.abs(change) >= 0.5 && (
              <span className={change > 0 ? 'up' : 'down'} title={`Compared with the ${range} days before`}>
                {change > 0 ? '+' : '−'}
                {num(Math.abs(change), 0)}%
              </span>
            )}
          </p>
        </div>
        {controls}
      </div>
      <div className="trend-chart">
        <BarChart
          bars={bars}
          strong={u.strong}
          light={u.light}
          faint={u.faint}
          height="fill"
          axis={false}
          average={average}
          averageLabel={`avg ${avgText}`}
          gap={bars.length <= 12 ? '7%' : undefined}
          picked={picked}
          onPick={setPicked}
          detail={detail}
          label={`${title}: ${quantity(total, u.unit)}, averaging ${avgText} ${u.unit} a ${range === 'months' ? 'month' : 'day'}. Click a bar for its figures.`}
        />
      </div>
      <div className="trend-ticks" aria-hidden="true">
        {ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
    </section>
  );
}

/** What Wattson works from, shown beside the conversation. */
function LookingAt({ homes, histories, latest }: { homes: Home[]; histories: Record<string, HistoryState>; latest?: string }) {
  const ready = Object.values(histories).flatMap((h) => (h.status === 'ready' ? [h.data] : []));
  const firstDay = ready.flatMap((h) => h.days.map((d) => d.date)).sort()[0];
  const firstMonth = ready.flatMap((h) => h.monthly.map((m) => m.month)).sort()[0];
  const basis = firstDay
    ? `Daily and hourly readings since ${dayMonth(firstDay)}${firstMonth ? ` and USMS monthly totals since ${monthLabel(firstMonth).split(' ')[0]}` : ''}${latest ? `, up to ${latest}` : ''}.`
    : 'The readings on your dashboard.';
  return (
    <div className="card side-card">
      <h3>Looking at</h3>
      {homes.map((h) => (
        <div className="looking" key={h.home}>
          <span className={`looking-tile ${h.meters[0]?.utility ?? ''}`} aria-hidden="true" />
          <div>
            <p className="looking-name">{h.label}</p>
            <p className="looking-meters">{h.meters.map((m) => `${UTILITY[m.utility].name} ${maskMeter(m.number)}`).join(' · ')}</p>
          </div>
        </div>
      ))}
      <p className="looking-basis">Based on {basis.charAt(0).toLowerCase() + basis.slice(1)}</p>
    </div>
  );
}
