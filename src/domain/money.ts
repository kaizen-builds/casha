/** All money inside Casha is held as integer kobo (₦1 = 100 kobo). */

export const KOBO_PER_NAIRA = 100;

export function nairaToKobo(naira: number): number {
  return Math.round(naira * KOBO_PER_NAIRA);
}

export function formatNaira(kobo: number): string {
  const naira = kobo / KOBO_PER_NAIRA;
  const whole = Number.isInteger(naira);
  return (
    '₦' +
    naira.toLocaleString('en-NG', {
      minimumFractionDigits: whole ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

const WORD_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
};

/**
 * Parses a naira amount the way people type it in Nigeria:
 * "5k", "5K", "2.5k", "₦5,000", "N5000", "5000 naira", "10 thousand", "1m", "five k".
 * Returns the amount in kobo, or undefined if no amount is found.
 */
export function parseAmountToKobo(input: string): number | undefined {
  const text = input.toLowerCase().replace(/,/g, '').replace(/₦/g, ' ');
  // Amount with suffix: 5k, 2.5k, 1m, 10 thousand
  const suffix = text.match(/(?:^|[^\d.])(\d+(?:\.\d+)?)\s*(k|m|thousand|million|grand)\b/);
  if (suffix) {
    const n = parseFloat(suffix[1]);
    const mult = suffix[2] === 'm' || suffix[2] === 'million' ? 1_000_000 : 1_000;
    return nairaToKobo(n * mult);
  }
  // Word number with k: "five k", "two thousand"
  const words = text.match(/\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred)\s*(k|thousand)\b/);
  if (words) return nairaToKobo(WORD_NUMBERS[words[1]] * 1000);
  // Currency marked: n5000, ngn 5000, 5000 naira
  const marked =
    text.match(/\b(?:n|ngn)\s?(\d+(?:\.\d{1,2})?)\b/) ?? text.match(/\b(\d+(?:\.\d{1,2})?)\s*(?:naira|ngn)\b/);
  if (marked) return nairaToKobo(parseFloat(marked[1]));
  // A bare number of 2 to 7 digits that is not part of a phone, account or meter number.
  const bare = text.match(/(?:^|\s)(\d{2,7}(?:\.\d{1,2})?)(?=\s|$|[!?.])/);
  if (bare) return nairaToKobo(parseFloat(bare[1]));
  return undefined;
}

/** Normalises whatever an AI model gives back for an amount into kobo. */
export function amountFromAi(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return nairaToKobo(value);
  if (typeof value === 'string') {
    const direct = Number(value.replace(/[₦,\s]/g, ''));
    if (Number.isFinite(direct) && direct > 0) return nairaToKobo(direct);
    return parseAmountToKobo(value);
  }
  return undefined;
}
