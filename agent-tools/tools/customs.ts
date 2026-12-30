/**
 * Issue 403: customs papers (Vietnam), as an agent enters them. All are drafts,
 * and post nothing: a person approves them (request_approval, "confirm"), and
 * then they stand. The entries that they name are drafted and posted as any.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { companyToday } from 'models/companyTimeZone';
import { withDbTransaction } from 'models/dbTransaction';
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_DECLARATION_LINE,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import { ModelNameEnum } from 'models/types';
import { listApprovalRecords } from '../approvals';
import { formatUnits, Units } from '../decimal';
import { AgentToolError, fieldError, toAgentToolError } from '../errors';
import { dateFromISO, ledgerDateToISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import type { CallHandle } from '../store';
import type { ReadTool, WriteOutcome, WriteTool } from '../types';
import { customsToday } from '../vat/customs';
import { customsIssues } from '../vat/customsIssues';
import type { Place } from '../vat/customsRecords';
import { filedReturns } from '../vat/filedReturns';
import { resolveParty } from './journal';

type Raw = Record<string, unknown>;
const text = (v: unknown) => String(v ?? '').trim();
const NOTHING = 'Nothing was drafted or changed.';

const dong = (description: string) =>
  s.string({
    max: 15,
    pattern: /^\d+$/,
    patternHint: 'must be whole đồng, digits only, e.g. "33000000"',
    description,
  });
const optionalDong = (description: string) => s.optional(dong(description));

const slipFields = {
  slipNo: s.string({
    max: 60,
    description: "The payment slip's number, as printed.",
  }),
  date: s.date(
    "The day on the slip: its VAT is deducted in that day's period, or the declaration's if that is later."
  ),
  vat: dong('VAT paid with this slip. "0" if none.'),
  duty: optionalDong('Import duty paid with it, if the slip says.'),
  otherTaxes: optionalDong('Other taxes paid with it, if the slip says.'),
  paidBy: s.string({
    max: 200,
    description:
      'The journal entry that paid it (Dr 33312, Cr the bank), e.g. "JV-1015". It can be a draft now, but has to be posted before the papers are approved.',
  }),
};
const goodsLine = s.object({
  goods: s.string({ max: 500, description: 'What was imported.' }),
  customsValue: dong('The customs value in đồng, from the declaration.'),
  duty: optionalDong('Import duty. Leave it out if the paper says none.'),
  otherTaxes: optionalDong(
    'Excise, environmental and other taxes but VAT. Leave out if none.'
  ),
  vat: dong('VAT at import. "0" if none.'),
  bill: s.optional(
    s.string({
      max: 200,
      description:
        "The supplier's bill in Pacioli that has these goods, e.g. \"PINV-1001\", so that they aren't counted twice. Leave it out if it isn't entered yet: then say so to the Human.",
    })
  ),
  billLine: s.optional(
    s.int({
      min: 1,
      max: 10000,
      description:
        "The bill's line that has them (1 = first line). Needed with `bill` when it has more than one line.",
    })
  ),
  billShare: s.optional(
    s.string({
      max: 20,
      pattern: /^\d{1,15}(\.\d{1,4})?$/,
      isAmount: true,
      patternHint: 'must be an amount such as "1200.50"',
      description:
        "How much of that line's amount, in the bill's currency, before tax and before a discount, came with this declaration. Left out: the whole line.",
    })
  ),
});

const declarationInput = s.object({
  ...writeFields,
  declaration: s.optional(
    s.string({
      max: 200,
      description:
        'To change a draft: its `name`. All of it is replaced by what you give, with its booking and slips. Leave it out for a new one.',
    })
  ),
  declarationNo: s.string({
    pattern: /^\d{12}$/,
    patternHint: 'must be the 12 digits of the declaration',
    description: 'The number of the customs declaration, 12 digits.',
  }),
  date: s.date('The day it was registered.'),
  party: s.string({
    max: 200,
    description: 'The foreign supplier: name in Pacioli, or tax code.',
  }),
  goods: s.array(goodsLine, { min: 1, max: 200 }),
  entry: s.optional(
    s.string({
      max: 200,
      description:
        'The journal entry that puts the VAT on 1331 or 1332 (Dr 1331, Cr 33312). It can be one that is in the books already: nothing is posted again.',
    })
  ),
  slips: s.optional(
    s.array(s.object(slipFields), {
      max: 50,
      description: 'The payment slips that are there already.',
    })
  ),
});
const bookingInput = s.object({
  ...writeFields,
  declaration: s.string({
    max: 200,
    description: 'An approved declaration: its number, or its `name`.',
  }),
  entry: s.string({
    max: 200,
    description:
      'The journal entry that puts its VAT on 1331 or 1332 (Dr 1331, Cr 33312).',
  }),
});
const slipInput = s.object({
  ...writeFields,
  slip: s.optional(
    s.string({
      max: 200,
      description: 'To change a draft slip: its `name`.',
    })
  ),
  declaration: s.string({
    max: 200,
    description: 'An approved declaration: its number, or its `name`.',
  }),
  ...slipFields,
});

function assertVietnam(fyo: Fyo) {
  if (!fyo.schemaMap[CUSTOMS_DECLARATION])
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Customs papers are for companies in Vietnam. ${NOTHING}`,
      { reason: 'VIETNAM_ONLY' }
    );
}

const refuse = (
  code: 'CONFLICT' | 'BUSINESS_RULE_VIOLATION',
  reason: string,
  field: string,
  message: string,
  more: Raw = {}
) =>
  new AgentToolError(code, `${message} ${NOTHING}`, { reason, field, ...more });

const rawOf = async (fyo: Fyo, schemaName: string, filters: Raw) =>
  (await fyo.db.getAllRaw(schemaName, {
    fields: Object.values(fyo.db.fieldMap[schemaName])
      .filter((f) => f.fieldtype !== 'Table' && !f.computed)
      .map((f) => f.fieldname),
    filters: filters as never,
  })) as Raw[];

/** Entries that can still be posted, or are: a cancelled one names nothing. */
async function assertEntry(fyo: Fyo, name: string, field: string) {
  const [e] = await rawOf(fyo, ModelNameEnum.JournalEntry, { name });
  if (!e)
    throw fieldError(field, `there is no journal entry "${name}"`, 'NOT_FOUND');
  if (e.cancelled)
    throw refuse(
      'BUSINESS_RULE_VIOLATION',
      'ENTRY_CANCELLED',
      field,
      `${name} was cancelled. Name the one that took its place.`
    );
}

/** The declarations with this number, or name; cancelled ones by name only. */
async function findDeclaration(fyo: Fyo, value: string) {
  const v = value.trim();
  const byNo = (
    await rawOf(fyo, CUSTOMS_DECLARATION, { declarationNo: v })
  ).filter((d) => !d.cancelled);
  return (
    byNo.find((d) => d.submitted) ??
    byNo[0] ??
    (await rawOf(fyo, CUSTOMS_DECLARATION, { name: v }))[0]
  );
}

/** A later booking or slip is for one that was approved. */
async function approvedDeclaration(fyo: Fyo, value: string) {
  const d = await findDeclaration(fyo, value);
  if (!d)
    throw fieldError(
      'declaration',
      `there is no customs declaration "${value}" (list_customs_declarations)`,
      'NOT_FOUND'
    );
  if (d.cancelled)
    throw refuse(
      'BUSINESS_RULE_VIOLATION',
      'DECLARATION_CANCELLED',
      'declaration',
      `Customs declaration ${text(d.declarationNo)} was cancelled.`
    );
  if (!d.submitted)
    throw refuse(
      'BUSINESS_RULE_VIOLATION',
      'DECLARATION_IS_DRAFT',
      'declaration',
      `Customs declaration ${text(
        d.declarationNo
      )} isn't approved yet. Its entry and slips are approved with it: give them in draft_customs_declaration { declaration: "${text(
        d.name
      )}", entry, slips }.`,
      { declaration: text(d.name) }
    );
  return d;
}

/** The line of the supplier's bill, as its row in the books. */
async function billLineOf(
  fyo: Fyo,
  g: { bill?: string; billLine?: number; billShare?: string },
  at: string
): Promise<Raw> {
  if (!g.bill) {
    const lone = g.billLine !== undefined ? 'billLine' : 'billShare';
    if (g[lone] !== undefined)
      throw fieldError(`${at}.${lone}`, 'is given without a bill');
    return {};
  }
  const lines = (
    await rawOf(fyo, ModelNameEnum.PurchaseInvoiceItem, { parent: g.bill })
  ).sort((a, b) => Number(a.idx) - Number(b.idx));
  if (!lines.length)
    throw fieldError(
      `${at}.bill`,
      `there is no purchase invoice "${g.bill}"`,
      'NOT_FOUND'
    );
  if (g.billLine === undefined && lines.length > 1)
    throw fieldError(
      `${at}.billLine`,
      `${g.bill} has ${lines.length} lines: say which one has these goods`
    );
  const line = lines[(g.billLine ?? 1) - 1];
  if (!line)
    throw fieldError(
      `${at}.billLine`,
      `${g.bill} has only ${lines.length} line(s)`
    );
  return {
    bill: g.bill,
    billLine: line.name,
    billShare:
      g.billShare ?? String(fyo.pesa(String(line.amount ?? 0)).round(4)),
  };
}

const slipValues = (
  slip: InferShape<typeof slipFields>,
  declaration: unknown
): Raw => ({
  slipNo: slip.slipNo.trim(),
  date: dateFromISO(slip.date),
  vat: slip.vat,
  duty: slip.duty,
  otherTaxes: slip.otherTaxes,
  paidBy: slip.paidBy.trim(),
  declaration,
});

async function newDraft(fyo: Fyo, schemaName: string, values: Raw) {
  const doc = fyo.doc.getNewDoc(schemaName, values as never);
  await doc.sync();
  return doc;
}

/** What a record's own rules refuse, in their words. */
async function written<T>(fyo: Fyo, write: () => Promise<T>): Promise<T> {
  try {
    return await withDbTransaction(fyo, write);
  } catch (error) {
    throw toAgentToolError(error);
  }
}

const goodsView = (g: Raw) => ({
  goods: text(g.goods),
  customsValue: text(g.customsValue),
  duty: text(g.duty) || null,
  otherTaxes: text(g.otherTaxes) || null,
  vat: text(g.vat),
  bill: text(g.bill) || null,
  billShare: text(g.billShare) || null,
});
const slipView = (x: Raw) => ({
  name: text(x.name),
  slipNo: text(x.slipNo),
  date: ledgerDateToISO(x.date),
  vat: text(x.vat),
  duty: text(x.duty) || null,
  otherTaxes: text(x.otherTaxes) || null,
  paidBy: text(x.paidBy),
  status: x.submitted ? 'approved' : 'draft',
});

/** A declaration with its papers as stored, but for the cancelled ones. */
async function declarationView(fyo: Fyo, d: Raw) {
  const its = { declaration: text(d.name), cancelled: false };
  const [goods, [booking], slips] = await Promise.all([
    rawOf(fyo, CUSTOMS_DECLARATION_LINE, { parent: text(d.name) }),
    rawOf(fyo, CUSTOMS_BOOKING, its),
    rawOf(fyo, CUSTOMS_SLIP, its),
  ]);
  return {
    name: text(d.name),
    declarationNo: text(d.declarationNo),
    date: ledgerDateToISO(d.date),
    party: text(d.party),
    status: d.cancelled ? 'cancelled' : d.submitted ? 'approved' : 'draft',
    goods: goods
      .sort((a, b) => Number(a.idx) - Number(b.idx))
      .map((g) => goodsView(g)),
    booking: booking
      ? {
          name: text(booking.name),
          entry: text(booking.entry),
          status: booking.submitted ? 'approved' : 'draft',
        }
      : null,
    slips: slips
      .map(slipView)
      .sort((a, b) => ((a.date ?? '') < (b.date ?? '') ? -1 : 1)),
  };
}

const toApprove = (schemaName: string, name: string) => ({
  schemaName,
  name,
  action: 'confirm' as const,
});

/** The entries that these papers name and that nobody has posted yet. */
async function entriesToPost(fyo: Fyo, names: (string | null | undefined)[]) {
  const all = [...new Set(names.filter((n): n is string => !!n))];
  if (!all.length) return [];
  return (await rawOf(fyo, ModelNameEnum.JournalEntry, { name: ['in', all] }))
    .filter((e) => !e.submitted)
    .map((e) => ({ schemaName: ModelNameEnum.JournalEntry, name: e.name }));
}

export const draftCustomsDeclarationTool: WriteTool = {
  name: 'draft_customs_declaration',
  kind: 'write',
  description:
    "Vietnam (issue 403): DRAFT the papers of one import: the customs declaration, the journal entry that booked its VAT (`entry`) and its payment slips. They post nothing. Once approved, the VAT return takes the import from them: the VAT on [24a] in the period of the slip's day, the value on [23a]. Draft the entries first, with create_draft_journal_entry (Dr 1331 or 1332, Cr 33312 for the VAT; Dr 33312, Cr the bank for the payment), unless they are in the books already: then name those, and post nothing again. The entry has to put all of the paper's VAT, the sum of the goods' `vat`, on 1331 or 1332: with less, none of it is on the return (IMPORT_WAITS_FOR_ENTRY). Copy every amount from the paper; ask the Human where you can't read it, and never work one out. What isn't there yet comes later: draft_customs_booking, draft_customs_slip. To change a draft, give its `declaration`; a request for approval that is open is then stale, so ask again. To take a draft away: discard_draft. Then: the entries in `postFirst` are approved and posted, then request_approval with `approve`. Only a person can approve customs papers, and then they stand: there is no submit_document for them. To correct approved papers, request_approval with action \"cancel\": once a person approves it, they are cancelled, a declaration with its booking and slips, and nothing follows (no cancel_document). The journal entries stay; draft the papers again and name them.",
  input: declarationInput,
  async run(
    { fyo },
    input: InferShape<typeof declarationInput.shape>,
    call: CallHandle
  ): Promise<WriteOutcome> {
    assertVietnam(fyo);
    const answer = async (name: string) => {
      const [d] = await rawOf(fyo, CUSTOMS_DECLARATION, { name });
      const declaration = await declarationView(fyo, d);
      return {
        result: {
          declaration,
          postFirst: await entriesToPost(fyo, [
            declaration.booking?.entry,
            ...declaration.slips.map((x) => x.paidBy),
          ]),
          approve: toApprove(CUSTOMS_DECLARATION, name),
        },
        reference: { schemaName: CUSTOMS_DECLARATION, name },
      };
    };
    // Run again after an interruption: its own draft.
    if (
      call.reference?.schemaName === CUSTOMS_DECLARATION &&
      (await fyo.db.exists(CUSTOMS_DECLARATION, call.reference.name))
    )
      return answer(call.reference.name);

    const before = input.declaration
      ? (await rawOf(fyo, CUSTOMS_DECLARATION, { name: input.declaration }))[0]
      : null;
    if (input.declaration && !before)
      throw fieldError(
        'declaration',
        `there is no customs declaration "${input.declaration}" (list_customs_declarations gives the \`name\`)`,
        'NOT_FOUND'
      );
    if (before?.submitted || before?.cancelled)
      throw refuse(
        'CONFLICT',
        'DECLARATION_NOT_DRAFT',
        'declaration',
        before.cancelled
          ? `Customs declaration ${text(before.declarationNo)} was cancelled.`
          : `Customs declaration ${text(
              before.declarationNo
            )} is approved, and stays as it is. A later entry or slip: draft_customs_booking, draft_customs_slip. A mistake: ask for approval to cancel it, then enter it again.`
      );
    const same = (
      await rawOf(fyo, CUSTOMS_DECLARATION, {
        declarationNo: input.declarationNo,
      })
    ).find((d) => !d.cancelled && d.name !== before?.name);
    if (same)
      throw refuse(
        'CONFLICT',
        'DECLARATION_ENTERED',
        'declarationNo',
        `Customs declaration ${input.declarationNo} is entered already${
          same.submitted
            ? ' and approved.'
            : ` as a draft. Change that one with \`declaration: "${text(
                same.name
              )}"\`.`
        }`,
        { declaration: text(same.name) }
      );
    const party = await resolveParty(fyo, input.party);
    if (!party.ok) throw fieldError('party', party.message, 'NOT_FOUND');
    const rows: Raw[] = [];
    for (const [k, g] of input.goods.entries())
      rows.push({
        goods: g.goods.trim(),
        customsValue: g.customsValue,
        duty: g.duty,
        otherTaxes: g.otherTaxes,
        vat: g.vat,
        ...(await billLineOf(fyo, g, `goods[${k}]`)),
      });
    if (input.entry) await assertEntry(fyo, input.entry, 'entry');
    const slips = input.slips ?? [];
    for (const [k, x] of slips.entries()) {
      if (slips.findIndex((y) => y.slipNo.trim() === x.slipNo.trim()) !== k)
        throw fieldError(`slips[${k}].slipNo`, 'is given twice');
      await assertEntry(fyo, x.paidBy.trim(), `slips[${k}].paidBy`);
    }

    const values = {
      declarationNo: input.declarationNo,
      date: dateFromISO(input.date),
      party: party.name,
      rows,
    };
    const name = await written(fyo, async () => {
      let doc: Doc;
      if (before) {
        for (const schemaName of [CUSTOMS_SLIP, CUSTOMS_BOOKING])
          for (const { name } of await rawOf(fyo, schemaName, {
            declaration: text(before.name),
          }))
            await (await fyo.doc.getDoc(schemaName, text(name))).delete();
        doc = await fyo.doc.getDoc(CUSTOMS_DECLARATION, text(before.name), {
          skipDocumentCache: true,
        });
        // Setting a table adds to it.
        doc.rows = [];
        await doc.setMultiple(values as never);
        await doc.sync();
      } else doc = await newDraft(fyo, CUSTOMS_DECLARATION, values);
      if (input.entry)
        await newDraft(fyo, CUSTOMS_BOOKING, {
          declaration: doc.name,
          entry: input.entry,
        });
      for (const x of slips)
        await newDraft(fyo, CUSTOMS_SLIP, slipValues(x, doc.name));
      await call.attach(CUSTOMS_DECLARATION, text(doc.name));
      return text(doc.name);
    });
    return answer(name);
  },
};

export const draftCustomsBookingTool: WriteTool = {
  name: 'draft_customs_booking',
  kind: 'write',
  description:
    'Vietnam (issue 403): DRAFT which journal entry booked the VAT of an APPROVED customs declaration, when it was approved without one (IMPORT_WAITS_FOR_ENTRY), or its entry was cancelled and made again (cancel the old booking first). The entry itself comes from create_draft_journal_entry (Dr 1331 or 1332, Cr 33312). For a declaration that is still a draft, give `entry` in draft_customs_declaration instead. Posts nothing. Then: the entry is approved and posted, then request_approval with `approve`; only a person can approve it.',
  input: bookingInput,
  async run(
    { fyo },
    input: InferShape<typeof bookingInput.shape>,
    call: CallHandle
  ): Promise<WriteOutcome> {
    assertVietnam(fyo);
    const answer = async (name: string) => {
      const [b] = await rawOf(fyo, CUSTOMS_BOOKING, { name });
      return {
        result: {
          booking: {
            name,
            declaration: text(b.declaration),
            entry: text(b.entry),
            status: b.submitted ? 'approved' : 'draft',
          },
          postFirst: await entriesToPost(fyo, [text(b.entry)]),
          approve: toApprove(CUSTOMS_BOOKING, name),
        },
        reference: { schemaName: CUSTOMS_BOOKING, name },
      };
    };
    if (
      call.reference?.schemaName === CUSTOMS_BOOKING &&
      (await fyo.db.exists(CUSTOMS_BOOKING, call.reference.name))
    )
      return answer(call.reference.name);
    const d = await approvedDeclaration(fyo, input.declaration);
    await assertEntry(fyo, input.entry, 'entry');
    const [other] = await rawOf(fyo, CUSTOMS_BOOKING, {
      declaration: text(d.name),
      cancelled: false,
    });
    if (other)
      throw refuse(
        'CONFLICT',
        'DECLARATION_BOOKED',
        'declaration',
        `Customs declaration ${text(
          d.declarationNo
        )} has its entry already, ${text(other.entry)}${
          other.submitted
            ? `. If that is wrong, ask for approval to cancel the booking ${text(
                other.name
              )} first.`
            : `, as a draft. To change it, discard the booking ${text(
                other.name
              )} (discard_draft) first.`
        }`,
        { booking: text(other.name) }
      );
    const name = await written(fyo, async () => {
      const doc = await newDraft(fyo, CUSTOMS_BOOKING, {
        declaration: d.name,
        entry: input.entry,
      });
      await call.attach(CUSTOMS_BOOKING, text(doc.name));
      return text(doc.name);
    });
    return answer(name);
  },
};

export const draftCustomsSlipTool: WriteTool = {
  name: 'draft_customs_slip',
  kind: 'write',
  description:
    "Vietnam (issue 403): DRAFT a payment slip of an APPROVED customs declaration, when VAT was paid after it was approved (IMPORT_WAITS_FOR_SLIP). The payment itself comes from create_draft_journal_entry (Dr 33312, Cr the bank); name it in `paidBy`. For a declaration that is still a draft, give the slip in `slips` of draft_customs_declaration instead. To change a draft slip, give its `slip`. Posts nothing. Then: the payment is approved and posted, then request_approval with `approve`; only a person can approve it. The VAT is then on the return of the slip's day.",
  input: slipInput,
  async run(
    { fyo },
    input: InferShape<typeof slipInput.shape>,
    call: CallHandle
  ): Promise<WriteOutcome> {
    assertVietnam(fyo);
    const answer = async (name: string) => {
      const [x] = await rawOf(fyo, CUSTOMS_SLIP, { name });
      return {
        result: {
          slip: { ...slipView(x), declaration: text(x.declaration) },
          postFirst: await entriesToPost(fyo, [text(x.paidBy)]),
          approve: toApprove(CUSTOMS_SLIP, name),
        },
        reference: { schemaName: CUSTOMS_SLIP, name },
      };
    };
    if (
      call.reference?.schemaName === CUSTOMS_SLIP &&
      (await fyo.db.exists(CUSTOMS_SLIP, call.reference.name))
    )
      return answer(call.reference.name);
    const d = await approvedDeclaration(fyo, input.declaration);
    const before = input.slip
      ? (await rawOf(fyo, CUSTOMS_SLIP, { name: input.slip }))[0]
      : null;
    if (input.slip && !before)
      throw fieldError('slip', `there is no slip "${input.slip}"`, 'NOT_FOUND');
    if (before?.submitted || before?.cancelled)
      throw refuse(
        'CONFLICT',
        'SLIP_NOT_DRAFT',
        'slip',
        `Slip ${text(before.slipNo)} is ${
          before.cancelled
            ? 'cancelled.'
            : 'approved, and stays as it is. A mistake: ask for approval to cancel it, then enter it again.'
        }`
      );
    const same = (
      await rawOf(fyo, CUSTOMS_SLIP, {
        declaration: text(d.name),
        cancelled: false,
      })
    ).find(
      (x) => text(x.slipNo) === input.slipNo.trim() && x.name !== before?.name
    );
    if (same)
      throw refuse(
        'CONFLICT',
        'SLIP_ENTERED',
        'slipNo',
        `Slip ${input.slipNo.trim()} of customs declaration ${text(
          d.declarationNo
        )} is entered already${
          same.submitted
            ? ' and approved.'
            : ` as a draft. Change that one with \`slip: "${text(
                same.name
              )}"\`.`
        }`,
        { slip: text(same.name) }
      );
    await assertEntry(fyo, input.paidBy.trim(), 'paidBy');
    const values = slipValues(input, d.name);
    const name = await written(fyo, async () => {
      let doc: Doc;
      if (before) {
        doc = await fyo.doc.getDoc(CUSTOMS_SLIP, text(before.name), {
          skipDocumentCache: true,
        });
        await doc.setMultiple(values as never);
        await doc.sync();
      } else doc = await newDraft(fyo, CUSTOMS_SLIP, values);
      await call.attach(CUSTOMS_SLIP, text(doc.name));
      return text(doc.name);
    });
    return answer(name);
  },
};

const dongOf = (x: Units) => formatUnits(x).replace(/\.0+$/, '');
/** Where a slip's VAT is, and on whose return. */
function placeView(place: Place): { state: string; onReturn?: string } {
  if ('on' in place) return { state: 'on', onReturn: place.on };
  if ('none' in place) return { state: place.none };
  return 'asks' in place
    ? { state: 'asks', onReturn: place.asks }
    : { state: 'unsaid', onReturn: place.unsaid };
}

const listInput = s.object({
  fromDate: s.optional(s.date('Declarations registered on or after this day.')),
  toDate: s.optional(s.date('Declarations registered up to this day.')),
  declaration: s.optional(
    s.string({ max: 200, description: 'One: its number, or its `name`.' })
  ),
});

export const listCustomsDeclarationsTool: ReadTool = {
  name: 'list_customs_declarations',
  kind: 'read',
  description:
    "Vietnam (issue 403): the customs declarations with their goods, booking and payment slips, drafts too, the newest first. `openApprovals`: requests that a person has still to decide. `returns` (of approved ones) has each slip, with `state`: `on`, its VAT is on the return `onReturn`; `due`, the return of its `period` is due and isn't recorded as filed; `left`, the filed return left it out; `asks` or `unsaid`, the filed return `onReturn` doesn't tell, so the owner has to say it on the VAT return page: never pick the slips yourself. `rest` is what of the VAT is on no return. `missing` has the codes of get_vat_return's `issues` about it; `issues` has their words. Cancelled ones only by `declaration`.",
  input: listInput,
  async run({ fyo }, input: InferShape<typeof listInput.shape>) {
    if (!fyo.schemaMap[CUSTOMS_DECLARATION])
      return { declarations: [], issues: [] };
    const one = input.declaration
      ? await findDeclaration(fyo, input.declaration)
      : null;
    if (input.declaration && !one)
      throw fieldError(
        'declaration',
        `there is no customs declaration "${input.declaration}"`,
        'NOT_FOUND'
      );
    const all = one
      ? [one]
      : await rawOf(fyo, CUSTOMS_DECLARATION, { cancelled: false });
    const dayOf = (d: Raw) => ledgerDateToISO(d.date) ?? '';
    const asked = all
      .filter(
        (d) =>
          (!input.fromDate || dayOf(d) >= input.fromDate) &&
          (!input.toDate || dayOf(d) <= input.toDate)
      )
      .sort(
        (a, b) =>
          dayOf(b).localeCompare(dayOf(a)) || Number(b.name) - Number(a.name)
      );
    const customs = await customsToday(fyo, (await filedReturns(fyo)).all);
    const numbers = new Set(asked.map((d) => text(d.declarationNo)));
    const issues = customs
      ? customsIssues(customs, {
          to: await companyToday(fyo),
          recorded: false,
        }).filter((i) => i.declarations.some((n) => numbers.has(n)))
      : [];
    const pending = (
      await Promise.all(
        [CUSTOMS_DECLARATION, CUSTOMS_BOOKING, CUSTOMS_SLIP].map((schemaName) =>
          listApprovalRecords(fyo, { schemaName, status: 'pending' })
        )
      )
    ).flat();
    const declarations = [];
    for (const d of asked) {
      const view = await declarationView(fyo, d);
      const its = new Set([
        `${CUSTOMS_DECLARATION}/${view.name}`,
        ...(view.booking ? [`${CUSTOMS_BOOKING}/${view.booking.name}`] : []),
        ...view.slips.map((x) => `${CUSTOMS_SLIP}/${x.name}`),
      ]);
      declarations.push({
        ...view,
        openApprovals: pending
          .filter((a) => its.has(`${a.schemaName}/${a.name}`))
          .map(({ id, schemaName, name, action }) => ({
            id,
            schemaName,
            name,
            action,
          })),
        returns: (customs?.slips ?? [])
          .filter((x) => x.declaration.name === view.name)
          .map((x) => ({
            slipNo: x.slipNo,
            period: x.period,
            vat: dongOf(x.vat),
            rest: 'on' in x.place ? '0' : dongOf(x.rest),
            ...placeView(x.place),
          })),
        missing: d.submitted
          ? [
              ...new Set(
                issues
                  .filter((i) => i.declarations.includes(view.declarationNo))
                  .map((i) => i.code)
              ),
            ]
          : [],
      });
    }
    return {
      declarations,
      issues: issues.map(({ code, message, declarations: of }) => ({
        code,
        message,
        declarations: of,
      })),
    };
  },
};
