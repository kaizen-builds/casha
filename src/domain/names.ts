const TITLES = new Set(['mr', 'mrs', 'miss', 'ms', 'dr', 'alhaji', 'alhaja', 'chief', 'mama', 'papa', 'baba', 'iya', 'oga', 'madam', 'aunty', 'auntie', 'uncle', 'bro', 'sis']);

/** Lowercase key used to find the same customer again ("Mama Ngozi" == "mama  ngozi"). */
export function nameKey(name: string): string {
  return name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

export function nameTokens(name: string | undefined | null): string[] {
  if (!name) return [];
  return nameKey(name)
    .split(' ')
    .filter((t) => t.length >= 3 && !TITLES.has(t));
}

/**
 * True when two names plausibly refer to the same person. "Chinedu" matches
 * "CHINEDU OKAFOR"; "Okafor Chinedu E." matches "CHINEDU OKAFOR"; "Tunde" does not match "Chinedu".
 */
export function namesMatch(a: string | undefined | null, b: string | undefined | null): boolean {
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  return ta.some((x) => tb.some((y) => x === y || (x.length >= 4 && y.length >= 4 && (x.startsWith(y) || y.startsWith(x)))));
}

/** "CHINEDU OKAFOR" -> "Chinedu Okafor" for friendlier display of customer names. */
export function titleCase(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .map((w) => (w.length ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w))
    .join(' ');
}
