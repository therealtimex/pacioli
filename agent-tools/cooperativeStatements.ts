/**
 * Pacioli (issue 269, task co1): cooperatives keep their books by Circular
 * 71/2024/TT-BTC for financial years from 2025, and Pacioli's cooperative is
 * still on Circular 133's chart and statements. Until it has the right ones,
 * every statement it gives a cooperative says so.
 *
 * It is said where a tool is offered (registry.ts), so the pages, the agent
 * and the files all have it, while the tools that read a statement for their
 * own figures (the forms' engine, the packs) don't. It moves no figure.
 */
import type { Fyo } from 'fyo';
import { COOPERATIVE } from 'models/cooperative/cooperative';
import { companyToday } from 'models/companyTimeZone';
import { fiscalYearStartOn } from 'models/fiscalYear';
import { organizationTypeOn } from 'models/organizationType';
import type { ReadTool } from './types';

/** Circular 71/2024 Art. 8: financial years from this day. */
const FROM = '2025-01-01';

export const COOPERATIVE_STATEMENT_NOTE = {
  en: "Cooperatives must use Circular 71/2024 for years from 2025. The statements here follow Circular 133. Don't file them.",
  vi: 'Hợp tác xã phải áp dụng Thông tư 71/2024 cho các năm tài chính từ 2025. Các báo cáo ở đây theo Thông tư 133. Đừng nộp các báo cáo này.',
};

/** The sentence for a statement at (or to) `day`; null where it isn't due. */
export async function cooperativeStatementNote(
  fyo: Fyo,
  day: string
): Promise<typeof COOPERATIVE_STATEMENT_NOTE | null> {
  if ((await organizationTypeOn(fyo, day)) !== COOPERATIVE) return null;
  if ((await fiscalYearStartOn(fyo, day)) < FROM) return null;
  return COOPERATIVE_STATEMENT_NOTE;
}

/**
 * `tool`, saying it: `cooperativeNote` in the answer, and the last line of
 * a CSV. The trial balance's CSV is left as it is: Pacioli reads that file
 * back in, line by line.
 */
export function sayingCircular71(
  tool: ReadTool,
  o: { csv?: boolean } = {}
): ReadTool {
  return {
    ...tool,
    description: `${
      tool.description
    } A Vietnamese cooperative’s answer has \`cooperativeNote\` (#269), for years from 2025: tell the Human before they use or file it.${
      o.csv === false ||
      !('format' in ((tool.input as { shape?: object }).shape ?? {}))
        ? ''
        : ' In a CSV it is the last line, not data.'
    }`,
    async run(ctx, args: Record<string, unknown>) {
      const out = (await tool.run(ctx, args)) as Record<string, unknown>;
      const day = args.toDate ?? args.asOf ?? args.date ?? args.testDate;
      const note = await cooperativeStatementNote(
        ctx.fyo,
        typeof day === 'string' ? day : await companyToday(ctx.fyo)
      );
      if (!note) return out;
      return {
        ...out,
        cooperativeNote: note.en,
        ...(typeof out.csv === 'string' && o.csv !== false
          ? {
              csv: `${out.csv.replace(/\n*$/, '\n')}"${note.vi} / ${
                note.en
              }"\n`,
            }
          : {}),
      };
    },
  };
}
