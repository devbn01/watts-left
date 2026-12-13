import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CHART_SUPPORT, PROVIDER_NAME, type AiSettings } from '../shared/ai-models';
import { fromAliases, toAliases, type Alias, type DataPack } from '../shared/insights';
import type { Utility } from '../shared/types';
import { streamAi } from './api';
import { readingTime } from './format';
import { CloseIcon, RefreshIcon } from './icons';
import { LensOrb } from './Lens';

// Money, amounts with a unit, and percentages. Percentages take the colour of the utility their sentence is about.
const FIGURE = /([−-]?\$\d[\d,]*(?:\.\d+)?(?: in debit)?)|(\d[\d,]*(?:\.\d+)?\s?(kWh|m³|m3|litres?|liters?)(?![A-Za-z]))|(\d+(?:\.\d+)?%(?: (?:above|below|more than|less than|higher than|lower than) (?:usual|average|normal|your usual day|last week|the week before))?)/g;

function sentenceUtility(sentence: string): Utility | undefined {
  const water = /\bwater\b|m³|\bm3\b|litre|liter/i.test(sentence);
  const electricity = /electric|kWh/i.test(sentence);
  return water === electricity ? undefined : water ? 'water' : 'electricity';
}

/** Marks the figures in a line: green wash for electricity, blue for water, bold for money. */
function Figures({ text }: { text: string }) {
  const out: ReactNode[] = [];
  text.split(/(?<=[.!?])\s+/).forEach((sentence, s) => {
    if (s) out.push(' ');
    const about = sentenceUtility(sentence);
    let last = 0;
    for (const m of sentence.matchAll(FIGURE)) {
      const at = m.index ?? 0;
      if (at > last) out.push(sentence.slice(last, at));
      const kind = m[1] ? 'money' : m[2] ? (m[3] === 'kWh' ? 'electricity' : 'water') : about;
      const key = `${s}-${at}`;
      out.push(kind === 'money' ? <b key={key}>{m[0]}</b> : kind ? <mark key={key} className={`fig ${kind}`}>{m[0]}</mark> : m[0]);
      last = at + m[0].length;
    }
    if (last < sentence.length) out.push(sentence.slice(last));
  });
  return <>{out}</>;
}

/** Renders the assistant's plain text: paragraphs, and "- " lines as lists. */
export function RichText({ text, figures = false }: { text: string; figures?: boolean }) {
  const out: ReactNode[] = [];
  let para: string[] = [];
  let list: string[] = [];
  const line = (t: string) => (figures ? <Figures text={t} /> : t);
  const flush = () => {
    if (para.length) out.push(<p key={out.length}>{line(para.join(' '))}</p>);
    if (list.length) out.push(<ul key={out.length}>{list.map((l, i) => <li key={i}>{line(l)}</li>)}</ul>);
    para = [];
    list = [];
  };
  for (const raw of text.replace(/\*\*(.+?)\*\*/g, '$1').split('\n')) {
    const trimmed = raw.trim();
    const bullet = /^[-•*]\s+(.*)$/.exec(trimmed);
    if (!trimmed) flush();
    else if (bullet) {
      if (para.length) flush();
      list.push(bullet[1]);
    } else {
      if (list.length) flush();
      para.push(trimmed);
    }
  }
  flush();
  return <>{out}</>;
}

export const activeModel = (ai: AiSettings | null) => (ai?.active === 'own' ? ai.own : ai?.active === 'server' ? ai.server : null);

export function providerNote(ai: AiSettings | null, shareNames: boolean) {
  const using = activeModel(ai);
  if (!using) return '';
  const where = using.provider === 'openrouter' ? 'OpenRouter and the company that runs the model' : PROVIDER_NAME[using.provider];
  return shareNames
    ? `Your usage figures and home names go to ${where} to write this; no IC numbers, addresses or meter numbers are sent.`
    : `Your usage figures go to ${where} to write this. Homes are called Home A, Home B and so on; no names, IC numbers, addresses or meter numbers are sent.`;
}

/** The daily summary Lens writes, for the Overview panel. */
export function DailySummary({
  live,
  ai,
  aiChecked,
  pack,
  aliases,
  sample,
  onSettings,
}: {
  live: boolean;
  ai: AiSettings | null;
  /** Whether the assistant settings have loaded (or failed to). */
  aiChecked: boolean;
  pack?: DataPack;
  aliases: Alias[];
  /** In the demo: a summary worked out from the example figures, shown instead of asking the AI. */
  sample?: string;
  onSettings: () => void;
}) {
  const [text, setText] = useState('');
  const [meta, setMeta] = useState<{ at: string; model: string } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState(0);
  const packRef = useRef(pack);
  packRef.current = pack;
  const rewrite = useRef(false);
  const using = activeModel(ai);
  const ready = live && Boolean(using) && Boolean(pack);

  // One request per day and model. Refreshed figures reuse today's summary until "Rewrite" is pressed.
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const force = rewrite.current;
    rewrite.current = false;
    setText('');
    setError('');
    setBusy(true);
    streamAi(
      '/api/ai/summary',
      { pack: packRef.current, rewrite: force },
      (e) => {
        if (e.t === 'meta') setMeta({ at: e.at, model: e.model });
        else if (e.t === 'text') setText((t) => t + e.v);
        else if (e.t === 'error') setError(e.v);
      },
      controller.signal,
    )
      .catch((e) => {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setBusy(false);
      });
    return () => controller.abort();
  }, [ready, pack?.today, using?.provider, using?.model, run]);

  const head = <h2 id="summary-title">Today's summary</h2>;
  if (sample) {
    return (
      <section className="summary" aria-labelledby="summary-title">
        {head}
        <div className="summary-text">
          <RichText text={fromAliases(sample, aliases)} figures />
        </div>
        <div className="summary-foot">
          <span>A sample summary from the example data</span>
        </div>
      </section>
    );
  }
  if (!live) {
    return (
      <section className="summary" aria-labelledby="summary-title">
        {head}
        <p className="summary-off">Connect USMS and Wattson writes a short summary of your own usage here each day.</p>
      </section>
    );
  }
  if (ai && !using) {
    return (
      <section className="summary" aria-labelledby="summary-title">
        {head}
        <p className="summary-off">
          Wattson can write a short summary of your usage here each day. It needs an AI key from Anthropic, OpenAI or OpenRouter.{' '}
          <button className="text-button inline" onClick={onSettings}>
            Add an AI key
          </button>
        </p>
      </section>
    );
  }
  if (!ai && aiChecked) {
    return (
      <section className="summary" aria-labelledby="summary-title">
        {head}
        <p className="summary-off">Wattson isn't available right now. Refresh to try again.</p>
      </section>
    );
  }
  // Until the text starts arriving, placeholder lines hold the space it will take.
  const waiting = !ai || !pack || (!text && !error && (busy || !meta));
  return (
    <section className="summary" aria-labelledby="summary-title" aria-live="polite" aria-busy={waiting || busy}>
      {head}
      <div className="summary-text">
        {error ? (
          <p className="error-text">{error}</p>
        ) : text ? (
          <RichText text={fromAliases(text, aliases)} figures />
        ) : (
          <div className="sk-lines" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
            <span />
          </div>
        )}
      </div>
      <div className="summary-foot">
        <span title={meta && !waiting ? `Model: ${meta.model}` : undefined}>
          {!ai || !pack ? 'Waiting for your readings…' : waiting ? 'Writing today’s summary…' : meta && !error ? `Written ${readingTime(meta.at) ?? ''} by Wattson` : ''}
        </span>
        <button
          className="text-button"
          disabled={busy || !pack || waiting}
          aria-label={error ? 'Try again' : 'Rewrite with the latest figures'}
          onClick={() => {
            rewrite.current = !error;
            setRun((n) => n + 1);
          }}
        >
          {error ? 'Try again' : 'Rewrite'} <RefreshIcon size={13} />
        </button>
      </div>
    </section>
  );
}

interface Item {
  role: 'user' | 'assistant';
  /** What the person sees: real home names. */
  shown: string;
  /** What the model saw or wrote: stand-in names. */
  sent: string;
  status?: string;
  failed?: boolean;
  /** Charts the model drew, as data: URLs. */
  images?: string[];
  /** Charts an answer had before it was saved; the images aren't kept. */
  charts?: number;
  note?: string;
}

/** A finished conversation, kept in this browser so it can be opened again. */
export interface SavedChat {
  id: string;
  title: string;
  updated: string;
  /** Whether home names were being sent when it was saved; it can only continue under the same setting. */
  shareNames: boolean;
  items: Item[];
}

const CHATS = 'ul-wattson-chats';
const KEEP_CHATS = 20;
const newChatId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function loadChats(): SavedChat[] {
  try {
    const list = JSON.parse(localStorage.getItem(CHATS) ?? '[]');
    return Array.isArray(list) ? list.filter((c) => typeof c?.id === 'string' && Array.isArray(c.items)).slice(0, KEEP_CHATS) : [];
  } catch {
    return [];
  }
}

function storeChats(list: SavedChat[]) {
  try {
    localStorage.setItem(CHATS, JSON.stringify(list));
  } catch {
    // Storage full or blocked: the chats stay for this visit only.
  }
}

/** Chart images are too large for browser storage, so a saved answer keeps only how many it had. */
const forStorage = ({ images, status: _status, ...item }: Item): Item => ({ ...item, ...(images?.length ? { charts: images.length } : {}) });

export const SUGGESTIONS = [
  'How did last week compare with the week before?',
  'When do I use the most electricity?',
  'How much should I top up to last until the end of next month?',
  'Is anything unusual in my usage?',
];
const CHART_SUGGESTION = 'Chart my daily electricity and water over the last 2 weeks';

// Code Interpreter replies sometimes link to the file in the sandbox, which the person can't open.
const withoutSandboxLinks = (text: string) => text.replace(/!?\[([^\]]*)\]\(sandbox:[^)]*\)/g, '').replace(/\n{3,}/g, '\n\n');

/** For the history sent back to the model: its words, plus a marker where it drew a chart. */
const replyForHistory = (item: Item) => {
  const charts = item.images?.length || item.charts || 0;
  return `${item.sent}${charts ? `\n[${charts === 1 ? 'A chart was' : 'Charts were'} shown with this answer.]` : ''}`.trim();
};

/**
 * The Lens conversation, kept above the screens so it carries on whichever screen Lens is opened from, and an
 * answer still arriving isn't cut off by moving between screens.
 */
export function useConversation(
  pack: DataPack | undefined,
  aliases: Alias[],
  shareNames: boolean,
  /** In the demo: a ready-made answer for a question, or undefined when there's none. Nothing is sent or saved. */
  scripted?: (question: string) => string | undefined,
) {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [chatId, setChatId] = useState(newChatId);
  const [chats, setChats] = useState<SavedChat[]>(loadChats);
  // A chat saved under the other name-sharing setting can be read but not continued.
  const [readOnly, setReadOnly] = useState(false);
  const controller = useRef<AbortController | null>(null);
  // Bumped whenever another chat takes over, so a late answer can't land in it.
  const generation = useRef(0);
  const unsaved = useRef(false);
  const latest = useRef({ items, busy, pack, aliases, chats, shareNames, scripted });
  latest.current = { items, busy, pack, aliases, chats, shareNames, scripted };

  const ask = useCallback(async (question: string) => {
    const { items, busy, pack, aliases, scripted } = latest.current;
    const q = question.trim();
    if (!q || busy || !pack) return;
    if (scripted) {
      const reply = scripted(q);
      if (reply === undefined) return;
      const mine = generation.current;
      latest.current.busy = true;
      setItems((list) => [...list, { role: 'user', shown: q, sent: q }, { role: 'assistant', shown: '', sent: '', status: 'Thinking…' }]);
      setBusy(true);
      // A short pause, so the answer arrives the way a real one would.
      setTimeout(() => {
        if (generation.current !== mine) return;
        setItems((list) => [...list.slice(0, -1), { role: 'assistant', shown: fromAliases(reply, latest.current.aliases), sent: reply }]);
        setBusy(false);
      }, 700);
      return;
    }
    // Earlier answered exchanges only; failed ones are left out so turns keep alternating.
    const turns: { role: 'user' | 'assistant'; text: string }[] = [];
    for (let i = 0; i + 1 < items.length; i += 2) {
      const reply = replyForHistory(items[i + 1]);
      if (!items[i + 1].failed && reply) turns.push({ role: 'user', text: items[i].sent }, { role: 'assistant', text: reply });
    }
    const asked = toAliases(q, aliases);
    turns.splice(0, Math.max(0, turns.length - 18));
    turns.push({ role: 'user', text: asked });
    latest.current.busy = true;
    unsaved.current = true;
    const mine = generation.current;
    const update = (patch: Partial<Item>) => {
      if (generation.current === mine) setItems((list) => [...list.slice(0, -1), { ...list[list.length - 1], ...patch }]);
    };
    setItems((list) => [...list, { role: 'user', shown: q, sent: asked }, { role: 'assistant', shown: '', sent: '', status: 'Thinking…' }]);
    setBusy(true);
    const ctrl = new AbortController();
    controller.current = ctrl;
    let answer = '';
    try {
      await streamAi(
        '/api/ai/ask',
        { pack, turns },
        (e) => {
          if (e.t === 'text') {
            answer += e.v;
            update({ sent: answer, shown: withoutSandboxLinks(fromAliases(answer, aliases)), status: undefined });
          } else if (e.t === 'status') update({ status: e.v });
          else if (e.t === 'image') {
            if (generation.current === mine) setItems((list) => [...list.slice(0, -1), { ...list[list.length - 1], images: [...(list[list.length - 1].images ?? []), e.v] }]);
          }
          else if (e.t === 'note') update({ note: e.v });
          else if (e.t === 'error') update({ failed: true, status: undefined, shown: answer ? `${fromAliases(answer, aliases)}\n\n${e.v}` : e.v });
        },
        ctrl.signal,
      );
    } catch (e) {
      const stopped = (e as Error).name === 'AbortError';
      update({ failed: true, status: undefined, shown: `${fromAliases(answer, aliases)}${answer ? '\n\n' : ''}${stopped ? 'Stopped.' : (e as Error).message}` });
    } finally {
      // A chat opened or started meanwhile has already reset these.
      if (generation.current === mine) {
        setBusy(false);
        controller.current = null;
      }
    }
  }, []);

  // Each finished answer saves the chat to this browser, newest first.
  useEffect(() => {
    if (busy || !unsaved.current || !items.length) return;
    unsaved.current = false;
    const chat: SavedChat = {
      id: chatId,
      title: (items.find((i) => i.role === 'user')?.shown ?? 'Chat').slice(0, 120),
      updated: new Date().toISOString(),
      shareNames: latest.current.shareNames,
      items: items.map(forStorage),
    };
    setChats((list) => {
      const next = [chat, ...list.filter((c) => c.id !== chatId)].slice(0, KEEP_CHATS);
      storeChats(next);
      return next;
    });
  }, [busy, items, chatId]);

  const stop = useCallback(() => controller.current?.abort(), []);
  /** Starts a new chat, stopping any answer still arriving. */
  const reset = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    unsaved.current = false;
    setBusy(false);
    setChatId(newChatId());
    setItems([]);
    setReadOnly(false);
  }, []);
  /** Opens a saved chat. */
  const open = useCallback((id: string) => {
    const chat = latest.current.chats.find((c) => c.id === id);
    if (!chat) return;
    generation.current++;
    controller.current?.abort();
    unsaved.current = false;
    setBusy(false);
    setChatId(chat.id);
    setItems(chat.items);
    setReadOnly(chat.shareNames !== latest.current.shareNames);
  }, []);
  const remove = useCallback((id: string) => {
    setChats((list) => {
      const next = list.filter((c) => c.id !== id);
      storeChats(next);
      return next;
    });
  }, []);
  const clearAll = useCallback(() => {
    setChats([]);
    storeChats([]);
  }, []);

  useEffect(() => () => controller.current?.abort(), []);
  return { items, busy, ask, stop, reset, chatId, chats, open, remove, clearAll, readOnly };
}

export type Conversation = ReturnType<typeof useConversation>;

/** The Lens conversation. On wide screens it fills the Overview panel; on narrow ones it is a full-screen sheet. */
export function AskPanel({
  live,
  ai,
  pack,
  aliases,
  shareNames,
  conversation,
  open,
  latest,
  recentTarget,
  demo = false,
  onSettings,
  onHomes,
  onClose,
}: {
  live: boolean;
  ai: AiSettings | null;
  pack?: DataPack;
  aliases: Alias[];
  shareNames: boolean;
  conversation: Conversation;
  open: boolean;
  /** When the newest reading was taken, for the source line under answers. */
  latest?: string;
  /** Where to list this conversation's questions, beside the panel. */
  recentTarget?: HTMLElement | null;
  /** The demo: sample answers to the suggested questions, and no question box. */
  demo?: boolean;
  onSettings: () => void;
  onHomes: () => void;
  onClose: () => void;
}) {
  const { items, busy, ask: send, stop, reset, chatId, chats, open: openChat, remove, clearAll, readOnly } = conversation;
  const [input, setInput] = useState('');
  const [view, setView] = useState<'chat' | 'past'>('chat');
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const pinned = useRef(true);
  const using = activeModel(ai);
  const available = live && Boolean(using) && Boolean(pack);
  const charts = using ? CHART_SUPPORT[using.provider] : undefined;
  const homeKey = aliases
    .filter((a) => !a.inbound && !a.outbound && /^Home [A-Z]$/.test(a.alias))
    .map((a) => `${a.alias} is ${a.real}`)
    .join(', ');
  const questions = items.flatMap((m, i) => (m.role === 'user' ? [{ i, q: m.shown }] : []));

  const ask = (question: string) => {
    if (!question.trim() || busy) return;
    setInput('');
    send(question);
  };

  const newChat = () => {
    reset();
    setView('chat');
    setInput('');
  };
  const showChat = (id: string) => {
    openChat(id);
    setView('chat');
  };

  // The box grows with the question, up to about six lines, then scrolls.
  useLayoutEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input, view]);

  // A new question brings the thread to the bottom again.
  useEffect(() => {
    pinned.current = true;
  }, [questions.length]);

  // Follow the answer as it streams in, unless the person has scrolled up to read.
  useEffect(() => {
    const el = threadRef.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items]);

  // A keyboard user lands in the question box; on touch screens the keyboard would cover the suggestions.
  useEffect(() => {
    if (!open || !available || !window.matchMedia('(pointer: fine)').matches) return;
    const t = setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 320);
    return () => clearTimeout(t);
  }, [open, available]);

  let body: ReactNode;
  if (view === 'past')
    body = (
      <div className="past">
        <div className="past-head">
          <h3>Past chats</h3>
          {chats.length > 0 && (
            <button className="text-button quiet" onClick={clearAll}>
              Clear all
            </button>
          )}
        </div>
        <p className="fine">Kept in this browser only, never on the server: your last {KEEP_CHATS} chats, without their charts.</p>
        {chats.length ? (
          <ul className="past-list">
            {chats.map((c) => {
              const asked = c.items.filter((i) => i.role === 'user').length;
              return (
                <li key={c.id} className={c.id === chatId ? 'current' : undefined}>
                  <button className="past-open" onClick={() => showChat(c.id)} disabled={busy}>
                    <span className="past-title">{c.title}</span>
                    <span className="past-meta">
                      {capitalise(readingTime(c.updated) ?? '')} · {asked} {asked === 1 ? 'question' : 'questions'}
                      {c.id === chatId ? ' · open now' : ''}
                    </span>
                  </button>
                  <button className="icon-button" aria-label={`Delete “${c.title}”`} onClick={() => remove(c.id)}>
                    <CloseIcon size={14} />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted">No saved chats yet.</p>
        )}
        {busy && <p className="fine">Wait for the current answer to finish before opening another chat.</p>}
      </div>
    );
  // A chat that's open, saved or new, can always be read; the rest needs a connection and a key.
  else if (items.length)
    body = (
      <div className="messages" aria-live="polite">
        {items.map((m, i) =>
          m.role === 'user' ? (
            <p key={i} id={`lens-q-${i}`} className="message user">
              {m.shown}
            </p>
          ) : (
            <div key={i} className={`message assistant ${m.failed ? 'failed' : ''}`}>
              {m.status && <div className="message-status">{m.status}</div>}
              {m.images?.map((src, j) => (
                <figure key={j} className="chart-image">
                  <img src={src} alt={`Chart drawn by the assistant for: ${items[i - 1]?.shown ?? 'your question'}`} />
                  <figcaption>
                    {!shareNames && homeKey && (
                      <>
                        In the chart, {homeKey}.{' '}
                        <button className="text-button inline" onClick={onHomes}>
                          Show your home names in charts
                        </button>
                        .{' '}
                      </>
                    )}
                    Drawn by the model with code it wrote; check key figures against the dashboard.
                  </figcaption>
                </figure>
              ))}
              {m.charts ? (
                <p className="message-note">
                  This answer had {m.charts === 1 ? 'a chart' : 'charts'}, which saved chats don’t keep. Ask again to redraw {m.charts === 1 ? 'it' : 'them'}.
                </p>
              ) : null}
              {m.shown && <RichText text={m.shown} figures={!m.failed} />}
              {m.note && <p className="message-note">{m.note}</p>}
              {!m.status && !m.failed && m.shown && !(busy && i === items.length - 1) && (
                <p className="message-source">{demo ? 'A sample answer from the example data' : `From your USMS readings${latest ? ` up to ${latest}` : ''}`}</p>
              )}
            </div>
          ),
        )}
      </div>
    );
  else if (demo)
    body = (
      <Intro text="Try Wattson on the example data." sub="In the demo, Wattson gives sample answers to these questions. Connect USMS and add an AI key to ask your own.">
        <div className="suggestions">
          {SUGGESTIONS.map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
      </Intro>
    );
  else if (!live) body = <Intro text="Connect USMS to ask Wattson about your own usage." />;
  else if (!using)
    body = (
      <Intro
        text="Wattson needs an AI key."
        sub="Add a key from Anthropic, OpenAI or OpenRouter in Assistant settings to ask about your usage and get a daily summary. The provider bills you directly for what you use."
      >
        <button className="button" onClick={onSettings}>
          Add an AI key
        </button>
      </Intro>
    );
  else if (!pack) body = <Intro text="Waiting for your readings…" />;
  else
    body = (
      <Intro text="Ask about your electricity and water." sub="Wattson works from the figures on your dashboard. It can be wrong, so check anything important against your readings.">
        <div className="suggestions">
          {(charts?.works ? [CHART_SUGGESTION, ...SUGGESTIONS] : SUGGESTIONS).map((s) => (
            <button key={s} className="chip" onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>
        {charts && <p className={`chart-support ${charts.works ? '' : 'off'}`}>{charts.note}</p>}
      </Intro>
    );
  return (
    <section className="lens" aria-labelledby="lens-title">
      <header className="lens-head">
        <h2 id="lens-title">Wattson</h2>
        {view === 'chat' && questions[0] && <span className="lens-topic">· {questions[0].q}</span>}
        <span className="lens-head-actions">
          {view === 'past' ? (
            <button className="text-button" onClick={() => setView('chat')}>
              Back to chat
            </button>
          ) : (
            chats.length > 0 && (
              <button className="text-button" onClick={() => setView('past')}>
                Past chats
              </button>
            )
          )}
          {(items.length > 0 || view === 'past') && (
            <button className="button small" onClick={newChat}>
              New chat
            </button>
          )}
          <button className="icon-button round" aria-label="Close Wattson" onClick={onClose}>
            <CloseIcon size={16} />
          </button>
        </span>
      </header>
      <div
        className="lens-thread"
        ref={threadRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="lens-thread-inner">{body}</div>
      </div>
      {view === 'chat' && readOnly && (
        <div className="lens-foot">
          <p className="read-only">
            This chat was saved while home names were {shareNames ? 'not ' : ''}being sent to the AI, so it can’t be continued with the current setting.{' '}
            <button className="text-button inline" onClick={newChat}>
              Start a new chat
            </button>
          </p>
        </div>
      )}
      {view === 'chat' && demo && items.length > 0 && (
        <div className="lens-foot">
          <div className="suggestions">
            {SUGGESTIONS.filter((s) => !questions.some((q) => q.q === s)).map((s) => (
              <button key={s} className="chip" onClick={() => ask(s)} disabled={busy}>
                {s}
              </button>
            ))}
          </div>
          <p className="fine">Sample answers from the example data. Connect USMS and add an AI key to ask your own questions.</p>
        </div>
      )}
      {view === 'chat' && !readOnly && available && using && (
        <div className="lens-foot">
          <form
            className="lens-input"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <label htmlFor="ask-input" className="sr-only">
              Your question
            </label>
            <textarea
              ref={inputRef}
              id="ask-input"
              zps-mask=""
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                // Enter sends; Shift+Enter starts a new line.
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              placeholder={items.length ? 'Ask a follow-up' : 'Ask anything'}
              maxLength={1000}
              autoComplete="off"
            />
            {busy ? (
              <button type="button" className="button small" onClick={stop}>
                Stop
              </button>
            ) : (
              <button className="orb-button send" aria-label="Ask Wattson" disabled={!input.trim()}>
                <LensOrb size={44} />
              </button>
            )}
          </form>
          <p className="fine">
            {providerNote(ai, shareNames)} Answers use {using.model} and can be wrong; figures come from the app's own calculations.
          </p>
        </div>
      )}
      {recentTarget &&
        chats.length > 0 &&
        createPortal(
          <div className="card side-card">
            <h3>Past chats</h3>
            <ul className="recent">
              {chats.slice(0, 6).map((c) => (
                <li key={c.id}>
                  <button className={c.id === chatId ? 'current' : undefined} onClick={() => showChat(c.id)} disabled={busy}>
                    {c.title}
                  </button>
                </li>
              ))}
            </ul>
            {chats.length > 6 && (
              <button className="text-button" onClick={() => setView('past')}>
                See all {chats.length}
              </button>
            )}
          </div>,
          recentTarget,
        )}
    </section>
  );
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function Intro({ text, sub, children }: { text: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="lens-intro">
      <p className="lens-intro-title">{text}</p>
      {sub && <p className="muted">{sub}</p>}
      {children}
    </div>
  );
}
