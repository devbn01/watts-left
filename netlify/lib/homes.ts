import { getStore } from '@netlify/blobs';
import { openJson, sealJson, sha256Hex } from './crypto';
import { settings } from './http';
import { UsmsError, type Session } from './usms';

/** The household's names for its homes, keyed by the USMS name. */
export type Nicknames = Record<string, string>;

const CONTEXT = 'utility-lens-homes-v1';

const store = () => getStore({ name: 'utility-lens-homes', consistency: 'strong' });
const keyFor = async (session: Session) => `nicknames/${await sha256Hex(session.selfcareId)}`;

/** Saved names, or none if nothing is saved or storage is unavailable. Stored encrypted with SESSION_SECRET. */
export async function readNicknames(session: Session): Promise<Nicknames> {
  try {
    const sealed = await store().get(await keyFor(session), { type: 'text' });
    if (!sealed) return {};
    const saved = await openJson(sealed, settings().secret, CONTEXT);
    return saved?.nicknames && typeof saved.nicknames === 'object' ? saved.nicknames : {};
  } catch {
    console.warn('Home names unavailable: storage unavailable');
    return {};
  }
}

export async function saveNicknames(session: Session, nicknames: Nicknames) {
  try {
    await store().set(await keyFor(session), await sealJson({ nicknames }, settings().secret, CONTEXT));
  } catch {
    throw new UsmsError("Names can't be saved right now. Please try again later.", 503);
  }
}

/**
 * Checks names sent from the Homes page. Only this account's homes; 2 to 32 characters; a blank
 * name means the USMS name. No two homes may end up with the same name.
 */
export function cleanNicknames(input: unknown, homes: string[]): Nicknames {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new UsmsError('Send a name for each home.', 400);
  const out: Nicknames = {};
  for (const [home, value] of Object.entries(input)) {
    if (!homes.includes(home)) throw new UsmsError('That home is not on your USMS account.', 400);
    if (typeof value !== 'string') throw new UsmsError('Names must be text.', 400);
    const name = value
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f-\u009f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (name && (name.length < 2 || name.length > 32)) throw new UsmsError('Names need 2 to 32 characters.', 400);
    if (name && name !== home) out[home] = name;
  }
  const seen = new Set<string>();
  for (const home of homes) {
    const shown = out[home] ?? home;
    if (seen.has(shown.toLowerCase())) throw new UsmsError(`Two homes can't both be called "${shown}".`, 400);
    seen.add(shown.toLowerCase());
  }
  return out;
}
