/**
 * #114 (agent r205): `set_einvoice_settings { template?, series? }`, the
 * agent's path to the e-invoice template and series, while e-invoicing is
 * off (agent-tools/einvoiceSettings.ts; the owner's path is
 * POST /api/approvals/settings `einvoice`).
 */
import { setEInvoiceSymbol } from '../einvoiceSettings';
import { InferShape, s, writeFields } from '../spec';
import { WriteTool } from '../types';

const input = s.object({
  ...writeFields,
  template: s.optional(
    s.nullable(
      s.string({ max: 1 }),
      'The template (mẫu số): one digit from 1 to 9. null clears it.'
    )
  ),
  series: s.optional(
    s.nullable(
      s.string({ max: 7 }),
      'The series (ký hiệu) from the provider, without its year, such as CTAA; one typed with its year (C27TAA) or the template in front (1C27TAA) is stored as CTAA. Each invoice prints it with its own year. null clears it.'
    )
  ),
});
type Input = InferShape<typeof input.shape>;

export const setEInvoiceSettingsTool: WriteTool = {
  name: 'set_einvoice_settings',
  kind: 'write',
  description:
    "Vietnam (#114): set the e-invoice template (mẫu số, one digit 1–9) and series (ký hiệu, without its year, such as CTAA: each invoice prints it with the year of its own date, 1C27TAA for one dated in 2027; typed with its year it is stored without it, and `words` say so) on the company's settings; a field left out is kept, null clears it. Only while e-invoicing is off (no provider or start day): while it is on, the owner changes them in Settings (BUSINESS_RULE_VIOLATION, details.reason EINVOICE_ON_OWNER_ONLY). Pacioli's save check decides what is valid (Circular 91/2026 Art. 4), in its words: VALIDATION_ERROR on template or series, details.reason EINVOICE_TEMPLATE_MISSING, EINVOICE_TEMPLATE_INVALID, EINVOICE_TEMPLATE_DIGIT or EINVOICE_SERIES_LENGTH, details.issues all of them; nothing is saved. Another country: BUSINESS_RULE_VIOLATION, EINVOICE_NOT_AVAILABLE. Audited (SettingChanged); the same pair again changes nothing. Answers { template, series, symbol (what an invoice dated the company's today prints, e.g. 1C26TAA; null when the pair makes none), symbolYear (its year), symbolNext (in the company's December only: what an invoice dated 1 January next prints, e.g. 1C27TAA; else null), seriesRead (the series as read, without its year: CTAA for a stored CTAA, C26TAA or 1C26TAA; null for none), symbolIssues (the stored pair's issues as codes, [] when good), einvoicing on|off, seriesNote (a series stored with its year: read without it until saved again), changed, seriesStoredAs (CTAA when the series typed had its year or the template in front; else null), words, auditRecord }. The provider, environment and start day are not set here. Posts nothing.",
  input,
  async run(ctx, args: Input, call) {
    const result = await setEInvoiceSymbol(
      ctx.fyo,
      {
        ...(args.template !== undefined ? { template: args.template } : {}),
        ...(args.series !== undefined ? { series: args.series } : {}),
      },
      {
        kind: 'agent',
        key: call.key,
        agentId: args.agentId,
        reason: args.reason,
      }
    );
    return {
      result,
      reference: {
        schemaName: 'AccountingSettings',
        name: 'AccountingSettings',
      },
    };
  },
};
