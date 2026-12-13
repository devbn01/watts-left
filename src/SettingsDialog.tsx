import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CHART_SUPPORT, DEFAULT_MODEL, MODELS, PROVIDER_NAME, PROVIDERS, type AiSettings, type ModelOption, type Provider } from '../shared/ai-models';
import { api } from './api';
import { CloseIcon } from './icons';

const CLAUDE_OPTIONS: ModelOption[] = MODELS.map(({ id, name, description }) => ({ id, name, description }));

const PROVIDER_INFO: Record<Provider, { blurb: string; keyHint: string }> = {
  anthropic: { blurb: 'Claude models', keyHint: 'sk-ant-…' },
  openai: { blurb: 'GPT and o-series models', keyHint: 'sk-…' },
  openrouter: { blurb: 'Hundreds of models from many companies, one key', keyHint: 'sk-or-v1-…' },
};

function describe(ai: AiSettings | null) {
  if (ai?.active === 'own' && ai.own) return `Using your ${PROVIDER_NAME[ai.own.provider]} key ending ${ai.own.keyHint} with ${ai.own.model}.`;
  if (ai?.active === 'server' && ai.server) return `Using this site's ${PROVIDER_NAME[ai.server.provider]} key with ${ai.server.model}. Add your own key to choose the provider and model.`;
  return 'The assistant is off until you add an API key.';
}

/** Models whose id, name or price contain every word searched for. */
function matching(models: ModelOption[], search: string) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  return models.filter((m) => words.every((w) => `${m.id} ${m.name} ${m.description}`.toLowerCase().includes(w)));
}

/** The drop-down's options: search matches, always keeping the chosen model so it stays selected. */
function shownModels(models: ModelOption[], chosen: string, search: string) {
  const found = matching(models, search);
  if (!chosen || found.some((m) => m.id === chosen)) return found;
  return [models.find((m) => m.id === chosen) ?? { id: chosen, name: chosen, description: '' }, ...found];
}

interface Listed {
  provider: Provider;
  models: ModelOption[];
  suggested: ModelOption[];
}

export function SettingsDialog({ open, ai, onClose, onSaved }: { open: boolean; ai: AiSettings | null; onClose: () => void; onSaved: (ai: AiSettings) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [provider, setProvider] = useState<Provider>('anthropic');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [listed, setListed] = useState<Listed | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const savedFor = (p: Provider) => (ai?.own?.provider === p ? ai.own : null);
  const models = listed?.provider === provider ? listed : null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      const p = ai?.own?.provider ?? 'anthropic';
      setProvider(p);
      setModel(ai?.own?.model ?? (p === 'anthropic' ? DEFAULT_MODEL : ''));
      setApiKey('');
      setError('');
      dialog.showModal();
    }
    if (!open && dialog.open) dialog.close();
  }, [open, ai]);

  function choose(p: Provider) {
    setProvider(p);
    setError('');
    setSearch('');
    setModel(savedFor(p)?.model ?? (p === 'anthropic' ? DEFAULT_MODEL : ''));
  }

  async function run(task: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await task();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const loadModels = () =>
    run(async () => {
      const result = await api.aiModels(provider, apiKey.trim());
      setListed({ provider, ...result });
      setSearch('');
      if (!result.models.some((m) => m.id === model)) setModel(result.suggested[0]?.id ?? result.models[0]?.id ?? '');
      if (!result.models.length) setError('No suitable chat models were found for this key.');
    });

  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const result = await api.saveAiSettings(provider, model.trim(), apiKey.trim());
      setApiKey('');
      onSaved(result);
      onClose();
    });
  };

  const remove = () =>
    run(async () => {
      onSaved(await api.removeAiKey());
      onClose();
    });

  const hasSavedKey = Boolean(savedFor(provider));

  return (
    <dialog
      ref={ref}
      className="dialog"
      aria-labelledby="settings-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <div className="dialog-inner">
        <button className="icon-button dialog-close" aria-label="Close" onClick={onClose}>
          <CloseIcon />
        </button>
        <h2 id="settings-title">Assistant settings</h2>
        <p className="muted">{describe(ai)}</p>

        <form onSubmit={save} className="form">
          <fieldset className="choice-group">
            <legend>Provider</legend>
            {PROVIDERS.map((p) => (
              <label key={p} className={`choice ${provider === p ? 'on' : ''}`}>
                <input type="radio" name="provider" value={p} checked={provider === p} onChange={() => choose(p)} />
                <span>
                  <strong>{PROVIDER_NAME[p]}</strong>
                  <span className="muted small">{PROVIDER_INFO[p].blurb}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className={`chart-support ${CHART_SUPPORT[provider].works ? '' : 'off'}`}>{CHART_SUPPORT[provider].note}</p>

          <label htmlFor="api-key">{PROVIDER_NAME[provider]} API key</label>
          <input
            id="api-key"
            zps-mask=""
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={hasSavedKey ? `Saved key ending ${savedFor(provider)!.keyHint}. Leave blank to keep it.` : PROVIDER_INFO[provider].keyHint}
          />

          {provider === 'anthropic' ? (
            <fieldset className="choice-group">
              <legend>Model</legend>
              {CLAUDE_OPTIONS.map((m) => (
                <label key={m.id} className={`choice ${model === m.id ? 'on' : ''}`}>
                  <input type="radio" name="model" value={m.id} checked={model === m.id} onChange={() => setModel(m.id)} />
                  <span>
                    <strong>{m.name}</strong>
                    <span className="muted small">{m.description}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <>
              <button type="button" className="button" onClick={loadModels} disabled={busy || (!apiKey.trim() && !hasSavedKey)}>
                {models ? 'Reload models' : 'Check key and load models'}
              </button>

              {models && models.suggested.length > 0 && (
                <fieldset className="choice-group">
                  <legend>Suggested: the newest model from each company</legend>
                  {models.suggested.map((m) => (
                    <label key={m.id} className={`choice ${model === m.id ? 'on' : ''}`}>
                      <input type="radio" name="model" value={m.id} checked={model === m.id} onChange={() => setModel(m.id)} />
                      <span>
                        <strong>{m.name}</strong>
                        {m.description && <span className="muted small">{m.description}</span>}
                      </span>
                    </label>
                  ))}
                </fieldset>
              )}

              {models ? (
                <>
                  <label htmlFor="model-select">{models.suggested.length ? 'Or any other model' : 'Model'}</label>
                  {models.models.length > 12 && (
                    <input type="search" aria-label="Search models" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search models" spellCheck={false} autoComplete="off" />
                  )}
                  <select id="model-select" value={model} onChange={(e) => setModel(e.target.value)}>
                    {!model && <option value="">Choose a model</option>}
                    {shownModels(models.models, model, search).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.description ? `${m.name} · ${m.description}` : m.name}
                      </option>
                    ))}
                  </select>
                </>
              ) : (
                model && <p className="fine">Current model: {model}. Load your models to change it.</p>
              )}
              {models && (
                <p className="fine">
                  {search.trim() ? `${matching(models.models, search).length} of ` : ''}
                  {models.models.length} {provider === 'openrouter' ? 'models that can use the calculators' : 'chat models'} available to this key, newest first.
                </p>
              )}
            </>
          )}

          {provider === 'openrouter' && (
            <p className="fine">
              Requests only go to companies that don't store or train on your data. Some models, especially free ones, have no such company and won't work.
            </p>
          )}

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full" disabled={busy || !model.trim()}>
            {busy ? 'Checking…' : 'Check and save'}
          </button>
        </form>

        {ai?.own && (
          <button className="button ghost full" onClick={remove} disabled={busy}>
            Remove my saved key
          </button>
        )}
        <div className="dialog-note">
          The key is checked with {PROVIDER_NAME[provider]} before it is saved. It is kept encrypted in a cookie this page's scripts can't read, linked to your USMS account, for 30 days. Use
          charges go to your {PROVIDER_NAME[provider]} account.
        </div>
      </div>
    </dialog>
  );
}
