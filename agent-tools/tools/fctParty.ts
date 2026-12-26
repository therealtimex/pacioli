/**
 * Pacioli (#111 P4, task p111, a preview): `set_party_foreign_contractor`,
 * a Vietnamese party's foreign contractor tax defaults
 * (models/regionalModels/vn/fctParty.ts). Master data: no approval; an
 * AuditRecord (PartyFctChanged) with before and after, in the same
 * transaction, like set_party_gst. The core checks the values on every save
 * (the percent's range, the account's kind); its refusal is a field error.
 */
import { ValidationError } from 'fyo/utils/errors';
import type { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import {
  fctDefaultsOf,
  FctPartyDefaults,
  FCT_PARTY_FIELDS,
  hasFctFields,
  SECURITIES_KINDS,
  SECURITIES_LINE,
} from 'models/regionalModels/vn/fctParty';
import { savedGoodsApart } from 'models/regionalModels/vn/fctReturnChoices';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';
import { FCT_CIT_RATES, FCT_VAT_RATES, UNSPLIT_LINE } from './fctReturn';

const VAT_GROUPS = Object.keys(FCT_VAT_RATES) as [string, ...string[]];
const CIT_LINES = Object.keys(FCT_CIT_RATES) as [string, ...string[]];

const input = s.object({
  ...writeFields,
  party: s.string({
    min: 1,
    max: 140,
    description: 'The supplier: an existing Party, by its exact name.',
  }),
  foreignContractor: s.optional(
    s.boolean(
      'true: this company withholds foreign contractor tax when it pays the party (the direct method), so create_draft_payment drafts the tax with the payment. false: it does not.'
    )
  ),
  vatGroup: s.optional(
    s.nullable(
      s.enum(
        VAT_GROUPS,
        'The VAT group (Circular 69/2025 Appendix I): goods 1%, services 5%, productionTransportConstructionWithMaterials 3%, other 2%, notSubject. null clears it (not decided).'
      )
    )
  ),
  citLine: s.optional(
    s.nullable(
      s.enum(
        CIT_LINES,
        'The CIT line (Decree 320/2025 Art. 12.3), as get_fct_return lists them. null clears it (not decided).'
      )
    )
  ),
  securitiesKind: s.optional(
    s.nullable(
      s.enum(
        SECURITIES_KINDS,
        'Only with citLine securitiesReinsurance: which it is. reinsurance is declared on 01/TBH by quarter, so get_fct_return leaves the party out of 01/NTNN and names it; securitiesTransfer stays on it. The rate is the same. null clears it (not decided: counted, with a warning). Another citLine clears it.'
      )
    )
  ),
  priceIncludesTax: s.optional(
    s.nullable(
      s.boolean(
        'true: the contract price includes the Vietnamese taxes (the contractor bears them). false: it excludes them (this company bears them; the price is grossed up and borneTaxAccount is needed). null clears it (not decided).'
      )
    )
  ),
  treatyCitReliefPercent: s.optional(
    s.nullable(
      s.int({
        min: 0,
        max: 100,
        description:
          'The share of the CIT relieved under a double tax treaty, as notified (01/HTQT): 0 for none (also what null sets, and the default: no relief without a notice), 100 for a full exemption.',
      })
    )
  ),
  borneTaxAccount: s.optional(
    s.nullable(
      s.string({
        max: 200,
        description:
          'The account the tax this company bears is debited to, when the price excludes it (an expense account; the accountant confirms it, H-111-8). null clears it.',
      })
    )
  ),
});
type Args = InferShape<typeof input.shape>;

const GIVEN = [
  'foreignContractor',
  'vatGroup',
  'citLine',
  'securitiesKind',
  'priceIncludesTax',
  'treatyCitReliefPercent',
  'borneTaxAccount',
] as const;

/** The answer's view of the defaults. */
const view = (d: FctPartyDefaults) => ({ ...d });

/** A default as the Party's field stores it. */
function stored(key: typeof GIVEN[number], v: unknown): unknown {
  if (v === null) return key === 'foreignContractor' ? false : null;
  if (key === 'priceIncludesTax') return v ? 'includes' : 'excludes';
  return v;
}

const FIELD: Record<typeof GIVEN[number], typeof FCT_PARTY_FIELDS[number]> = {
  foreignContractor: 'foreignContractor',
  vatGroup: 'fctVatGroup',
  citLine: 'fctCitLine',
  securitiesKind: 'fctSecuritiesKind',
  priceIncludesTax: 'fctPriceIncludesTax',
  treatyCitReliefPercent: 'fctTreatyCitReliefPercent',
  borneTaxAccount: 'fctBorneTaxAccount',
};

/** A change to a party's terms: only the keys given; null clears one. */
export type FctTermsChange = Partial<Pick<Args, typeof GIVEN[number]>>;

const termsOf = (doc: Doc) =>
  fctDefaultsOf(
    Object.fromEntries(FCT_PARTY_FIELDS.map((f) => [f, doc.get(f)]))
  );

/**
 * The terms given, set on the party and saved, for the agent's tool and the
 * owner's page (../fctTermsOwner.ts) alike: the core's refusal is a field
 * error; nothing changed saves nothing. Call it in a transaction.
 */
export async function writeFctTerms(doc: Doc, change: FctTermsChange) {
  const given = GIVEN.filter((k) => change[k] !== undefined);
  if (!given.length)
    throw fieldError(
      'foreignContractor',
      `give at least one of ${GIVEN.join(', ')}`
    );
  const before = termsOf(doc);
  const line = change.citLine === undefined ? before.citLine : change.citLine;
  if (change.securitiesKind && line !== SECURITIES_LINE)
    throw fieldError(
      'securitiesKind',
      `securities or reinsurance is only for the CIT line ${SECURITIES_LINE}. Nothing was saved.`
    );
  // Issue 382: the owner said their goods and services are priced separately.
  if (line === UNSPLIT_LINE && line !== before.citLine) {
    const party = String(doc.name);
    const apart = (await savedGoodsApart(doc.fyo)).filter(
      (a) => a.party === party && a.apart
    );
    if (apart.length)
      throw fieldError(
        'citLine',
        `The owner said that ${party}'s goods and services have prices of their own${
          apart.some((a) => !a.bill)
            ? ''
            : ` on ${apart.map((a) => a.bill).join(', ')}`
        }, so the corporate tax for services with goods that aren't split can't be theirs as well. The owner takes that answer back first. Nothing was saved.`
      );
  }
  for (const k of given) await doc.set(FIELD[k], stored(k, change[k]) as never);
  // Another line: the choice goes, so it can't come back with the line later.
  if (line !== SECURITIES_LINE && doc.get(FIELD.securitiesKind))
    await doc.set(FIELD.securitiesKind, null as never);
  const after = termsOf(doc);
  const changed = JSON.stringify(after) !== JSON.stringify(before);
  if (!changed) return { before, after, changed };
  try {
    await doc.sync();
  } catch (err) {
    // Only the core's refusal is a field error (lead r72): anything else
    // is rethrown for toAgentToolError.
    if (!(err instanceof ValidationError)) throw err;
    const field = /relief/i.test(err.message)
      ? 'treatyCitReliefPercent'
      : /account/i.test(err.message)
      ? 'borneTaxAccount'
      : given[0];
    throw fieldError(field, err.message);
  }
  return { before, after, changed };
}

export const setPartyForeignContractor: WriteTool = {
  name: 'set_party_foreign_contractor',
  kind: 'write',
  description:
    "Vietnam (#111 P4, preview): set a party's foreign contractor tax defaults: foreignContractor (this company withholds the tax when it pays the party), vatGroup, citLine, securitiesKind (with citLine securitiesReinsurance: reinsurance or securitiesTransfer), priceIncludesTax, treatyCitReliefPercent (the inputs get_fct_return takes) and borneTaxAccount (where the tax this company bears is debited when the price excludes it). Give any of them; null clears one (not decided). With foreignContractor on and every default set, create_draft_payment drafts the tax with the payment, and get_fct_return reads them when `contractors` leaves the party out. Bills of a foreign contractor take no VAT template (issue 298): their invoice carries no Vietnamese VAT, and what is withheld is what can be deducted; except one for VAT on imports (33312), and the bill of a contractor who gave a Vietnamese VAT invoice. Refused outside a Vietnamese company. The core refuses a treaty relief outside 0–100 and a borne-tax account that is a group, disabled, or a Payable, Receivable, Cash or Bank account (VALIDATION_ERROR, in words). Master data: no approval; leaves an AuditRecord (PartyFctChanged) with before and after. Returns the party, before, after, changed and the auditRecord.",
  input,
  async run(ctx, args: Args, call) {
    const { fyo } = ctx;
    if (!hasFctFields(fyo))
      throw fieldError(
        'party',
        'Foreign contractor tax defaults are for a company in Vietnam.',
        'BUSINESS_RULE_VIOLATION'
      );
    const given = GIVEN.filter((k) => args[k] !== undefined);
    if (!given.length)
      throw fieldError(
        'foreignContractor',
        'give at least one of foreignContractor, vatGroup, citLine, securitiesKind, priceIncludesTax, treatyCitReliefPercent, borneTaxAccount'
      );
    const doc = await loadDoc(fyo, 'Party', args.party, 'party');
    const current = () => termsOf(doc);
    if (
      call.reference?.schemaName === 'Party' &&
      call.reference.name === args.party
    ) {
      const auditRecord = configAuditName(call.key, args.party);
      if (await fyo.db.exists('AuditRecord', auditRecord))
        return {
          result: {
            party: args.party,
            after: view(current()),
            auditRecord,
            resumed: true,
          },
          reference: call.reference,
        };
    }
    const before = current();
    const auditRecord = await withDbTransaction(fyo, async () => {
      const { after, changed } = await writeFctTerms(doc, args);
      if (!changed) return null;
      const record = await recordConfigAudit(fyo, {
        tool: 'set_party_foreign_contractor',
        kind: 'PartyFctChanged',
        key: call.key,
        agentId: args.agentId,
        reason: args.reason,
        targetType: 'Party',
        targetName: args.party,
        before,
        after,
      });
      await call.attach('Party', args.party);
      return record;
    });
    const saved = await loadDoc(fyo, 'Party', args.party, 'party');
    const after = fctDefaultsOf(
      Object.fromEntries(FCT_PARTY_FIELDS.map((f) => [f, saved.get(f)]))
    );
    return {
      result: {
        party: args.party,
        before: view(before),
        after: view(after),
        changed: auditRecord !== null,
        auditRecord,
      },
      reference: { schemaName: 'Party', name: args.party },
    };
  },
};
