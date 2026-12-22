/**
 * create_draft_settlement (Spike 06 WP8.3): settle a party's invoices from
 * the amount already on its account: an advance, a payment on account, a
 * bank fee booked on the bank's supplier account.
 *
 * It drafts an ordinary journal entry that moves no money and nets to zero
 * on the party's account, e.g. for two sales invoices:
 *
 *   Dr 131 / party   x1 + x2   (the amount on account)
 *   Cr 131 / party   x1        against SINV-1
 *   Cr 131 / party   x2        against SINV-2
 *
 * The core's journal-line reference (JournalEntry/journalReference.ts, WP10)
 * lowers each invoice's outstanding when the entry is posted, and cancelling
 * the entry restores it. The entry goes through approval like any other.
 *
 * The amount on account: on each receivable or payable account, what the
 * party's live ledger rows show beyond the outstanding of its posted
 * invoices on that account, less what other unposted settlement drafts of
 * the party already take from it. The tool refuses to take more
 * (INSUFFICIENT_ON_ACCOUNT), so it never invents a credit. The same check runs again at submit_document / submit_batch, in case the amount on account went in between. First step (core):
 * company-currency invoices, no returns.
 */
import { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { moneyToString } from '../money';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import { AgentToolError, FieldIssue, validationError } from '../errors';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { moneyTooPrecise } from '../paymentPrecision';
import { WriteTool } from '../types';
import { DraftLine, createDraftJournalEntry } from './imports';
import { resolveParty } from './journal';
import { remarkPair } from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';

const INVOICE_SCHEMAS = ['SalesInvoice', 'PurchaseInvoice'] as const;

const input = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description:
      'The party whose invoices are settled, by name or tax code (MST).',
  }),
  date: s.date('Date of the settlement entry, YYYY-MM-DD.'),
  invoices: s.array(
    s.object({
      schemaName: s.enum(
        INVOICE_SCHEMAS,
        'The invoice type. All invoices of one call have the same type.'
      ),
      name: s.string({
        max: 200,
        description: 'The invoice, e.g. "SINV-1001".',
      }),
      amount: s.optional(
        s.money({
          description:
            'How much of it to settle; default its whole outstanding. No finer than the company currency (issue 275), unless it is exactly the whole outstanding. Less than the outstanding only when partial payments are enabled.',
        })
      ),
    }),
    { min: 1, max: 200, description: 'The posted invoices to settle.' }
  ),
  referenceNumber: s.optional(
    s.string({ max: 140, description: 'Voucher number, if any.' })
  ),
  userRemark: s.optional(
    s.string({
      max: 2000,
      description:
        'Default: "Settles <invoices> from the amount on <party>\'s account".',
    })
  ),
});

type Input = InferShape<typeof input.shape>;

const units = (v: unknown) => parseUnits(String(v ?? '0') || '0') ?? ZERO;

/**
 * The amount on the party's `account` that its invoices do not hold, as a
 * positive number on the side that settles `schemaName` invoices (a credit
 * on a receivable, a debit on a payable), less unposted settlement drafts.
 */
async function onAccount(
  fyo: Fyo,
  party: string,
  account: string,
  schemaName: string,
  /** An entry whose own lines are not counted as another draft. */
  exclude?: string
): Promise<{
  ledger: Units;
  invoices: Units;
  drafts: Units;
  available: Units;
}> {
  const sales = schemaName === 'SalesInvoice';
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit'],
    filters: { party, account, reverted: false },
  })) as { debit?: string; credit?: string }[];
  // What the party owes (receivable) or is owed (payable) on the account.
  let ledger = ZERO;
  for (const r of rows)
    ledger += sales
      ? units(r.debit) - units(r.credit)
      : units(r.credit) - units(r.debit);

  const invoiceRows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['outstandingAmount'],
    filters: { party, account, submitted: true, cancelled: false },
  })) as { outstandingAmount?: string }[];
  let invoices = ZERO;
  for (const r of invoiceRows) invoices += units(r.outstandingAmount);

  // Unposted entries that already settle this party's invoices on the
  // account: what they take from the amount on account.
  const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'debit', 'credit', 'referenceName'],
    filters: { party, account, referenceType: schemaName },
  })) as {
    parent: string;
    debit?: string;
    credit?: string;
    referenceName?: string;
  }[];
  let drafts = ZERO;
  const parents = [
    ...new Set(lines.filter((l) => l.referenceName).map((l) => l.parent)),
  ];
  const open = parents.length
    ? new Set(
        (
          (await fyo.db.getAllRaw(JOURNAL_ENTRY, {
            fields: ['name'],
            filters: {
              name: ['in', parents],
              submitted: false,
              cancelled: false,
            },
          })) as { name: string }[]
        ).map((e) => e.name)
      )
    : new Set<string>();
  for (const l of lines) {
    if (!l.referenceName || !open.has(l.parent) || l.parent === exclude)
      continue;
    drafts += sales ? units(l.credit) : units(l.debit);
  }

  return { ledger, invoices, drafts, available: invoices - ledger - drafts };
}

export const createDraftSettlementTool: WriteTool = {
  name: 'create_draft_settlement',
  kind: 'write',
  description:
    "Settle a party's posted invoices from an amount already on its account (an advance, a payment or receipt booked on account, a bank fee on the bank's supplier account), so the invoices show Paid. Drafts a journal entry that moves no money and nets to zero on the party's receivable or payable account: one line on account, one line per invoice `against` it. Refused with BUSINESS_RULE_VIOLATION, details.settlementCode INSUFFICIENT_ON_ACCOUNT, when the party's ledger on the account does not hold that much beyond its invoices' outstanding (less other unposted settlement drafts): it never invents a credit. Company-currency invoices only, no returns. The amount defaults to each invoice's outstanding; less only when partial payments are enabled. Posts nothing: request_approval or request_batch_approval, then submit; cancelling the entry reopens the invoices.",
  input,
  async run(ctx, args: Input, call) {
    const { fyo } = ctx;
    if (
      call.reference?.schemaName === JOURNAL_ENTRY &&
      (await loadRaw(fyo, JOURNAL_ENTRY, call.reference.name))
    ) {
      const doc = await loadDoc(
        fyo,
        JOURNAL_ENTRY,
        call.reference.name,
        'idempotencyKey'
      );
      return {
        result: await serializeJournalEntry(fyo, doc),
        reference: call.reference,
      };
    }

    const issues: FieldIssue[] = [];
    const party = await resolveParty(fyo, args.party);
    if (!party.ok)
      throw validationError([{ field: 'party', message: party.message }]);

    const schemaName = args.invoices[0].schemaName;
    const sales = schemaName === 'SalesInvoice';
    const company = fyo.singles.SystemSettings?.currency;
    const partial = Boolean(
      fyo.singles.AccountingSettings?.enablePartialPayment
    );
    const seen = new Set<string>();
    const settles: {
      schemaName: string;
      name: string;
      account: string;
      amount: Units;
      outstanding: Units;
    }[] = [];

    for (const [i, inv] of args.invoices.entries()) {
      const path = `invoices[${i}]`;
      const add = (field: string, message: string) =>
        issues.push({ field: `${path}${field}`, message });
      if (inv.schemaName !== schemaName) {
        add(
          '.schemaName',
          `all invoices of one settlement have the same type (${schemaName})`
        );
        continue;
      }
      if (seen.has(inv.name)) {
        add('.name', `${inv.name} is listed twice`);
        continue;
      }
      seen.add(inv.name);
      const row = await loadRaw(fyo, inv.schemaName, inv.name);
      if (!row) {
        add('.name', `${inv.schemaName} "${inv.name}" does not exist`);
        continue;
      }
      if (!row.submitted || row.cancelled) {
        add(
          '.name',
          `${inv.name} is ${
            row.cancelled ? 'cancelled' : 'a draft'
          }; only a posted invoice can be settled`
        );
        continue;
      }
      if (row.party !== party.name) {
        add(
          '.name',
          `${inv.name} is ${String(row.party)}'s, not ${party.name}'s`
        );
        continue;
      }
      if (row.isReturn) {
        add(
          '.name',
          `${inv.name} is a return; returns are not settled this way yet`
        );
        continue;
      }
      if (company && row.currency && row.currency !== company) {
        add(
          '.name',
          `${inv.name} is in ${String(
            row.currency
          )}; only ${company} invoices can be settled this way yet`
        );
        continue;
      }
      const outstanding = units(row.outstandingAmount);
      if (outstanding <= ZERO) {
        add('.name', `${inv.name} has nothing outstanding`);
        continue;
      }
      const amount = inv.amount !== undefined ? units(inv.amount) : outstanding;
      if (amount <= ZERO) {
        add('.amount', 'must be more than 0');
        continue;
      }
      // Issue 275: nothing finer than the currency, which would leave the
      // invoice owing a fraction of its smallest unit; unless that is
      // exactly what it still owes.
      const tooPrecise =
        inv.amount !== undefined
          ? moneyTooPrecise(
              fyo,
              'amount',
              inv.amount,
              fyo.pesa(formatUnits(outstanding)),
              inv.name
            )
          : null;
      if (tooPrecise) {
        issues.push({ ...tooPrecise, field: `${path}.amount` });
        continue;
      }
      if (amount > outstanding) {
        add(
          '.amount',
          `${formatUnits(amount)} is more than ${
            inv.name
          }'s outstanding ${formatUnits(outstanding)}`
        );
        continue;
      }
      if (amount < outstanding && !partial) {
        add(
          '.amount',
          `${formatUnits(amount)} is less than ${
            inv.name
          }'s outstanding ${formatUnits(
            outstanding
          )}, and partial payments are disabled`
        );
        continue;
      }
      settles.push({
        schemaName,
        name: inv.name,
        account: row.account as string,
        amount,
        outstanding,
      });
    }
    if (issues.length) throw validationError(issues);

    // One line on account per receivable or payable account, then one per invoice.
    const accounts = [...new Set(settles.map((x) => x.account))];
    const usage = [];
    const lines: DraftLine[] = [];
    for (const account of accounts) {
      const mine = settles.filter((x) => x.account === account);
      const total = mine.reduce((sum, x) => sum + x.amount, ZERO);
      const on = await onAccount(fyo, party.name, account, schemaName);
      if (total > on.available) {
        throw new AgentToolError(
          'BUSINESS_RULE_VIOLATION',
          `${party.name} has ${formatUnits(
            on.available > ZERO ? on.available : ZERO
          )} on account ${account} to settle with, less than the ${formatUnits(
            total
          )} asked: its ledger there ${
            sales ? 'owes' : 'is owed'
          } ${formatUnits(on.ledger)} against ${formatUnits(
            on.invoices
          )} outstanding on its invoices${
            on.drafts
              ? `, and unposted settlement drafts already take ${formatUnits(
                  on.drafts
                )}`
              : ''
          }. Nothing was drafted.`,
          {
            field: 'invoices',
            settlementCode: 'INSUFFICIENT_ON_ACCOUNT',
            account,
            available: formatUnits(on.available > ZERO ? on.available : ZERO),
            requested: formatUnits(total),
            ledgerBalance: formatUnits(on.ledger),
            invoicesOutstanding: formatUnits(on.invoices),
            draftSettlements: formatUnits(on.drafts),
          }
        );
      }
      usage.push({ account, available: on.available, used: total });
      // Sales: the amount on account is a credit, so the line debits it;
      // each invoice line credits the receivable. Purchase: the reverse.
      lines.push({
        account,
        amount: sales ? total : -total,
        party: party.name,
      });
      for (const x of mine)
        lines.push({
          account,
          amount: sales ? -x.amount : x.amount,
          party: party.name,
          against: { schemaName, name: x.name },
        });
    }

    const name = await createDraftJournalEntry(fyo, {
      date: args.date,
      entryType: 'Journal Entry',
      referenceNumber: args.referenceNumber ?? null,
      referenceDate: null,
      // Task lr1: the remark in the company's language; en1: and its
      // English copy. The agent's own remark is passed through.
      ...(args.userRemark != null
        ? { userRemark: args.userRemark }
        : remarkPair(fyo, (language) =>
            language === 'en'
              ? `Settles ${settles
                  .map((x) => x.name)
                  .join(', ')} from the amount on ${party.name}'s account`
              : REMARK_WORDS.settlement[language](
                  settles.map((x) => x.name).join(', '),
                  String(party.name)
                )
          )),
      lines,
    });
    await call.attach(JOURNAL_ENTRY, name);
    const doc = await loadDoc(fyo, JOURNAL_ENTRY, name, 'idempotencyKey');
    return {
      result: {
        ...(await serializeJournalEntry(fyo, doc)),
        settles: settles.map((x) => ({
          schemaName: x.schemaName,
          name: x.name,
          amount: formatUnits(x.amount),
          outstanding: formatUnits(x.outstanding),
          outstandingAfterPosting: formatUnits(x.outstanding - x.amount),
        })),
        onAccount: usage.map((u) => ({
          account: u.account,
          available: formatUnits(u.available),
          used: formatUnits(u.used),
          left: formatUnits(u.available - u.used),
        })),
      },
      reference: { schemaName: JOURNAL_ENTRY, name },
    };
  },
};

/**
 * At posting (submit_document, submit_batch): a settlement must still be
 * covered by the amount on account, which may have gone since it was drafted
 * (an advance cancelled; verifier r12). A settlement-shaped entry is one with
 * a line `against` an invoice and an un-referenced line of the same party and
 * account on the side that takes from the amount on account (a debit on a
 * receivable, a credit on a payable). An entry that brings its own money (a
 * receipt `against` an invoice, its other line on the bank) has no such line
 * and is not checked here. Refuses with INSUFFICIENT_ON_ACCOUNT; nothing is
 * posted, and the approval stays unused.
 */
export async function assertSettlementCovered(fyo: Fyo, doc: Doc) {
  if (doc.schemaName !== JOURNAL_ENTRY) return;
  const lines = (doc.accounts as Doc[] | undefined) ?? [];
  const amount = (v: unknown) => units(moneyToString(v));
  const pairs = new Map<
    string,
    { party: string; account: string; schemaName: string }
  >();
  for (const l of lines) {
    if (!l.referenceName || !l.party) continue;
    const key = `${String(l.party)}\u0000${String(l.account)}\u0000${String(
      l.referenceType
    )}`;
    pairs.set(key, {
      party: l.party as string,
      account: l.account as string,
      schemaName: l.referenceType as string,
    });
  }
  for (const pair of pairs.values()) {
    const sales = pair.schemaName === 'SalesInvoice';
    let used = ZERO;
    for (const l of lines) {
      if (
        l.referenceName ||
        l.party !== pair.party ||
        l.account !== pair.account
      )
        continue;
      used += sales
        ? amount(l.debit) - amount(l.credit)
        : amount(l.credit) - amount(l.debit);
    }
    if (used <= ZERO) continue;
    const on = await onAccount(
      fyo,
      pair.party,
      pair.account,
      pair.schemaName,
      doc.name as string
    );
    if (used > on.available) {
      throw new AgentToolError(
        'BUSINESS_RULE_VIOLATION',
        `${String(doc.name)} settles from ${formatUnits(used)} on ${
          pair.party
        }'s account ${pair.account}, but only ${formatUnits(
          on.available > ZERO ? on.available : ZERO
        )} is there now: its ledger there ${
          sales ? 'owes' : 'is owed'
        } ${formatUnits(on.ledger)} against ${formatUnits(
          on.invoices
        )} outstanding on its invoices${
          on.drafts
            ? `, and other unposted settlement drafts take ${formatUnits(
                on.drafts
              )}`
            : ''
        }. The amount on account changed since it was drafted (e.g. an advance was cancelled). Nothing was posted; the approval is unused.`,
        {
          field: 'name',
          settlementCode: 'INSUFFICIENT_ON_ACCOUNT',
          account: pair.account,
          party: pair.party,
          available: formatUnits(on.available > ZERO ? on.available : ZERO),
          requested: formatUnits(used),
          ledgerBalance: formatUnits(on.ledger),
          invoicesOutstanding: formatUnits(on.invoices),
          draftSettlements: formatUnits(on.drafts),
        }
      );
    }
  }
}
