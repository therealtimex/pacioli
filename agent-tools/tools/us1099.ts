/**
 * Pacioli (#31, preview): US 1099 contractor totals.
 *
 * - `set_party_1099` marks a supplier as a 1099 payee: its form and box, and
 *   its TIN. The TIN is a secret input (`secretInputs`): the tool-call log
 *   keeps it masked and hashes it keyed (agent-tools/secretInputs.ts); the
 *   answer, the AuditRecord (Party1099Changed) and every error give its
 *   last four at most.
 * - `get_1099_totals` totals what each payee was paid in a calendar year,
 *   by payment date (reports/us/form1099.ts), with CSV.
 *
 * Pacioli does not file with the IRS or print the forms.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { withDbTransaction } from 'models/dbTransaction';
import {
  BOXES_1099,
  Form1099,
  payee1099Problem,
} from 'models/regionalModels/us/payee1099';
import {
  BOX_KEYS,
  Form1099Payee,
  Form1099Result,
  getForm1099Totals,
} from 'reports/us/form1099';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { maskSecret } from '../secretInputs';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';
import { csvLine } from './vnReports';

export async function requireUs(fyo: Fyo, field: string) {
  const country = (await fyo.getValue('AccountingSettings', 'country')) as
    | string
    | undefined;
  if (country !== 'United States') {
    throw fieldError(
      field,
      `1099 payees and totals are for US companies; this company is in ${
        country ?? 'an unknown country'
      }`,
      'BUSINESS_RULE_VIOLATION'
    );
  }
}

/** A party's 1099 fields as agents see them: the TIN as its last four. */
export function payee1099Of(doc: Doc) {
  const tin = (doc.tin as string) || null;
  return {
    is1099Payee: Boolean(doc.is1099Payee),
    form1099: (doc.form1099 as string) || null,
    box1099: (doc.box1099 as string) || null,
    tinLast4: tin ? tin.slice(-4) : null,
  };
}

/** What a 1099 change asks: the tool's input and the owner's alike. */
export interface Payee1099Change {
  is1099Payee: boolean;
  form?: Form1099;
  box?: string;
  /** A TIN (dashes and spaces dropped), null to remove it, or absent: keep. */
  tin?: string | null;
}

/**
 * task n99: the party's 1099 fields after `input`, checked as the agent's
 * tool always checked them (its words; the TIN never in a message), and
 * whether anything changes. Shared by set_party_1099 and the owner's form
 * (agent-tools/payee1099Owner.ts). Throws a field error (form, box, tin,
 * is1099Payee).
 */
export function nextPayee1099(doc: Doc, input: Payee1099Change) {
  const before = payee1099Of(doc);
  let tin = (doc.tin as string) || null;
  if (typeof input.tin === 'string') {
    tin = input.tin.replace(/[\s-]/g, '');
    if (!/^\d{9}$/.test(tin)) {
      throw fieldError(
        'tin',
        'a TIN is 9 digits (an SSN, EIN or ITIN; dashes and spaces are dropped)'
      );
    }
  } else if (input.tin === null) {
    tin = null;
  }
  const form = input.form ?? ((doc.form1099 as string) || null);
  let box = input.box ?? ((doc.box1099 as string) || null);
  // A new form without a box: the old box isn't the new form's.
  if (input.form && !input.box && box && !(box in BOXES_1099[input.form])) {
    box = null;
  }
  const problem = payee1099Problem({
    is1099Payee: input.is1099Payee,
    form1099: form,
    box1099: box,
    tin,
    role: (doc.role as string) || null,
  });
  if (problem) {
    throw fieldError(
      problem[0] === 'form1099'
        ? 'form'
        : problem[0] === 'box1099'
        ? 'box'
        : problem[0],
      problem[1]
    );
  }
  const after = {
    is1099Payee: input.is1099Payee,
    form1099: form,
    box1099: box,
    tinLast4: tin ? tin.slice(-4) : null,
  };
  const tinChanged = tin !== ((doc.tin as string) || null);
  const same =
    !tinChanged &&
    after.is1099Payee === before.is1099Payee &&
    after.form1099 === before.form1099 &&
    after.box1099 === before.box1099;
  return { before, after, tin, form, box, tinChanged, same };
}

const BOX_LIST = (Object.keys(BOXES_1099) as Form1099[])
  .map(
    (f) =>
      `${f}: ${Object.entries(BOXES_1099[f])
        .map(([b, label]) => `${b} (${label})`)
        .join(', ')}`
  )
  .join('; ');

const payeeInput = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: 'The supplier, by name.' }),
  is1099Payee: s.boolean(
    'true: the company reports this supplier on Form 1099 (then form and box are needed, given or already set). false: not a payee (form, box and TIN are kept).'
  ),
  form: s.optional(s.enum(['NEC', 'MISC'] as const, '1099-NEC or 1099-MISC.')),
  box: s.optional(
    s.enum(
      ['1a', '1', '2', '3', '6', '10'] as const,
      `The box on its form: ${BOX_LIST}.`
    )
  ),
  tin: s.optional(
    s.nullable(
      s.string({
        max: 20,
        description:
          "The payee's TIN (SSN, EIN or ITIN), 9 digits; dashes and spaces are dropped. A secret: kept masked in the tool-call log, and no answer gives more than its last four. null: remove it.",
      })
    )
  ),
});

export const setParty1099: WriteTool = {
  name: 'set_party_1099',
  kind: 'write',
  description: `United States (#31, preview): mark an existing supplier (role Supplier or Both) as a 1099 payee or not, with its form and box (${BOX_LIST}; IRS instructions for Forms 1099-MISC and 1099-NEC, revision 12/2026) and its TIN (9 digits). The TIN is never returned: the answer, the AuditRecord (Party1099Changed) and the tool-call log give only its last four. Master data: no approval. Returns the party's 1099 fields (tinLast4), before, after, changed and the auditRecord. US companies only (BUSINESS_RULE_VIOLATION otherwise).`,
  input: payeeInput,
  secretInputs: ['tin'],
  async run(ctx, input: InferShape<typeof payeeInput.shape>, call) {
    const { fyo } = ctx;
    await requireUs(fyo, 'party');
    const doc = await loadDoc(fyo, 'Party', input.party, 'party');
    const before = payee1099Of(doc);
    if (
      call.reference?.schemaName === 'Party' &&
      call.reference.name === input.party
    ) {
      const auditRecord = configAuditName(call.key, input.party);
      if (await fyo.db.exists('AuditRecord', auditRecord)) {
        return {
          result: { party: input.party, ...before, auditRecord, resumed: true },
          reference: call.reference,
        };
      }
    }

    const { tin, form, box, after, tinChanged, same } = nextPayee1099(
      doc,
      input
    );
    if (same) {
      return {
        result: {
          party: input.party,
          ...after,
          before,
          after,
          changed: false,
          auditRecord: null,
        },
        reference: { schemaName: 'Party', name: input.party },
      };
    }

    const auditRecord = await withDbTransaction(fyo, async () => {
      await doc.set('is1099Payee', input.is1099Payee);
      await doc.set('form1099', form);
      await doc.set('box1099', box);
      await doc.set('tin', tin);
      try {
        await doc.sync();
      } catch (err) {
        // Only the core's own payee messages (payee1099.ts, which never
        // name the TIN) become field errors. Anything else is rethrown for
        // toAgentToolError: a database error's message is the query, and
        // returned or stored verbatim it would carry the TIN (agent-dev's
        // r71 review); there it is logged and the caller gets a fixed
        // message.
        const field =
          err instanceof ValidationError &&
          /^(tin|form1099|box1099|is1099Payee):/.exec(err.message)?.[1];
        if (!field) throw err;
        throw fieldError(field, (err as Error).message);
      }
      const record = await recordConfigAudit(fyo, {
        tool: 'set_party_1099',
        kind: 'Party1099Changed',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Party',
        targetName: input.party,
        before,
        after: { ...after, tinChanged },
      });
      await call.attach('Party', input.party);
      return record;
    });
    const saved = await loadDoc(fyo, 'Party', input.party, 'party');
    return {
      result: {
        party: input.party,
        ...payee1099Of(saved),
        before,
        after: payee1099Of(saved),
        changed: true,
        auditRecord,
      },
      reference: { schemaName: 'Party', name: input.party },
    };
  },
};

export const FORM_1099_CSV_COLUMNS = [
  'Party',
  'Form',
  'Box',
  'Box label',
  'TIN (last four)',
  'Total paid',
  'Threshold',
  'Reportable',
  'Payments',
  'Refunds',
  'Missing TIN',
];

function csvOf(r: Form1099Result): string {
  const line = (p: Form1099Payee, reportable: boolean) =>
    csvLine([
      p.party,
      `1099-${p.form}`,
      p.box,
      p.boxLabel,
      p.tinLast4 ? maskSecret(`00000${p.tinLast4}`) : '',
      p.total,
      p.threshold,
      reportable ? 'Y' : 'N',
      p.payments,
      p.refunds,
      p.missingTin ? 'Y' : 'N',
    ]);
  return (
    [
      csvLine(FORM_1099_CSV_COLUMNS),
      ...r.reportable.map((p) => line(p, true)),
      ...r.belowThreshold.map((p) => line(p, false)),
    ].join('\n') + '\n'
  );
}

const thresholdsInput = s.object(
  Object.fromEntries(
    BOX_KEYS.map((k) => [
      k,
      s.optional(
        s.money({
          description: `${k}: the threshold in dollars, e.g. "2000.00".`,
        })
      ),
    ])
  ),
  'Per box, in dollars: overrides the IRS table; required for each box in use for a year Pacioli has no table for.'
);

const totalsInput = s.object({
  year: s.int({
    min: 2000,
    max: 2100,
    description: 'The calendar year the payments were made in.',
  }),
  thresholds: s.optional(thresholdsInput),
  format: s.optional(
    s.enum(
      ['json', 'csv'] as const,
      '"json" (default). "csv": one row per payee in `csv` (the TIN as its last four), the reportable first.'
    )
  ),
});

export const get1099Totals: ReadTool = {
  name: 'get_1099_totals',
  kind: 'read',
  description: `United States (#31, preview): what the company paid each 1099 payee (set_party_1099) in a calendar year, by payment date, for Forms 1099-NEC and 1099-MISC. Counts posted payments' cash side (cancelled ones drop out; a refund from the payee is netted and listed in \`refunds\`) and journal entries that pay the payee through a Cash or Bank account: the payee's rows, debits less credits, less what the other parties' nets on the other side offset (each party netted first, so a party's own correction offsets nobody) (a reclass to or from another supplier isn't a payment; a payment netted against another supplier counts its net; a row without a party, such as withholding, offsets nothing, so it stays gross; #62); an entry without a Cash or Bank row (a contra) doesn't count; invoices never count, so a January payment for a December invoice counts in January's year. Card payments count too (the IRS has card processors report those on 1099-K; Pacioli's payment methods don't mark cards). \`reportable\`: payees whose total reaches their box's threshold; \`belowThreshold\`: the rest. Thresholds per box from the IRS instructions for Forms 1099-MISC and 1099-NEC (revision 12/2026) for 2026 (NEC 1a $2,000; MISC 1 $2,000, 2 $10, 3 $2,000, 6 $2,000, 10 $600); for another year give \`thresholds\` for each box in use (refused otherwise). Each payee: form, box, tinLast4 (the TIN is never returned), total, payments, refunds, missingTin, documents. \`nonPayeesPaid\`: suppliers paid in the year that aren't payees; \`nonPayeeTotals\`: the same ones with what each was paid, refunds taken off. \`warnings\`: TIN_MISSING, CURRENCY_NOT_USD, NEGATIVE_TOTAL. Preview: check against the IRS instructions before filing; Pacioli doesn't file or print the forms. format "csv" gives one row per payee. US companies only (BUSINESS_RULE_VIOLATION otherwise).`,
  input: totalsInput,
  async run(ctx, args: InferShape<typeof totalsInput.shape>) {
    await requireUs(ctx.fyo, 'year');
    let r: Form1099Result;
    try {
      r = await getForm1099Totals(ctx.fyo, {
        year: args.year,
        thresholds: args.thresholds as Record<string, string> | undefined,
      });
    } catch (e) {
      if (e instanceof ValidationError) {
        // The report's message names its field first ("thresholds: …").
        const field = e.message.startsWith('thresholds')
          ? 'thresholds'
          : 'year';
        throw fieldError(
          field,
          e.message.replace(/^(thresholds|year):\s*/, '')
        );
      }
      throw e;
    }
    if (args.format !== 'csv') return r;
    return {
      year: r.year,
      currency: r.currency,
      thresholds: r.thresholds,
      rowCount: r.reportable.length + r.belowThreshold.length,
      warnings: r.warnings,
      note: r.note,
      csv: csvOf(r),
    };
  },
};
