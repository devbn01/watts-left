import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAddKey } from './aiKey';
import { isWeekend } from '../shared/stats';
import type { HeatRow } from '../shared/types';
import { hourLabel, hourSpan, num, quantity, shortDay } from './format';

export interface Bar {
  key: string;
  value: number | null;
  label?: string;
  tip: string;
  /** `faint` is for bars outside the period in focus; `muted` for days with missing readings. */
  tone: 'strong' | 'light' | 'faint' | 'muted';
}

/** Rounds up to 1, 2 or 5 × a power of ten so the half-way gridline is a readable number. */
function niceMax(value: number) {
  if (value <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(value));
  return [1, 2, 5, 10].map((m) => m * p).find((m) => m >= value) ?? 10 * p;
}

/**
 * Bars with a hover tooltip. Without an axis the tallest bar fills the plot, and `average` draws a
 * dashed reference line. `height="fill"` stretches the plot to its container. With `onPick`, a bar
 * can be clicked to show `detail` beside it.
 */
export function BarChart({
  bars,
  strong,
  light,
  faint,
  height = 180,
  axis = true,
  average,
  averageLabel,
  gap,
  picked = null,
  onPick,
  detail,
  label,
}: {
  bars: Bar[];
  strong: string;
  light: string;
  faint?: string;
  height?: number | 'fill';
  axis?: boolean;
  average?: number;
  averageLabel?: string;
  /** Space between bars, so a handful of bars stay thin. */
  gap?: string;
  picked?: number | null;
  onPick?: (index: number | null) => void;
  detail?: ReactNode;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const top = Math.max(0, ...bars.map((b) => b.value ?? 0));
  const max = axis ? niceMax(top) : top || 1;
  const colour = (tone: Bar['tone']) => (tone === 'strong' ? strong : tone === 'light' ? light : tone === 'faint' ? (faint ?? light) : 'var(--bar-empty)');
  const share = (v: number | null) => (v === null ? 0 : Math.max((v / max) * 100, v > 0 ? 1 : 0));
  const size = height === 'fill' ? undefined : { height };
  const tip = hover === null || picked !== null ? undefined : bars[hover];
  const at = hover === null ? 0 : (hover + 0.5) / bars.length;
  return (
    <figure className={`chart ${axis ? '' : 'no-axis'} ${height === 'fill' ? 'fill' : ''} ${onPick ? 'pickable' : ''}`} role={onPick ? undefined : 'img'} aria-label={label}>
      {axis && (
        <div className="chart-axis" style={size} aria-hidden="true">
          <span>{num(max, 2)}</span>
          <span>{num(max / 2, 2)}</span>
          <span>0</span>
        </div>
      )}
      <div className="chart-plot" style={{ ...size, gap }} onPointerLeave={() => setHover(null)}>
        {average !== undefined && average > 0 && (
          <div className="chart-average" style={{ bottom: `${Math.min(average / max, 1) * 100}%` }} aria-hidden="true">
            {averageLabel && <span>{averageLabel}</span>}
          </div>
        )}
        {bars.map((b, i) => (
          <div
            key={b.key}
            className={`chart-col ${hover === i || picked === i ? 'hover' : ''}`}
            onPointerEnter={() => setHover(i)}
            onClick={onPick && b.value !== null ? () => onPick(picked === i ? null : i) : undefined}
          >
            <div className="chart-bar" style={{ height: `${share(b.value)}%`, background: colour(b.tone) }} />
          </div>
        ))}
        {tip && (
          <div
            className="chart-tip"
            style={{ left: `${at * 100}%`, bottom: `calc(${share(tip.value)}% + 8px)`, transform: `translateX(${at < 0.15 ? '-12%' : at > 0.85 ? '-88%' : '-50%'})` }}
            aria-hidden="true"
          >
            {tip.tip}
          </div>
        )}
        {picked !== null && detail && (
          <div className="chart-pop" style={{ left: `${((picked + 0.5) / bars.length) * 100}%`, transform: `translateX(${(picked + 0.5) / bars.length > 0.55 ? 'calc(-100% - 10px)' : '10px'})` }}>
            {detail}
          </div>
        )}
      </div>
      {bars.some((b) => b.label) && (
        <>
          {axis && <span />}
          <div className="chart-labels" aria-hidden="true">
            {bars.map((b) => (
              <span key={b.key}>{b.label ?? ''}</span>
            ))}
          </div>
        </>
      )}
    </figure>
  );
}

export interface HeatCell {
  row: number;
  hour: number;
}

/** Hour-by-hour use, one row a day. With `onPick`, a cell can be clicked to show `detail` beside it. */
export function Heatmap({
  rows,
  hue,
  unit,
  picked = null,
  onPick,
  detail,
}: {
  rows: HeatRow[];
  hue: number;
  unit: string;
  picked?: HeatCell | null;
  onPick?: (cell: HeatCell | null) => void;
  detail?: ReactNode;
}) {
  const max = Math.max(0, ...rows.flatMap((r) => r.hours.map((v) => v ?? 0)));
  return (
    <div className={`heat ${onPick ? 'pickable' : ''}`} role={onPick ? undefined : 'img'} aria-label={`Hourly use for the last ${rows.length} days. Darker cells mean more ${unit}.`}>
      {rows.map((r, row) => (
        <div className="heat-row" key={r.date}>
          <span className="heat-label">{shortDay(r.date).replace(/ \w+$/, '')}</span>
          {r.hours.map((v, hour) => {
            const on = picked?.row === row && picked.hour === hour;
            return (
              <div
                key={hour}
                className={`heat-cell ${on ? 'picked' : ''}`}
                title={on ? undefined : `${shortDay(r.date)}, ${hourSpan(hour, hour + 1)} · ${v === null ? 'no reading' : `${num(v, 2)} ${unit}`}`}
                style={{ background: v === null ? 'var(--empty)' : heatColour(max ? v / max : 0, hue) }}
                onClick={onPick ? () => onPick(on ? null : { row, hour }) : undefined}
              >
                {on && detail && <div className={`chart-pop heat-pop ${row > 3 ? 'above' : 'below'} ${hour > 13 ? 'end' : ''}`}>{detail}</div>}
              </div>
            );
          })}
        </div>
      ))}
      <div className="heat-row heat-hours" aria-hidden="true">
        <span />
        {Array.from({ length: 24 }, (_, h) => (
          <span key={h}>{h % 3 === 0 ? hourLabel(h) : ''}</span>
        ))}
      </div>
    </div>
  );
}

/** One hue, light to dark, for 0 to 1. */
export const heatColour = (t: number, hue: number) => `oklch(${(0.95 - t * 0.55).toFixed(3)} ${(0.015 + t * 0.075).toFixed(3)} ${hue})`;

/** What a clicked bar shows: the figure, how it compares with the average, and a question for Lens. */
export function BarDetail({ title, note, onAsk, onClose }: { title: string; note: string; onAsk?: () => void; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const addKey = useAddKey();
  const close = useRef(onClose);
  close.current = onClose;
  // Escape or a click anywhere else closes it, so only one is open at a time. Clicks within the same chart
  // are left to the chart, which moves the card to the bar clicked.
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    const outside = (e: PointerEvent) => {
      const chart = ref.current?.closest('.chart, .heat, .pick-item');
      if (chart && !chart.contains(e.target as Node)) close.current();
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', outside);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', outside);
    };
  }, []);
  return (
    <div className="pop-inner" ref={ref}>
      <div className="pop-head">
        <span>{title}</span>
        <button className="pop-close" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <p>{note}</p>
      {onAsk ? (
        <div className="pop-actions">
          <button onClick={onAsk}>Ask Wattson why</button>
        </div>
      ) : (
        addKey && (
          <p className="pop-hint">
            <button className="text-button inline" onClick={addKey}>
              Add an AI key
            </button>{' '}
            to ask Wattson about this.
          </p>
        )
      )}
    </div>
  );
}

/** The sentence for a clicked day, against the average of the period shown. */
export function dayNote(day: { date: string; value: number; partial?: boolean }, average: number, period: string, unit: string, highest: boolean) {
  const versus = average > 0 ? ((day.value - average) / average) * 100 : 0;
  return [
    Math.abs(versus) < 5 ? `About your ${period} average of ${quantity(average, unit)}.` : `${num(Math.abs(versus), 0)}% ${versus > 0 ? 'above' : 'below'} your ${period} average of ${quantity(average, unit)}.`,
    isWeekend(day.date) ? 'A weekend day.' : '',
    day.partial ? 'Some readings are missing, so the real total may be higher.' : '',
    highest ? 'Your highest day in this period.' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
