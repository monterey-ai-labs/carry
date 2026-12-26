// Where the game's files are. Opened as it is, they're in public/. Vite moves them next to the page.
export const FILES = import.meta.env ? '.' : './public';

// The two biggest course files are stored compressed.
export async function unzipped(url) {
  const { body } = await fetch(url);
  return new Response(body.pipeThrough(new DecompressionStream('gzip')));
}
