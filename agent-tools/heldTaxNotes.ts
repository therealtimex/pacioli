/**
 * Issue 420: a payment, or an entry that settles an invoice, whose tax waited
 * for the payment (heldTax.ts), said before it is approved:
 * - `back`: earlier payments moved too much, so it moves tax back;
 * - `unknown`: an old payment settled the invoice together with others and
 *   doesn't say what it moved for which, so Pacioli can't tell how much waits.
 * Read from what would post, for display only: not in what is signed, never a
 * refusal.
 */
import type { Fyo } from 'fyo';
import {
  heldTaxBelowZero,
  heldTaxMoved,
  heldTaxMovesOf,
  heldTaxPairKey,
  OldPaymentsRead,
} from 'models/baseModels/Invoice/heldTax';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { approvalContent, loadProjected } from './approvals';
import { countsAsPaid } from './countsAsPaid';
import { dateToISO, moneyToString } from './money';
import type { HeldTaxNotesView } from './viewTypes';

type Row = Record<string, unknown>;
type Asked = { schemaName: string; name: string; action?: string };

const noteOf = ({ back, date, unknown }: Omit<HeldTaxNotesView, 'note'>) =>
  [
    ...(back.length
      ? [
          `Earlier payments moved too much tax, so this also moves tax back, on ${date}: ${back
            .map((x) => `${x.amount} from ${x.from} to ${x.to}`)
            .join('; ')}.`,
          'Look at the tax return for the month in which too much was moved. Filed with that amount: ask your accountant before you approve this, that return may have to be corrected. Filed without it: the amount moved back does not belong on a return either, show it to your accountant. Not filed yet: leave both amounts in; if both are in the same return, they cancel out.',
          'If your accountant has corrected it already with an entry that is not linked to the invoice, do not approve this: that entry has to be cancelled first, or reversed if its month is locked, and made again with the link.',
        ]
      : []),
    ...unknown.map(
      (x) =>
        `Pacioli can't tell how much tax of ${x.name} still waits: several ` +
        `invoices were paid together with ${x.payments.join(', ')}, and ` +
        `nothing says how much tax was moved for which. So this may move too ` +
        `much or too little. Ask your accountant to compare the invoice with ` +
        `its payments before the return for ${date.slice(0, 7)} is filed.`
    ),
  ].join(' ');

/**
 * The tax a draft's content moves back, per pair of accounts: what goes
 * against the invoice's own tax there, which may be below zero itself.
 */
async function movedBack(fyo: Fyo, content: Row) {
  const money = (value: unknown) => fyo.pesa(String(value || 0));
  const moves: { row: Row; paid: string; held: string; amount: Money }[] = [];
  const add = (row: Row, paid: unknown, held: unknown, amount: Money) =>
    moves.push({ row, paid: String(paid), held: String(held), amount });
  if (content.schemaName === ModelNameEnum.Payment)
    for (const row of (content.taxes ?? []) as Row[]) {
      if (row.heldTaxOf)
        add(row, row.account, row.from_account, money(row.amount));
    }
  // An entry's lines come in pairs: the one on the payment account says it. A
  // sale's tax reaches that account by a credit, a bill's by a debit.
  else
    for (const row of (content.accounts ?? []) as Row[]) {
      if (!row.heldTaxOf || row.account === row.heldTaxFrom) continue;
      const net = money(row.credit).sub(money(row.debit));
      const sales = row.heldTaxOfType === ModelNameEnum.SalesInvoice;
      add(row, row.account, row.heldTaxFrom, sales ? net : net.neg());
    }

  const back = new Map<string, { from: string; to: string; amount: Money }>();
  const invoices = new Map<string, { schemaName: string; name: string }>();
  const ownBelow = new Map<string, Set<string>>();
  for (const { row, paid, held, amount } of moves) {
    const of = {
      schemaName: String(row.heldTaxOfType),
      name: String(row.heldTaxOf),
    };
    const invoice = `${of.schemaName}:${of.name}`;
    const own = ownBelow.get(invoice) ?? (await heldTaxBelowZero(fyo, of));
    ownBelow.set(invoice, own);
    const below = own.has(heldTaxPairKey(paid, held));
    if (amount.isZero() || amount.isNegative() === below) continue;
    const [from, to] = below ? [held, paid] : [paid, held];
    const key = heldTaxPairKey(from, to);
    const sum = back.get(key)?.amount ?? fyo.pesa(0);
    back.set(key, { from, to, amount: sum.add(amount.abs()) });
    invoices.set(invoice, of);
  }
  return { back: [...back.values()], invoices: [...invoices.values()] };
}

/** The invoices of payments from before their tax rows named one, by key. */
async function settledTogether(fyo: Fyo): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['parent', 'heldTaxOf'],
    filters: { parentSchemaName: ModelNameEnum.Payment },
  })) as Row[];
  const old = [
    ...new Set(rows.filter((r) => !r.heldTaxOf).map((r) => String(r.parent))),
  ];
  if (!old.length) return found;
  const live = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name'],
    filters: { name: ['in', old], submitted: true, cancelled: false },
  })) as Row[];
  const paid = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'referenceType', 'referenceName'],
    filters: { parent: ['in', live.map((p) => String(p.name))] },
  })) as Row[];
  for (const { name } of live) {
    const keys = new Set(
      paid
        .filter((p) => p.parent === name)
        .map((p) => `${String(p.referenceType)}:${String(p.referenceName)}`)
    );
    if (keys.size > 1)
      for (const key of keys)
        found.set(key, [...(found.get(key) ?? []), String(name)]);
  }
  return found;
}

/** What to say of each draft, by the content that would post. */
async function heldTaxNotes(fyo: Fyo, contents: Row[]) {
  const together = await settledTogether(fyo);
  const known = new Map<string, boolean>();
  const read: OldPaymentsRead = new Map();
  const found = [];
  for (const content of contents) {
    const [schemaName, name] = [
      String(content.schemaName),
      String(content.name),
    ];
    const lines = (
      schemaName === ModelNameEnum.Payment ? content.for : content.accounts
    ) as Row[] | undefined;
    if (
      schemaName !== ModelNameEnum.Payment &&
      schemaName !== ModelNameEnum.JournalEntry
    )
      continue;
    const unknown: HeldTaxNotesView['unknown'] = [];
    for (const key of new Set(
      (lines ?? [])
        .filter((l) => l.referenceName)
        .map((l) => `${String(l.referenceType)}:${String(l.referenceName)}`)
    )) {
      const payments = together.get(key);
      if (!payments) continue;
      const at = key.indexOf(':');
      const of = { schemaName: key.slice(0, at), name: key.slice(at + 1) };
      if (!known.has(key)) {
        const doc = (await fyo.doc.getDoc(of.schemaName, of.name)) as Invoice;
        const moves = await heldTaxMovesOf(fyo, doc);
        known.set(
          key,
          !moves.length ||
            !!(await heldTaxMoved(fyo, of, { schemaName: '' }, moves, read))
        );
      }
      if (!known.get(key)) unknown.push({ ...of, payments });
    }
    const { back, invoices } = await movedBack(fyo, content);
    // An entry without money that also rounds says this in its own notice.
    const said =
      back.length > 0 &&
      (await countsAsPaid(fyo, { schemaName, name }))?.tax.some((x) => x.back);
    if (!unknown.length && (!back.length || said)) continue;
    const view = {
      back: said
        ? []
        : back.map((x) => ({ ...x, amount: moneyToString(x.amount) })),
      invoices: said ? [] : invoices,
      date: dateToISO(content.date) ?? '',
      unknown,
    };
    found.push({
      schemaName,
      name,
      heldTaxNotes: { ...view, note: noteOf(view) } as HeldTaxNotesView,
    });
  }
  return found;
}

/** Beside one draft or its approval to post. */
export async function withHeldTaxNotes(
  fyo: Fyo,
  { schemaName, name, action }: Asked
): Promise<{ heldTaxNotes?: HeldTaxNotesView }> {
  if (action && action !== 'submit') return {};
  const payment = schemaName === ModelNameEnum.Payment;
  if (!payment && schemaName !== ModelNameEnum.JournalEntry) return {};
  const [draft] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name'],
    filters: { name, submitted: false, cancelled: false },
  })) as Row[];
  if (!draft) return {};
  // Most entries settle nothing: known without loading them.
  const settles = (await fyo.db.getAllRaw(
    payment ? ModelNameEnum.PaymentFor : ModelNameEnum.JournalEntryAccount,
    { fields: ['referenceName'], filters: { parent: name } }
  )) as Row[];
  if (!settles.some((row) => row.referenceName)) return {};
  let content: Row;
  try {
    content = approvalContent(
      await loadProjected(fyo, schemaName, name),
      'submit'
    ) as Row;
  } catch {
    // One that can't post says why by itself.
    return {};
  }
  const [found] = await heldTaxNotes(fyo, [content]);
  return found ? { heldTaxNotes: found.heldTaxNotes } : {};
}

/** Beside a batch of approvals, until it is decided: as each would post. */
export async function batchHeldTaxNotes(
  fyo: Fyo,
  items: { snapshot: unknown }[],
  status?: string
) {
  if (status !== 'pending') return {};
  const found = await heldTaxNotes(
    fyo,
    items.map(({ snapshot }) => snapshot as Row)
  );
  return found.length ? { heldTaxNotesIn: found } : {};
}
