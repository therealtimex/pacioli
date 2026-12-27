/**
 * Pacioli (Spike 03 / WP1.2): repair of return postings made before WP1.1.
 *
 * Frappe Books (v0.37.0) and Pacioli before `aa9e46a6` posted a return
 * (credit note, debit note, returned shipment or receipt) with its negative
 * amounts in the reversed direction, so read signed it repeated the original
 * posting, and a discounted return posted its discount to Round Off.
 *
 * This module decides what the repair changes. It reads only; the backend
 * patch `backend/patches/repairReturnPostings.ts` takes the backup, writes the
 * plan in one transaction, checks the books and keeps the audit record.
 *
 * - Find: a submitted or cancelled return whose ledger rows hold a negative
 *   debit or credit (the old sign convention). Returns entered with positive
 *   quantities posted magnitudes already and are not touched.
 * - Fix: its rows become exactly the entries of the fixed `getPosting()` for
 *   the same stored document (same accounts, amounts and sides). Rows are
 *   paired by account in order: a paired row gets the new amounts, an
 *   account the fixed posting no longer uses (Round Off for a discount) is
 *   removed, a new one (the discount account) is added. A cancelled return's
 *   reversal rows (`reverts`) mirror the repaired rows. Dates, party and
 *   reference fields are left as they are.
 * - Outstanding: the fixed code applies a submitted return to the invoice it
 *   returns (`Invoice._applyReturnToOriginal`). For every invoice with a
 *   repaired, uncancelled return, the outstanding amounts of the invoice and
 *   its returns are set to what the fixed code gives when the payments came
 *   first and the returns then apply in date order; then the party's
 *   outstanding amount is recomputed (`Party.combineOutstanding`).
 * - Total (issue 413): Frappe Books v0.29 to v0.31 stored a wrong total for
 *   some notes. Where that is proven (noteTotal.ts) the note gets the right
 *   one before its posting is worked out, so its rows and the outstanding
 *   amounts follow from it. Not where its paper gave the party more than is
 *   right: that total stays, and the owner is asked.
 * - Not repaired: a return that redeems loyalty points (the fixed code refuses
 *   to submit one, see Invoice.beforeSubmit) is listed, not changed.
 *
 * The repair is not a submit and does not pass the posting gate: it is the
 * Human-approved migration, with its own backup, audit record and checks
 * (lead decision 5, team/lead/handoffs/s03-gate-decisions.md).
 */
import { partyLedgerOutstanding } from 'models/baseModels/JournalEntry/journalParty';
import { journalSettlements } from 'models/baseModels/JournalEntry/journalReference';
import type { DatabaseManager } from 'backend/database/manager';
import { registerReturnRepairPlanner } from 'backend/patches/repairReturnPostings';
import { Fyo } from 'fyo';
import type {
  DatabaseDemuxConstructor,
  DocValueMap,
  RawValueMap,
} from 'fyo/core/types';
import type { AccountingLedgerEntry } from 'models/baseModels/AccountingLedgerEntry/AccountingLedgerEntry';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Party } from 'models/baseModels/Party/Party';
import type { PartyRole } from 'models/baseModels/Party/types';
import type { Transactional } from 'models/Transactional/Transactional';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AuthDemuxBase } from 'utils/auth/types';
import type { Creds } from 'utils/types';
import { noteTotal } from './noteTotal';
import {
  LedgerChange,
  LedgerRow,
  OutstandingChange,
  RepairedDocument,
  RETURN_REPAIR_SCHEMAS,
  ReturnRepairPlan,
  TotalChange,
} from './returnRepairTypes';

export * from './returnRepairTypes';

const INVOICE_SCHEMAS: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

/** Plans the repair of every return posted with the old sign convention. */
export async function planReturnRepair(fyo: Fyo): Promise<ReturnRepairPlan> {
  const plan: ReturnRepairPlan = {
    repaired: [],
    totals: [],
    ledger: [],
    outstanding: [],
    notRepaired: [],
  };

  let lastName = await fyo.db.getLastInserted(
    ModelNameEnum.AccountingLedgerEntry
  );
  const nextName = () => String(++lastName).padStart(9, '0');

  for (const schemaName of RETURN_REPAIR_SCHEMAS) {
    for (const candidate of await findLegacyReturns(fyo, schemaName)) {
      const doc = (await fyo.doc.getDoc(schemaName, candidate.name, {
        skipDocumentCache: true,
      })) as Transactional;

      if ((doc as Invoice).redeemLoyaltyPoints) {
        plan.notRepaired.push({
          schemaName,
          name: candidate.name,
          reason:
            'The return is of a sale partly paid with loyalty points, posted before returns gave points back, so Pacioli cannot say what the fixed posting is.',
        });
        continue;
      }

      const total = await mendTotal(doc as Invoice);
      const posting = await doc.getPosting();
      if (!posting) {
        plan.notRepaired.push({
          schemaName,
          name: candidate.name,
          reason: 'The document no longer produces a posting.',
        });
        continue;
      }

      const cancelled = !!doc.cancelled;
      plan.repaired.push({ schemaName, name: candidate.name, cancelled });
      if (total) plan.totals.push(total);
      plan.ledger.push(
        ...planLedgerRows(
          fyo,
          schemaName,
          candidate.name,
          candidate.rows,
          posting.entries,
          cancelled,
          nextName
        )
      );
    }
  }

  plan.outstanding = await planOutstanding(fyo, plan.repaired, plan.totals);
  return plan;
}

/**
 * Issue 413: gives a note in force its right total, in memory, where its own is
 * proven wrong and its paper didn't give the party more.
 */
async function mendTotal(doc: Invoice): Promise<TotalChange | null> {
  if (doc.cancelled) return null;
  const its = await noteTotal(doc);
  if (its?.kind !== 'wrong' || its.gaveTooMuch) return null;
  const totals = () => ({
    grandTotal: doc.grandTotal!.store,
    baseGrandTotal: doc.baseGrandTotal!.store,
  });
  const before = totals();
  doc.grandTotal = its.right;
  doc.baseGrandTotal = its.right.mul(doc.exchangeRate ?? 1);
  return {
    schemaName: doc.schemaName,
    name: doc.name!,
    account: doc.account!,
    before,
    after: totals(),
  };
}

/** Submitted or cancelled returns with a negative ledger amount. */
async function findLegacyReturns(
  fyo: Fyo,
  schemaName: string
): Promise<{ name: string; rows: LedgerRow[] }[]> {
  if (!fyo.schemaMap[schemaName]) {
    return [];
  }

  const docs = (await fyo.db.getAllRaw(schemaName, {
    fields: ['name', 'returnAgainst', 'submitted', 'cancelled'],
  })) as {
    name: string;
    returnAgainst?: string | null;
    submitted?: unknown;
    cancelled?: unknown;
  }[];
  const returns = new Set(
    docs
      .filter((d) => !!d.returnAgainst && (!!d.submitted || !!d.cancelled))
      .map((d) => d.name)
  );
  if (!returns.size) {
    return [];
  }

  const fields = fyo.schemaMap[
    ModelNameEnum.AccountingLedgerEntry
  ]!.fields.filter((f) => !f.computed && f.fieldtype !== 'Table').map(
    (f) => f.fieldname
  );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields,
    filters: { referenceType: schemaName },
    orderBy: 'name',
    order: 'asc',
  })) as LedgerRow[];

  const byDoc = new Map<string, LedgerRow[]>();
  for (const row of rows) {
    const referenceName = row.referenceName as string;
    if (!returns.has(referenceName)) {
      continue;
    }

    const list = byDoc.get(referenceName) ?? [];
    list.push(row);
    byDoc.set(referenceName, list);
  }

  const isNegative = (value: unknown) =>
    fyo.pesa((value ?? 0) as string).isNegative();
  return [...byDoc.entries()]
    .filter(([, list]) =>
      list.some((r) => isNegative(r.debit) || isNegative(r.credit))
    )
    .map(([name, list]) => ({ name, rows: list }));
}

function planLedgerRows(
  fyo: Fyo,
  referenceType: string,
  referenceName: string,
  rows: LedgerRow[],
  entries: AccountingLedgerEntry[],
  cancelled: boolean,
  nextName: () => string
): LedgerChange[] {
  const changes: LedgerChange[] = [];
  const originals = rows.filter((r) => !r.reverts);
  const reversalOf = new Map<string, LedgerRow>();
  for (const row of rows) {
    if (row.reverts) {
      reversalOf.set(row.reverts, row);
    }
  }

  const byAccount = new Map<string, LedgerRow[]>();
  for (const row of originals) {
    const list = byAccount.get(row.account) ?? [];
    list.push(row);
    byAccount.set(row.account, list);
  }

  const reversalDate =
    [...reversalOf.values()][0]?.date ?? new Date().toISOString();
  const same = (raw: string, money: Money) => fyo.pesa(raw).eq(money);
  const change = (before: LedgerRow, debit: Money, credit: Money) => {
    if (same(before.debit, debit) && same(before.credit, credit)) {
      return;
    }

    changes.push({
      kind: 'LedgerEntryChanged',
      referenceType,
      referenceName,
      before,
      after: { ...before, debit: debit.store, credit: credit.store },
    });
  };

  for (const entry of entries) {
    const debit = entry.debit!;
    const credit = entry.credit!;
    const original = byAccount.get(entry.account!)?.shift();
    if (original) {
      change(original, debit, credit);
      const reversal = reversalOf.get(original.name);
      if (reversal) {
        change(reversal, credit, debit);
      }
      continue;
    }

    const raw = fyo.db.converter.toRawValueMap(
      ModelNameEnum.AccountingLedgerEntry,
      entry.getValidDict(true, true)
    ) as RawValueMap;
    const added = {
      ...raw,
      name: nextName(),
      reverted: cancelled ? 1 : 0,
      reverts: null,
    } as LedgerRow;
    changes.push({
      kind: 'LedgerEntryAdded',
      referenceType,
      referenceName,
      after: added,
    });

    if (cancelled) {
      changes.push({
        kind: 'LedgerEntryAdded',
        referenceType,
        referenceName,
        after: {
          ...added,
          name: nextName(),
          date: reversalDate,
          debit: credit.store,
          credit: debit.store,
          reverted: 1,
          reverts: added.name,
        },
      });
    }
  }

  for (const list of byAccount.values()) {
    for (const before of list) {
      changes.push({
        kind: 'LedgerEntryRemoved',
        referenceType,
        referenceName,
        before,
      });
      const reversal = reversalOf.get(before.name);
      if (reversal) {
        changes.push({
          kind: 'LedgerEntryRemoved',
          referenceType,
          referenceName,
          before: reversal,
        });
      }
    }
  }

  return changes;
}

type RawInvoice = {
  name: string;
  party: string;
  date?: string;
  created?: string;
  baseGrandTotal: string;
  outstandingAmount: string;
  submitted?: unknown;
  cancelled?: unknown;
};

/** Outstanding amounts of the invoices behind repaired returns. */
async function planOutstanding(
  fyo: Fyo,
  repaired: RepairedDocument[],
  totals: TotalChange[]
): Promise<OutstandingChange[]> {
  const mended = new Map(
    totals.map((t) => [`${t.schemaName}:${t.name}`, t.after.baseGrandTotal])
  );
  const changes: OutstandingChange[] = [];
  const updated = new Map<string, Money>(); // `${schemaName}:${name}` → new
  const parties = new Set<string>();
  const fields = [
    'name',
    'party',
    'date',
    'created',
    'baseGrandTotal',
    'outstandingAmount',
    'submitted',
    'cancelled',
  ];

  const chains = new Map<string, { schemaName: string; name: string }>();
  for (const doc of repaired) {
    if (doc.cancelled || !INVOICE_SCHEMAS.includes(doc.schemaName)) {
      continue;
    }

    const { returnAgainst } = (await fyo.db.get(doc.schemaName, doc.name, [
      'returnAgainst',
    ])) as { returnAgainst?: string };
    if (returnAgainst) {
      chains.set(`${doc.schemaName}:${returnAgainst}`, {
        schemaName: doc.schemaName,
        name: returnAgainst,
      });
    }
  }

  const record = (schemaName: string, doc: RawInvoice, after: Money) => {
    updated.set(`${schemaName}:${doc.name}`, after);
    parties.add(doc.party);
    if (fyo.pesa(doc.outstandingAmount ?? 0).eq(after)) {
      return;
    }

    changes.push({
      schemaName,
      name: doc.name,
      before: fyo.pesa(doc.outstandingAmount ?? 0).store,
      after: after.store,
    });
  };

  for (const { schemaName, name } of chains.values()) {
    const [invoice] = (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: { name },
    })) as RawInvoice[];
    if (!invoice || !invoice.submitted || invoice.cancelled) {
      continue;
    }

    const returns = (
      (await fyo.db.getAllRaw(schemaName, {
        fields,
        filters: { returnAgainst: name, submitted: true, cancelled: false },
      })) as RawInvoice[]
    ).sort((a, b) =>
      `${String(a.date)}|${String(a.created)}|${a.name}`.localeCompare(
        `${String(b.date)}|${String(b.created)}|${b.name}`
      )
    );

    const zero = fyo.pesa(0);
    // Spike 06 WP10: journal entries settle an invoice too.
    const paid = (await allocatedPayments(fyo, schemaName, name, false)).add(
      await journalSettlements(fyo, schemaName, name)
    );
    let outstanding = fyo.pesa(invoice.baseGrandTotal).sub(paid);
    let available = outstanding.isPositive() ? outstanding : zero;

    for (const ret of returns) {
      const total = fyo
        .pesa(mended.get(`${schemaName}:${ret.name}`) ?? ret.baseGrandTotal)
        .abs();
      const applied = available.lt(total) ? available : total;
      available = available.sub(applied);
      outstanding = outstanding.sub(applied);

      // Issue 317: a journal entry can refund a note too, or tie its refund;
      // its settlement of a note is below zero.
      const refunded = (
        await allocatedPayments(fyo, schemaName, ret.name, true)
      ).sub(await journalSettlements(fyo, schemaName, ret.name));
      record(schemaName, ret, refunded.sub(total.sub(applied)));
    }

    record(schemaName, invoice, outstanding);
  }

  for (const party of parties) {
    const after = await partyOutstanding(fyo, party, updated);
    if (!after) {
      continue;
    }

    if (after.before.eq(after.after)) {
      continue;
    }

    changes.push({
      schemaName: ModelNameEnum.Party,
      name: party,
      before: after.before.store,
      after: after.after.store,
    });
  }

  return changes;
}

/** Σ allocations of live (submitted, not cancelled) payments to a document. */
async function allocatedPayments(
  fyo: Fyo,
  referenceType: string,
  referenceName: string,
  magnitude: boolean
): Promise<Money> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PaymentFor, {
    fields: ['parent', 'amount'],
    filters: { referenceType, referenceName },
  })) as { parent: string; amount: string }[];

  let total = fyo.pesa(0);
  for (const row of rows) {
    const [payment] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
      fields: ['submitted', 'cancelled'],
      filters: { name: row.parent },
    })) as { submitted?: unknown; cancelled?: unknown }[];
    if (!payment?.submitted || payment.cancelled) {
      continue;
    }

    const amount = fyo.pesa(row.amount ?? 0);
    total = total.add(magnitude ? amount.abs() : amount);
  }

  return total;
}

async function partyOutstanding(
  fyo: Fyo,
  party: string,
  updated: Map<string, Money>
): Promise<{ before: Money; after: Money } | null> {
  const [doc] = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name', 'role', 'outstandingAmount'],
    filters: { name: party },
  })) as { role?: PartyRole; outstandingAmount?: string }[];
  if (!doc) {
    return null;
  }

  const sum = async (schemaName: string) => {
    const rows = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'outstandingAmount'],
      filters: { party, submitted: true, cancelled: false },
    })) as { name: string; outstandingAmount?: string }[];
    return rows
      .map(
        (r) =>
          updated.get(`${schemaName}:${r.name}`) ??
          fyo.pesa(r.outstandingAmount ?? 0)
      )
      .reduce((a, b) => a.add(b), fyo.pesa(0));
  };

  // Spike 04 r2: the same rule as Party.updateOutstandingAmount (journal
  // entry lines and unallocated payments count too).
  const extra = await partyLedgerOutstanding(fyo, party);
  return {
    before: fyo.pesa(doc.outstandingAmount ?? 0),
    after: Party.combineOutstanding(
      doc.role,
      (await sum(ModelNameEnum.SalesInvoice)).add(extra.receivable),
      (await sum(ModelNameEnum.PurchaseInvoice)).add(extra.payable)
    ),
  };
}

class RepairAuthDemux extends AuthDemuxBase {
  // eslint-disable-next-line @typescript-eslint/require-await
  async getCreds(): Promise<Creds> {
    return { errorLogUrl: '', tokenString: '', telemetryUrl: '' };
  }
}

/**
 * Plans the repair on a connection being opened, through a private Fyo with
 * the fixed models. It only reads; nothing is submitted or posted, so no
 * posting gate is involved.
 */
export async function planReturnRepairOnConnection(
  dm: DatabaseManager
): Promise<ReturnRepairPlan> {
  const BoundDemux = function () {
    return dm;
  } as unknown as DatabaseDemuxConstructor;

  const fyo = new Fyo({
    DatabaseDemux: BoundDemux,
    AuthDemux: RepairAuthDemux,
    isTest: !!process.env.IS_TEST,
    isElectron: false,
  });
  fyo.db.dbPath = dm.db!.dbPath;

  const country = (await dm.db!.knex!('SingleValue')
    .where({ parent: ModelNameEnum.SystemSettings, fieldname: 'countryCode' })
    .first()) as { value?: string } | undefined;
  // Lazy: models/index imports this module.
  const { getRegionalModels, models } = await import('models/index');
  await fyo.initializeAndRegister(
    models,
    await getRegionalModels(country?.value ?? '')
  );

  // The singles the postings read (accounts, inventory accounts).
  for (const schemaName of [
    ModelNameEnum.AccountingSettings,
    ModelNameEnum.InventorySettings,
  ]) {
    if (fyo.schemaMap[schemaName]) {
      await fyo.doc.getDoc(schemaName);
    }
  }

  // Never close this Fyo: it shares the connection being opened.
  return await planReturnRepair(fyo);
}

// Any process that loads the models can repair files it opens (the server,
// tests). The Electron main process does not load them; see the patch.
registerReturnRepairPlanner(planReturnRepairOnConnection);
