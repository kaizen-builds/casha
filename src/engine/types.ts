export interface Button {
  text: string;
  data: string;
}

/** Everything the engine wants Telegram to do. chatId defaults to the current user's chat. */
export type Outgoing =
  | { type: 'text'; text: string; buttons?: Button[][]; chatId?: number }
  | { type: 'photo'; png: Buffer; caption?: string; chatId?: number }
  | { type: 'document'; filename: string; content: Buffer; caption?: string; chatId?: number }
  | { type: 'delete'; messageId: number };

export type CommandName =
  | 'start'
  | 'help'
  | 'pidgin'
  | 'english'
  | 'cancel'
  | 'export'
  | 'report'
  | 'owing'
  | 'addstaff'
  | 'staff'
  | 'account'
  | 'sim_credit';

export const COMMANDS: CommandName[] = ['start', 'help', 'pidgin', 'english', 'cancel', 'export', 'report', 'owing', 'addstaff', 'staff', 'account', 'sim_credit'];

export type Incoming =
  | { type: 'text'; text: string; messageId: number }
  | { type: 'voice'; audio: Buffer; durationSec: number; messageId: number }
  | { type: 'photo'; image: Buffer; mimeType: string; caption?: string; messageId: number }
  | { type: 'command'; command: CommandName; args: string; messageId: number }
  | { type: 'callback'; data: string };

export interface UserRef {
  id: number;
  firstName?: string;
}

export interface EvidenceJson {
  amountKobo?: number;
  senderName?: string;
  bank?: string;
  reference?: string;
  receiptTime?: string;
  suspiciousSigns?: string[];
}

export interface SaleDraft {
  nonce: string;
  customer?: string;
  items?: string;
  amountKobo?: number;
  paid?: boolean;
  due?: string | null;
}

export type Gated =
  | { kind: 'report'; period: 'today' | 'week' | 'month' }
  | { kind: 'who_owes' }
  | { kind: 'remind'; customerId: number }
  | { kind: 'export' }
  | { kind: 'delete_sale'; saleId: number }
  | { kind: 'staff_list' }
  | { kind: 'remove_staff'; userId: number };

export type State =
  | { name: 'idle' }
  | { name: 'shop_name' }
  | { name: 'set_pin'; shopId: number }
  | { name: 'confirm_pin'; shopId: number; pinHash: string }
  | { name: 'check_amount'; evidence: EvidenceJson; inputType: 'photo' | 'text' | 'voice' }
  | { name: 'link_items'; checkId: number; saleId: number }
  | { name: 'sale_draft'; draft: SaleDraft; asking?: 'amount' | 'customer' | 'paid' | 'edit' }
  | { name: 'debt_amount'; customerId: number }
  | { name: 'account_phone'; shopId: number }
  | { name: 'debt_credit'; creditId: number }
  | { name: 'pin_gate'; purpose: Gated };
