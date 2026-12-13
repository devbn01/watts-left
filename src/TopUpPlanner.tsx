import { daysLeft, periodStats } from '../shared/stats';
import { addDays, bruneiToday } from '../shared/time';
import type { History, MeterSummary } from '../shared/types';
import { money, num, shortDay, UTILITY } from './format';

const MARGIN = 0.1;

/**
 * How much to top up for a month, the way households usually top up: a month at the recent pace, priced at
 * what USMS charged over the last 30 days (which already mixes the tariff's cheaper and dearer bands), plus a
 * margin, less the credit already there, plus any debt.
 */
export function monthlyTopUp(meter: MeterSummary, history: History) {
  const end = history.days.at(-1)?.date;
  const s = end ? periodStats(history.days, 30, end) : undefined;
  const credit = Math.max(0, meter.balance ?? 0);
  const debt = Math.max(0, -(meter.balance ?? 0));
  const monthUse = s && s.coverage >= 7 ? s.average * 30 : undefined;
  const monthCost = monthUse !== undefined && s?.rate !== undefined ? monthUse * s.rate : undefined;
  const needed = monthCost === undefined ? undefined : monthCost * (1 + MARGIN) - credit + debt;
  const topUp = needed === undefined ? undefined : needed <= 0 ? 0 : Math.max(2, Math.ceil(needed));
  return { credit, debt, monthUse, monthCost, topUp };
}

export function TopUpPlanner({ meter, history, home, onTopUp }: { meter: MeterSummary; history: History; home: string; onTopUp?: () => void }) {
  const u = UTILITY[meter.utility];
  const today = bruneiToday();
  const left = daysLeft(meter.remainingUnits, history.days);
  const { credit, debt, monthUse, monthCost, topUp } = monthlyTopUp(meter, history);

  const status =
    meter.balance === undefined
      ? undefined
      : debt > 0
        ? `${money(-debt)} in debit.`
        : `${money(credit)} left${left !== undefined ? `, about ${left < 1 ? 'less than a day' : `${Math.round(left)} ${Math.round(left) === 1 ? 'day' : 'days'}`} at your current pace (until ${shortDay(addDays(today, Math.floor(left)))})` : ''}.`;

  return (
    <section className="card planner" id="plan" aria-labelledby="plan-title">
      <div className="card-head">
        <h3 id="plan-title">Top up for a month</h3>
        <span className="card-meta">
          {u.name} · {home}
        </span>
      </div>
      {status && <p className="planner-status">{status}</p>}
      {topUp === undefined || monthCost === undefined ? (
        <p className="planner-result">
          USMS hasn't sent prices for recent readings, so a monthly amount can't be worked out yet.
          {monthUse !== undefined && ` A month at your recent use is about ${num(monthUse, monthUse < 100 ? 1 : 0)} ${u.unit}.`}
        </p>
      ) : topUp === 0 ? (
        <>
          <p className="planner-amount" style={{ color: u.strong }}>
            You're covered
          </p>
          <p className="planner-result">Your credit already covers a month at your recent use, which costs about {money(monthCost)}.</p>
        </>
      ) : (
        <>
          <p className="planner-amount" style={{ color: u.strong }}>
            About ${num(topUp, 0)}
          </p>
          <p className="planner-result">
            A month of {u.name.toLowerCase()} costs you about {money(monthCost)} at your recent use ({num(monthUse ?? 0, 0)} {u.unit}), going by what USMS charged over the last 30 days. This
            adds a 10% margin{credit > 0 ? ` and takes off the ${money(credit)} you have` : ''}
            {debt > 0 ? ` and clears the ${money(debt)} debt first` : ''}.
          </p>
        </>
      )}
      {onTopUp && (
        <button className="button primary planner-action" onClick={onTopUp}>
          Top up in USMS{topUp ? ` · $${num(topUp, 0)}` : ''}
        </button>
      )}
      <p className="planner-foot">
        Minimum top-up is $2.{meter.utility === 'electricity' ? ' Electricity is priced in monthly bands, so a heavier month costs more per kWh.' : ' Water above 54.54 m³ in a month costs four times as much.'}
      </p>
    </section>
  );
}
