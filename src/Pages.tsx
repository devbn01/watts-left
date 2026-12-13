import type { ReactNode } from 'react';
import { CupIcon } from './icons';
import { operatorName, SITE } from './site';

export type DocPage = 'faq' | 'privacy' | 'terms' | 'support';

// Support only exists when the site has somewhere to send tips.
export const PAGES: { id: DocPage; label: string }[] = [
  { id: 'faq', label: 'FAQ' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'terms', label: 'Terms' },
  ...(SITE.support ? [{ id: 'support' as const, label: 'Support' }] : []),
];

/** The FAQ, Privacy, Terms and Support pages, with links between them. */
export function DocPages({ page, onPage }: { page: DocPage; onPage: (page: DocPage) => void }) {
  return (
    <article className="doc">
      <nav className="doc-tabs" aria-label="Help and policies">
        {PAGES.map((p) => (
          <a
            key={p.id}
            href={`#${p.id}`}
            aria-current={p.id === page ? 'page' : undefined}
            onClick={(e) => {
              e.preventDefault();
              onPage(p.id);
            }}
          >
            {p.label}
          </a>
        ))}
      </nav>
      {page === 'privacy' ? (
        <Privacy onPage={onPage} />
      ) : page === 'terms' ? (
        <Terms onPage={onPage} />
      ) : page === 'support' && SITE.support ? (
        <Support onPage={onPage} />
      ) : (
        <Faq onPage={onPage} />
      )}
    </article>
  );
}

function Head({ title, lede }: { title: string; lede: ReactNode }) {
  return (
    <header className="doc-head">
      <h1>{title}</h1>
      <p className="doc-updated">Last updated {SITE.updated}</p>
      <p className="doc-lede">{lede}</p>
    </header>
  );
}

function PageLink({ to, onPage, children }: { to: DocPage; onPage: (page: DocPage) => void; children: ReactNode }) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault();
        onPage(to);
      }}
    >
      {children}
    </a>
  );
}

function Contact() {
  if (!SITE.contact) return <>Contact {operatorName()} directly.</>;
  const email = SITE.contact.includes('@') && !SITE.contact.includes('/');
  return (
    <>
      Contact {operatorName()} at{' '}
      <a href={email ? `mailto:${SITE.contact}` : SITE.contact} target={email ? undefined : '_blank'} rel="noreferrer">
        {SITE.contact}
      </a>
      .
    </>
  );
}

// ---------- FAQ ----------

const faq = (onPage: (page: DocPage) => void): { group: string; items: { q: string; a: ReactNode }[] }[] => [
  {
    group: 'About Watt’s Left',
    items: [
      {
        q: 'What is Watt’s Left?',
        a: 'An unofficial companion for your USMS prepaid meters. It shows your electricity and water balances, how long your credit should last, how you use power and water through the day, and what you’re paying. Wattson, the built-in assistant, answers questions about your figures.',
      },
      {
        q: 'Is it made by USMS?',
        a: 'No. Watt’s Left is independent. It isn’t affiliated with, made, endorsed or supported by USMS Sdn Bhd, DST Network Sdn Bhd or the Government of Brunei. It reads your account the same way the USMS app does. For anything about your account, supply or top-ups, contact USMS.',
      },
      {
        q: 'Can I top up from here?',
        a: 'No. Top up in the official USMS app. Watt’s Left works out what a month’s worth costs, under Top up for a month on the Usage screen, so you know how much to put in.',
      },
      {
        q: 'When does a top-up show here?',
        a: 'Once USMS has applied it. Choose Refresh from USMS in the account menu to see the new balance. For any problem with a payment, contact USMS.',
      },
      {
        q: 'Does it cost anything?',
        a: (
          <>
            The dashboard is free. Wattson uses an AI service, which charges per question; if you add your own API key, that provider bills you directly.
            {SITE.support && (
              <>
                {' '}
                Tips towards the running costs are welcome but never needed: see{' '}
                <PageLink to="support" onPage={onPage}>
                  Support
                </PageLink>
                .
              </>
            )}
          </>
        ),
      },
      {
        q: 'How do I report a problem or suggest something?',
        a: 'Use Send feedback at the bottom of any page. Add your email if you’d like a reply.',
      },
      ...(SITE.support
        ? [
            {
              q: 'Does a tip top up my meter?',
              a: 'No. A tip goes to Watt’s Left through Buy Me a Coffee, not to USMS, and doesn’t change your balance. To top up, use the official USMS app.',
            },
          ]
        : []),
    ],
  },
  {
    group: 'Connecting and safety',
    items: [
      {
        q: 'Can I try it without signing in?',
        a: 'Yes. Choose Try the demo on the welcome screen to look around with a made-up household’s figures. Nothing is fetched from USMS, and Wattson gives sample answers to a few questions.',
      },
      {
        q: 'Why does it need my USMS IC number and password?',
        a: 'USMS doesn’t offer apps another way to read your account. Your IC and password go to USMS over an encrypted connection, once, to sign in. They are never saved or written to any log.',
      },
      {
        q: 'How long do I stay signed in?',
        a: 'Up to 8 hours. The sign-in is kept in an encrypted cookie in your browser and then expires. Disconnect, in the account menu, ends it straight away.',
      },
      {
        q: 'Who can use Watt’s Left?',
        a: 'Anyone with a residential USMS account: sign in with the IC number and password you use for the USMS app. Commercial accounts aren’t supported yet.',
      },
    ],
  },
  {
    group: 'Your figures',
    items: [
      {
        q: 'How often do the figures update?',
        a: 'Electricity meters report to USMS about every 30 minutes; water meters usually once a day, around midnight. The dashboard fetches the latest when you open it, and “Refresh from USMS” in the account menu fetches again.',
      },
      {
        q: 'How far back does it go?',
        a: 'About two months of daily and hourly readings, and six months of monthly totals as USMS reports them.',
      },
      {
        q: 'Why is a day grey or marked incomplete?',
        a: 'Some readings didn’t reach USMS that day, so its total is lower than what you really used. Missing readings are never counted as zero.',
      },
      {
        q: 'How is “days left” worked out?',
        a: 'Your remaining units divided by your expected daily use: half your average over the last 7 days, half your average so far this month. The week picks up changes in your habits and the month steadies it. On the 1st it uses the week alone.',
      },
      {
        q: 'How is “Top up for a month” worked out?',
        a: 'A month at your average daily use over the last 30 days, priced at what USMS charged over those days, plus a 10% margin, minus the credit you have, plus any debt. USMS’s minimum top-up is $2. Electricity is priced in monthly bands (1¢ up to 600 kWh, then 8¢, 10¢ and 12¢), so a heavier month costs more per kWh. Water has two (11¢ per m³ up to 54.54 m³, then 44¢).',
      },
      {
        q: 'Why does water have no hour-by-hour detail?',
        a: 'Most water meters report to USMS once a day, so there’s only a daily total to show.',
      },
      {
        q: 'Why don’t my numbers match the USMS app exactly?',
        a: 'Daily totals here are added up from the meter’s readings, which can arrive late or go missing; monthly totals come straight from USMS. The current month is still in progress. Treat USMS’s own figures as final.',
      },
      {
        q: 'What do the notifications mean?',
        a: 'They flag what needs action: a meter in debit, electricity with no units left, credit running out within 5 days, and unusual use, such as water still flowing overnight on most nights, a rise in what stays on all night, or a day well above your usual. If water stays in debit for 48 hours, USMS takes it from your electricity credit.',
      },
    ],
  },
  {
    group: 'Homes',
    items: [
      {
        q: 'Can I see more than one home?',
        a: 'Yes. Every home on your USMS account appears. Switch between them with the picker at the top or on the Meters screen.',
      },
      {
        q: 'How do I rename a home?',
        a: 'On the Meters screen, type a name under the home’s address and save. Leave it blank to go back to the name USMS uses.',
      },
    ],
  },
  {
    group: 'Wattson',
    items: [
      {
        q: 'What is Wattson?',
        a: 'An AI assistant that writes a short daily summary and answers questions about your usage, such as why a day was high or how much to top up. Totals, comparisons and top-up amounts come from the app’s own calculations, so Wattson isn’t doing the arithmetic itself.',
      },
      {
        q: 'What does Wattson see?',
        a: 'Your usage figures: daily, hourly and monthly use, costs, balances and days left, plus your questions. Homes are called “Home A” and “Home B” unless you choose to send their names. It never sees your IC number, password, addresses, meter numbers or USMS account number.',
      },
      {
        q: 'Do I need an API key?',
        a: 'Only if the site has no key of its own. In Assistant settings you can add a key from Anthropic, OpenAI or OpenRouter and pick a model. The key is kept encrypted for 30 days, and only its last 4 characters are ever shown.',
      },
      {
        q: 'Why can’t Wattson draw charts?',
        a: 'Charts need a model that can run code: Claude, or an OpenAI model with Code Interpreter. OpenRouter models answer in words only.',
      },
      {
        q: 'Are my chats saved?',
        a: 'On this device only. Your last 20 chats with Wattson are kept in your browser, without their charts, and never on Watt’s Left’s server. Open them from Past chats in Wattson, and delete one or all of them there. New chat starts a fresh one.',
      },
      {
        q: 'Is there a limit?',
        a: 'Yes, a daily cap to stop runaway costs: 40 questions a day on the site’s key, or 200 on your own. It resets at midnight.',
      },
      {
        q: 'Can Wattson be wrong?',
        a: 'Yes. Its figures come from your readings, but its explanations are its best reading of them. Check anything important against the charts or USMS.',
      },
    ],
  },
];

function Faq({ onPage }: { onPage: (page: DocPage) => void }) {
  return (
    <>
      <Head
        title="Questions and answers"
        lede={
          <>
            How Watt’s Left works, what it does with your account, and how Wattson answers. For what’s stored and shared, see the{' '}
            <PageLink to="privacy" onPage={onPage}>
              Privacy policy
            </PageLink>
            .
          </>
        }
      />
      {faq(onPage).map((g) => (
        <section className="faq-group" key={g.group} aria-labelledby={`faq-${g.group}`}>
          <h2 id={`faq-${g.group}`}>{g.group}</h2>
          <div className="faq-list">
            {g.items.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>
      ))}
      <p className="doc-foot">
        Something not answered here? <Contact />
      </p>
    </>
  );
}

// ---------- Privacy ----------

const KEPT: { what: string; why: string; where: string; how: string }[] = [
  {
    what: 'Your IC number and password',
    why: 'To sign in to USMS.',
    where: 'Passed through this site’s server to USMS over HTTPS. Never stored or logged.',
    how: 'Not kept.',
  },
  {
    what: 'Your USMS sign-in',
    why: 'To read your meters without asking for your password again. Holds USMS’s session details, your USMS account number, and your meter numbers and their addresses.',
    where: 'An encrypted cookie in your browser that only this site can read.',
    how: '8 hours, or until you disconnect.',
  },
  {
    what: 'Balances, readings and usage',
    why: 'To show the dashboard.',
    where: 'Fetched from USMS when you open the app and held in the page while it’s open. Not saved on the server.',
    how: 'Until you close the page.',
  },
  {
    what: 'Names you give your homes',
    why: 'To show your own names.',
    where: 'Encrypted on the server, filed under a one-way code made from your USMS account number.',
    how: 'Until you clear the names on the Meters screen.',
  },
  {
    what: 'Your AI key, if you add one',
    why: 'To use Wattson with your own AI account.',
    where: 'An encrypted cookie in your browser, tied to your USMS account. Only its last 4 characters are ever shown.',
    how: '30 days, or until you remove it in Assistant settings.',
  },
  {
    what: 'Feedback you send',
    why: 'To fix problems and improve the app.',
    where: `Collected by Netlify, which hosts the site, for ${operatorName()} to read: what you write, the topic you pick and your email if you add one, with the IP address and browser it came from. It isn’t linked to your USMS account.`,
    how: 'Until it’s deleted. Ask to have yours removed.',
  },
  {
    what: 'Today’s summary',
    why: 'So it isn’t written, and paid for, again each time you open the app.',
    where: 'On the server, filed under the one-way code with the date and AI model. It contains usage figures, and home names if you chose to send them.',
    how: 'Not deleted automatically. Ask to have it removed.',
  },
  {
    what: 'How many questions you asked today',
    why: 'To cap AI costs.',
    where: 'On the server, filed under the one-way code and the date. A count only, not the questions.',
    how: 'Not deleted automatically. Ask to have it removed.',
  },
  {
    what: 'Your chats with Wattson',
    why: 'So you can open them again from Past chats.',
    where: 'Your browser’s storage on this device. The questions and answers only, not charts. Never on the server.',
    how: 'Your last 20 chats, until you delete them in Past chats or clear this site’s data.',
  },
  {
    what: 'Settings on this device',
    why: 'Which home you’re viewing, whether to send home names to the AI, and which notifications you’ve seen.',
    where: 'Your browser’s storage on this device.',
    how: 'Until you clear this site’s data in your browser.',
  },
];

function Privacy({ onPage }: { onPage: (page: DocPage) => void }) {
  return (
    <>
      <Head
        title="Privacy policy"
        lede={<>What Watt’s Left handles when you use it, where it goes and how long it’s kept. This copy of the site is run by {operatorName()}.</>}
      />
      <section className="doc-card summary-card" aria-labelledby="privacy-short">
        <h2 id="privacy-short">The short version</h2>
        <ul>
          <li>Your USMS password goes to USMS to sign you in and is never stored or logged.</li>
          <li>Top-ups are made in the official USMS app, never here, so Watt’s Left never sees your card details.</li>
          <li>Your sign-in lasts 8 hours in an encrypted cookie in your browser. Disconnect ends it sooner.</li>
          <li>Wattson is optional. It sends usage figures to the AI provider you choose, never your IC, password, addresses or meter numbers.</li>
          <li>Visits are counted with Zoho PageSense. It doesn’t record your screen or what you type. No ads.</li>
          {SITE.support && <li>Tips are optional and paid on Buy Me a Coffee’s own site, never through this one.</li>}
        </ul>
      </section>

      <section aria-labelledby="privacy-kept">
        <h2 id="privacy-kept">What’s handled, and where it’s kept</h2>
        <div className="kept">
          {KEPT.map((k) => (
            <div className="kept-row" key={k.what}>
              <h3>{k.what}</h3>
              <dl>
                <dt>Why</dt>
                <dd>{k.why}</dd>
                <dt>Where</dt>
                <dd>{k.where}</dd>
                <dt>How long</dt>
                <dd>{k.how}</dd>
              </dl>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="privacy-shared">
        <h2 id="privacy-shared">Who else receives it</h2>
        <ul>
          <li>
            <strong>USMS</strong> receives your sign-in and supplies every figure the app shows. USMS’s own terms and privacy policy apply to your account and
            your top-ups.
          </li>
          <li>
            <strong>Netlify</strong> hosts the site, runs its server code and collects any feedback you send. Like any web host, it handles your IP address and the details of each request.
          </li>
          <li>
            <strong>Zoho PageSense</strong> counts visits: the pages you open, the site you came from, your browser and device, and your rough location from your IP
            address. It sets its own cookies to tell new visits from returning ones. It isn’t set up to record your screen or what you type, and the IC number, password,
            AI key, home name, question and feedback boxes are marked so it never records them. Zoho’s own privacy policy applies.
          </li>
          <li>
            <strong>Google Fonts</strong> supplies the page’s typefaces, so Google sees your IP address when the page loads.
          </li>
          {SITE.support && (
            <li>
              <strong>Buy Me a Coffee</strong>, only if you choose to tip from the Support page. You pay on its own site, which receives what you enter there and passes your
              card to its payment provider. It shows {operatorName()} the name and any message you leave, and your email address, so they can thank you. Watt’s Left never
              sees your card details and doesn’t link a tip to your USMS account. Buy Me a Coffee’s own terms and privacy policy apply.
            </li>
          )}
          <li>
            <strong>Your chosen AI provider</strong>, only when Wattson is in use: Anthropic, OpenAI, or OpenRouter and the company running the model it picks. It receives your usage
            figures (daily, hourly and monthly use, costs, balances and days left) and your questions. Homes are called “Home A” and “Home B” unless you switch on sending their
            names, on the Meters screen. It never receives your IC number, password, addresses, meter numbers or USMS account number. To draw a chart, the figures are uploaded as
            a file to the provider’s sandbox and deleted after the answer. OpenRouter requests are limited to companies that don’t store or train on the data. The provider’s own
            terms and privacy policy apply. If you use the site’s key rather than your own, the requests go through {operatorName()}’s account with that provider.
          </li>
        </ul>
        <p>Nothing is sold, and nothing is shared for advertising.</p>
      </section>

      <section aria-labelledby="privacy-cookies">
        <h2 id="privacy-cookies">Cookies and storage on your device</h2>
        <p>
          Two cookies, both needed for the app to work: one keeps you signed in to USMS, the other holds your AI key if you add one. Both are encrypted, can’t be read by the
          page’s own code, and are only ever sent to this site. Zoho PageSense adds its own cookies to count visits, as described above. There are no advertising cookies. The
          few settings listed above are kept in your browser’s storage and never leave your device.
        </p>
      </section>

      <section aria-labelledby="privacy-security">
        <h2 id="privacy-security">How it’s protected</h2>
        <p>
          Everything travels over HTTPS. The sign-in cookie, AI key and home names are encrypted with a key only the site’s server holds. Requests that change anything must come
          from the site’s own pages, and sign-in attempts are limited for each visitor, to slow down anyone guessing passwords. No system is perfectly secure, so use
          a strong USMS password and disconnect on shared computers.
        </p>
      </section>

      <section aria-labelledby="privacy-choices">
        <h2 id="privacy-choices">Your choices</h2>
        <ul>
          <li>Disconnect, in the account menu, to end your sign-in now.</li>
          <li>Remove your AI key in Assistant settings, or never add one and leave Wattson unused.</li>
          <li>Keep home names private: sending them to the AI is off unless you switch it on.</li>
          <li>Clear your home names on the Meters screen to remove them from the server.</li>
          <li>Clear this site’s data in your browser to remove the settings kept on your device.</li>
          <li>Ask {operatorName()} to delete the stored summaries and question counts for your account, or any feedback you sent.</li>
        </ul>
      </section>

      <section aria-labelledby="privacy-changes">
        <h2 id="privacy-changes">Changes and contact</h2>
        <p>
          If this policy changes, the date at the top changes with it. Questions or requests: <Contact /> See also the{' '}
          <PageLink to="terms" onPage={onPage}>
            Terms of use
          </PageLink>
          .
        </p>
      </section>
    </>
  );
}

// ---------- Terms ----------

function Terms({ onPage }: { onPage: (page: DocPage) => void }) {
  return (
    <>
      <Head title="Terms of use" lede={<>The ground rules for using Watt’s Left. By connecting your USMS account, you agree to them.</>} />

      <section aria-labelledby="terms-what">
        <h2 id="terms-what">An unofficial companion</h2>
        <p>
          Watt’s Left is independent. It isn’t affiliated with, made, endorsed or supported by USMS Sdn Bhd, DST Network Sdn Bhd or the Government of Brunei, and “USMS” and its logos belong to their owners. For anything about your account,
          supply, bills or top-ups, contact USMS.
        </p>
      </section>

      <section aria-labelledby="terms-account">
        <h2 id="terms-account">Your account</h2>
        <p>
          Watt’s Left is open to anyone with a residential USMS account. Only connect an account that is yours or that you’re allowed to use. Keep your password safe, and
          disconnect on shared devices. Access can be withdrawn, for example to stop misuse.
        </p>
      </section>

      <section aria-labelledby="terms-topups">
        <h2 id="terms-topups">Top-ups</h2>
        <p>
          Watt’s Left doesn’t take top-ups or payments. Top up in the official USMS app: the payment, anything taken for debt, and the credit you receive are handled by
          USMS under its terms, and USMS is who to contact about any payment. The top-up amounts suggested here are estimates. The app can’t change anything in your account.
        </p>
      </section>

      {SITE.support && (
        <section aria-labelledby="terms-tips">
          <h2 id="terms-tips">Tips</h2>
          <p>
            Tips through Buy Me a Coffee are voluntary contributions towards running Watt’s Left. They don’t buy features, support or priority, and Watt’s Left is the same
            whether you tip or not. A tip isn’t a payment to USMS and doesn’t top up your meter. Tips are paid and handled by Buy Me a Coffee under its own terms. If something
            went wrong with one, <Contact />
          </p>
        </section>
      )}

      <section aria-labelledby="terms-accuracy">
        <h2 id="terms-accuracy">Figures and estimates</h2>
        <p>
          Figures come from USMS and can be late, incomplete or wrong. Days left, top-up amounts, tariff bands and unusual-use alerts are estimates worked out from your recent
          readings. Check USMS before acting on them. Watt’s Left isn’t responsible for a missed top-up, a supply interruption or charges from USMS.
        </p>
      </section>

      <section aria-labelledby="terms-ai">
        <h2 id="terms-ai">Wattson</h2>
        <p>
          Wattson’s answers are written by an AI model and can be wrong. They aren’t professional, financial or technical advice. If you add your own API key, your AI provider
          bills you for what you use, under its own terms. Daily limits apply.
        </p>
      </section>

      <section aria-labelledby="terms-service">
        <h2 id="terms-service">Availability</h2>
        <p>
          The site is offered as it is, without any promise that it will always work. Changes at USMS can break it without warning, and it may change or stop at any time. As far
          as the law allows, {operatorName()} isn’t liable for any loss from using it or being unable to.
        </p>
      </section>

      <section aria-labelledby="terms-changes">
        <h2 id="terms-changes">Changes and contact</h2>
        <p>
          These terms may change; the date at the top shows when. How your data is handled is in the{' '}
          <PageLink to="privacy" onPage={onPage}>
            Privacy policy
          </PageLink>
          . <Contact />
        </p>
      </section>
    </>
  );
}

// ---------- Support ----------

function Support({ onPage }: { onPage: (page: DocPage) => void }) {
  return (
    <>
      <Head
        title="Support Watt’s Left"
        lede={<>Watt’s Left is free to use. If it’s helped you keep on top of your meters, you can help with what it costs to keep it going.</>}
      />
      <section className="doc-card summary-card support-card" aria-labelledby="support-coffee">
        <h2 id="support-coffee">Buy Watt’s Left a coffee</h2>
        <p>Tips go through Buy Me a Coffee, which opens in a new tab. You choose the amount there and pay on its site.</p>
        <a className="button primary" href={SITE.support} target="_blank" rel="noreferrer">
          <CupIcon /> Buy Watt’s Left a coffee
        </a>
      </section>

      <section aria-labelledby="support-pays">
        <h2 id="support-pays">What it pays for</h2>
        <ul>
          <li>Hosting the site and running its server code.</li>
          <li>The wattsleft.site address.</li>
          <li>The AI service behind Wattson, when it runs on the site’s own key.</li>
          <li>Time spent keeping up with changes at USMS, fixing problems and adding features.</li>
        </ul>
      </section>

      <section aria-labelledby="support-know">
        <h2 id="support-know">Good to know</h2>
        <ul>
          <li>It’s optional. Everyone gets the same Watt’s Left, whether they tip or not.</li>
          <li>
            A tip isn’t a payment to USMS and doesn’t top up your meter. To top up, use the official USMS app.
          </li>
          <li>
            Watt’s Left never sees your card details and doesn’t link a tip to your USMS account. Buy Me a Coffee shows {operatorName()} the name and any message you leave,
            and your email address. More in the{' '}
            <PageLink to="privacy" onPage={onPage}>
              Privacy policy
            </PageLink>
            .
          </li>
        </ul>
      </section>

      <section aria-labelledby="support-other">
        <h2 id="support-other">Other ways to help</h2>
        <ul>
          <li>Tell a friend or neighbour who tops up with USMS.</li>
          <li>
            Send ideas, or anything that looks wrong. <Contact />
          </li>
        </ul>
      </section>
    </>
  );
}
