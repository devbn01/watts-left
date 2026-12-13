// Charts come back from a provider's sandbox as files; they reach the browser as data: URLs.
const SHOWN = /^image\/(png|jpeg|webp)$/;
const MAX_BYTES = 4_000_000;

export const STATUS_CODE = 'Running code to draw your chart…';

/** A data: URL for an image file, or undefined if it isn't a raster image or is too large to send. */
export async function imageUrl(res: Response, type: string) {
  if (!SHOWN.test(type)) return undefined;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_BYTES) return undefined;
  return `data:${type};base64,${bytes.toString('base64')}`;
}

export const imageType = (path: string) => (/\.png$/i.test(path) ? 'image/png' : /\.jpe?g$/i.test(path) ? 'image/jpeg' : /\.webp$/i.test(path) ? 'image/webp' : '');

/** Runs cleanup without letting its failure hide the answer. */
export async function quietly(task: () => Promise<unknown>) {
  try {
    await task();
  } catch {
    console.warn('Sandbox cleanup failed');
  }
}
