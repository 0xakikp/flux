// Ranking for FLUX Command: commands and transfer names against what was typed.

/** Lower case, with punctuation as single spaces: "Theme: Light" and "theme light" match. */
const normalize = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/**
 * A scorer for one query: 3 the text starts with it, 2 a word starts with it, 1 it
 * appears anywhere, 0.5 every word of it appears, 0 no match. An empty query matches all.
 */
export function matcher(query: string): (text: string) => number {
  const q = normalize(query);
  if (!q) return () => 1;
  const wordStart = ' ' + q;
  const words = q.split(' ');
  return (text) => {
    const t = normalize(text);
    if (t.startsWith(q)) return 3;
    if (t.includes(wordStart)) return 2;
    if (t.includes(q)) return 1;
    return words.length > 1 && words.every((w) => t.includes(w)) ? 0.5 : 0;
  };
}
