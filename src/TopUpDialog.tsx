import { useEffect, useRef } from 'react';
import type { History, MeterSummary } from '../shared/types';
import { money, UTILITY } from './format';
import { CloseIcon } from './icons';
import { monthlyTopUp } from './TopUpPlanner';

/** Top up: Watt's Left can't take top-ups, so this points to the official USMS app, with a month's worth to put in. */
export function TopUpDialog({ meter, home, history, onClose }: { meter: MeterSummary | null; home: string; history?: History; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const month = meter && history ? monthlyTopUp(meter, history).topUp : undefined;
  const debt = Math.max(0, -(meter?.balance ?? 0));

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (meter && !dialog.open) dialog.showModal();
    if (!meter && dialog.open) dialog.close();
  }, [meter]);

  const u = meter ? UTILITY[meter.utility] : undefined;
  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="topup-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-inner">
        <button className="icon-button dialog-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        {meter && u && (
          <>
            <h2 id="topup-title">Top up {u.name.toLowerCase()}</h2>
            <p className="muted">
              {home} · meter {meter.number}
              {meter.balance !== undefined ? ` · ${money(meter.balance)} now` : ''}
            </p>
            <div className="topup-step">
              <p className="topup-done">Top up in the official USMS app.</p>
              <p className="muted">
                Watt’s Left can’t take top-ups.
                {month !== undefined && month >= 2 ? ` About $${month} should last you a month at your recent use.` : ''}
                {debt > 0 ? ` This meter is ${money(-debt)} in debit, so top it up soon.` : ''}
              </p>
              <button className="button primary full" onClick={onClose}>
                OK
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
