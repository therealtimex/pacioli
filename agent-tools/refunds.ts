/**
 * Issue 317: what is told about a refund before it posts.
 *
 * A *note* is a posted credit note (a customer's) or debit note (a
 * supplier's). A refund names its note, is tied to it afterwards by a journal
 * entry (models/baseModels/JournalEntry/journalRefunds.ts), or is on account
 * and names none, as create_draft_from_bank_line makes it. The books refuse a
 * second refund of a note that owes nothing back. They can't refuse one while
 * the first is only on account, or not posted: so it is told, to the agent
 * when it drafts and to the approver (`refundChecks`). Nothing here refuses,
 * nothing is signed, and it is read when the page opens.
 *
 * - **Named:** every other refund to the same party on the same account that
 *   could be this one: posted on account and not tied yet, or not posted
 *   (drafted, waiting, approved, in the same batch), on account or on the
 *   same note. Payments and journal entries alike. Not named: an advance, a
 *   refund of another note, and one dated before the sale.
 * - **Two strengths.** `strong`: the account, unpaid invoices left aside,
 *   shows less owed back than the notes still say, so one of the refunds on
 *   account was a note's. A deposit received and paid back leaves the two the
 *   same, and is named in plain words.
 * - **A tie** has its refund in the account already, so the test turns round:
 *   what the account still owes beyond the other notes (`unexplained`) says
 *   that the refund may have been something else, such as a deposit.
 */
import type { Fyo } from 'fyo';
import {
  isCashAccount,
  isRefundProblem,
  NOT_A_PAYMENT,
  postedRefund,
  RefundRef,
  tiesOf,
} from 'models/baseModels/JournalEntry/journalRefunds';
import { fctDefaultsFor } from 'models/regionalModels/vn/fctParty';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import { dateToISO } from './money';
import type {
  OtherRefundView,
  RefundBeforeView,
  RefundCheckView,
} from './viewTypes';

type Row = Record<string, unknown>;

const PAYMENT = ModelNameEnum.Payment as string;
const JOURNAL_ENTRY = ModelNameEnum.JournalEntry as string;
const SALES = ModelNameEnum.SalesInvoice as string;
const PURCHASE = ModelNameEnum.PurchaseInvoice as string;

const u = (v: unknown): Units =>
  v === undefined || v === null || v === ''
    ? ZERO
    : parseUnits(String(v)) ?? ZERO;
const max0 = (v: Units) => (v > ZERO ? v : ZERO);
export const refundKey = (r: RefundRef) => `${r.schemaName}\u0000${r.name}`;

/** What a payment or journal entry does on one party's account. */
interface Movement extends RefundRef {
  date: string;
  party: string;
  account: string;
  /** Receivable: a customer's; else a supplier's. */
  sales: boolean;
  /** Paid back naming nothing (a customer's money out, a supplier's in). */
  onAccount: Units;
  /** What it takes of each note it names. */
  notes: { name: string; amount: Units }[];
  /** false: a tie, no money moves. */
  cash: boolean;
  links: RefundRef[];
  /** Tax held until payment that it moves. */
  heldTax: Units;
}

const sideOf = async (fyo: Fyo, account: unknown): Promise<boolean | null> => {
  if (!account) return null;
  const type = await fyo.getValue('Account', String(account), 'accountType');
  return type === 'Receivable' ? true : type === 'Payable' ? false : null;
};

const isNote = async (fyo: Fyo, schemaName: unknown, name: unknown) =>
  (schemaName === SALES || schemaName === PURCHASE) &&
  !!name &&
  !!(await fyo.getValue(schemaName, String(name), 'returnAgainst'));

async function paymentMovement(fyo: Fyo, name: string): Promise<Movement[]> {
  const [doc] = (await fyo.db.getAllRaw(PAYMENT, {
    fields: [
      'date',
      'party',
      'account',
      'paymentAccount',
      'amount',
      'roundOff',
    ],
    filters: { name },
  })) as Row[];
  if (!doc?.party) return [];
  // By its accounts, as cashAndPartyAccounts: an older type may be wrong.
  const out = await isCashAccount(fyo, doc.account);
  if (out === (await isCashAccount(fyo, doc.paymentAccount))) return [];
  const account = String(out ? doc.paymentAccount : doc.account);
  const sales = await sideOf(fyo, account);
  if (sales === null || sales !== out) return [];
  const rows = (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['referenceType', 'referenceName', 'amount'],
    filters: { parent: name },
  })) as Row[];
  const notes: Movement['notes'] = [];
  let named = ZERO;
  for (const r of rows) {
    const amount = u(r.amount);
    named += amount;
    if (await isNote(fyo, r.referenceType, r.referenceName))
      notes.push({ name: String(r.referenceName), amount });
  }
  return [
    {
      schemaName: PAYMENT,
      name,
      date: dateToISO(doc.date) ?? '',
      party: String(doc.party),
      account,
      sales,
      onAccount: max0(u(doc.amount) - u(doc.roundOff) - named),
      notes,
      cash: true,
      links: [],
      heldTax: ZERO,
    },
  ];
}

async function entryMovements(fyo: Fyo, name: string): Promise<Movement[]> {
  const [doc] = (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
    fields: ['date', 'entryType'],
    filters: { name },
  })) as Row[];
  if (!doc || NOT_A_PAYMENT.includes(String(doc.entryType ?? ''))) return [];
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: [
      'account',
      'party',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'heldTaxOf',
      'heldTaxFrom',
    ],
    filters: { parent: name },
    orderBy: 'idx',
    order: 'asc',
  })) as Row[];
  let cashIn = ZERO;
  let heldTax = ZERO;
  const groups = new Map<string, Row[]>();
  for (const l of lines) {
    const net = u(l.debit) - u(l.credit);
    if (l.heldTaxOf) {
      if (l.account === l.heldTaxFrom) heldTax += net < ZERO ? -net : net;
      continue;
    }
    if (await isCashAccount(fyo, l.account)) cashIn += net;
    if (!l.party) continue;
    const key = `${String(l.party)}\u0000${String(l.account)}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const out: Movement[] = [];
  for (const own of groups.values()) {
    const { party, account } = own[0];
    const sales = await sideOf(fyo, account);
    if (sales === null) continue;
    const back = (l: Row) =>
      sales ? u(l.debit) - u(l.credit) : u(l.credit) - u(l.debit);
    let onAccount = ZERO;
    const notes: Movement['notes'] = [];
    for (const l of own) {
      if (!l.referenceName) onAccount += back(l);
      else if (await isNote(fyo, l.referenceType, l.referenceName))
        notes.push({ name: String(l.referenceName), amount: back(l) });
    }
    const cash = sales ? -cashIn > ZERO : cashIn > ZERO;
    if (!notes.length && !(cash && onAccount > ZERO)) continue;
    out.push({
      schemaName: JOURNAL_ENTRY,
      name,
      date: dateToISO(doc.date) ?? '',
      party: String(party),
      account: String(account),
      sales,
      onAccount: cash ? max0(onAccount) : ZERO,
      notes,
      cash,
      links: [],
      heldTax,
    });
  }
  if (out.length) {
    const links = (await fyo.db.getAllRaw('JournalEntryLink', {
      fields: ['linkedType', 'linkedName'],
      filters: { parent: name, parentSchemaName: JOURNAL_ENTRY },
    })) as Row[];
    for (const m of out)
      m.links = links.map((l) => ({
        schemaName: String(l.linkedType),
        name: String(l.linkedName),
      }));
  }
  return out;
}

const movementsOf = (fyo: Fyo, ref: RefundRef) =>
  ref.schemaName === PAYMENT
    ? paymentMovement(fyo, ref.name)
    : ref.schemaName === JOURNAL_ENTRY
    ? entryMovements(fyo, ref.name)
    : Promise.resolve([]);

/** The party's drafts of `schemaName`, a till session's left out. */
async function draftsOf(
  fyo: Fyo,
  schemaName: string,
  party: string
): Promise<string[]> {
  const till = fyo.schemaMap[schemaName]?.fields.some(
    (f) => f.fieldname === 'tillSession'
  );
  const filters: Record<string, unknown> = {
    submitted: false,
    cancelled: false,
  };
  if (schemaName === PAYMENT) filters.party = party;
  else {
    const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent'],
      filters: { party },
    })) as Row[];
    if (!lines.length) return [];
    filters.name = ['in', [...new Set(lines.map((l) => String(l.parent)))]];
  }
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', ...(till ? ['tillSession'] : [])],
    filters: filters as never,
  })) as Row[];
  return rows.filter((r) => !r.tillSession).map((r) => String(r.name));
}

/** How far a draft is: its newest approval that can still post it. */
async function draftState(
  fyo: Fyo,
  ref: RefundRef
): Promise<'drafted' | 'waiting' | 'approved'> {
  const open: { created: string; status: string }[] = [];
  for (const a of (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['status', 'created', 'consumedAt'],
    filters: { referenceType: ref.schemaName, referenceName: ref.name },
  })) as Row[])
    if (!a.consumedAt)
      open.push({ created: String(a.created), status: String(a.status) });
  for (const i of (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['batch', 'consumedAt'],
    filters: { referenceType: ref.schemaName, referenceName: ref.name },
  })) as Row[]) {
    if (i.consumedAt) continue;
    const [b] = (await fyo.db.getAllRaw('AgentApprovalBatch', {
      fields: ['status', 'created', 'supersededBy'],
      filters: { name: String(i.batch) },
    })) as Row[];
    if (b && !b.supersededBy)
      open.push({ created: String(b.created), status: String(b.status) });
  }
  open.sort((a, b) => (a.created < b.created ? 1 : -1));
  const status = open[0]?.status;
  return status === 'pending'
    ? 'waiting'
    : status === 'approved'
    ? 'approved'
    : 'drafted';
}

interface Note {
  name: string;
  date: string;
  /** The date of the sale or purchase it is a return of. */
  since: string;
  /** Still to pay or get back, above zero. */
  owed: Units;
}

/** The party's posted notes on the account, and what its invoices leave. */
async function accountOf(
  fyo: Fyo,
  { party, account, sales }: { party: string; account: string; sales: boolean }
) {
  const schemaName = sales ? SALES : PURCHASE;
  const invoices = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'date', 'outstandingAmount', 'returnAgainst'],
    filters: { party, account, submitted: true, cancelled: false },
  })) as Row[];
  const dates = new Map(
    invoices.map((i) => [String(i.name), dateToISO(i.date) ?? ''])
  );
  const notes: Note[] = [];
  let unpaid = ZERO;
  let notesOwe = ZERO;
  for (const i of invoices) {
    const left = u(i.outstandingAmount);
    if (left > ZERO) unpaid += left;
    else notesOwe -= left;
    if (i.returnAgainst) {
      const date = dateToISO(i.date) ?? '';
      notes.push({
        name: String(i.name),
        date,
        since: dates.get(String(i.returnAgainst)) ?? date,
        owed: max0(-left),
      });
    }
  }
  const ledger = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceType', 'referenceName', 'debit', 'credit'],
    filters: { party, account, reverted: false },
  })) as Row[];
  const net = (r: Row) =>
    sales ? u(r.debit) - u(r.credit) : u(r.credit) - u(r.debit);
  /** Payments and entries that moved the account the way a refund does. */
  const back = new Map<string, Units>();
  let balance = ZERO;
  for (const r of ledger) {
    balance += net(r);
    if (r.referenceType !== PAYMENT && r.referenceType !== JOURNAL_ENTRY)
      continue;
    const key = refundKey({
      schemaName: String(r.referenceType),
      name: String(r.referenceName),
    });
    back.set(key, (back.get(key) ?? ZERO) + net(r));
  }
  return {
    notes,
    notesOwe,
    /** What the account shows owed back, unpaid invoices left aside. */
    owed: unpaid - balance,
    refunds: [...back]
      .filter(([, amount]) => amount > ZERO)
      .map(([key, amount]) => {
        const [type, name] = key.split('\u0000');
        return { schemaName: type, name, amount };
      }),
  };
}

interface Named {
  date: string;
  /** What it took of invoices and notes, on this party's account. */
  named: Units;
  notes: { name: string; amount: Units }[];
}

const CHUNK = 500;

/**
 * What each of these posted refunds names, read together: a shop's walk-in
 * customer can have thousands, nearly all naming their note in full.
 */
async function namedBy(
  fyo: Fyo,
  { party, account, sales }: Movement,
  refunds: RefundRef[],
  notes: Set<string>
): Promise<Map<string, Named>> {
  const noteType = sales ? SALES : PURCHASE;
  const out = new Map<string, Named>();
  for (const schemaName of [PAYMENT, JOURNAL_ENTRY]) {
    const payment = schemaName === PAYMENT;
    const all = refunds
      .filter((r) => r.schemaName === schemaName)
      .map((r) => r.name);
    for (let i = 0; i < all.length; i += CHUNK) {
      const names = all.slice(i, i + CHUNK);
      for (const d of (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'date'],
        filters: { name: ['in', names] } as never,
      })) as Row[])
        out.set(refundKey({ schemaName, name: String(d.name) }), {
          date: dateToISO(d.date) ?? '',
          named: ZERO,
          notes: [],
        });
      const rows = (await fyo.db.getAllRaw(
        payment ? 'PaymentFor' : 'JournalEntryAccount',
        {
          fields: [
            'parent',
            'referenceType',
            'referenceName',
            ...(payment ? ['amount'] : ['debit', 'credit']),
          ],
          filters: {
            parent: ['in', names],
            ...(payment ? {} : { party, account }),
          } as never,
        }
      )) as Row[];
      for (const row of rows) {
        const of = out.get(refundKey({ schemaName, name: String(row.parent) }));
        if (!of || !row.referenceName) continue;
        const net = u(row.debit) - u(row.credit);
        const amount = payment ? u(row.amount) : sales ? net : -net;
        of.named += amount;
        const name = String(row.referenceName);
        if (row.referenceType === noteType && notes.has(name))
          of.notes.push({ name, amount });
      }
    }
  }
  return out;
}

/** The notes a posted refund settled: those it names, and those tied to it. */
async function notesSettledBy(fyo: Fyo, ref: RefundRef): Promise<string[]> {
  const named = (await movementsOf(fyo, ref)).flatMap((m) =>
    m.notes.map((n) => n.name)
  );
  const tied = (await tiesOf(fyo, ref)).flatMap((t) =>
    t.notes.map((n) => n.name)
  );
  return [...new Set([...named, ...tied])];
}

const byDate = (a: OtherRefundView, b: OtherRefundView) =>
  (a.date ?? '').localeCompare(b.date ?? '') ||
  a.name.localeCompare(b.name, undefined, { numeric: true });

/**
 * What is told about a draft payment or journal entry that pays a party
 * back; [] for any other document, a posted one and one on a note not posted yet.
 * `together`: the refundKeys of what waits in the same batch, itself too:
 * it is never named beside itself.
 */
export async function refundChecks(
  fyo: Fyo,
  ref: RefundRef,
  together: ReadonlySet<string> = new Set()
): Promise<RefundCheckView[]> {
  if (ref.schemaName !== PAYMENT && ref.schemaName !== JOURNAL_ENTRY) return [];
  const [doc] = (await fyo.db.getAllRaw(ref.schemaName, {
    fields: ['submitted', 'cancelled'],
    filters: { name: ref.name },
  })) as Row[];
  if (!doc || doc.submitted || doc.cancelled) return [];
  const out: RefundCheckView[] = [];
  for (const m of await movementsOf(fyo, ref)) {
    const check = await checkOf(fyo, m, together);
    if (check) out.push(check);
  }
  return out;
}

async function checkOf(
  fyo: Fyo,
  m: Movement,
  together: ReadonlySet<string>
): Promise<RefundCheckView | null> {
  // A note not posted (a till's) is judged with its batch.
  if (
    m.notes.length &&
    !(await fyo.getValue(
      m.sales ? SALES : PURCHASE,
      m.notes[0].name,
      'submitted'
    ))
  )
    return null;
  const on = await accountOf(fyo, m);
  // Of several notes in one refund, the first; a tie has one.
  const own = m.notes.length
    ? on.notes.find((n) => n.name === m.notes[0].name)
    : null;
  if (own === undefined || (!own && !m.onAccount)) return null;
  const kind = own ? (m.cash ? 'refund' : 'tie') : 'onAccount';
  const amount = own ? m.notes[0].amount : m.onAccount;
  const open = on.notes.filter((n) => n.owed > ZERO);
  if (!own && !on.notes.length) return null;
  const since = own
    ? own.since
    : (open.length ? open : on.notes).map((n) => n.since).sort()[0];
  const self = refundKey(m);
  const refund = kind === 'tie' ? m.links[0] ?? null : null;

  const others: OtherRefundView[] = [];
  let untied = false;
  let anyRefunded = false;
  const named = await namedBy(
    fyo,
    m,
    on.refunds,
    new Set(on.notes.map((n) => n.name))
  );
  for (const r of on.refunds) {
    if (refund && refundKey(r) === refundKey(refund)) continue;
    const names = named.get(refundKey(r));
    if (!names || names.date < since) continue;
    if (r.amount <= names.named) {
      // All of it names what it settles: nothing is on account.
      const [note] = names.notes;
      if (kind !== 'onAccount' || !note) continue;
      anyRefunded = true;
      const paid = names.notes.reduce((a, n) => a + n.amount, ZERO);
      if (paid === amount)
        others.push({
          schemaName: r.schemaName,
          name: r.name,
          date: names.date,
          amount: formatUnits(paid),
          left: null,
          state: 'posted',
          tie: false,
          note: note.name,
        });
      continue;
    }
    const posted = await postedRefund(fyo, r, m);
    if (isRefundProblem(posted)) continue;
    const left = u(posted.left.store);
    const whole = u(posted.amount.store);
    if (left > ZERO) {
      untied = true;
      others.push({
        schemaName: r.schemaName,
        name: r.name,
        date: posted.date,
        amount: formatUnits(whole),
        left: left < whole ? formatUnits(left) : null,
        state: 'posted',
        tie: false,
        note: null,
      });
      continue;
    }
    if (kind !== 'onAccount') continue;
    // Money on account of the same amount as a refund a note already had.
    const settled = await notesSettledBy(fyo, r);
    if (!settled.length) continue;
    anyRefunded = true;
    if (whole === amount)
      others.push({
        schemaName: r.schemaName,
        name: r.name,
        date: posted.date,
        amount: formatUnits(whole),
        left: null,
        state: 'posted',
        tie: false,
        note: settled[0],
      });
  }
  if (!own && !open.length && !anyRefunded && !untied) return null;

  for (const schemaName of [PAYMENT, JOURNAL_ENTRY])
    for (const name of await draftsOf(fyo, schemaName, m.party)) {
      const r = { schemaName, name };
      if (refundKey(r) === self) continue;
      for (const d of await movementsOf(fyo, r)) {
        if (d.party !== m.party || d.account !== m.account) continue;
        if (d.date < since) continue;
        const same = own && d.notes.find((n) => n.name === own.name);
        const sameRefund =
          refund &&
          !d.cash &&
          d.links.some((l) => refundKey(l) === refundKey(refund));
        const takes = same
          ? same.amount
          : d.onAccount > ZERO
          ? d.onAccount
          : sameRefund || (!own && d.cash)
          ? d.notes.reduce((a, n) => a + n.amount, ZERO)
          : ZERO;
        if (takes <= ZERO) continue;
        others.push({
          ...r,
          date: d.date,
          amount: formatUnits(takes),
          left: null,
          state: together.has(refundKey(r))
            ? 'inBatch'
            : await draftState(fyo, r),
          tie: !d.cash,
          note: null,
        });
      }
    }
  others.sort(byDate);

  const tie =
    kind === 'tie' && refund && own
      ? await tieFacts(fyo, m, refund, own, on.owed - (on.notesOwe - amount))
      : null;
  const strong = kind !== 'tie' && untied && on.owed < on.notesOwe;
  const rest = own ? max0(own.owed - amount) : ZERO;
  const contractor =
    rest > ZERO && !m.sales
      ? (await fctDefaultsFor(fyo, m.party))?.foreignContractor
      : false;
  const notes = own
    ? []
    : open.map((n) => ({ name: n.name, amount: formatUnits(n.owed) }));
  return {
    kind,
    sales: m.sales,
    party: m.party,
    account: m.account,
    noteType: m.sales ? SALES : PURCHASE,
    note: own?.name ?? null,
    amount: formatUnits(amount),
    strong,
    owed: formatUnits(max0(on.owed)),
    notesOwe: formatUnits(on.notesOwe),
    others,
    notes,
    tie,
    restMayBeTax: contractor ? formatUnits(rest) : null,
    toCheck: others.length > 0 || notes.length > 0 || !!tie?.unexplained,
  };
}

async function tieFacts(
  fyo: Fyo,
  m: Movement,
  refund: RefundRef,
  note: Note,
  unexplained: Units
): Promise<NonNullable<RefundCheckView['tie']>> {
  const [doc] = (await fyo.db.getAllRaw(refund.schemaName, {
    fields: ['date'],
    filters: { name: refund.name },
  })) as Row[];
  const date = dateToISO(doc?.date) ?? null;
  const due = date && date > note.date ? date : note.date;
  return {
    ...refund,
    date,
    unexplained: unexplained > ZERO ? formatUnits(unexplained) : null,
    heldTax:
      m.heldTax > ZERO && m.date > due
        ? { amount: formatUnits(m.heldTax), date: m.date, insteadOf: due }
        : null,
  };
}

/**
 * What already paid a note back, each by the refund's own number and date;
 * a tied one with its tie. `except`: an entry or payment left out.
 */
export async function refundsOf(
  fyo: Fyo,
  schemaName: string,
  note: string,
  except?: RefundRef
): Promise<RefundBeforeView[]> {
  const out: RefundBeforeView[] = [];
  const live = async (type: string, name: string) => {
    if (except && refundKey(except) === refundKey({ schemaName: type, name }))
      return null;
    const [doc] = (await fyo.db.getAllRaw(type, {
      fields: ['date', 'submitted', 'cancelled'],
      filters: { name },
    })) as Row[];
    return doc?.submitted && !doc.cancelled ? doc : null;
  };
  for (const r of (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'amount'],
    filters: { referenceType: schemaName, referenceName: note },
  })) as Row[]) {
    const doc = await live(PAYMENT, String(r.parent));
    if (doc)
      out.push({
        schemaName: PAYMENT,
        name: String(r.parent),
        date: dateToISO(doc.date),
        amount: formatUnits(u(r.amount)),
        tiedBy: null,
      });
  }
  for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'debit', 'credit'],
    filters: { referenceType: schemaName, referenceName: note },
  })) as Row[]) {
    const entry = String(l.parent);
    const doc = await live(JOURNAL_ENTRY, entry);
    if (!doc) continue;
    const net = u(l.debit) - u(l.credit);
    const refund = await tiedRefundOf(fyo, entry);
    const own = refund
      ? await fyo.getValue(refund.schemaName, refund.name, 'date')
      : doc.date;
    out.push({
      schemaName: refund?.schemaName ?? JOURNAL_ENTRY,
      name: refund?.name ?? entry,
      date: dateToISO(own),
      amount: formatUnits(net < ZERO ? -net : net),
      tiedBy: refund ? entry : null,
    });
  }
  return out.sort(
    (a, b) =>
      (a.date ?? '').localeCompare(b.date ?? '') ||
      a.name.localeCompare(b.name, undefined, { numeric: true })
  );
}

/** The refund a journal entry on a note ties; null when it moves the money. */
export async function tiedRefundOf(
  fyo: Fyo,
  entry: string
): Promise<RefundRef | null> {
  const [m] = await entryMovements(fyo, entry);
  return m && m.notes.length && !m.cash ? m.links[0] ?? null : null;
}

/** Which of these notes, all with nothing owed back, a refund settled. */
export async function refundedAmong(
  fyo: Fyo,
  schemaName: string,
  names: string[]
): Promise<Set<string>> {
  const out = new Set<string>();
  if (!names.length) return out;
  const filters = {
    referenceType: schemaName,
    referenceName: ['in', names],
  } as never;
  for (const [child, parent] of [
    ['PaymentFor', PAYMENT],
    ['JournalEntryAccount', JOURNAL_ENTRY],
  ]) {
    const rows = (await fyo.db.getAllRaw(child, {
      fields: ['parent', 'referenceName'],
      filters,
    })) as Row[];
    if (!rows.length) continue;
    const live = new Set(
      (
        (await fyo.db.getAllRaw(parent, {
          fields: ['name'],
          filters: {
            name: ['in', [...new Set(rows.map((r) => String(r.parent)))]],
            submitted: true,
            cancelled: false,
          } as never,
        })) as Row[]
      ).map((r) => String(r.name))
    );
    for (const r of rows)
      if (live.has(String(r.parent))) out.add(String(r.referenceName));
  }
  return out;
}

export interface RefundWarning {
  code: string;
  message: string;
}

const STATE: Record<OtherRefundView['state'], string> = {
  posted: 'is posted',
  drafted: 'is drafted too',
  waiting: 'is waiting for approval too',
  approved: 'is approved and not posted yet',
  inBatch: 'is in this batch too',
};

const ASK =
  'Tell the owner before you request the approval, and ask whether it is the same refund.';

/** The checks as the drafting tools' warnings, each with its code. */
export function refundWarnings(
  checks: RefundCheckView[],
  currency: string
): RefundWarning[] {
  const out: RefundWarning[] = [];
  const m = (v: string) => `${currency} ${v}`;
  for (const c of checks) {
    const note = c.sales ? 'credit note' : 'debit note';
    const tieCall = (o: { schemaName: string; name: string }) =>
      c.note
        ? ` If it is, discard this draft and tie that one: create_draft_settlement { party: "${c.party}", refund: { schemaName: "${o.schemaName}", name: "${o.name}" }, invoices: [{ schemaName: "${c.noteType}", name: "${c.note}" }] }.`
        : ' If it is, discard this draft.';
    for (const o of c.others) {
      const what = `${o.name} of ${o.date ?? 'no date'}, ${m(o.amount)}`;
      if (o.note)
        out.push({
          code: 'NOTE_REFUNDED_SAME_AMOUNT',
          message: `${o.note} was already refunded by ${what}, the same amount as this draft. ${ASK}`,
        });
      else if (o.state !== 'posted')
        out.push({
          code: 'OTHER_REFUND_NOT_POSTED',
          message: `${
            o.tie
              ? 'Another entry that ties a refund'
              : c.sales
              ? `Another refund to ${c.party}`
              : `Another refund from ${c.party}`
          } ${STATE[o.state]}: ${what}. ${ASK}`,
        });
      else if (c.strong)
        out.push({
          code: 'MAYBE_REFUNDED_ALREADY',
          message: `${
            c.sales
              ? `${c.party} may have been refunded already`
              : `${c.party} may have paid you back already`
          }: ${what}, names no ${note}${
            o.left ? ` for ${m(o.left)} of it` : ''
          }. Unpaid invoices aside, ${c.account} shows ${m(c.owed)} to ${
            c.sales ? 'pay' : 'get'
          } back, less than the ${m(c.notesOwe)} the ${note}s say. ${ASK}${
            c.kind === 'tie' ? '' : tieCall(o)
          }`,
        });
      else
        out.push({
          code: 'OTHER_REFUND_ON_ACCOUNT',
          message: `${what}, is on ${
            c.party
          }'s account too and names no ${note}${
            o.left ? ` for ${m(o.left)} of it` : ''
          }. ${ASK}${c.kind === 'tie' ? '' : tieCall(o)}`,
        });
    }
    if (c.tie?.unexplained)
      out.push({
        code: 'TIE_MAY_BE_DEPOSIT',
        message: `After this, ${c.account} still shows ${m(
          c.tie.unexplained
        )} ${
          c.sales ? `owed to ${c.party}` : `owed by ${c.party}`
        } that no ${note} explains. ${
          c.tie.name
        } may have been something else, such as a deposit given back. Ask the owner before you request the approval.`,
      });
    if (c.tie?.heldTax)
      out.push({
        code: 'TIE_MOVES_TAX_LATER',
        message: `This tie moves ${m(
          c.tie.heldTax.amount
        )} of tax held until payment on ${c.tie.heldTax.date} instead of ${
          c.tie.heldTax.insteadOf
        }, the day it fell due. Use that date while its period is open; if that period's tax return is already filed, ask the accountant.`,
      });
  }
  return out;
}

/** Notes of the party that the money of a draft on account may refund. */
export const notesToRefund = (checks: RefundCheckView[]) =>
  checks.flatMap((c) =>
    c.kind === 'onAccount'
      ? c.notes.map((n) => ({ ...n, schemaName: c.noteType, party: c.party }))
      : []
  );
