/**
 * Issue 407 (United States): `set_party_sales_tax_exemption` marks a customer
 * as exempt from sales tax, or takes the mark away. It writes the customer
 * only. A sale has its own copy, made with its draft (models/regionalModels/
 * us/taxExemption.ts); the approval shows and covers that copy, and the sales
 * tax report reads it. So a draft or a posted sale keeps what it had, and the
 * answer names the drafts that differ: update_draft_invoice { takeExemption }
 * gives one the customer's mark as it is now.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { exemptionIn } from 'models/regionalModels/us/taxExemption';
import { ModelNameEnum } from 'models/types';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { isRisk } from '../exemptionMoved';
import { loadDoc } from '../helpers';
import { discardCovers } from '../lapse';
import { dateToISO } from '../money';
import { InferShape, s, writeFields } from '../spec';
import { customerExemption, Exemption } from '../taxExemption';
import { WriteTool } from '../types';

const NAMED = 20;

export interface OtherwiseDraft {
  name: string;
  date: string | null;
  /** Its request that waits for a decision or is approved, or null. */
  approval: string | null;
  /** That request doesn't count any more: tax may be due (exemptionMoved.ts). */
  askAgain?: true;
}

/**
 * A customer's draft sales that hold another exemption than the customer has
 * now, oldest first. A credit note keeps its invoice's, so it isn't one.
 */
async function draftsOtherwise(fyo: Fyo, party: string, now: Exemption) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: [
      ...['name', 'date', 'returnAgainst', 'cancelled'],
      ...['customerTaxExempt', 'exemptionCertificate'],
    ],
    filters: { party, submitted: false },
    orderBy: 'date',
    order: 'asc',
  })) as Record<string, unknown>[];
  const others = rows.filter(
    (r) =>
      !r.returnAgainst &&
      !Number(r.cancelled ?? 0) &&
      JSON.stringify(exemptionIn(r)) !== JSON.stringify(now)
  );
  const openDrafts: OtherwiseDraft[] = [];
  for (const r of others.slice(0, NAMED)) {
    const name = String(r.name);
    const covers = await discardCovers(fyo, ModelNameEnum.SalesInvoice, name);
    const approval = [...covers.approvals, ...covers.batches][0]?.id ?? null;
    const held = exemptionIn(r);
    openDrafts.push({
      name,
      date: dateToISO(r.date) ?? null,
      approval,
      ...(approval && held && isRisk(held, now) ? { askAgain: true } : {}),
    });
  }
  return { openDrafts, openDraftsCount: others.length };
}

function noteOf(
  party: string,
  now: Exemption,
  drafts: Awaited<ReturnType<typeof draftsOtherwise>>
): string {
  const said = [
    now
      ? `${party} is marked as exempt from sales tax${
          now.certificate ? ` (${now.certificate})` : ''
        }. Pacioli sorts sales by this in the sales tax report. It doesn't take tax off a sale, and it doesn't check whether the certificate is valid in the state the goods go to, for these goods, or on that day. A resale certificate covers only goods that the customer sells on.`
      : `${party} isn't marked as exempt from sales tax.`,
  ];
  if (now && !now.certificate)
    said.push(
      'No certificate is recorded. Without one your company may owe the tax itself. Ask the customer for it.'
    );
  said.push('Drafts already made and posted invoices keep what they had.');
  const { openDrafts, openDraftsCount } = drafts;
  if (openDraftsCount) {
    const more = openDraftsCount - openDrafts.length;
    const names = `${openDrafts.map((d) => d.name).join(', ')}${
      more ? ` and ${more} more` : ''
    }`;
    const take =
      'update_draft_invoice with takeExemption: true and nothing else but its schemaName and name; the rest of the draft stays as it is';
    said.push(
      now
        ? `These drafts have another one, or none: ${names}. A sale keeps the certificate that held on its day. To give a draft this one: ${take}. An approval asked for it has to be asked for again.`
        : `These drafts still count as exempt, and may have no tax: ${names}. Was the customer still exempt on the day of the sale? Then leave the draft. If not: ${take}. Its answer shows the whole draft. Do its lines need tax now? Then call update_draft_invoice again with everything as that answer shows it, also each line's \`account\`, a discount and dueDate, as what is left out can be lost, and with the tax each line needs: its item's own, or what the Human says. An approval asked for it has to be asked for again.`
    );
    const again = openDrafts.filter((d) => d.askAgain).map((d) => d.name);
    if (again.length)
      said.push(
        `Don't post these on the approval they have, or were asked for: ${again.join(
          ', '
        )}. Whoever approves them hasn't seen this change. Once the Human has said which exemption held on the day of the sale, ask for approval again (request_approval), also when the draft stays as it is. Only a person can approve it then, unless the draft takes the exemption as it is now.`
      );
  }
  return said.join(' ');
}

const input = s.object({
  ...writeFields,
  party: s.string({ max: 200, description: 'The customer, by name.' }),
  exempt: s.boolean(
    'true: the customer holds an exemption. false: not, or not any more (the certificate is removed).'
  ),
  certificate: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          'Which paper it is, the state or states it holds in and its last day if it has one, e.g. "Resale certificate 12-3456, Florida, valid to 31 December 2026". Some have no number: then its name and date. Left out: keeps what is recorded. null: removes it.',
      })
    )
  ),
});

export const setPartySalesTaxExemption: WriteTool = {
  name: 'set_party_sales_tax_exemption',
  kind: 'write',
  description:
    "United States (issue 407, preview): mark an existing customer (role Customer or Both) as exempt from sales tax, with what its certificate says, or take the mark away. Only when the Human says that the customer holds an exemption, with the details from the customer's paper; never because an order or an invoice has no tax, nor to make a line of the sales tax report go away. Ask for the state and the last day: Pacioli has one mark for the whole customer and watches neither. A mark without a certificate is allowed and is said as such in the answer, on the approval and in the report. It sorts sales in get_sales_tax_liability and takes no tax off a line. Master data: no approval, recorded (AuditRecord PartySalesTaxExemptionChanged). A new draft copies the mark, and its approval shows and covers it; drafts already made and posted invoices keep what they had, but a sale whose exemption the customer no longer has doesn't post on an approval asked for before the change. Returns party, exempt, certificate, before, after, changed, auditRecord, openDrafts [{ name, date, approval, askAgain }] (this customer's drafts that differ from the mark now, the first 20; approval: its waiting or approved request; askAgain: that request doesn't count any more, as tax may be due) with openDraftsCount, and note: tell the Human what it says. US companies only (BUSINESS_RULE_VIOLATION otherwise).",
  input,
  async run(ctx, args: InferShape<typeof input.shape>, call) {
    const { fyo } = ctx;
    const country = (await fyo.getValue('AccountingSettings', 'country')) as
      | string
      | undefined;
    if (country !== 'United States')
      throw fieldError(
        'party',
        `a customer's sales tax exemption is for US companies; this company is in ${
          country ?? 'an unknown country'
        }`,
        'BUSINESS_RULE_VIOLATION'
      );
    const doc = await loadDoc(fyo, ModelNameEnum.Party, args.party, 'party');
    const party = String(doc.name);
    const reference = { schemaName: ModelNameEnum.Party, name: party };
    const answer = async (more: Record<string, unknown>) => {
      const now = await customerExemption(fyo, party);
      const drafts = await draftsOtherwise(fyo, party, now);
      return {
        result: {
          party,
          exempt: !!now,
          certificate: now?.certificate ?? null,
          ...more,
          ...drafts,
          note: noteOf(party, now, drafts),
        },
        reference,
      };
    };

    if (
      call.reference?.schemaName === ModelNameEnum.Party &&
      call.reference.name === party
    ) {
      const auditRecord = configAuditName(call.key, party);
      if (await fyo.db.exists(ModelNameEnum.AuditRecord, auditRecord))
        return answer({ auditRecord, resumed: true });
    }

    if (!['Customer', 'Both'].includes(String(doc.role)))
      throw fieldError(
        'party',
        `${party} is a supplier. A sales tax exemption is a customer's (role Customer or Both). Don't change the role for this: ask the Human which customer is meant`,
        'BUSINESS_RULE_VIOLATION'
      );
    const given =
      typeof args.certificate === 'string'
        ? args.certificate.replace(/\s+/g, ' ').trim()
        : args.certificate;
    if (given === '')
      throw fieldError(
        'certificate',
        'say which paper it is, or give null to record none'
      );
    if (given && !args.exempt)
      throw fieldError(
        'certificate',
        'a customer that is not exempt has no certificate here; leave it out'
      );

    const before = await customerExemption(fyo, party);
    const after: Exemption = args.exempt
      ? {
          certificate:
            given === undefined ? before?.certificate ?? null : given,
        }
      : null;
    const shown = (e: Exemption) => ({
      exempt: !!e,
      certificate: e?.certificate ?? null,
    });
    const change = { before: shown(before), after: shown(after) };
    if (JSON.stringify(before) === JSON.stringify(after))
      return answer({ ...change, changed: false, auditRecord: null });

    const auditRecord = await withDbTransaction(fyo, async () => {
      await doc.set('salesTaxExempt', !!after);
      await doc.set('exemptionCertificate', after?.certificate ?? null);
      await doc.sync();
      const record = await recordConfigAudit(fyo, {
        tool: 'set_party_sales_tax_exemption',
        kind: 'PartySalesTaxExemptionChanged',
        key: call.key,
        agentId: args.agentId,
        reason: args.reason,
        targetType: ModelNameEnum.Party,
        targetName: party,
        ...change,
      });
      await call.attach(ModelNameEnum.Party, party);
      return record;
    });
    return answer({ ...change, changed: true, auditRecord });
  },
};
