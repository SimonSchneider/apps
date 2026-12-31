/**
 * A 32-bit hash of a text, the same on every device and for good: ids and
 * stamps are made from it. It is MurmurHash3 with one UTF-16 unit of the text
 * in every round. Other seeds give hashes that have nothing to do with each
 * other, so several of them together are a longer hash.
 */
export function hash32(text: string, seed = 0): number {
  let h = seed | 0;
  for (let i = 0; i < text.length; i++) {
    let k = Math.imul(text.charCodeAt(i), 0xcc9e2d51);
    k = Math.imul((k << 15) | (k >>> 17), 0x1b873593);
    h ^= k;
    h = (Math.imul((h << 13) | (h >>> 19), 5) + 0xe6546b64) | 0;
  }
  h ^= text.length;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Eight characters of 0-9 and a-z that follow from a text, 41 bits of it. */
export function hash36(text: string, seed = 0): string {
  const n = (hash32(text, seed) >>> 16) * 2 ** 32 + hash32(text, seed + 1);
  return (n % 36 ** 8).toString(36).padStart(8, "0");
}
