/* eslint-disable no-console */
/**
 * Issue 231 part 2 (lead, LEAD-OK-231b L-2): when the server opens a
 * company, each source file a document names that isn't in `sources/` is
 * put back from the backups (`backups/sources/`, agent-tools/sources/
 * store.ts putBackSources): a company restored from its backups gets its
 * attached files back.
 *
 * - Only a kept copy whose content matches its hash, and never over a file
 *   that is there. Each file put back is logged by hash, and one
 *   AuditRecord (SourceFilesPutBack) says how many came back and which.
 * - A file still missing is logged by hash; list_sources marks it
 *   `missing: true` and get_period_close_check lists it.
 * - Nothing named, or all there (every open after the first): no file is
 *   read, nothing is written or logged.
 * - It never stops the open.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { putBackSources, PutBack } from '../agent-tools/sources/store';

export async function sourcesOnOpen(
  fyo: Fyo,
  dbPath: string,
  now: () => Date = () => new Date()
): Promise<PutBack | null> {
  let result: PutBack;
  try {
    result = await putBackSources(fyo);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.warn(
      `[pacioli] source files: not checked on opening ${dbPath} (${detail}); ` +
        'the next open tries again'
    );
    return null;
  }

  for (const sha of result.putBack)
    console.log(`[pacioli] source file ${sha} put back from the backups`);
  for (const sha of result.badCopies)
    console.warn(
      `[pacioli] source file ${sha}: the copy kept with the backups doesn't match its hash; left out`
    );
  for (const sha of result.missing)
    console.warn(
      `[pacioli] source file ${sha} is missing from sources/ and the backups don't hold it`
    );

  if (result.putBack.length) {
    const at = now().toISOString();
    const note =
      `${result.putBack.length} source file(s) a document names were ` +
      `missing from sources/ on opening and were put back from ` +
      `backups/sources/` +
      (result.missing.length ? `; ${result.missing.length} still missing` : '');
    try {
      await fyo.doc
        .getNewDoc(ModelNameEnum.AuditRecord, {
          name: `sources-put-back:${at}`,
          run: 'open',
          source: 'pacioli',
          kind: 'SourceFilesPutBack',
          targetType: 'sources',
          after: JSON.stringify({
            putBack: result.putBack,
            missing: result.missing,
          }),
          note,
        })
        .sync();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`[pacioli] source files: ${note} (not recorded: ${detail})`);
    }
  }
  return result;
}
