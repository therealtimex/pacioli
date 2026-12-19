import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';

/**
 * Pacioli (issue 241, round 2): one save of a lender's covenant set
 * (agent-tools/covenants.ts). The table is append-only: the latest row per
 * lender is in force and the earlier rows are its history, so a saved row
 * is never changed or deleted. A new save is a new row.
 */
export class CovenantSet extends Doc {
  lender?: string;
  value?: string;
  approverId?: string;
  reason?: string;
  actionId?: string;

  async beforeSync() {
    await super.beforeSync();
    if (this.inserted)
      throw new ValidationError(
        `Covenant set ${
          this.name ?? ''
        } is a saved record and is never changed: the owner saves a new set instead.`
      );
  }

  beforeDelete(): Promise<void> {
    throw new ValidationError(
      `Covenant set ${
        this.name ?? ''
      } is a saved record and is never deleted: to stop testing a lender, the owner saves a set with no covenants.`
    );
  }
}
