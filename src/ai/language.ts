import type { Lang } from '../db/repo.js';

const PIDGIN = [
  /\babeg\b/, /\bwetin\b/, /\bdey\b/, /\bdon\b/, /\buna\b/, /\boya\b/, /\bwahala\b/, /\babi\b/, /\bsha\b/, /\bsef\b/,
  /\bdem\b/, /\bcomot\b/, /\behn\b/, /\bpikin\b/, /\bwey\b/, /\bwan\b/, /\bsabi\b/, /\bno be\b/, /\bna\b/, /\be pay\b/,
  /\bmake i\b/, /\bhow far\b/, /\bgo pay\b/, /\bcarry\b/, /\bshey\b/, /\bbiko\b/, /\bo\s*$/,
];

/** Rough Pidgin detector used when the AI is unavailable. */
export function detectLanguage(text: string): Lang {
  const t = text.toLowerCase();
  return PIDGIN.some((re) => re.test(t)) ? 'pcm' : 'en';
}

/** Like detectLanguage, but says nothing for short replies such as a PIN, "85k" or "skip". */
export function languageSignal(text: string): Lang | undefined {
  const words = text.toLowerCase().match(/[a-z]{2,}/g) ?? [];
  if (words.length < 2) return undefined;
  return detectLanguage(text);
}
