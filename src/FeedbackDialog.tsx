import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CloseIcon } from './icons';
import { SITE } from './site';

const KINDS = ['Something’s wrong', 'An idea', 'Something else'] as const;

/** Sends a note to Netlify Forms, which collects it for whoever runs the site. The matching hidden form is in index.html. */
async function sendFeedback(fields: Record<string, string>) {
  const res = await fetch('/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ 'form-name': 'feedback', ...fields }).toString(),
  });
  if (!res.ok) throw new Error('send failed');
}

export function FeedbackDialog({ open, onClose, onPrivacy }: { open: boolean; onClose: () => void; onPrivacy: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<string>(KINDS[0]);
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  // A field people never see; bots fill it in, and Netlify drops anything that has it.
  const [trap, setTrap] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  function close() {
    if (sent) {
      setMessage('');
      setKind(KINDS[0]);
      setSent(false);
    }
    setError('');
    onClose();
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await sendFeedback({ kind, message: message.trim(), email: email.trim(), 'bot-field': trap });
      setSent(true);
    } catch {
      setError(`That didn’t send. Check your connection and try again${SITE.contact.includes('@') ? `, or email ${SITE.contact}` : ''}.`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="feedback-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="dialog-inner">
        <button className="icon-button dialog-close" aria-label="Close" onClick={close}>
          <CloseIcon />
        </button>
        <h2 id="feedback-title">{sent ? 'Thanks for the feedback' : 'Send feedback'}</h2>
        {sent ? (
          <>
            <p className="topup-done">It’s been sent.</p>
            <p className="muted">{email.trim() ? `Any reply will go to ${email.trim()}.` : 'Thanks for taking the time to help improve Watt’s Left.'}</p>
            <button className="button primary full" onClick={close}>
              Done
            </button>
          </>
        ) : (
          <>
            <p className="muted">Spotted a figure that looks wrong, or have an idea? Tell us here.</p>
            <form onSubmit={submit} className="form">
              <div className="plan-chips" role="group" aria-label="What it’s about">
                {KINDS.map((k) => (
                  <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>
                    {k}
                  </button>
                ))}
              </div>
              <label htmlFor="feedback-message">Your feedback</label>
              <textarea
                id="feedback-message"
                zps-mask=""
                required
                rows={5}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={kind === KINDS[0] ? 'What happened, and on which screen?' : undefined}
              />
              <label htmlFor="feedback-email">
                Email <span className="muted-2">(optional, for a reply)</span>
              </label>
              <input id="feedback-email" zps-mask="" type="email" autoComplete="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className="trap" name="bot-field" tabIndex={-1} autoComplete="off" aria-hidden="true" value={trap} onChange={(e) => setTrap(e.target.value)} />
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button className="button primary full" disabled={busy || !message.trim()}>
                {busy ? 'Sending…' : 'Send'}
              </button>
            </form>
            <p className="fine">
              Please leave out your IC number and password.{' '}
              <button type="button" className="text-button inline" onClick={onPrivacy}>
                How feedback is handled
              </button>
            </p>
          </>
        )}
      </div>
    </dialog>
  );
}
