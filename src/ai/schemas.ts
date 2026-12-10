import { z } from 'zod';

const nullableString = z.string().nullish().transform((v) => (v && v.trim() ? v.trim() : undefined));
const nullableNumberish = z.union([z.number(), z.string()]).nullish().transform((v) => (v === null || v === '' ? undefined : v));

export const INTENTS = [
  'check_payment',
  'overpayment_claim',
  'record_sale',
  'debt_payment',
  'who_owes',
  'report',
  'export',
  'greeting',
  'help',
  'unknown',
] as const;
export type IntentName = (typeof INTENTS)[number];

export const TextIntentSchema = z.object({
  intent: z.enum(INTENTS).catch('unknown'),
  language: z.enum(['en', 'pcm']).catch('en'),
  customer_name: nullableString,
  amount: nullableNumberish,
  bank: nullableString,
  reference: nullableString,
  time: nullableString,
  items: nullableString,
  paid: z.boolean().nullish().catch(undefined),
  due: nullableString,
  period: z.enum(['today', 'week', 'month']).nullish().catch(undefined),
  clarification: nullableString,
});
export type TextIntent = z.infer<typeof TextIntentSchema>;

export const ReceiptSchema = z.object({
  is_payment_receipt: z.boolean().catch(false),
  amount: nullableNumberish,
  sender_name: nullableString,
  sender_bank: nullableString,
  recipient_name: nullableString,
  recipient_bank: nullableString,
  reference: nullableString,
  timestamp: nullableString,
  status_text: nullableString,
  suspicious_signs: z.array(z.string()).nullish().transform((v) => v ?? []),
});
export type ReceiptReading = z.infer<typeof ReceiptSchema>;

const str = { type: ['string', 'null'] };
const num = { type: ['number', 'null'] };

/** JSON Schemas sent as response_format so the model returns structured output. */
export const TEXT_INTENT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['intent', 'language', 'customer_name', 'amount', 'bank', 'reference', 'time', 'items', 'paid', 'due', 'period', 'clarification'],
  properties: {
    intent: { type: 'string', enum: [...INTENTS] },
    language: { type: 'string', enum: ['en', 'pcm'] },
    customer_name: str,
    amount: num,
    bank: str,
    reference: str,
    time: str,
    items: str,
    paid: { type: ['boolean', 'null'] },
    due: str,
    period: { type: ['string', 'null'], enum: ['today', 'week', 'month', null] },
    clarification: str,
  },
} as const;

export const RECEIPT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'is_payment_receipt',
    'amount',
    'sender_name',
    'sender_bank',
    'recipient_name',
    'recipient_bank',
    'reference',
    'timestamp',
    'status_text',
    'suspicious_signs',
  ],
  properties: {
    is_payment_receipt: { type: 'boolean' },
    amount: num,
    sender_name: str,
    sender_bank: str,
    recipient_name: str,
    recipient_bank: str,
    reference: str,
    timestamp: str,
    status_text: str,
    suspicious_signs: { type: 'array', items: { type: 'string' } },
  },
} as const;

/** Pulls the first JSON object out of a model reply, tolerating ```json fences and chatter. */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start === -1 || end <= start) throw new Error('No JSON object in model reply');
  return JSON.parse(body.slice(start, end + 1));
}
