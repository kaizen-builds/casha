import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const COMMON_PINS = new Set([
  '1004', '2000', '2580', '0852', '1212', '1122', '1313', '6969', '4545', '5683', '1010', '2020', '0101',
  '1230', '0007', '1984', '2001', '1000', '7777', '1100', '0011', '0110', '1001', '9999',
]);

export type PinProblem = 'format' | 'repeated' | 'sequence' | 'common';

/** Returns why a PIN is not allowed, or undefined if it is fine. */
export function pinProblem(pin: string): PinProblem | undefined {
  if (!/^\d{4}$/.test(pin)) return 'format';
  if (/^(\d)\1{3}$/.test(pin)) return 'repeated';
  const d = pin.split('').map(Number);
  const steps = [d[1] - d[0], d[2] - d[1], d[3] - d[2]];
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return 'sequence';
  if (pin === '0987' || pin === '7890') return 'sequence';
  if (COMMON_PINS.has(pin) || /^(\d\d)\1$/.test(pin)) return 'common';
  return undefined;
}

const KEYLEN = 32;
const PARAMS = { N: 16384, r: 8, p: 1 };

/** Hashes a PIN with scrypt and a random salt. Format: scrypt$<salt hex>$<hash hex>. */
export function hashPin(pin: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(pin, salt, KEYLEN, PARAMS);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPin(pin: string, stored: string): boolean {
  const [scheme, saltHex, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(pin, Buffer.from(saltHex, 'hex'), expected.length, PARAMS);
  return timingSafeEqual(expected, actual);
}

/** True when a message looks like a PIN attempt (so we can delete it from the chat). */
export function looksLikePin(text: string): boolean {
  return /^\s*\d{4}\s*$/.test(text);
}
