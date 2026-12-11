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
      'The series (ký hiệu): six characters, such as C26TAA. null clears it.'
    )
  ),
});
type Input = InferShape<typeof input.shape>;

export const setEInvoiceSettingsTool: WriteTool = {
  name: 'set_einvoice_settings',
  kind: 'write',
  description:
    "Vietnam (#114): set the e-invoice template (mẫu số, one digit 1–9) and series (ký hiệu, six characters such as C26TAA) on the company's settings; a field left out is kept, null clears it. Only while e-invoicing is off (no provider or start day): while it is on, the owner changes them in Settings (BUSINESS_RULE_VIOLATION, details.reason EINVOICE_ON_OWNER_ONLY). Pacioli's save check decides what is valid (Circular 91/2026 Art. 4), in its words: VALIDATION_ERROR on template or series, details.reason EINVOICE_TEMPLATE_MISSING, EINVOICE_TEMPLATE_INVALID, EINVOICE_TEMPLATE_DIGIT or EINVOICE_SERIES_LENGTH, details.issues all of them; nothing is saved. Another country: BUSINESS_RULE_VIOLATION, EINVOICE_NOT_AVAILABLE. Audited (SettingChanged); the same pair again changes nothing. Answers { template, series, symbol (printed, e.g. 1C26TAA), einvoicing on|off, changed, words, auditRecord }. The provider, environment and start day are not set here. Posts nothing.",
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
