import { emitMainProcessError, getDefaultMetaFieldValueMap } from '../helpers';
import { DatabaseManager } from './manager';
import { FieldValueMap, Patch } from './types';

export async function runPatches(
  patches: Patch[],
  dm: DatabaseManager,
  version: string
) {
  const list: { name: string; success: boolean }[] = [];
  for (const patch of patches) {
    const success = await runPatch(patch, dm, version);
    list.push({ name: patch.name, success });
  }
  return list;
}

async function runPatch(
  patch: Patch,
  dm: DatabaseManager,
  version: string
): Promise<boolean> {
  let failed = false;
  // Issue 361: with a record of the rows, what a patch changes and the link
  // that says so are saved together, or neither is.
  const recorded = dm.db!.ledgerRecord?.where === 'main';
  const name = 'pacioli_patch';
  const { transaction, ledgerRecord } = dm.db!;
  try {
    if (recorded) await transaction!.savepoint(name);
    await patch.patch.execute(dm);
    if (recorded) {
      ledgerRecord!.settle(patch.name);
      await transaction!.release(name);
    }
    if (await dm.db!.transaction!.undoLeftOpen())
      throw new Error('Its transaction was still open, and is undone.');
  } catch (error) {
    failed = true;
    if (transaction!.open) await transaction!.rollbackTo(name);
    await dm.db!.transaction!.undoLeftOpen();
    if (patch.patch.refuseOpenOnFailure) {
      throw error;
    }

    if (error instanceof Error) {
      error.message = `Patch Failed: ${patch.name}\n${error.message}`;
      emitMainProcessError(error, { patchName: patch.name, notifyUser: false });
    }
  }

  // Issue 361: the ledger rows that it changed, by its name.
  dm.db?.ledgerRecord?.settle(patch.name);
  await makeEntry(patch.name, version, failed, dm);
  return true;
}

async function makeEntry(
  patchName: string,
  version: string,
  failed: boolean,
  dm: DatabaseManager
) {
  const defaultFieldValueMap = getDefaultMetaFieldValueMap() as FieldValueMap;

  defaultFieldValueMap.name = patchName;
  defaultFieldValueMap.failed = failed;
  defaultFieldValueMap.version = version;

  try {
    if (await dm.db!.exists('PatchRun', patchName))
      // It failed before. Left as it was, it would run at every opening.
      await dm.db!.update('PatchRun', { name: patchName, version, failed });
    else await dm.db!.insert('PatchRun', defaultFieldValueMap);
  } catch {
    /**
     * Error is thrown if PatchRun table hasn't been migrated.
     * In this case, PatchRun will migrated post pre-migration-patches
     * are run and rerun the patch.
     */
    return;
  }
}
