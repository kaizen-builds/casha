import type { Lang } from '../db/repo.js';
import { formatNaira } from '../domain/money.js';
import { prettyDate } from '../domain/time.js';

/** Escapes user and AI provided text for Telegram HTML parse mode. */
export function esc(s: string | null | undefined): string {
  return (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const n = formatNaira;

export interface DebtLine {
  name: string;
  owedKobo: number;
  due: string | null;
  today: string;
}

function dueLabel(due: string | null, today: string, lang: Lang): string {
  if (!due) return lang === 'pcm' ? 'no due date' : 'no due date';
  if (due < today) return lang === 'pcm' ? `due ${prettyDate(due)} (e don pass!)` : `due ${prettyDate(due)} (overdue)`;
  if (due === today) return lang === 'pcm' ? 'due today' : 'due today';
  return `due ${prettyDate(due)}`;
}

export function messages(lang: Lang) {
  const P = lang === 'pcm';
  return {
    lang,
    error: P ? 'Wahala dey small. Abeg try again.' : 'Something went wrong. Please try again.',
    staffChecked: (who: string, line: string) => (P ? `👤 ${esc(who)} check payment:\n${line}` : `👤 ${esc(who)} checked a payment:\n${line}`),
    privateOnly: P ? 'Casha dey work for private chat only.' : 'Casha only works in a private chat.',
    welcome: P
      ? '👋 Welcome to <b>Casha</b>! No credit, no goods.\nI dey check payment alert, keep your books and track who dey owe you.\n\nWetin be your shop name?'
      : "👋 Welcome to <b>Casha</b>! No credit, no goods.\nI check payment alerts, keep your books and track who owes you.\n\nWhat's your shop name?",
    shopNameInvalid: P ? 'Send your shop name (2 to 60 letters).' : 'Send your shop name (2 to 60 characters).',
    askPin: (shop: string) =>
      P
        ? `Nice one, <b>${esc(shop)}</b>! Now set a 4-digit PIN. You go need am to see totals, export or delete records.`
        : `Nice one, <b>${esc(shop)}</b>! Now set a 4-digit PIN. You'll need it to see totals, export or delete records.`,
    pinFormat: P ? 'Send exactly 4 numbers.' : 'Send exactly 4 digits.',
    pinWeak: P
      ? 'That PIN too easy (like 1234 or 0000). Pick another 4 numbers.'
      : 'That PIN is too easy to guess (like 1234 or 0000). Pick another 4 digits.',
    pinConfirm: P ? 'Send the same PIN again to confirm.' : 'Send the same PIN again to confirm.',
    pinMismatch: P ? 'The two PIN no match. Make we start again: send new 4-digit PIN.' : "The two PINs don't match. Let's start again: send a new 4-digit PIN.",
    onboarded: (shop: string, live: boolean) =>
      (P ? `✅ <b>${esc(shop)}</b> don set!\n` : `✅ <b>${esc(shop)}</b> is set up!\n`) +
      (live
        ? P
          ? '💰 Anytime money land for your Casha account, I go ping you sharp sharp. <b>No check screenshot. Wait for Casha.</b>\n'
          : "💰 Whenever money lands in your Casha account, I'll ping you right away. <b>Don't check the screenshot. Wait for Casha.</b>\n"
        : P
          ? '🧪 Test mode: Casha account never on for this server, so money go come from the test feed.\n'
          : "🧪 Test mode: Casha accounts aren't on for this server, so money comes from the test feed.\n") +
      (P
        ? '\nTry am:\n• "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday"\n• "Who dey owe me?"\n• "Wetin I sell today?"\n• Forward receipt if customer say e don pay\n\n/account show your account again · /addstaff add staff'
        : '\nTry:\n• "Mama Ngozi took 3 paint on credit, 15k, she\'ll pay Friday"\n• "Who owes me?"\n• "What did I sell today?"\n• Forward a receipt if a customer says they paid\n\n/account shows your account again · /addstaff adds staff'),
    askPhone: P
      ? '📱 Last step: send your phone number (like 08031234567). Paystack need am to open your Casha account.'
      : '📱 Last step: send your phone number (like 08031234567). Paystack needs it to open your Casha account.',
    phoneInvalid: P ? 'That number no correct. Send am like 08031234567.' : "That number doesn't look right. Send it like 08031234567.",
    accountCard: (a: { bank: string; number: string; name: string }, testMode: boolean) =>
      (P ? '🏦 <b>Your Casha account</b>\n' : '🏦 <b>Your Casha account</b>\n') +
      `${P ? 'Bank' : 'Bank'}: ${esc(a.bank)}\n` +
      `${P ? 'Account number' : 'Account number'}: <code>${esc(a.number)}</code>\n` +
      `${P ? 'Name' : 'Name'}: ${esc(a.name)}\n\n` +
      (P
        ? 'Make customers pay here. Once money land, I go tell you and your staff.'
        : "Ask customers to pay here. As soon as money lands, I'll tell you and your staff.") +
      (testMode ? (P ? '\n🧪 Paystack test mode: only test money fit enter.' : '\n🧪 Paystack test mode: only test money can come in.') : ''),
    accountPending: P
      ? '⏳ Paystack still dey open your account. Send /account small time to see am.'
      : '⏳ Paystack is still opening your account. Send /account in a little while to see it.',
    accountFailed: P
      ? "I no fit open your Casha account now. Send /account make I try again."
      : "I couldn't open your Casha account just now. Send /account and I'll try again.",
    accountOff: P
      ? '🧪 Casha account no dey on for this server (no Paystack key). For now money dey come from the test feed.'
      : "🧪 Casha accounts aren't on for this server (no Paystack key). For now money comes from the test feed.",
    accountNotYet: P ? 'The shop owner never open the Casha account yet.' : "The shop owner hasn't opened the Casha account yet.",
    alreadySetUp: (shop: string, role: string) =>
      P ? `You don already set up for <b>${esc(shop)}</b> (${role}). Send /help to see wetin I fit do.` : `You're already set up with <b>${esc(shop)}</b> (${role}). Send /help to see what I can do.`,
    staffJoined: (shop: string) =>
      P
        ? `✅ You don join <b>${esc(shop)}</b> as staff. You fit check payments: forward receipt or tell me who send wetin.`
        : `✅ You've joined <b>${esc(shop)}</b> as staff. You can check payments: forward a receipt or tell me who sent what.`,
    ownerStaffJoined: (name: string) => (P ? `👤 ${esc(name)} don join your shop as staff.` : `👤 ${esc(name)} joined your shop as staff.`),
    badInvite: P ? 'That invite link no work again. Ask the shop owner for new one.' : "That invite link doesn't work any more. Ask the shop owner for a new one.",
    invite: (link: string) =>
      P
        ? `Share this link with your staff:\n${link}\n\nStaff fit check payments only. Dem no go see your totals. New /addstaff go cancel this link.`
        : `Share this link with your staff:\n${link}\n\nStaff can check payments only and can't see your totals. Running /addstaff again replaces this link.`,
    staffList: (names: string[]) =>
      names.length
        ? (P ? '👥 Your staff:\n' : '👥 Your staff:\n') + names.map((x, i) => `${i + 1}. ${esc(x)}`).join('\n')
        : P
          ? 'You never add staff. Use /addstaff.'
          : "You haven't added staff yet. Use /addstaff.",
    staffRemoved: P ? 'Staff don comot.' : 'Staff member removed.',
    notRegistered: P ? 'Send /start make we set up your shop first.' : "Send /start to set up your shop first.",
    ownerOnly: P
      ? 'Na only the shop owner fit do that one. Staff fit check payments: forward receipt or tell me who send wetin.'
      : 'Only the shop owner can do that. Staff can check payments: forward a receipt or tell me who sent what.',
    help: (isOwner: boolean) =>
      (P ? '<b>Wetin I fit do</b>\n' : '<b>What I can do</b>\n') +
      (P
        ? '💰 <b>Money land?</b> I go ping you the moment money enter your Casha account (/account).\n🔍 <b>Check payment:</b> forward receipt screenshot or SMS, or say "Chinedu say e don send 85k".\n'
        : '💰 <b>Money landed?</b> I ping you the moment money enters your Casha account (/account).\n🔍 <b>Check a payment:</b> forward a receipt screenshot or SMS, or say "Chinedu says he sent 85k".\n') +
      (isOwner
        ? P
          ? '🧾 <b>Record sale:</b> "Tunde buy 2 carton indomie, 18k, e pay"\n📒 <b>Credit:</b> "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday"\n💵 <b>Debt payment:</b> "Mama Ngozi don pay 10k"\n👀 "Who dey owe me?"\n📊 "Wetin I sell today?" or "this week?"\n📦 /export · 👥 /addstaff · /staff\n🗣 /pidgin or /english'
          : '🧾 <b>Record a sale:</b> "Tunde bought 2 cartons of indomie, 18k, paid"\n📒 <b>Credit:</b> "Mama Ngozi took 3 paint on credit, 15k, she\'ll pay Friday"\n💵 <b>Debt payment:</b> "Mama Ngozi paid 10k"\n👀 "Who owes me?"\n📊 "What did I sell today?" or "this week?"\n📦 /export · 👥 /addstaff · /staff\n🗣 /pidgin or /english'
        : '') +
      (P ? '\n\nVoice note dey work too. Casha no dey move money.' : '\n\nVoice notes work too. Casha never moves money.'),
    greeting: (name?: string) =>
      P ? `How far${name ? ' ' + esc(name) : ''}! 👋 Forward receipt make I check am, or ask "who dey owe me?".` : `Hi${name ? ' ' + esc(name) : ''}! 👋 Forward a receipt for me to check, or ask "who owes me?".`,
    unknown: P
      ? 'I no too understand. You fit forward receipt, or talk am like "Chinedu say e don send 85k", "Mama Ngozi carry 3 paint for credit, 15k, she go pay Friday", or "who dey owe me?".'
      : 'I didn\'t quite get that. You can forward a receipt, or say things like "Chinedu says he sent 85k", "Mama Ngozi took 3 paint on credit, 15k, she\'ll pay Friday" or "who owes me?".',
    heard: (t: string) => `🎙️ ${P ? 'I hear' : 'I heard'}: “${esc(t)}”`,
    voiceFailed: P ? 'I no fit hear that voice note well. Try again or type am.' : "I couldn't make out that voice note. Try again or type it.",
    voiceTooLong: (s: number) => (P ? `Voice note too long. Keep am under ${s} seconds.` : `That voice note is too long. Keep it under ${s} seconds.`),
    mediaDown: P
      ? 'I no fit read pictures or voice now. Type the details like "Chinedu send 85k GTBank".'
      : "I can't read pictures or voice notes right now. Type the details, like \"Chinedu sent 85k GTBank\".",
    unreadable: P
      ? 'I no see payment details for this picture. Send clearer screenshot, or type am like "Chinedu send 85k".'
      : 'I couldn\'t find payment details in this picture. Send a clearer screenshot, or type it like "Chinedu sent 85k".',
    cancelled: P ? 'Okay, I don cancel am.' : 'Okay, cancelled.',
    nothingToCancel: P ? 'Nothing dey to cancel.' : 'Nothing to cancel.',
    pidginOn: 'Oya! From now I go dey reply you for Pidgin. Send /english to change am.',
    englishOn: "Okay! I'll reply in the language you write in. Send /pidgin to force Pidgin.",

    // Payment checks
    askCheckAmount: (name?: string) =>
      P ? `How much ${name ? esc(name) : 'the customer'} say dem send?` : `How much did ${name ? esc(name) : 'the customer'} say they sent?`,
    matched: (amount: number, sender: string, time: string) =>
      P
        ? `✅ <b>${n(amount)} from ${esc(sender)} don enter ${time}.</b> Release goods.`
        : `✅ <b>${n(amount)} from ${esc(sender)} arrived at ${time}.</b> Release the goods.`,
    notFound: P ? '❌ <b>This money no land for your Casha account. No release goods o.</b>' : "❌ <b>This money hasn't landed in your Casha account. Don't release the goods.</b>",
    notFoundHint: P
      ? 'If dem just send am, wait for my ping or tap Check again. If dem pay into another account, I no fit see am: check your bank app.'
      : "If they only just sent it, wait for my ping or tap Check again. If they paid into another account, I can't see it: check your bank app.",

    // Money landing in the Casha account
    landed: (amount: number, sender: string, bank: string | undefined, time: string, test: boolean) =>
      (test ? '🧪 ' : '') +
      (P
        ? `💰 <b>${n(amount)} from ${esc(sender)} don land</b> for your Casha account${bank ? ` (${esc(bank)})` : ''} · ${time}. Release goods.`
        : `💰 <b>${n(amount)} from ${esc(sender)} landed</b> in your Casha account${bank ? ` (${esc(bank)})` : ''} · ${time}. Release the goods.`),
    landedAsk: P ? 'Wetin be this money?' : 'What is this money for?',
    creditRecorded: P ? 'This money don already enter your books.' : 'This money is already in your books.',
    askDebtPayer: (amount: number) => (P ? `Who pay the ${n(amount)}? Send the customer name.` : `Who paid the ${n(amount)}? Send the customer's name.`),
    amountMismatch: (claimed: number, actual: number, sender: string) =>
      P
        ? `⚠️ <b>Amount no match.</b> Receipt say ${n(claimed)}, only ${n(actual)} enter from ${esc(sender)}.`
        : `⚠️ <b>Amount doesn't match.</b> The receipt says ${n(claimed)}, but only ${n(actual)} arrived from ${esc(sender)}.`,
    nameMismatch: (amount: number, expected: string, actual: string) =>
      P
        ? `⚠️ <b>Name no match.</b> ${n(amount)} enter, but na from ${esc(actual)}, no be ${esc(expected)}. Confirm with the customer before you release goods.`
        : `⚠️ <b>Name doesn't match.</b> ${n(amount)} arrived, but from ${esc(actual)}, not ${esc(expected)}. Check with the customer before releasing goods.`,
    duplicateReceipt: (when: string) =>
      P
        ? `⚠️ <b>This receipt don use before</b> (${when}). No release goods for am again.`
        : `⚠️ <b>This receipt was already used</b> (${when}). Don't release goods for it again.`,
    alreadyClaimed: (amount: number, sender: string) =>
      P
        ? `⚠️ <b>This payment don already cover another order.</b> The ${n(amount)} from ${esc(sender)} don use before. One payment, one order.`
        : `⚠️ <b>This payment already covered another order.</b> The ${n(amount)} from ${esc(sender)} was used before. One payment, one order.`,
    flagsHeader: P ? '🚩 <b>Signs say this receipt fit be fake</b> (na only hint, the feed na the real proof):' : '🚩 <b>Signs this receipt may be fake</b> (hints only, the feed is the real proof):',
    flagFuture: P ? 'The time for the receipt never reach yet' : 'The receipt time is in the future',
    flagOddRef: P ? 'The reference number no look like normal bank reference' : "The reference doesn't look like a normal bank reference",
    staffPaidNote: P ? '(Staff check. The owner go see am.)' : '(Staff check. The owner will see this.)',
    savedAsSale: (amount: number, customer: string) =>
      P ? `🧾 I don save am as sale: ${n(amount)} · ${esc(customer)} · verified ✅` : `🧾 Saved as a sale: ${n(amount)} · ${esc(customer)} · verified ✅`,
    askLinkItems: P ? 'Wetin dem buy? Reply with the items make I link this payment to the order, or tap Skip.' : 'What did they buy? Reply with the items to link this payment to the order, or tap Skip.',
    linked: (items: string, amount: number, customer: string) => `🔗 ${P ? 'Linked' : 'Linked'}: ${esc(items)} · ${n(amount)} · ${esc(customer)}`,
    linkSkipped: P ? 'Okay. The sale dey saved without items.' : 'Okay. The sale is saved without items.',
    overpayment: (claimedTotal: number | undefined, sender: string, lines: string[], totalSeen: number) =>
      (P
        ? `🛑 <b>No refund anything yet.</b> "I send too much, send back the extra" na common trick.\n`
        : `🛑 <b>Don't refund anything yet.</b> "I sent too much, send back the extra" is a common trick.\n`) +
      (claimedTotal ? (P ? `Customer say dem send ${n(claimedTotal)}.\n` : `The customer says they sent ${n(claimedTotal)}.\n`) : '') +
      (lines.length
        ? (P ? `Wetin your feed show from ${esc(sender)} (last 7 days):\n` : `What your feed shows from ${esc(sender)} (last 7 days):\n`) +
          lines.join('\n') +
          (P ? `\nTotal wey enter: <b>${n(totalSeen)}</b>. Only refund extra wey really enter.` : `\nTotal received: <b>${n(totalSeen)}</b>. Only refund extra money that really arrived.`)
        : P
          ? `Your feed no show any money from ${esc(sender)} for the last 7 days. No send anything back.`
          : `Your feed shows no money from ${esc(sender)} in the last 7 days. Don't send anything back.`),
    askWho: P ? 'Which customer? Tell me the name.' : 'Which customer? Tell me the name.',
    overpaymentNoName: P
      ? '🛑 <b>No refund anything yet.</b> "I send too much, send back the extra" na common trick. Tell me the customer name make I check your feed.'
      : '🛑 <b>Don\'t refund anything yet.</b> "I sent too much, send back the extra" is a common trick. Tell me the customer\'s name and I\'ll check your feed.',
    askDebtAmount: (name: string) => (P ? `How much ${esc(name)} pay?` : `How much did ${esc(name)} pay?`),
    askSaleCustomer: P ? 'Who be the customer?' : "What's the customer's name?",

    // Sales and credit
    saleCard: (s: { customer?: string; items?: string; amount?: number; paid: boolean; due?: string | null }) =>
      (P ? '🧾 <b>New sale</b>\n' : '🧾 <b>New sale</b>\n') +
      `${P ? 'Customer' : 'Customer'}: ${esc(s.customer ?? '–')}\n` +
      `${P ? 'Items' : 'Items'}: ${esc(s.items ?? '–')}\n` +
      `${P ? 'Amount' : 'Amount'}: <b>${s.amount ? n(s.amount) : '–'}</b>\n` +
      (s.paid
        ? P
          ? 'Status: Paid (na your word, I never check am for feed)'
          : 'Status: Paid (your word, not checked in the feed)'
        : `Status: ${P ? 'Credit' : 'Credit'}${s.due ? ` · ${P ? 'due' : 'due'} ${prettyDate(s.due)}` : P ? ' · no due date' : ' · no due date'}`),
    askSaleAmount: P ? 'How much the sale be?' : 'How much was the sale?',
    askPaidOrCredit: P ? 'E pay finish or na credit?' : 'Did they pay, or is it on credit?',
    askEdit: P
      ? 'Send the correct sale, like "Tunde buy 2 carton indomie, 18k, e pay".'
      : 'Send the corrected sale, like "Tunde bought 2 cartons of indomie, 18k, paid".',
    salePaidSaved: (customer: string, amount: number, items?: string | null) =>
      P
        ? `✅ Saved: ${esc(customer)} pay ${n(amount)}${items ? ` for ${esc(items)}` : ''}.`
        : `✅ Saved: ${esc(customer)} paid ${n(amount)}${items ? ` for ${esc(items)}` : ''}.`,
    saleCreditSaved: (customer: string, owed: number, due: string | null) =>
      P
        ? `✅ Saved. ${esc(customer)} dey owe you <b>${n(owed)}</b> now${due ? ` (due ${prettyDate(due)})` : ''}.`
        : `✅ Saved. ${esc(customer)} now owes you <b>${n(owed)}</b>${due ? ` (due ${prettyDate(due)})` : ''}.`,
    saleExpired: P ? 'This one don expire. Send the sale again.' : 'That one has expired. Send the sale again.',
    saleDeleted: P ? '🗑 The sale don delete.' : '🗑 Sale deleted.',
    saleNotFound: P ? 'I no see that sale again.' : "I can't find that sale any more.",
    debtPaid: (customer: string, amount: number, left: number, seenInFeed: boolean) =>
      (P ? `✅ I record ${n(amount)} from ${esc(customer)}. ` : `✅ Recorded ${n(amount)} from ${esc(customer)}. `) +
      (left > 0 ? (P ? `E still owe <b>${n(left)}</b>.` : `Still owing <b>${n(left)}</b>.`) : P ? 'E don clear finish! 🎉' : "They're all clear! 🎉") +
      '\n' +
      (seenInFeed
        ? P
          ? '✅ I see this money for your feed.'
          : '✅ I can see this money in your feed.'
        : P
          ? 'ℹ️ I record am as cash. I no see am for your feed, so if na transfer, check am first.'
          : "ℹ️ Recorded as cash. I can't see it in your feed, so if it was a transfer, check it first."),
    noSuchDebtor: (name: string) => (P ? `${esc(name)} no dey owe you anything for my book.` : `${esc(name)} doesn't owe you anything in my records.`),

    // Who owes
    whoOwes: (lines: DebtLine[], total: number) =>
      lines.length
        ? (P ? `📒 <b>Who dey owe you</b> (total ${n(total)}):\n` : `📒 <b>Who owes you</b> (total ${n(total)}):\n`) +
          lines.map((l, i) => `${i + 1}. ${esc(l.name)} · <b>${n(l.owedKobo)}</b> · ${dueLabel(l.due, l.today, lang)}`).join('\n')
        : P
          ? '🙌 Nobody dey owe you now.'
          : '🙌 Nobody owes you right now.',
    remindButton: (name: string) => `✍️ ${P ? 'Remind' : 'Remind'} ${name}`.slice(0, 60),
    reminderIntro: (name: string) => (P ? `Forward this message give ${esc(name)}:` : `Here's a message you can forward to ${esc(name)}:`),
    reminderDraft: (shop: string, name: string, owed: number, due: string | null, items: string | null) =>
      P
        ? `Good day ${name}, na ${shop} dey greet you. Just to remind you say the ${n(owed)}${items ? ` for ${items}` : ''} ${due ? `wey you promise to pay ${prettyDate(due)}` : 'wey remain'} still dey. Abeg send am when you fit. Thank you! 🙏`
        : `Good day ${name}, this is ${shop}. Just a friendly reminder that ${n(owed)}${items ? ` for ${items}` : ''} ${due ? `was due on ${prettyDate(due)}` : 'is still outstanding'}. Please send it when you can. Thank you! 🙏`,
    dueTodayHeader: (count: number) =>
      P ? `⏰ <b>${count} debt${count > 1 ? 's' : ''} due today or don pass:</b>` : `⏰ <b>${count} debt${count > 1 ? 's are' : ' is'} due today or overdue:</b>`,
    dueTodayFooter: P ? 'I don draft reminder for each one below. Forward am give dem.' : "I've drafted a reminder for each one below for you to forward.",

    // Reports
    report: (r: { title: string; paid: number; paidCount: number; verifiedCount: number; credit: number; creditCount: number; debtIn: number; owedNow: number; checks: number; blocked: number }) =>
      `📊 <b>${esc(r.title)}</b>\n` +
      `${P ? 'Paid' : 'Paid'}: <b>${n(r.paid)}</b> (${r.paidCount} ${r.paidCount === 1 ? 'sale' : 'sales'}, ${r.verifiedCount} ${P ? 'verified for feed' : 'verified in feed'})\n` +
      `${P ? 'Credit' : 'On credit'}: <b>${n(r.credit)}</b> (${r.creditCount})\n` +
      `${P ? 'Debt payment wey enter' : 'Debt payments received'}: <b>${n(r.debtIn)}</b>\n` +
      `${P ? 'Still owed (all customers)' : 'Still owed (all customers)'}: <b>${n(r.owedNow)}</b>\n` +
      `🔍 ${r.checks} ${r.checks === 1 ? 'payment check' : 'payment checks'}, ${r.blocked} ${P ? 'blocked' : 'blocked'} 🛡`,
    reportTitle: (period: 'today' | 'week' | 'month', label: string) =>
      period === 'today'
        ? P
          ? `Wetin you sell today (${label})`
          : `Today's sales (${label})`
        : period === 'week'
          ? P
            ? `Wetin you sell this week (from ${label})`
            : `This week's sales (from ${label})`
          : P
            ? `Wetin you sell this month (from ${label})`
            : `This month's sales (from ${label})`,

    // PIN gate
    askPinFor: (what: 'totals' | 'export' | 'delete' | 'staff') => {
      const label = { totals: P ? 'see totals' : 'see totals', export: P ? 'export your records' : 'export your records', delete: P ? 'delete am' : 'delete it', staff: P ? 'manage staff' : 'manage staff' }[what];
      return P ? `🔐 Send your PIN make you ${label}.` : `🔐 Send your PIN to ${label}.`;
    },
    wrongPin: (left: number) => (P ? `❌ PIN no correct. ${left} more try remain.` : `❌ Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left.`),
    pinLocked: (until: string) =>
      P ? `🔒 Too many wrong PIN. I don cancel am. Try again after ${until}.` : `🔒 Too many wrong PINs, so I've cancelled that. Try again after ${until}.`,
    exportCaption: P ? '📦 Your records (CSV). Keep am safe: the law want 6 years of records.' : '📦 Your records (CSV). Keep them safe: the law asks for 6 years of records.',

    // Demo feed
    simUsage: 'Usage: /sim_credit 85000 CHINEDU OKAFOR GTBank [ref=ABC123] [at=14:05]',
    simDuplicate: P ? 'That ref don already enter before. Same payment no fit count two times.' : 'That reference was already recorded. The same payment never counts twice.',
    simDisabled: P ? 'Test feed command no dey on for this server.' : 'The test feed command is turned off on this server.',

    buttons: {
      save: '✅ Save',
      edit: '✏ Edit',
      cancel: '❌ Cancel',
      skip: P ? 'Skip' : 'Skip',
      recheck: P ? '🔄 Check again' : '🔄 Check again',
      paid: P ? '💵 E pay' : '💵 Paid',
      credit: P ? '📒 Credit' : '📒 Credit',
      delete: '🗑 Delete',
      remove: (name: string) => `➖ ${name}`.slice(0, 60),
      recordSale: P ? '🧾 Na sale' : '🧾 A sale',
      debtPayment: P ? '💳 Na debt payment' : '💳 A debt payment',
    },
  };
}

export type Messages = ReturnType<typeof messages>;
