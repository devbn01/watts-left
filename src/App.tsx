import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AiSettings } from '../shared/ai-models';
import { demoHistories, demoSummary } from '../shared/demo';
import { buildDataPack, detectAnomalies } from '../shared/insights';
import { groupByProperty } from '../shared/stats';
import { bruneiToday } from '../shared/time';
import type { History, MeterSummary, Summary } from '../shared/types';
import { api, ApiError } from './api';
import { AddKeyContext } from './aiKey';
import { AskPanel, DailySummary, useConversation } from './Assistant';
import { notifications, type Note } from './Balances';
import { ConnectDialog } from './ConnectDialog';
import { demoReply, demoSummaryText } from './demoWattson';
import { FeedbackDialog } from './FeedbackDialog';
import { readingTime } from './format';
import { BellIcon, CloseIcon, CupIcon, HomeIcon, PersonIcon, RefreshIcon, SettingsIcon } from './icons';
import { LensDrawer, LensFilters, LensOrb } from './Lens';
import { Meters } from './Meters';
import { Overview, type Home } from './Overview';
import { DocPages, PAGES, type DocPage } from './Pages';
import { SettingsDialog } from './SettingsDialog';
import { SITE } from './site';
import { TopUpDialog } from './TopUpDialog';
import { Usage } from './Usage';
import { Welcome } from './Welcome';

const SHARE_NAMES = 'ul-share-home-names';
const HOME = 'ul-home';
const SEEN = 'ul-seen-notifications';
const NOTE_SLOTS = 'ul-notification-rows';

// Per-device conveniences. Each read and write can fail in private windows, so the app works without them.
function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function store(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Kept for this visit only.
  }
}
const savedSeen = (): string[] => {
  try {
    const list = JSON.parse(stored(SEEN) ?? '[]');
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
};

export type HistoryState = { status: 'loading' } | { status: 'ready'; data: History } | { status: 'error'; message: string };

type Screen = 'overview' | 'usage' | 'meters' | DocPage;
const SCREENS: Screen[] = ['usage', 'meters', ...PAGES.map((p) => p.id)];
const screenFromUrl = (): Screen => SCREENS.find((s) => location.hash === `#${s}`) ?? 'overview';
const isDoc = (s: Screen): s is DocPage => PAGES.some((p) => p.id === s);
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent);
// wattsleft.site/#demo opens the demo straight away, for links shared before anyone signs in.
const DEMO_HASH = '#demo';

export function App() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [histories, setHistories] = useState<Record<string, HistoryState>>({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [connectOpen, setConnectOpen] = useState(false);
  // Why the Connect dialog was opened, when it isn't the first sign-in.
  const [connectReason, setConnectReason] = useState('');
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [shareNames, setShareNames] = useState(() => stored(SHARE_NAMES) === '1');
  const [screen, setScreen] = useState<Screen>(screenFromUrl);
  const [lensOpen, setLensOpen] = useState(false);
  const [homeId, setHomeId] = useState(() => stored(HOME) ?? '');
  const [seen, setSeen] = useState(savedSeen);
  // Notification rows shown last time, so the card can hold that much space while histories load.
  const [noteSlots] = useState(() => Math.min(3, Math.max(1, Number(stored(NOTE_SLOTS) ?? 2) || 1)));
  const [aiChecked, setAiChecked] = useState(false);
  const [notesExpanded, setNotesExpanded] = useState(false);
  const [topUpFor, setTopUpFor] = useState<MeterSummary | null>(null);
  const [usageFocus, setUsageFocus] = useState<{ meter?: MeterSummary; plan?: boolean; n: number }>({ n: 0 });
  // Not connected: only the welcome and help pages show, with no figures at all.
  const [signedOut, setSignedOut] = useState(false);

  const signOut = useCallback(() => {
    setAi(null);
    setAiChecked(false);
    setSummary(null);
    setHistories({});
    setLensOpen(false);
    setSignedOut(true);
  }, []);

  // Example figures for a made-up household. Nothing is fetched or sent, and Wattson gives sample answers.
  const showDemo = useCallback(() => {
    setAi(null);
    setAiChecked(true);
    setError('');
    setSummary(demoSummary());
    setHistories(Object.fromEntries(Object.entries(demoHistories()).map(([meter, data]) => [meter, { status: 'ready' as const, data }])));
    setSignedOut(false);
  }, []);

  const loadLive = useCallback(async () => {
    const s = await api.summary();
    setSummary(s);
    setSignedOut(false);
    setHistories(Object.fromEntries(s.meters.map((m) => [m.number, { status: 'loading' }])));
    api
      .aiSettings()
      .then(setAi, () => setAi(null))
      .finally(() => setAiChecked(true));
    await Promise.all(
      s.meters.map(async (m) => {
        try {
          const data = await api.history(m.number);
          setHistories((h) => ({ ...h, [m.number]: { status: 'ready', data } }));
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) throw e;
          setHistories((h) => ({ ...h, [m.number]: { status: 'error', message: (e as Error).message } }));
        }
      }),
    );
  }, []);

  const handle = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) signOut();
      setError((e as Error).message);
    },
    [signOut],
  );

  useEffect(() => {
    loadLive().catch((e) => {
      // A demo link opens the demo whenever the visitor isn't signed in, even if USMS is unreachable.
      if (location.hash === DEMO_HASH) return showDemo();
      signOut();
      // Not being connected yet is the normal first visit, not an error.
      if (!(e instanceof ApiError && e.status === 401)) setError((e as Error).message);
    });
  }, [loadLive, signOut, showDemo]);

  useEffect(() => {
    const back = () => setScreen(screenFromUrl());
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);

  // Phones show Lens as a full-screen sheet, so the page behind it shouldn't scroll.
  useEffect(() => {
    document.documentElement.classList.toggle('lens-on', lensOpen);
  }, [lensOpen]);

  async function run(task: () => Promise<void>, success: string) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await task();
      setNotice(success);
    } catch (e) {
      handle(e);
    } finally {
      setBusy(false);
    }
  }

  const refresh = () => run(loadLive, 'Your usage is up to date.');
  const connected = () => {
    setConnectOpen(false);
    setConnectReason('');
    if (location.hash === DEMO_HASH) history.replaceState(null, '', location.pathname + location.search);
    run(loadLive, 'Connected to USMS. Your usage is ready.');
  };
  const changeShareNames = (on: boolean) => {
    setShareNames(on);
    store(SHARE_NAMES, on ? '1' : '0');
  };
  const renamed = (nicknames: Record<string, string>) => {
    setSummary((s) => s && { ...s, meters: s.meters.map((m) => ({ ...m, label: nicknames[m.home] ?? m.home })) });
    setNotice('Names saved.');
  };
  const startDemo = () => {
    history.replaceState(null, '', DEMO_HASH);
    setScreen('overview');
    showDemo();
  };
  const leaveDemo = () => {
    history.replaceState(null, '', location.pathname + location.search);
    setScreen('overview');
    signOut();
  };
  const disconnect = () =>
    run(async () => {
      await api.logout();
      signOut();
    }, 'Disconnected from USMS.');

  // Ready once every meter's history has arrived (or failed); the assistant sees the ones that loaded.
  const ready = useMemo(() => {
    if (!summary || Object.values(histories).some((h) => h.status === 'loading')) return undefined;
    return Object.fromEntries(Object.entries(histories).flatMap(([meter, h]) => (h.status === 'ready' ? [[meter, h.data]] : []))) as Record<string, History>;
  }, [summary, histories]);
  const assistantData = useMemo(() => (summary && ready ? buildDataPack(summary, ready, bruneiToday(), { shareNames }) : undefined), [summary, ready, shareNames]);
  const anomalies = useMemo(
    () => (summary && ready ? summary.meters.flatMap((m) => (ready[m.number] ? detectAnomalies(m, ready[m.number]) : [])) : []),
    [summary, ready],
  );
  const demo = summary?.source === 'demo';
  const conversation = useConversation(
    assistantData?.pack,
    assistantData?.aliases ?? [],
    shareNames,
    demo && assistantData ? (q) => demoReply(q, assistantData.pack, anomalies) : undefined,
  );
  // A new conversation starts when name sharing changes, so earlier turns don't mix the two kinds of names, and on
  // entering or leaving the demo, so sample answers never sit beside real ones.
  useEffect(() => conversation.reset(), [shareNames, demo, conversation.reset]);

  const live = summary?.source === 'live';
  const assistantOn = live && Boolean(ai?.active);
  // Signed in, settings loaded, and no AI key anywhere: Wattson shows as off, with a way to add one.
  const noKey = live && aiChecked && ai !== null && !ai.active;
  const addKey = noKey ? () => setSettingsOpen(true) : undefined;
  // Electricity first in every home, as the cards and charts expect.
  const homes: Home[] = summary
    ? groupByProperty(summary.meters).map((h) => ({ ...h, meters: [...h.meters].sort((a, b) => Number(b.utility === 'electricity') - Number(a.utility === 'electricity')) }))
    : [];
  const home = homes.find((h) => h.home === homeId) ?? homes[0] ?? { home: '', label: 'Your home', meters: [] };
  const notes = summary ? notifications(summary, histories, anomalies, home.home, assistantOn || demo) : [];
  const checking = Object.values(histories).some((h) => h.status === 'loading');
  const seenSet = new Set(seen);
  const fresh = notes.filter((n) => !seenSet.has(n.id)).length;

  const markSeen = (ids: string[]) => {
    const next = [...new Set([...seen, ...ids])].slice(-200);
    setSeen(next);
    store(SEEN, JSON.stringify(next));
  };
  const go = (to: Screen) => {
    setLensOpen(false);
    if (to === screen) return;
    history.pushState(null, '', to === 'overview' ? location.pathname + location.search : `#${to}`);
    setScreen(to);
    window.scrollTo(0, 0);
  };
  const openUsage = (meter?: MeterSummary, plan = false) => {
    const target = meter ?? home.meters.find((m) => m.utility === 'electricity') ?? home.meters[0];
    // A meter from another home brings that home into view, as the header picker would.
    if (meter && meter.home !== home.home) pickHome(meter.home);
    if (plan || target?.number !== usageFocus.meter?.number) setUsageFocus((f) => ({ meter: target, plan, n: f.n + 1 }));
    go('usage');
  };
  // Lens opens over whichever screen you're on: in place of the summary on the Overview, as a panel elsewhere.
  const openLens = (question?: string) => {
    setLensOpen(true);
    if (question && (assistantOn || demo)) conversation.ask(question);
  };
  const openNotes = () => {
    go('overview');
    setNotesExpanded(true);
    markSeen(notes.map((n) => n.id));
    requestAnimationFrame(() => document.getElementById('notifications')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const onNote = (n: Note) => {
    markSeen([n.id]);
    if (n.action === 'ask' && n.question) openLens(n.question);
    else if (n.action === 'plan') setTopUpFor(n.meter);
    else openUsage(n.meter);
  };
  const pickHome = (id: string) => {
    setHomeId(id);
    store(HOME, id);
  };

  // ⌘K (Ctrl K) opens Lens from anywhere; Escape closes it unless a dialog is open on top.
  const keys = useRef({ openLens, lensOpen });
  keys.current = { openLens, lensOpen };

  useEffect(() => {
    if (live && !checking) store(NOTE_SLOTS, String(Math.min(3, notes.length)));
  }, [live, checking, notes.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        keys.current.openLens();
      } else if (e.key === 'Escape' && keys.current.lensOpen && !document.querySelector('dialog[open]')) {
        setLensOpen(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (screen === 'usage' && usageFocus.plan) requestAnimationFrame(() => document.getElementById('plan')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }, [screen, usageFocus.n, usageFocus.plan]);

  if (!summary && !signedOut) return <div className="boot">Loading…</div>;

  const banners: ReactNode = (
    <>
      {demo && (
        <div className="demo-banner">
          <div>
            <strong>This is a demo with example data.</strong> The homes and figures are made up. Connect USMS to see your own meters.
          </div>
          <div className="demo-actions">
            <button className="button primary small" onClick={() => setConnectOpen(true)}>
              Connect USMS
            </button>
            <button className="button small" onClick={leaveDemo}>
              Leave demo
            </button>
          </div>
        </div>
      )}
      {notice && (
        <div className="notice" role="status">
          {notice}
          <button className="icon-button" aria-label="Dismiss" onClick={() => setNotice('')}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert">
          {error}
          <button className="icon-button" aria-label="Dismiss" onClick={() => setError('')}>
            <CloseIcon size={16} />
          </button>
        </div>
      )}
      {summary?.warnings.map((w) => (
        <div className="error-banner" role="status" key={w}>
          {w}
        </div>
      ))}
    </>
  );

  const brand = (
    <a
      href="./"
      className="brand"
      onClick={(e) => {
        e.preventDefault();
        go('overview');
      }}
    >
      <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
        {/* Two balance levels, one per utility: green electricity, blue water. */}
        <rect width="32" height="32" rx="9" fill="#0f1115" />
        <rect x="8" y="8" width="6.5" height="16" rx="3.25" fill="#3fb877" />
        <rect x="17.5" y="13.5" width="6.5" height="10.5" rx="3.25" fill="#4a9be0" />
      </svg>
      Watt’s Left
    </a>
  );

  const connectDialog = (
    <ConnectDialog
      open={connectOpen}
      reason={connectReason}
      onClose={() => {
        setConnectOpen(false);
        setConnectReason('');
      }}
      onConnected={connected}
      onPrivacy={() => {
        setConnectOpen(false);
        go('privacy');
      }}
    />
  );

  const feedbackDialog = (
    <FeedbackDialog
      open={feedbackOpen}
      onClose={() => setFeedbackOpen(false)}
      onPrivacy={() => {
        setFeedbackOpen(false);
        go('privacy');
      }}
    />
  );

  const footer = <Footer onPage={go} onFeedback={() => setFeedbackOpen(true)} />;

  if (!summary)
    return (
      <div className="app signed-out">
        <header className="topbar">
          <div className="topbar-inner">
            {brand}
            <div className="topbar-actions">
              <button className="button small" onClick={startDemo} disabled={busy}>
                Try the demo
              </button>
              <button className="button primary small" onClick={() => setConnectOpen(true)} disabled={busy}>
                {busy ? 'Connecting…' : 'Connect USMS'}
              </button>
            </div>
          </div>
        </header>
        <main className={`page ${isDoc(screen) ? 'doc-page' : 'welcome-page'}`}>
          {isDoc(screen) ? <DocPages page={screen} onPage={go} /> : <Welcome banners={banners} busy={busy} onConnect={() => setConnectOpen(true)} onDemo={startDemo} />}
          {footer}
        </main>
        {connectDialog}
        {feedbackDialog}
      </div>
    );

  const latestRaw = summary.meters
    .map((m) => m.lastReadingAt)
    .filter((x): x is string => Boolean(x))
    .sort()
    .at(-1);
  const latest = readingTime(latestRaw);
  const picker = <HomePicker homes={homes} current={home} onChange={pickHome} />;

  const lensPanel = (recentTarget: HTMLElement | null) => (
    <AskPanel
      live={live}
      ai={ai}
      pack={assistantData?.pack}
      aliases={assistantData?.aliases ?? []}
      shareNames={shareNames}
      conversation={conversation}
      open={lensOpen}
      latest={latest}
      recentTarget={recentTarget}
      demo={demo}
      onSettings={() => setSettingsOpen(true)}
      onHomes={() => {
        setLensOpen(false);
        go('meters');
      }}
      onClose={() => setLensOpen(false)}
    />
  );

  const tabs: { id: Screen; label: string; short: string }[] = [
    { id: 'overview', label: 'Overview', short: 'Home' },
    { id: 'usage', label: 'Usage', short: 'Usage' },
    { id: 'meters', label: 'Meters', short: 'Meters' },
  ];
  const tab = (id: Screen) => (id === 'usage' ? openUsage() : go(id));

  return (
    <AddKeyContext.Provider value={addKey}>
      <div className="app">
        <LensFilters />
        <header className="topbar">
          <div className="topbar-inner">
            {brand}
            <nav className="nav" aria-label="Screens">
              {tabs.map((t) => (
                <button key={t.id} aria-current={t.id === screen ? 'page' : undefined} onClick={() => tab(t.id)}>
                  {t.label}
                </button>
              ))}
            </nav>
            <div className="topbar-actions">
              <button
                className={`ask-pill${noKey ? ' off' : ''}`}
                onClick={() => openLens()}
                aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
                title={noKey ? 'Wattson needs an AI key' : undefined}
              >
                <span className="orb-box">
                  <LensOrb size={24} />
                </span>
                Ask Wattson
                <kbd>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
              </button>
              <span className="header-home">{picker}</span>
              <button className="round-button bell" aria-label={fresh ? `Notifications, ${fresh} new` : 'Notifications'} onClick={openNotes}>
                <BellIcon />
                {fresh > 0 && <span className="badge">{fresh}</span>}
              </button>
              {live ? (
                <AccountMenu synced={readingTime(summary.updatedAt)} busy={busy} onRefresh={refresh} onHomes={() => go('meters')} onSettings={() => setSettingsOpen(true)} onSupport={() => go('support')} onDisconnect={disconnect} />
              ) : (
                <button className="button primary small" onClick={() => setConnectOpen(true)} disabled={busy}>
                  Connect USMS
                </button>
              )}
            </div>
          </div>
        </header>

        <main className="page" hidden={screen !== 'overview'}>
          <Overview
            live={live}
            homes={homes}
            home={home}
            histories={histories}
            notes={notes}
            seen={seenSet}
            notesExpanded={notesExpanded}
            checking={checking}
            noteSlots={noteSlots}
            latest={latest}
            lensOpen={lensOpen}
            canAsk={assistantOn}
            banners={banners}
            homePicker={picker}
            summary={<DailySummary live={live} ai={ai} aiChecked={aiChecked} pack={assistantData?.pack} aliases={assistantData?.aliases ?? []} sample={demo && assistantData ? demoSummaryText(assistantData.pack) : undefined} onSettings={() => setSettingsOpen(true)} />}
            lens={(recentTarget) => screen === 'overview' && lensPanel(recentTarget)}
            onExpandNotes={(on) => {
              setNotesExpanded(on);
              if (on) markSeen(notes.map((n) => n.id));
            }}
            onNote={onNote}
            onPlan={setTopUpFor}
            onUsage={(m) => openUsage(m)}
            onLens={openLens}
          />
          {footer}
        </main>

        <main className="page usage-page" hidden={screen !== 'usage'}>
          <Usage
            key={usageFocus.n}
            home={home}
            several={homes.length > 1}
            histories={histories}
            initial={usageFocus.meter}
            active={screen === 'usage'}
            updated={latest}
            banners={banners}
            onAsk={assistantOn ? (q) => openLens(q) : undefined}
            onTopUp={setTopUpFor}
          />
          {footer}
        </main>

        <main className="page meters-page" hidden={screen !== 'meters'}>
          <Meters
            live={live}
            active={screen === 'meters'}
            homes={homes}
            home={home}
            histories={histories}
            notes={notes}
            synced={readingTime(summary.updatedAt)}
            busy={busy}
            shareNames={shareNames}
            banners={banners}
            onPickHome={pickHome}
            onShareNames={changeShareNames}
            onRefresh={refresh}
            onConnect={() => setConnectOpen(true)}
            onDisconnect={disconnect}
            onPlan={setTopUpFor}
            onSaved={renamed}
          />
          {footer}
        </main>

        <nav className="tabbar" aria-label="Screens">
          <div className="tabs">
            {tabs.map((t) => (
              <button key={t.id} aria-current={t.id === screen ? 'page' : undefined} onClick={() => tab(t.id)}>
                {t.short}
              </button>
            ))}
          </div>
          <button className={`orb-button tab-orb${noKey ? ' off' : ''}`} aria-label={noKey ? 'Ask Wattson, off: needs an AI key' : 'Ask Wattson'} onClick={() => openLens()}>
            <LensOrb size={64} />
          </button>
        </nav>

        {screen !== 'overview' && (
          <LensDrawer open={lensOpen} onClose={() => setLensOpen(false)}>
            {lensPanel(null)}
          </LensDrawer>
        )}

        {isDoc(screen) && (
          <main className="page doc-page">
            <DocPages page={screen} onPage={go} />
            {footer}
          </main>
        )}

        <TopUpDialog
          meter={topUpFor}
          home={topUpFor?.label ?? ''}
          history={topUpFor && histories[topUpFor.number]?.status === 'ready' ? (histories[topUpFor.number] as { data: History }).data : undefined}
          onClose={() => setTopUpFor(null)}
        />

        {connectDialog}
        {feedbackDialog}
        {live && <SettingsDialog open={settingsOpen} ai={ai} onClose={() => setSettingsOpen(false)} onSaved={setAi} />}
      </div>
    </AddKeyContext.Provider>
  );
}

const Footer = ({ onPage, onFeedback }: { onPage: (page: DocPage) => void; onFeedback: () => void }) => (
  <footer className="footer">
    <span>Watt’s Left · an unofficial companion for your USMS meters. Not affiliated with USMS Sdn Bhd, DST Network Sdn Bhd or the Government of Brunei.</span>
    <nav className="footer-links" aria-label="Help and policies">
      {PAGES.map((p) => (
        <a
          key={p.id}
          href={`#${p.id}`}
          onClick={(e) => {
            e.preventDefault();
            onPage(p.id);
          }}
        >
          {p.id === 'support' ? 'Support Watt’s Left' : p.label}
        </a>
      ))}
      <button type="button" onClick={onFeedback}>
        Send feedback
      </button>
    </nav>
  </footer>
);

/** The home every screen follows. A single home is just its name. */
function HomePicker({ homes, current, onChange }: { homes: Home[]; current: Home; onChange: (home: string) => void }) {
  if (homes.length < 2) return <span className="home-picker">{current.label}</span>;
  return (
    // The native select sits invisibly over the label, so the arrow follows the name and phones get their own picker.
    <label className="home-picker choosable">
      <span aria-hidden="true">{current.label} ▾</span>
      <select value={current.home} onChange={(e) => onChange(e.target.value)} aria-label="Home">
        {homes.map((h) => (
          <option key={h.home} value={h.home}>
            {h.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function AccountMenu({
  synced,
  busy,
  onRefresh,
  onHomes,
  onSettings,
  onSupport,
  onDisconnect,
}: {
  synced?: string;
  busy: boolean;
  onRefresh: () => void;
  onHomes: () => void;
  onSettings: () => void;
  onSupport: () => void;
  onDisconnect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  const pick = (action: () => void) => () => {
    setOpen(false);
    action();
  };
  return (
    <div className="account" ref={ref}>
      <button className="round-button avatar" aria-label="Account" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {busy ? <RefreshIcon /> : <PersonIcon />}
      </button>
      {open && (
        <div className="menu">
          {synced && <p className="menu-note">Synced {synced}</p>}
          <button onClick={pick(onRefresh)} disabled={busy}>
            <RefreshIcon /> {busy ? 'Refreshing…' : 'Refresh from USMS'}
          </button>
          <button onClick={pick(onHomes)}>
            <HomeIcon size={16} /> Your homes
          </button>
          <button onClick={pick(onSettings)}>
            <SettingsIcon size={16} /> Assistant settings
          </button>
          {SITE.support && (
            <button onClick={pick(onSupport)}>
              <CupIcon /> Support Watt’s Left
            </button>
          )}
          <button className="danger" onClick={pick(onDisconnect)} disabled={busy}>
            Disconnect
          </button>
        </div>
      )}
    </div>
  );
}
