import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from './api';
import { CloseIcon } from './icons';

export function ConnectDialog({
  open,
  reason,
  onClose,
  onConnected,
  onPrivacy,
}: {
  open: boolean;
  /** Why connecting again is needed, shown above the form. */
  reason?: string;
  onClose: () => void;
  onConnected: () => void;
  onPrivacy: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [ic, setIc] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function close() {
    setPassword('');
    setError('');
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.login(ic.trim(), password);
      setIc('');
      setPassword('');
      onConnected();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="connect-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-inner">
        <button className="icon-button dialog-close" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <h2 id="connect-title">{reason ? 'Sign in to USMS again' : 'Connect your USMS account'}</h2>
        {reason && <p className="connect-reason">{reason}</p>}
        <p className="muted">Use the IC number and password you use for the USMS app. Residential accounts only for now.</p>
        <form onSubmit={submit} className="form">
          <label htmlFor="ic">IC number</label>
          <input id="ic" zps-mask="" autoComplete="username" required maxLength={40} value={ic} onChange={(e) => setIc(e.target.value)} />
          <label htmlFor="password">Password</label>
          <input id="password" zps-mask="" type="password" autoComplete="current-password" required maxLength={128} value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full" disabled={busy}>
            {busy ? 'Connecting to USMS…' : 'Connect'}
          </button>
        </form>
        <div className="dialog-note">
          Your password goes to USMS over HTTPS and is never stored. Watt’s Left reads balances and usage; top-ups are made in the official USMS app.
        </div>
        <p className="fine">
          USMS locks an account after 5 wrong passwords in a row.{' '}
          <button type="button" className="text-button inline" onClick={onPrivacy}>
            How your details are handled
          </button>
        </p>
      </div>
    </dialog>
  );
}
