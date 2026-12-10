/**
 * The two Paystack calls Casha needs to give each shop its own account number:
 * create a customer, then a dedicated virtual account for that customer.
 * Docs: https://paystack.com/docs/payments/dedicated-virtual-accounts/
 *
 * Casha never moves money with this key. It only opens accounts and reads what lands in them.
 */
export interface DedicatedAccount {
  accountNumber: string;
  bankName: string;
  accountName: string;
}

export interface PaystackCustomer {
  code: string;
  id: number | null;
}

export interface PaystackApi {
  /** True when the key is a test key (sk_test_...). */
  readonly testMode: boolean;
  createCustomer(input: { email: string; firstName: string; lastName: string; phone: string }): Promise<PaystackCustomer>;
  /** Returns the account, or null when Paystack accepted the request but has not assigned a number yet. */
  createDedicatedAccount(customerCode: string): Promise<DedicatedAccount | null>;
  /** Looks up an account Paystack already assigned to this customer. */
  findDedicatedAccount(customerId: number): Promise<DedicatedAccount | null>;
}

export class PaystackError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

interface RawAccount {
  account_number?: string;
  account_name?: string;
  bank?: { name?: string; slug?: string };
  active?: boolean;
}

function toAccount(a: RawAccount | undefined): DedicatedAccount | null {
  if (!a?.account_number) return null;
  return { accountNumber: a.account_number, bankName: a.bank?.name ?? a.bank?.slug ?? 'Bank', accountName: a.account_name ?? '' };
}

export class PaystackClient implements PaystackApi {
  readonly testMode: boolean;

  constructor(
    private readonly secretKey: string,
    private readonly opts: { preferredBank?: string; baseUrl?: string; timeoutMs?: number } = {},
  ) {
    this.testMode = secretKey.startsWith('sk_test_');
  }

  /** test-bank in test mode, so Paystack's demo bank app can pay into it. */
  get preferredBank(): string {
    return this.opts.preferredBank || (this.testMode ? 'test-bank' : 'wema-bank');
  }

  private async call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.opts.baseUrl ?? 'https://api.paystack.co'}${path}`, {
      method,
      headers: { authorization: `Bearer ${this.secretKey}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 20000),
    });
    const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
    if (!res.ok || json.status === false) throw new PaystackError(json.message ?? `Paystack returned ${res.status}`, res.status);
    return json.data as T;
  }

  async createCustomer(input: { email: string; firstName: string; lastName: string; phone: string }): Promise<PaystackCustomer> {
    const d = await this.call<{ customer_code: string; id?: number }>('POST', '/customer', {
      email: input.email,
      first_name: input.firstName,
      last_name: input.lastName,
      phone: input.phone,
    });
    return { code: d.customer_code, id: d.id ?? null };
  }

  async createDedicatedAccount(customerCode: string): Promise<DedicatedAccount | null> {
    const d = await this.call<RawAccount>('POST', '/dedicated_account', { customer: customerCode, preferred_bank: this.preferredBank });
    return toAccount(d);
  }

  async findDedicatedAccount(customerId: number): Promise<DedicatedAccount | null> {
    const list = await this.call<RawAccount[]>('GET', `/dedicated_account?active=true&customer=${encodeURIComponent(String(customerId))}`);
    return toAccount((list ?? []).find((a) => a.account_number));
  }
}
