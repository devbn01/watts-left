import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { rangeStats } from '../shared/insights';
import { busiestWindow, daysLeft, isWeekend, markPartial, median, periodStats, type PeriodStats } from '../shared/stats';
import { TIERS } from '../shared/tariffs';
import { addDays } from '../shared/time';
import type { History, MeterSummary, Utility } from '../shared/types';
import type { HistoryState } from './App';
import { BarChart, BarDetail, dayNote, heatColour, Heatmap, type Bar, type HeatCell } from './charts';
import { dayMonth, hourLabel, hourSpan, money, monthLabel, monthName, num, quantity, readingTime, shortDay, UTILITY } from './format';
import type { Home } from './Overview';
import { stickyTop, useStuck } from './sticky';
import { TopUpPlanner } from './TopUpPlanner';
import { useAddKey } from './aiKey';

const SECTIONS = ['Trends', 'Patterns', 'Cost & planning'];
// Scrolling over this many pixels before the bar sticks brings the small title fully in.
const TITLE_RANGE = 72;

const percent = (change: number) => `${change > 0 ? '+' : '−'}${num(Math.abs(change), 0)}%`;

/**
 * Usage & analysis for the home in view: Trends, Patterns, then Cost & planning, on one page. Once the
 * title scrolls away a sticky bar keeps the context and tracks the section in view.
 */
export function Usage({
  home,
  several,
  histories,
  initial,
  active,
  updated,
  banners,
  onAsk,
  onTopUp,
}: {
  home: Home;
  several: boolean;
  histories: Record<string, HistoryState>;
  initial?: MeterSummary;
  /** Whether this screen is showing, so it only follows the page's scrolling then. */
  active: boolean;
  updated?: string;
  banners?: ReactNode;
  onAsk?: (question: string) => void;
  /** Opens the top-up dialog for a meter. */
  onTopUp: (meter: MeterSummary) => void;
}) {
  const utilities = (['electricity', 'water'] as Utility[]).filter((u) => home.meters.some((m) => m.utility === u));
  const [choice, setChoice] = useState<Utility>(initial?.utility ?? 'electricity');
  const [meterNo, setMeterNo] = useState(initial?.number ?? '');
  const [section, setSection] = useState(0);
  const sentinel = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const miniTitle = useRef<HTMLDivElement>(null);
  const heads = useRef<(HTMLElement | null)[]>([]);

  const stuck = useStuck(sentinel, active);

  useEffect(() => {
    if (!active) return;
    const follow = () => {
      // As the page title slides under the header, the bar's small title fades in and the chips move over with
      // the scroll, rather than snapping across when the bar sticks. Set as CSS variables to skip re-rendering.
      const line = sentinel.current?.getBoundingClientRect().top;
      if (bar.current && miniTitle.current && line !== undefined) {
        const p = Math.min(1, Math.max(0, (stickyTop() + TITLE_RANGE - line) / TITLE_RANGE));
        bar.current.style.setProperty('--p', p.toFixed(3));
        bar.current.style.setProperty('--title-w', `${miniTitle.current.scrollWidth}px`);
        // Whether anything in the bar's title side is showing, so its switch can be reached only then.
        bar.current.dataset.titled = p > 0 ? 'yes' : '';
      }
      const max = document.documentElement.scrollHeight - window.innerHeight;
      // A section counts as current once its heading is within 130px of the header, as in the design.
      const offset = stickyTop() + Math.max(130, (bar.current?.offsetHeight ?? 0) + 24);
      let current = 0;
      heads.current.forEach((el, i) => {
        if (el && el.getBoundingClientRect().top - offset <= 0) current = i;
      });
      if (max > 4 && window.scrollY >= max - 4) current = SECTIONS.length - 1;
      setSection(current);
    };
    follow();
    window.addEventListener('scroll', follow, { passive: true });
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow);
      window.removeEventListener('resize', follow);
    };
  }, [active]);

  // The small title's text changes with the utility, so its width is measured after every render too.
  useLayoutEffect(() => {
    if (bar.current && miniTitle.current) bar.current.style.setProperty('--title-w', `${miniTitle.current.scrollWidth}px`);
  });

  const goTo = (i: number) => {
    const el = heads.current[i];
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - stickyTop() - (bar.current?.offsetHeight ?? 0) - 12, behavior: 'smooth' });
  };

  const utility = utilities.includes(choice) ? choice : utilities[0];
  if (!utility) return <div className="card placeholder">USMS hasn't listed any meters for {home.label}.</div>;
  const meters = home.meters.filter((m) => m.utility === utility);
  const meter = meters.find((m) => m.number === meterNo) ?? meters[0];
  const state = histories[meter.number];
  const u = UTILITY[utility];
  const history = state?.status === 'ready' ? state.data : undefined;
  const end = history?.days.at(-1)?.date;
  const s = history && end ? periodStats(history.days, 30, end) : undefined;
  const where = several ? ` at ${home.label}` : '';
  const sectionRef = (i: number) => (el: HTMLElement | null) => {
    heads.current[i] = el;
  };

  let body: ReactNode;
  if (!state || state.status === 'loading') body = <div className="card placeholder">Loading readings for this meter…</div>;
  else if (state.status === 'error') body = <div className="card placeholder error-text">{state.message}</div>;
  else if (!history || !end || !s) body = <div className="card placeholder">USMS didn't send any readings for this meter. Try refreshing in a minute.</div>;
  else
    body = (
      <>
        {history.warnings.map((w) => (
          <div className="error-banner" role="status" key={w}>
            {w}
          </div>
        ))}
        <h2 className="section-eyebrow" ref={sectionRef(0)}>
          Trends
        </h2>
        <Kpis meter={meter} history={history} s={s} />
        <DailyCard history={history} s={s} end={end} where={where} onAsk={onAsk} />
        <div className="usage-pair weekly">
          <WeekCompare meters={home.meters} histories={histories} where={where} onAsk={onAsk} />
          <MonthlyCard history={history} where={where} onAsk={onAsk} />
        </div>

        <h2 className="section-eyebrow" ref={sectionRef(1)}>
          Patterns
        </h2>
        <div className="usage-pair patterns">
          <HourCard history={history} where={where} onAsk={onAsk} />
          <UnusualCard meters={home.meters} histories={histories} focus={utility} where={where} onAsk={onAsk} />
        </div>
        {history.heat.length > 0 && hourly(history.hourProfile) && <HeatCard history={history} where={where} onAsk={onAsk} />}

        <h2 className="section-eyebrow" ref={sectionRef(2)}>
          Cost &amp; planning
        </h2>
        <div className="usage-pair even">
          <PayingCard history={history} s={s} />
          <TopUpPlanner meter={meter} history={history} home={home.label} onTopUp={() => onTopUp(meter)} />
        </div>
      </>
    );

  // The page's own switch, and a compact copy in the sticky bar for once that has scrolled away.
  const toggle = (extra = '') =>
    utilities.length > 1 && (
      <div className={`utility-toggle ${extra}`} role="group" aria-label="Utility">
        {utilities.map((x) => (
          <button key={x} className={x} aria-pressed={x === utility} onClick={() => setChoice(x)}>
            {x !== utility && <i aria-hidden="true" />}
            {UTILITY[x].name}
          </button>
        ))}
      </div>
    );

  const today = history?.today;
  return (
    <div className="usage">
      <div className="usage-title">
        <div>
          <h1>Usage</h1>
          <p className="lede">
            {today ? (
              <>
                Today so far <b>{quantity(today.value, u.unit)}</b>, up to {readingTime(today.lastAt)?.replace(/^today /, '')}
              </>
            ) : (
              `${u.name} at ${home.label}`
            )}
          </p>
        </div>
        <div className="usage-controls">
          {meters.length > 1 && (
            <label className="select-label">
              <span className="sr-only">Meter</span>
              <select value={meter.number} onChange={(e) => setMeterNo(e.target.value)}>
                {meters.map((m) => (
                  <option key={m.number} value={m.number}>
                    Meter {m.number}
                  </option>
                ))}
              </select>
            </label>
          )}
          {toggle()}
        </div>
      </div>

      {banners}

      <div ref={sentinel} className="switcher-sentinel" aria-hidden="true" />
      <div ref={bar} className={`context-bar ${stuck ? 'stuck' : ''}`}>
        <div className="context-inner">
          <div className="context-title" ref={miniTitle} aria-hidden={!stuck}>
            <span className="context-name">Usage</span>
            <span className="context-figures">
              {u.name}
              {s && ` · ${quantity(s.total, u.unit)}`}
              <span className="wide-only"> · 30 days</span>
            </span>
          </div>
          <nav className="section-chips" aria-label="Sections">
            {SECTIONS.map((label, i) => (
              <button key={label} aria-current={i === section ? 'true' : undefined} onClick={() => goTo(i)}>
                {label}
              </button>
            ))}
          </nav>
          {updated && <span className="context-updated">Updated {updated.replace(/^today /, '')}</span>}
          {toggle('small context-toggle')}
        </div>
      </div>

      {body}
    </div>
  );
}

function Kpis({ meter, history, s }: { meter: MeterSummary; history: History; s: PeriodStats }) {
  const u = UTILITY[history.utility];
  const left = daysLeft(meter.remainingUnits, history.days);
  const tiles: { label: string; value: string; unit: string; note: string; tone?: 'up' }[] = [
    {
      label: 'Last 30 days',
      value: num(s.total, s.total < 100 ? 1 : 0),
      unit: u.unit,
      note:
        s.change === null
          ? `${s.coverage} of 30 days have readings`
          : Math.abs(s.change) < 0.5
            ? 'About the same as the 30 days before'
            : `${s.change > 0 ? 'Up' : 'Down'} ${num(Math.abs(s.change), 0)}% on the 30 days before`,
      tone: s.change !== null && s.change >= 0.5 ? 'up' : undefined,
    },
    {
      label: 'Daily average',
      value: num(s.average, s.average < 10 ? 2 : 1),
      unit: u.unit,
      note: s.weekendAverage !== undefined ? `Fri & Sun average ${num(s.weekendAverage, s.weekendAverage < 10 ? 2 : 1)}` : 'No weekend days yet',
    },
    { label: 'Cost from USMS', value: s.cost !== undefined ? money(s.cost) : '—', unit: '', note: s.rate !== undefined ? `Average ${num(s.rate * 100, 1)}¢ per ${u.unit}` : 'USMS sent no costs for this period' },
    { label: 'Credit lasts', value: left === undefined ? '—' : num(left, 0), unit: left === undefined ? '' : 'days', note: left === undefined ? 'Needs a few days of readings' : 'At your recent pace' },
  ];
  return (
    <div className="kpis">
      {tiles.map((t) => (
        <div className="card kpi" key={t.label}>
          <p className="kpi-label">{t.label}</p>
          <p className="kpi-value">
            {t.value}
            {t.unit && <span>{t.unit}</span>}
          </p>
          <p className={`kpi-note ${t.tone ?? ''}`}>{t.note}</p>
        </div>
      ))}
    </div>
  );
}

/** Daily use for 30 days. Clicking a bar puts that day's figures beside it, with a way to ask Lens. */
function DailyCard({ history, s, end, where, onAsk }: { history: History; s: PeriodStats; end: string; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const u = UTILITY[history.utility];
  const byDate = new Map(s.days.map((d) => [d.date, d]));
  const bars: Bar[] = [];
  const dates: string[] = [];
  for (let date = s.start, i = 0; date <= end; date = addDays(date, 1), i++) {
    const d = byDate.get(date);
    dates.push(date);
    bars.push({
      key: date,
      value: d?.value ?? null,
      label: i % 7 === 0 || date === end ? String(Number(date.slice(8))) : '',
      tip: d ? `${shortDay(date)} · ${quantity(d.value, u.unit)}${d.partial ? ' (some readings missing)' : ''}` : `${shortDay(date)} · no readings`,
      tone: !d || d.partial ? 'muted' : isWeekend(date) ? 'strong' : 'light',
    });
  }
  const complete = s.days.filter((d) => !d.partial);
  const lowest = complete.length ? complete.reduce((a, b) => (b.value < a.value ? b : a)) : undefined;
  const missing = s.days.some((d) => d.partial) || s.coverage < 30;
  const day = picked === null ? undefined : byDate.get(dates[picked]);
  const detail = day && (
    <BarDetail
      title={`${shortDay(day.date)} · ${quantity(day.value, u.unit)}`}
      note={dayNote(day, s.average, '30-day', u.unit, s.peak?.date === day.date)}
      onAsk={onAsk && (() => onAsk(`Why was ${history.utility}${where} ${day.value >= s.average ? 'so high' : 'lower than usual'} on ${shortDay(day.date)}?`))}
      onClose={() => setPicked(null)}
    />
  );
  return (
    <section className="card usage-card" aria-labelledby="daily-title">
      <div className="card-head">
        <h3 id="daily-title">
          Daily use, {shortDay(s.start)} – {shortDay(end)}
        </h3>
        <span className="legend">
          <i style={{ background: u.strong }} /> Fri &amp; Sun (weekend)
          <i style={{ background: u.light }} /> Weekday
          {missing && (
            <>
              <i style={{ background: 'var(--bar-empty)' }} /> Missing readings
            </>
          )}
        </span>
      </div>
      <BarChart
        bars={bars}
        strong={u.strong}
        light={u.light}
        height={240}
        picked={picked}
        onPick={setPicked}
        detail={detail}
        label={`Daily ${u.name.toLowerCase()} use in ${u.unit}, ${shortDay(s.start)} to ${shortDay(end)}. Click a bar for that day's figures.`}
      />
      {s.peak && (
        <p className="card-foot">
          Highest day: <b>{`${shortDay(s.peak.date)}, ${quantity(s.peak.value, u.unit)}`}</b>.
          {lowest && lowest.date !== s.peak.date ? ` Lowest: ${shortDay(lowest.date)}, ${quantity(lowest.value, u.unit)}.` : ''}
        </p>
      )}
    </section>
  );
}

/** This week against last for each of the home's meters, so electricity and water sit side by side. */
function WeekCompare({ meters, histories, where, onAsk }: { meters: MeterSummary[]; histories: Record<string, HistoryState>; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const rows = meters.flatMap((m) => {
    const h = histories[m.number];
    const end = h?.status === 'ready' ? h.data.days.at(-1)?.date : undefined;
    if (h?.status !== 'ready' || !end) return [];
    return [{ meter: m, end, now: rangeStats(h.data.days, addDays(end, -6), end), before: rangeStats(h.data.days, addDays(end, -13), addDays(end, -7)) }];
  });
  if (!rows.length) return null;
  const sameKind = new Set(meters.map((m) => m.utility)).size < meters.length;
  const start = addDays(rows[0].end, -6);
  return (
    <section className="card usage-card" aria-labelledby="week-title">
      <div>
        <h3 id="week-title">This week vs last</h3>
        <p className="card-sub">
          {shortDay(start).replace(/ \w+$/, '')} – {shortDay(rows[0].end)}
        </p>
      </div>
      {rows.map(({ meter, now, before }) => {
        const u = UTILITY[meter.utility];
        const top = Math.max(now.total, before.total) * 1.05 || 1;
        const change = before.total > 0 && now.daysWithReadings === 7 && before.daysWithReadings === 7 ? ((now.total - before.total) / before.total) * 100 : null;
        const gaps = now.incompleteDays > 0 || now.daysWithReadings < 7 || before.incompleteDays > 0 || before.daysWithReadings < 7;
        const on = picked === meter.number;
        const close = () => setPicked(null);
        return (
          <div className="pick-item" key={meter.number}>
            <button className={`compare ${on ? 'picked' : ''}`} onClick={() => setPicked(on ? null : meter.number)} aria-expanded={on}>
              <span className="compare-head">
                <span>
                  {u.name}
                  {sameKind ? ` · meter ${meter.number.slice(-4)}` : ''}
                </span>
                {change !== null && <span className={change >= 0.5 ? 'up' : 'flat'}>{Math.abs(change) < 0.5 ? 'Same' : percent(change)}</span>}
              </span>
              <span className="compare-row">
                <span>This week</span>
                <span className="track">
                  <i style={{ width: `${(now.total / top) * 100}%`, background: u.strong }} />
                </span>
                <b>{quantity(now.total, u.unit)}</b>
              </span>
              <span className="compare-row">
                <span>Last week</span>
                <span className="track">
                  <i style={{ width: `${(before.total / top) * 100}%`, background: '#cfd4da' }} />
                </span>
                <span>{quantity(before.total, u.unit)}</span>
              </span>
              {gaps && <span className="compare-note">Some readings are missing, so these totals may be low.</span>}
            </button>
            {on && (
              <div className="chart-pop list-pop">
                <BarDetail
                  title={`${u.name} · this week ${quantity(now.total, u.unit)}`}
                  note={`About ${quantity(now.average, u.unit)} a day, against ${quantity(before.average, u.unit)} a day the week before.${change === null ? '' : Math.abs(change) < 0.5 ? ' About the same overall.' : ` ${change > 0 ? 'Up' : 'Down'} ${num(Math.abs(change), 0)}% overall.`}`}
                  onAsk={
                    onAsk && change !== null && Math.abs(change) >= 5
                      ? () => onAsk(`Why was ${meter.utility}${where} ${change > 0 ? 'up' : 'down'} ${num(Math.abs(change), 0)}% this week compared with last week?`)
                      : undefined
                  }
                  onClose={close}
                />
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}

function MonthlyCard({ history, where, onAsk }: { history: History; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const u = UTILITY[history.utility];
  if (!history.monthly.length) return null;
  const max = Math.max(...history.monthly.map((m) => m.consumption), 1);
  const current = history.today?.date.slice(0, 7);
  const inProgress = Boolean(current && history.monthly.some((m) => m.month === current));
  const complete = history.monthly.filter((m) => m.month !== current);
  const average = complete.length ? complete.reduce((a, m) => a + m.consumption, 0) / complete.length : 0;
  return (
    <section className="card usage-card" id="monthly" aria-labelledby="monthly-title">
      <div className="card-head">
        <h3 id="monthly-title">Monthly totals reported by USMS</h3>
        {inProgress && current && <span className="card-meta">{monthLabel(current).split(' ')[0]} is still in progress</span>}
      </div>
      <div className="months">
        {history.monthly.map((m) => {
          const on = picked === m.month;
          const versus = average > 0 ? ((m.consumption - average) / average) * 100 : 0;
          const cost = m.cost !== undefined ? ` USMS charged ${money(m.cost)}${m.consumption > 0 ? `, ${num((m.cost / m.consumption) * 100, 1)}¢ per ${u.unit}` : ''}.` : '';
          return (
            <div className="pick-item" key={m.month}>
              <button className={`month-row ${on ? 'picked' : ''}`} onClick={() => setPicked(on ? null : m.month)} aria-expanded={on}>
                <span className="month-name">{monthLabel(m.month).split(' ')[0]}</span>
                <span className="track">
                  <i style={{ width: `${(m.consumption / max) * 100}%`, background: m.month === current ? u.light : u.strong }} />
                </span>
                <span className="month-value">{quantity(m.consumption, u.unit)}</span>
                <span className="month-cost">{m.cost !== undefined ? money(m.cost) : '—'}</span>
              </button>
              {on && (
                <div className="chart-pop list-pop">
                  <BarDetail
                    title={`${monthLabel(m.month)} · ${quantity(m.consumption, u.unit)}`}
                    note={
                      m.month === current
                        ? `So far this month; it's still in progress.${cost}`
                        : `${Math.abs(versus) < 5 ? 'About your monthly average' : `${num(Math.abs(versus), 0)}% ${versus > 0 ? 'above' : 'below'} your monthly average`} of ${quantity(average, u.unit)}.${cost}`
                    }
                    onAsk={
                      onAsk && m.month !== current
                        ? () => onAsk(`Why was ${history.utility}${where} ${versus >= 0 ? 'higher' : 'lower'} in ${monthName(m.month)} than in other months?`)
                        : undefined
                    }
                    onClose={() => setPicked(null)}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

function HourCard({ history, where, onAsk }: { history: History; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const u = UTILITY[history.utility];
  const profile = history.hourProfile;
  if (profile.every((v) => v === null)) {
    return <div className="card usage-card placeholder">Hourly readings aren't available for this meter yet.</div>;
  }
  if (!hourly(profile)) {
    return (
      <section className="card usage-card" aria-labelledby="hours-title">
        <h3 id="hours-title">When you use it</h3>
        <p className="card-foot">This meter reports to USMS about once a day, so there's no hour-by-hour pattern to show.</p>
      </section>
    );
  }
  const peak = busiestWindow(profile, 4);
  const inPeak = (h: number) => (h - peak.start + 24) % 24 < 4;
  const daily = profile.reduce<number>((a, v) => a + (v ?? 0), 0);
  const overnight = profile.slice(0, 6).filter((v): v is number => v !== null);
  const bars: Bar[] = profile.map((v, h) => ({
    key: String(h),
    value: v,
    label: h % 6 === 0 || h === 23 ? hourLabel(h) : '',
    tip: `${hourLabel(h)}:00 · ${v === null ? 'no readings' : `${num(v, 2)} ${u.unit} on average`}`,
    tone: v === null ? 'muted' : inPeak(h) ? 'strong' : 'light',
  }));
  const v = picked === null ? null : profile[picked];
  const perHour = daily / 24;
  const detail = picked !== null && v !== null && (
    <BarDetail
      title={`${hourSpan(picked, picked + 1)} · ${quantity(v, u.unit)} on average`}
      note={[
        daily > 0 ? `${num((v / daily) * 100, 0)}% of your day's use.` : '',
        perHour > 0 && v >= perHour * 1.5 ? `About ${num(v / perHour, 1)}× an average hour.` : perHour > 0 && v <= perHour * 0.67 ? 'One of your quieter hours.' : '',
        inPeak(picked) ? 'Part of your busiest four hours.' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onAsk={onAsk && (() => onAsk(`What uses ${history.utility}${where} around ${hourSpan(picked, picked + 1)}?`))}
      onClose={() => setPicked(null)}
    />
  );
  return (
    <section className="card usage-card" aria-labelledby="hours-title">
      <div>
        <h3 id="hours-title">When you use it</h3>
        <p className="card-sub">Average {u.unit} in each hour, last 30 days</p>
      </div>
      <BarChart
        bars={bars}
        strong={u.strong}
        light={u.light}
        height={190}
        picked={picked}
        onPick={setPicked}
        detail={detail}
        label={`Average ${u.name.toLowerCase()} use by hour of day. Click a bar for that hour's figures.`}
      />
      <p className="card-foot">
        <b>
          {hourSpan(peak.start, peak.start + 4)} is {daily > 0 ? num((peak.total / daily) * 100, 0) : 0}% of your day
        </b>{' '}
        ({num(peak.total, 2)} of {num(daily, 2)} {u.unit}).
        {history.utility === 'electricity' && overnight.length > 0 && ` Overnight it never drops below ${num(Math.min(...overnight), 2)} kWh an hour: that's what stays on all the time.`}
      </p>
    </section>
  );
}

/** Whether use is spread over the day. Meters that report once a day put it all in one hour. */
const hourly = (hours: (number | null)[]) => hours.filter((v) => v !== null && v > 0).length >= 6;

/** The day in the last 14 that stood furthest above the usual, for one meter. */
function biggestDay(history: History) {
  const complete = markPartial(history.days).filter((d) => !d.partial);
  const end = history.days.at(-1)?.date;
  if (!end || complete.length < 10) return undefined;
  const recent = complete.filter((d) => d.date > addDays(end, -14));
  if (!recent.length) return undefined;
  const top = recent.reduce((a, b) => (b.value > a.value ? b : a));
  const usual = median(complete.filter((d) => d.date > addDays(end, -42) && d.date !== top.date).map((d) => d.value));
  if (usual <= 0) return undefined;
  const floor = history.utility === 'electricity' ? 5 : 0.3;
  const change = ((top.value - usual) / usual) * 100;
  return { date: top.date, value: top.value, usual, change, unusual: change >= 25 && top.value - usual >= floor, end };
}

function UnusualCard({ meters, histories, focus, where, onAsk }: { meters: MeterSummary[]; histories: Record<string, HistoryState>; focus: Utility; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<number | null>(null);
  const addKey = useAddKey();
  const found = meters.flatMap((m) => {
    const h = histories[m.number];
    if (h?.status !== 'ready') return [];
    const day = biggestDay(h.data);
    return day ? [{ meter: m, history: h.data, day }] : [];
  });
  const unusual = found.filter((f) => f.day.unusual).sort((a, b) => b.day.change - a.day.change);
  const main = unusual[0] ?? found.find((f) => f.meter.utility === focus) ?? found[0];
  if (!main) return <div className="card usage-card placeholder">Unusual days show here once there are a few weeks of readings.</div>;
  const other = unusual.find((f) => f !== main);
  const u = UTILITY[main.meter.utility];
  const dates = Array.from({ length: 14 }, (_, i) => addDays(main.day.end, i - 13));
  const days = dates.map((date) => main.history.days.find((d) => d.date === date));
  const bars: Bar[] = days.map((d, i) => ({
    key: dates[i],
    value: d?.value ?? null,
    tip: d ? `${shortDay(d.date)} · ${quantity(d.value, u.unit)}` : `${shortDay(dates[i])} · no readings`,
    tone: !d ? 'muted' : main.day.unusual && d.date === main.day.date ? 'strong' : 'faint',
  }));
  const day = picked === null ? undefined : days[picked];
  const versus = day ? ((day.value - main.day.usual) / main.day.usual) * 100 : 0;
  const detail = day && (
    <BarDetail
      title={`${shortDay(day.date)} · ${quantity(day.value, u.unit)}`}
      note={Math.abs(versus) < 5 ? `About your usual ${quantity(main.day.usual, u.unit)} a day.` : `${num(Math.abs(versus), 0)}% ${versus > 0 ? 'above' : 'below'} your usual ${quantity(main.day.usual, u.unit)} a day.`}
      onAsk={onAsk && (() => onAsk(`Why was ${main.meter.utility}${where} ${versus >= 0 ? 'so high' : 'lower than usual'} on ${shortDay(day.date)}?`))}
      onClose={() => setPicked(null)}
    />
  );
  return (
    <section className="card usage-card" aria-labelledby="unusual-title">
      <div>
        <h3 id="unusual-title">Unusual use</h3>
        <p className="card-sub">Days well above your usual, last 14 days</p>
      </div>
      {main.day.unusual ? (
        <div>
          <p className="unusual-figure">
            {percent(main.day.change)}{' '}
            <span>
              {u.name.toLowerCase()} · {shortDay(main.day.date)}
            </span>
          </p>
          <p className="card-sub">
            {quantity(main.day.value, u.unit)} against a usual {quantity(main.day.usual, u.unit)}
          </p>
        </div>
      ) : (
        <p className="unusual-none">
          Nothing unusual. The highest day was {shortDay(main.day.date)}, close to your usual {quantity(main.day.usual, u.unit)}.
        </p>
      )}
      <BarChart
        bars={bars}
        strong={u.strong}
        light={u.light}
        faint={u.faint}
        height={64}
        axis={false}
        gap="4px"
        picked={picked}
        onPick={setPicked}
        detail={detail}
        label={`${u.name} use for the last 14 days${main.day.unusual ? `, with ${shortDay(main.day.date)} highlighted` : ''}. Click a bar for that day's figures.`}
      />
      <div className="unusual-foot">
        <span>
          {other ? (
            <>
              <b>{percent(other.day.change)}</b>{' '}
              <span className="muted">
                {other.meter.utility} · {shortDay(other.day.date)}
              </span>
            </>
          ) : (
            <span className="muted">{found.length > 1 ? 'Nothing else stands out' : ''}</span>
          )}
        </span>
        {main.day.unusual &&
          (onAsk ? (
            <button className="text-button" onClick={() => onAsk(`Why was ${main.meter.utility}${where} so high on ${shortDay(main.day.date)}?`)}>
              Ask Wattson
            </button>
          ) : (
            addKey && (
              <button className="text-button quiet" onClick={addKey}>
                Add an AI key to ask Wattson
              </button>
            )
          ))}
      </div>
    </section>
  );
}

function HeatCard({ history, where, onAsk }: { history: History; where: string; onAsk?: (q: string) => void }) {
  const [picked, setPicked] = useState<HeatCell | null>(null);
  const u = UTILITY[history.utility];
  const cell = picked && history.heat[picked.row];
  const v = picked && cell ? cell.hours[picked.hour] : null;
  const usual = picked ? history.hourProfile[picked.hour] : null;
  const span = picked ? hourSpan(picked.hour, picked.hour + 1) : '';
  const ratio = v !== null && usual ? v / usual : undefined;
  const detail = picked && cell && (
    <BarDetail
      title={`${shortDay(cell.date)}, ${span} · ${v === null ? 'no reading' : quantity(v, u.unit)}`}
      note={
        v === null
          ? 'USMS has no reading for this hour.'
          : ratio === undefined || usual === null
            ? ''
            : ratio >= 1.5
              ? `${num(ratio, 1)}× your usual for ${span} (${quantity(usual, u.unit)}).`
              : ratio <= 0.67
                ? `Below your usual for ${span} (${quantity(usual, u.unit)}).`
                : `About your usual for ${span} (${quantity(usual, u.unit)}).`
      }
      onAsk={onAsk && v !== null ? () => onAsk(`What was using ${history.utility}${where} on ${shortDay(cell.date)} around ${span}?`) : undefined}
      onClose={() => setPicked(null)}
    />
  );
  return (
    <section className="card usage-card" aria-labelledby="heat-title">
      <div className="card-head">
        <h3 id="heat-title">Last {history.heat.length} days, hour by hour</h3>
        <span className="legend">
          less <i className="ramp" style={{ background: `linear-gradient(90deg, ${heatColour(0, u.hue)}, ${heatColour(1, u.hue)})` }} /> more
        </span>
      </div>
      <Heatmap rows={history.heat} hue={u.hue} unit={u.unit} picked={picked} onPick={setPicked} detail={detail} />
    </section>
  );
}

/** Average price, and where this month sits in Brunei's tiered tariff. */
function PayingCard({ history, s }: { history: History; s: PeriodStats }) {
  const u = UTILITY[history.utility];
  const tiers = TIERS[history.utility];
  const firstBand = tiers[0].upTo;
  const month = history.today?.date.slice(0, 7);
  let running = 0;
  let passed: string | undefined;
  for (const d of history.days) {
    if (!month || !d.date.startsWith(month)) continue;
    running += d.value;
    if (!passed && running > firstBand) passed = d.date;
  }
  const soFar = Math.max(history.monthly.find((m) => m.month === month)?.consumption ?? 0, running + (history.today?.value ?? 0));
  const tier = tiers.findIndex((t) => soFar <= t.upTo);
  return (
    <section className={`card usage-card paying ${history.utility}`} aria-labelledby="paying-title">
      <h3 id="paying-title">What you're paying</h3>
      {s.rate === undefined ? (
        <p>USMS hasn't sent costs for these readings yet.</p>
      ) : (
        <p className="paying-rate">
          {num(s.rate * 100, 1)}¢<span>per {u.unit} on average</span>
        </p>
      )}
      <p className="paying-text">
        {history.utility === 'electricity'
          ? "Brunei's household tariff is tiered, so each extra kWh costs more as the month goes on."
          : 'Household water is priced in two bands each month, and the second costs four times as much.'}{' '}
        {passed
          ? `This month you passed ${num(firstBand, 2)} ${u.unit} on ${dayMonth(passed)}.`
          : `This month you've used about ${num(soFar, history.utility === 'water' ? 1 : 0)} ${u.unit} so far.`}
      </p>
      <div className="tiers">
        {tiers.map((t, i) => (
          <div key={t.label} className={i === tier ? 'here' : undefined}>
            <span>{t.label}</span>
            <span>
              {t.cents}¢{i === tier ? ' ← you are here' : ''}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
