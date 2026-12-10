export interface Bank {
  code: string; // Paystack bank code. Check against Paystack's /bank list before going live.
  name: string;
  aliases: string[];
}

export const BANKS: Bank[] = [
  { code: '044', name: 'Access Bank', aliases: ['access', 'access bank', 'diamond'] },
  { code: '023', name: 'Citibank Nigeria', aliases: ['citi', 'citibank'] },
  { code: '050', name: 'Ecobank Nigeria', aliases: ['eco', 'ecobank'] },
  { code: '070', name: 'Fidelity Bank', aliases: ['fidelity', 'fidelity bank'] },
  { code: '011', name: 'First Bank of Nigeria', aliases: ['first bank', 'firstbank', 'fbn', 'first'] },
  { code: '214', name: 'First City Monument Bank', aliases: ['fcmb', 'first city'] },
  { code: '058', name: 'GTBank', aliases: ['gtb', 'gtbank', 'gt bank', 'guaranty trust', 'guaranty'] },
  { code: '030', name: 'Heritage Bank', aliases: ['heritage'] },
  { code: '082', name: 'Keystone Bank', aliases: ['keystone'] },
  { code: '50211', name: 'Kuda Bank', aliases: ['kuda'] },
  { code: '50515', name: 'Moniepoint MFB', aliases: ['moniepoint', 'monie point'] },
  { code: '999992', name: 'OPay', aliases: ['opay', 'o pay', 'paycom'] },
  { code: '999991', name: 'PalmPay', aliases: ['palmpay', 'palm pay'] },
  { code: '076', name: 'Polaris Bank', aliases: ['polaris', 'skye'] },
  { code: '101', name: 'Providus Bank', aliases: ['providus'] },
  { code: '221', name: 'Stanbic IBTC Bank', aliases: ['stanbic', 'stanbic ibtc', 'ibtc'] },
  { code: '068', name: 'Standard Chartered', aliases: ['standard chartered', 'stanchart'] },
  { code: '232', name: 'Sterling Bank', aliases: ['sterling'] },
  { code: '032', name: 'Union Bank', aliases: ['union', 'union bank'] },
  { code: '033', name: 'UBA', aliases: ['uba', 'united bank for africa', 'united bank'] },
  { code: '215', name: 'Unity Bank', aliases: ['unity'] },
  { code: '035', name: 'Wema Bank', aliases: ['wema', 'alat'] },
  { code: '057', name: 'Zenith Bank', aliases: ['zenith', 'zenith bank'] },
];

function norm(s: string): string {
  return ` ${s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
}

/** Finds a bank mentioned anywhere in free text, preferring the longest alias match. */
export function findBank(text: string | undefined | null): Bank | undefined {
  if (!text) return undefined;
  const hay = norm(text);
  let best: { bank: Bank; len: number } | undefined;
  for (const bank of BANKS) {
    for (const alias of [bank.name, ...bank.aliases]) {
      const a = norm(alias);
      if (hay.includes(a) && (!best || a.length > best.len)) best = { bank, len: a.length };
    }
  }
  return best?.bank;
}

export function bankByCode(code: string | undefined): Bank | undefined {
  return BANKS.find((b) => b.code === code);
}

/** Nigerian NUBAN account numbers are 10 digits. */
export function findAccountNumber(text: string | undefined | null): string | undefined {
  if (!text) return undefined;
  const m = text.replace(/[\s-]/g, ' ').match(/(?:^|\D)(\d{10})(?!\d)/);
  return m?.[1];
}
