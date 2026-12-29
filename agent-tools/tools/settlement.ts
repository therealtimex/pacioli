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
 * company-currency invoices.
 *
 * Issue 317: with `refund` it ties a refund already posted on account to one
 * credit or debit note (`draftTie`): the same two lines with the sides
 * turned, and the refund linked. What makes a tie is the core's to judge
 * (JournalEntry/journalRefunds.ts), at the save and again at posting.
 */
import { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isForeignCurrencyDoc } from 'models/baseModels/Invoice/foreignInvoice';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  isRefundProblem,
  postedRefund,
  RefundRef,
} from 'models/baseModels/JournalEntry/journalRefunds';
import { dateToISO, moneyToString } from '../money';
import { Units, ZERO, formatUnits, parseUnits } from '../decimal';
import {
  AgentToolError,
  FieldIssue,
  JOURNAL_REFERENCE_CODES,
  validationError,
} from '../errors';
import {
  noteAmountIssue,
  noteForeign,
  noteNeedsRefund,
  noteNothingLeft,
  noteNotPosted,
  noteOwes,
  withheldTaxWords,
} from '../noteRefusals';
import { refundChecks, refundWarnings } from '../refunds';
import type { CallHandle } from '../store';
import {
  JOURNAL_ENTRY,
  loadDoc,
  loadRaw,
  serializeJournalEntry,
} from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { moneyTooPrecise } from '../paymentPrecision';
import { requireRoundOffAccount, withCountsAsPaid } from '../countsAsPaid';
import { withForeignPaidBefore } from '../foreignPaidBefore';
import { withHeldTaxNotes } from '../heldTaxNotes';
import { atMostHalfAUnit } from 'models/baseModels/Invoice/heldTax';
import {
  paysInFull,
  wholeAmountsFor,
} from 'models/baseModels/Payment/paidInFull';
import { WriteTool } from '../types';
import { DraftLine, createDraftJournalEntry } from './imports';
import { resolveParty } from './journal';
import { remarkPair } from 'utils/remarks';
import type { Money } from 'pesa';
import { REMARK_WORDS } from 'utils/remarkWords';

const INVOICE_SCHEMAS = ['SalesInvoice', 'PurchaseInvoice'] as const;

const input = s.object({
  ...writeFields,
  party: s.string({
    max: 200,
    description:
      'The party whose invoices are settled, by name or tax code (MST).',
  }),
  date: s.optional(
    s.date(
      "Date of the settlement entry, YYYY-MM-DD. Required, except with `refund`: then the default is the later of the note's and the refund's dates, and it can't be before either (JOURNAL_REFUND_DATE)."
    )
  ),
  refund: s.optional(
    s.object(
      {
        // A literal, not helpers.ts's constant: this is read while the module
        // loads, and in one order the constant isn't set yet (as printModel.ts).
        schemaName: s.enum(
          ['Payment', 'JournalEntry'] as const,
          'What the refund was posted as.'
        ),
        name: s.string({
          max: 200,
          description: 'The posted refund, e.g. "PAY-1004".',
        }),
      },
      'Issue 317: a refund already posted on account, to tie to one credit or debit note. `invoices` then holds exactly that note, and no money moves.'
    )
  ),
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
            "How much of it to settle; default its whole outstanding. With `refund`: how much of the refund was for the note, above zero; default the smaller of what the note still owes and what of the refund isn't tied yet. No finer than the company currency (issue 275), unless it is exactly the whole outstanding. Less than the outstanding only when partial payments are enabled.",
        })
      ),
    }),
    {
      min: 1,
      max: 200,
      description:
        'The posted invoices to settle; with `refund`, the one credit or debit note.',
    }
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
export async function onAccount(
  fyo: Fyo,
  party: string,
  account: string,
  schemaName: string,
  /** Entries whose own lines are not counted as another draft. */
  ...exclude: string[]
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
  const roundOff = String(
    fyo.singles.AccountingSettings?.roundOffAccount ?? ''
  );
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
    if (!l.referenceName || !open.has(l.parent) || exclude.includes(l.parent))
      continue;
    drafts += sales ? units(l.credit) : units(l.debit);
  }
  // Issue 420: what a draft leaves to rounding isn't taken from the account.
  if (open.size && roundOff)
    for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'debit', 'credit'],
      filters: { account: roundOff, parent: ['in', [...open]] },
    })) as { parent: string; debit?: string; credit?: string }[])
      if (!exclude.includes(l.parent))
        drafts -= sales
          ? units(l.debit) - units(l.credit)
          : units(l.credit) - units(l.debit);

  return { ledger, invoices, drafts, available: invoices - ledger - drafts };
}

/**
 * Issue 420: what the invoices take from the account. As a call gives it for
 * an invoice. For the others exactly what is open, each one's nearest whole
 * amount or that of their total, whichever is there; else that of their total.
 * A fraction beside it on the account goes too, or it would stay for ever.
 */
export function fromAccount(
  fyo: Fyo,
  mine: { given: Units | null; outstanding: Units }[],
  available: Units
): Units {
  const given = mine.reduce((sum, x) => sum + (x.given ?? ZERO), ZERO);
  const open = mine
    .filter((x) => x.given === null)
    .map((x) => fyo.pesa(formatUnits(x.outstanding)));
  if (!open.length) return given;
  const total = open.reduce((sum, one) => sum.add(one), fyo.pesa(0));
  const nearest = (one: Money) => wholeAmountsFor(fyo, one)[0] ?? fyo.pesa(0);
  const each = open.reduce((sum, one) => sum.add(nearest(one)), fyo.pesa(0));
  const there = available > ZERO ? available : ZERO;
  const left = fyo.pesa(formatUnits(there - given));
  if (left.eq(each) || atMostHalfAUnit(fyo, left.sub(total))) return there;
  const together = nearest(total);
  const take = left.lt(together) && !left.lt(each) ? each : together;
  return given + units(moneyToString(take));
}

export const createDraftSettlementTool: WriteTool = {
  name: 'create_draft_settlement',
  kind: 'write',
  description:
    "Settle a party's posted invoices from an amount already on its account (an advance, a payment or receipt booked on account, a bank fee on the bank's supplier account), so the invoices show Paid. With `refund`, it ties a refund already posted on account to one credit or debit note: `invoices` holds that note, no money moves, and the note then shows Refunded with the refund's own number. A tie is refused when the refund isn't posted, is another party's or on another account, went the other way or moved no money, or has less left than asked (JOURNAL_REFUND_NOT_POSTED, _PARTY, _ACCOUNT, _DIRECTION, _LEFT), and when the note has nothing left or less than asked (NOTE_NOTHING_LEFT, NOTE_AMOUNT_TOO_HIGH, NOTE_PART_NOT_ALLOWED). Tie only a refund the owner says was for that note, never on a guess; `warnings` (TIE_MAY_BE_DEPOSIT, OTHER_REFUND_ON_ACCOUNT, OTHER_REFUND_NOT_POSTED, TIE_MOVES_TAX_LATER) go to the owner before request_approval. The refund can't be cancelled before its tie. Without `refund`, drafts a journal entry that moves no money and nets to zero on the party's receivable or payable account: one line on account, one line per invoice `against` it. Refused with BUSINESS_RULE_VIOLATION, details.settlementCode INSUFFICIENT_ON_ACCOUNT, when the party's ledger on the account does not hold that much beyond its invoices' outstanding (less other unposted settlement drafts): it never invents a credit. Company-currency invoices only; a credit or debit note needs `refund` (NOTE_NEEDS_REFUND). An invoice of an old file that is open by a fraction of a cent (177.87275) is paid in full by the nearest whole amount on account, and several such invoices by that of their total; the difference goes to the round-off account. If only such a rest is open (0.00275), it is settled without anything on account. The entry can then also move tax: show countsAsPaid.note to the owner before request_approval. The amount defaults to each invoice's outstanding; less only when partial payments are enabled. Posts nothing: request_approval or request_batch_approval, then submit; cancelling the entry reopens the invoices.",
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
    if (args.refund) return draftTie(fyo, args, args.refund, party.name, call);
    const { date } = args;
    if (!date)
      throw validationError([
        { field: 'date', message: 'is required without `refund`' },
      ]);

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
      /** As the call asked; null for all of it. */
      given: Units | null;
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
      // Issue 317: `isReturn` isn't stored; the invoice it returns is.
      if (row.returnAgainst) {
        issues.push(noteNeedsRefund(`${path}.name`, inv.schemaName, inv.name));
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
      // Issue 420: what an old file has open finer than the currency is paid
      // in full by the nearest whole amount.
      const open = fyo.pesa(formatUnits(outstanding));
      const given = inv.amount !== undefined ? units(inv.amount) : null;
      const full =
        given === null ||
        (given > ZERO && paysInFull(fyo, fyo.pesa(inv.amount!), open));
      const amount = full ? outstanding : given;
      if (amount <= ZERO) {
        add('.amount', 'must be more than 0');
        continue;
      }
      // Issue 275: nothing finer than the currency, which would leave the
      // invoice owing a fraction of its smallest unit; unless that is
      // exactly what it still owes.
      const tooPrecise =
        inv.amount !== undefined
          ? moneyTooPrecise(fyo, 'amount', inv.amount, open, inv.name)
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
        given,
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
      const on = await onAccount(fyo, party.name, account, schemaName);
      const settled = mine.reduce((sum, x) => sum + x.amount, ZERO);
      const total = fromAccount(fyo, mine, on.available);
      if (total > ZERO && total > on.available) {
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
      if (total !== ZERO)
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
      const rounding = settled - total;
      if (rounding !== ZERO)
        lines.push({
          account: requireRoundOffAccount(fyo),
          amount: sales ? rounding : -rounding,
        });
    }

    const name = await createDraftJournalEntry(fyo, {
      date,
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
        ...(await withCountsAsPaid(fyo, { schemaName: JOURNAL_ENTRY, name })),
        ...(await withForeignPaidBefore(fyo, {
          schemaName: JOURNAL_ENTRY,
          name,
        })),
        ...(await withHeldTaxNotes(fyo, { schemaName: JOURNAL_ENTRY, name })),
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
 * Issue 317: the entry that ties a posted refund to one credit or debit note.
 * It checks what the core checks, first, so the agent reads the whole answer
 * at once; the core has the last word when the draft is saved.
 */
async function draftTie(
  fyo: Fyo,
  args: Input,
  refund: RefundRef,
  party: string,
  call: CallHandle
) {
  if (args.invoices.length !== 1)
    throw validationError([
      {
        field: 'invoices',
        message:
          'with `refund`, give exactly one credit or debit note. A refund of two notes is tied by one call for each',
      },
    ]);
  const [{ schemaName, name, amount: given }] = args.invoices;
  const field = 'invoices[0].name';
  const refuse = (issue: FieldIssue) => validationError([issue]);
  const row = await loadRaw(fyo, schemaName, name);
  if (!row)
    throw refuse({ field, message: `${schemaName} "${name}" does not exist` });
  if (row.party !== party)
    throw refuse({
      field,
      message: `${name} is ${String(row.party)}'s, not ${party}'s`,
    });
  if (!row.returnAgainst)
    throw refuse({
      field,
      code: 'NOT_A_NOTE',
      message: `${name} is an invoice; \`refund\` ties a refund to a credit or debit note. To settle an invoice from the amount on account, leave \`refund\` out`,
      params: { invoice: name },
    });
  if (isForeignCurrencyDoc(fyo, row.currency))
    throw refuse(noteForeign(field, name));
  if (!row.submitted || row.cancelled)
    throw refuse(
      noteNotPosted(field, schemaName, name, Boolean(row.cancelled))
    );
  const owed = noteOwes(moneyToString(row.outstandingAmount));
  if (!owed)
    throw refuse(
      await noteNothingLeft(
        fyo,
        field,
        schemaName,
        name,
        String(row.returnAgainst)
      )
    );

  const sales = schemaName === 'SalesInvoice';
  const account = String(row.account);
  const posted = await postedRefund(fyo, refund, { account, party, sales });
  if (isRefundProblem(posted)) throw refundRefused(posted.code, posted.message);
  const left = units(moneyToString(posted.left));
  if (left <= ZERO)
    throw refundRefused(
      'JOURNAL_REFUND_LEFT',
      `nothing of ${refund.name} is left to tie.`
    );

  const amount = given !== undefined ? units(given) : owed < left ? owed : left;
  const amountField = 'invoices[0].amount';
  if (amount <= ZERO)
    throw refuse({ field: amountField, message: 'must be more than 0' });
  const tooPrecise =
    given !== undefined
      ? moneyTooPrecise(fyo, 'amount', given, fyo.pesa(formatUnits(owed)), name)
      : null;
  if (tooPrecise) throw refuse({ ...tooPrecise, field: amountField });
  if (amount > left)
    throw refundRefused(
      'JOURNAL_REFUND_LEFT',
      `only ${formatUnits(left)} of ${
        refund.name
      } isn't tied yet, less than ${formatUnits(amount)}.`
    );
  // A tie that takes all that is left of its refund may cover a part: that
  // money has moved already.
  const issue = await noteAmountIssue(
    fyo,
    { schemaName, name, party, owed },
    amount,
    { field: amountField, part: amount === left }
  );
  if (issue) throw refuse(issue);

  const noteDate = dateToISO(row.date) ?? '';
  const earliest = noteDate > posted.date ? noteDate : posted.date;
  const date = args.date ?? earliest;
  if (date < earliest)
    throw validationError([
      {
        field: 'date',
        code: 'JOURNAL_REFUND_DATE',
        message: `The tie can't be dated before ${
          date < noteDate ? `${name} (${noteDate})` : ''
        }${date < noteDate && date < posted.date ? ' or ' : ''}${
          date < posted.date ? `${refund.name} (${posted.date})` : ''
        }. Leave date out for ${earliest}.`,
      },
    ]);

  // A customer's refund stands on the account as a debit: the line on account
  // credits it, and the note's line debits what was owed back. A supplier's
  // is the reverse.
  const entry = await createDraftJournalEntry(fyo, {
    date,
    entryType: 'Journal Entry',
    referenceNumber: args.referenceNumber ?? null,
    referenceDate: null,
    ...(args.userRemark != null
      ? { userRemark: args.userRemark }
      : remarkPair(fyo, (language) =>
          language === 'en'
            ? `${refund.name} was the refund of ${name}`
            : REMARK_WORDS.refundTie[language](refund.name, name)
        )),
    links: [{ linkedType: refund.schemaName, linkedName: refund.name }],
    lines: [
      { account, amount: sales ? -amount : amount, party },
      {
        account,
        amount: sales ? amount : -amount,
        party,
        against: { schemaName, name },
      },
    ],
  });
  await call.attach(JOURNAL_ENTRY, entry);
  const doc = await loadDoc(fyo, JOURNAL_ENTRY, entry, 'idempotencyKey');
  const warnings = refundWarnings(
    await refundChecks(fyo, { schemaName: JOURNAL_ENTRY, name: entry }),
    companyCurrency(fyo)
  );
  const tax =
    amount < owed ? await withheldTaxWords(fyo, schemaName, party) : null;
  if (tax) warnings.push({ code: 'REST_MAY_BE_WITHHELD_TAX', message: tax });
  return {
    result: {
      ...(await serializeJournalEntry(fyo, doc)),
      ties: {
        refund: { ...refund, date: posted.date },
        note: { schemaName, name },
        amount: formatUnits(amount),
        owedBack: formatUnits(owed),
        owedBackAfterPosting: formatUnits(owed - amount),
        refundLeft: formatUnits(left - amount),
      },
      ...(warnings.length ? { warnings } : {}),
    },
    reference: { schemaName: JOURNAL_ENTRY, name: entry },
  };
}

const refundRefused = (code: string, message: string) =>
  new AgentToolError(
    JOURNAL_REFERENCE_CODES[code] ?? 'BUSINESS_RULE_VIOLATION',
    `refund: ${message} Nothing was drafted.`,
    { field: 'refund', coreCode: code }
  );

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
