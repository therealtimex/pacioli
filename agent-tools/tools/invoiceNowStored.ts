/** InvoiceNow stored fields (Refs #120). Master data only; no file preparation or sending. */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import {
  classifyLegacyTaxId,
  legalIdentity,
  parseSnapshotGstNumber,
  text,
} from 'models/baseModels/Invoice/invoiceNow';
import { isSingaporeCompany } from 'regional/sg';
import { configAuditName, recordConfigAudit } from '../auditLog';
import { fieldError } from '../errors';
import { loadDoc } from '../helpers';
import { InferShape, s, writeFields } from '../spec';
import type { ReadTool, WriteTool } from '../types';
function requireSingapore(fyo: Fyo) {
  if (!isSingaporeCompany(fyo))
    throw fieldError(
      'company',
      'InvoiceNow stored data is for a Singapore company.',
      'BUSINESS_RULE_VIOLATION'
    );
}
const partyInput = s.object({
  ...writeFields,
  party: s.string({ min: 1, max: 200 }),
  legalRegistrationNumber: s.nullable(s.string({ min: 1, max: 100 })),
  isIndividual: s.boolean(
    'An individual uses NA in an InvoiceNow file; never inferred from the GST number.'
  ),
});
export const setPartyLegalIdentity: WriteTool = {
  name: 'set_party_legal_identity',
  kind: 'write',
  input: partyInput,
  description:
    'Singapore: record a party UEN or overseas legal registration number, separately from taxId (GST registration). Set isIndividual explicitly. Master data, audited; does not change posted invoice snapshots or approvals. null clears the number. No number is guessed from taxId. Read legacy candidates with get_invoicenow_stored_data.',
  async run({ fyo }, input: InferShape<typeof partyInput.shape>, call) {
    requireSingapore(fyo);
    const doc = await loadDoc(fyo, 'Party', input.party, 'party');
    const number = text(input.legalRegistrationNumber);
    if (input.legalRegistrationNumber !== null && !number)
      throw fieldError(
        'legalRegistrationNumber',
        'Give the legal registration number, or null to clear it.'
      );
    if (input.isIndividual && number)
      throw fieldError(
        'legalRegistrationNumber',
        'An individual uses NA for InvoiceNow; clear the legal registration number or turn off Individual.'
      );
    const after = {
      legalRegistrationNumber: number,
      isIndividual: input.isIndividual,
    };
    const audit = configAuditName(call.key, input.party);
    if (call.reference && (await fyo.db.exists('AuditRecord', audit)))
      return {
        result: {
          party: input.party,
          ...legalIdentity(doc),
          auditRecord: audit,
          resumed: true,
        },
        reference: call.reference,
      };
    return withDbTransaction(fyo, async () => {
      const before = legalIdentity(doc);
      await doc.set(after);
      await doc.sync();
      const auditRecord = await recordConfigAudit(fyo, {
        tool: 'set_party_legal_identity',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'Party',
        targetName: input.party,
        before,
        after,
      });
      await call.attach('Party', input.party);
      return {
        result: { party: input.party, ...after, auditRecord },
        reference: { schemaName: 'Party', name: input.party },
      };
    });
  },
};
/**
 * The company's Peppol ID in IMDA's form (in2a follow-up, IRAS SBDH Sender
 * TX2 §5.5): scheme 0195, then the registration type SGUEN, SGUXN or SGGST
 * and the number, such as 0195:SGUEN202612345A. A bare UEN (with or without
 * 0195:) is refused with the form it should take.
 */
export const PEPPOL_ID_SHAPE = /^0195:SG(UEN|UXN|GST)[A-Z0-9][A-Z0-9-]{3,30}$/u;
function peppolIdShape(value: string | null) {
  if (value && PEPPOL_ID_SHAPE.test(value)) return;
  const bare = value?.replace(/^0195:/u, '') ?? '';
  const uen = /^[A-Z0-9]{8,10}$/u.test(bare) && !bare.startsWith('SG');
  throw fieldError(
    'peppolId',
    uen
      ? `${bare} is a UEN, not a Peppol ID. For a business with a UEN, IMDA’s Peppol ID is 0195:SGUEN${bare}. Give the ID the Access Point registered, or null.`
      : 'Give the Peppol ID as the Access Point registered it: the scheme 0195:, then SGUEN, SGUXN or SGGST and the number, such as 0195:SGUEN202612345A; or null.'
  );
}
const peppolInput = s.object({
  ...writeFields,
  peppolId: s.nullable(s.string({ min: 1, max: 200 })),
});
export const setCompanyPeppolId: WriteTool = {
  name: 'set_company_peppol_id',
  kind: 'write',
  input: peppolInput,
  description:
    'Singapore: set the company Peppol participant ID as the InvoiceNow Access Point registers it: IMDA scheme 0195, then SGUEN, SGUXN or SGGST and the number (for example 0195:SGUEN202612345A for a business with a UEN). A bare UEN, with or without 0195:, is refused with the right form. Stored in capitals; null clears it. Audited master data, no posting or transmission.',
  async run({ fyo }, input: InferShape<typeof peppolInput.shape>, call) {
    requireSingapore(fyo);
    const value = text(input.peppolId)?.toUpperCase() ?? null;
    if (input.peppolId !== null) peppolIdShape(value);
    const doc = await loadDoc(
      fyo,
      'AccountingSettings',
      'AccountingSettings',
      'peppolId'
    );
    const audit = configAuditName(call.key, 'AccountingSettings');
    if (call.reference && (await fyo.db.exists('AuditRecord', audit)))
      return {
        result: {
          peppolId: text(doc.peppolId),
          auditRecord: audit,
          resumed: true,
        },
        reference: call.reference,
      };
    return withDbTransaction(fyo, async () => {
      const before = { peppolId: text(doc.peppolId) };
      await doc.setAndSync('peppolId', value);
      if (value === null) await fyo.db.delete('AccountingSettings', 'peppolId');
      const auditRecord = await recordConfigAudit(fyo, {
        tool: 'set_company_peppol_id',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'AccountingSettings',
        targetName: 'AccountingSettings',
        before,
        after: { peppolId: value },
      });
      await call.attach('AccountingSettings', 'AccountingSettings');
      return {
        result: { peppolId: value, auditRecord },
        reference: {
          schemaName: 'AccountingSettings',
          name: 'AccountingSettings',
        },
      };
    });
  },
};
const unitInput = s.object({
  ...writeFields,
  unit: s.string({ min: 1, max: 100 }),
  uneceCode: s.nullable(s.string({ min: 1, max: 3 })),
});
export const setUnitUneceCode: WriteTool = {
  name: 'set_unit_unece_code',
  kind: 'write',
  input: unitInput,
  description:
    'Set an existing unit UN/ECE code, such as C62 (one) or KGM (kilogram). Audited master data, no posting. null clears a code; Unit defaults to C62 when empty. No other unit is inferred. Read with list_units.',
  async run({ fyo }, input: InferShape<typeof unitInput.shape>, call) {
    const doc = await loadDoc(fyo, 'UOM', input.unit, 'unit');
    const value = text(input.uneceCode)?.toUpperCase() ?? null;
    if (input.uneceCode !== null && (!value || !/^[A-Z0-9]{2,3}$/.test(value)))
      throw fieldError(
        'uneceCode',
        'Give a UN/ECE code of two or three letters or digits, or null.'
      );
    const audit = configAuditName(call.key, input.unit);
    if (call.reference && (await fyo.db.exists('AuditRecord', audit)))
      return {
        result: {
          unit: input.unit,
          uneceCode: text(doc.uneceCode),
          auditRecord: audit,
          resumed: true,
        },
        reference: call.reference,
      };
    return withDbTransaction(fyo, async () => {
      const before = { uneceCode: text(doc.uneceCode) };
      await doc.setAndSync('uneceCode', value);
      const after = { uneceCode: text(doc.uneceCode) };
      const auditRecord = await recordConfigAudit(fyo, {
        tool: 'set_unit_unece_code',
        kind: 'SettingChanged',
        key: call.key,
        agentId: input.agentId,
        reason: input.reason,
        targetType: 'UOM',
        targetName: input.unit,
        before,
        after,
      });
      await call.attach('UOM', input.unit);
      return {
        result: { unit: input.unit, ...after, auditRecord },
        reference: { schemaName: 'UOM', name: input.unit },
      };
    });
  },
};
export const getInvoiceNowStoredData: ReadTool = {
  name: 'get_invoicenow_stored_data',
  kind: 'read',
  input: s.object({
    party: s.optional(s.string({ min: 1, max: 200 })),
    schemaName: s.optional(
      s.enum(['SalesInvoice', 'PurchaseInvoice'] as const)
    ),
    name: s.optional(s.string({ min: 1, max: 200 })),
  }),
  description:
    'Singapore InvoiceNow stored data, without preparing or sending anything: company Peppol ID, units and a party legacy GST-number review list (up to 500, truncated says if more). Optional party selects one. Optional schemaName and name together read one invoice UUID, frozen legal identity, receipt provenance and preparation marker; on a sale also partyGstRegistrationNumber, the customer GST registration number as signed at posting, or confirmed later by the owner with its UEN (null when there is none: the party had none, or the sale was posted before it was recorded and none was confirmed later; never read from the party now). Legacy UEN candidates are never copied automatically. No taxId is moved.',
  async run(
    { fyo },
    input: { party?: string; schemaName?: string; name?: string }
  ) {
    requireSingapore(fyo);
    if (!!input.name !== !!input.schemaName)
      throw fieldError('name', 'Give schemaName and name together.');
    const parties = (await fyo.db.getAllRaw('Party', {
      fields: ['name', 'taxId', 'legalRegistrationNumber', 'isIndividual'],
      filters: input.party ? { name: input.party } : {},
      limit: 501,
      orderBy: 'name',
      order: 'asc',
    })) as Record<string, unknown>[];
    const units = await fyo.db.getAllRaw('UOM', {
      fields: ['name', 'uneceCode'],
      orderBy: 'name',
      order: 'asc',
    });
    const invoice =
      input.name && input.schemaName
        ? ((await fyo.db.get(input.schemaName, input.name)) as Record<
            string,
            unknown
          >)
        : null;
    return {
      peppolId: text(fyo.singles.AccountingSettings?.peppolId),
      units,
      truncated: parties.length > 500,
      parties: parties.slice(0, 500).map((p) => ({
        ...p,
        legacyTaxIdClassification: classifyLegacyTaxId(p.taxId),
        needsConfirmation:
          !p.isIndividual &&
          !text(p.legalRegistrationNumber) &&
          !!text(p.taxId),
      })),
      invoice: invoice
        ? Object.fromEntries(
            [
              'name',
              'party',
              'documentUuid',
              'partyLegalRegistrationSnapshot',
              'receivedByPeppol',
              'supplierDocumentUuid',
              'invoiceNowPreparedAt',
              'invoiceNowPreparedBy',
              'invoiceNowGstAtPreparation',
            ]
              .map((k): [string, unknown] => [k, invoice[k] ?? null])
              // task gstn (#120): a sale's customer GST number as signed at
              // posting, or confirmed later by the owner (invoiceNowLegacy
              // writes the same snapshot key); null when neither; never
              // today's party.
              .concat(
                input.schemaName === 'SalesInvoice'
                  ? [
                      [
                        'partyGstRegistrationNumber',
                        parseSnapshotGstNumber(
                          invoice.partyLegalRegistrationSnapshot
                        ),
                      ] as [string, unknown],
                    ]
                  : []
              )
          )
        : null,
    };
  },
};
