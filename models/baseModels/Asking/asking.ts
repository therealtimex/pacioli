/**
 * Issue 310: asking a client about a transaction. The five tables hold whom
 * the owner approved, the limits, and what was asked, given out and answered.
 * Only Pacioli's own code writes them (agent-tools/asking); whatever the
 * owner approved is signed there with the owner's key, so a row changed in
 * the file by another program counts as not approved.
 *
 * Here: nothing is deleted or renamed, except a person who was entered and
 * never approved. That row holds an address nobody said yes to.
 */
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';

class AskingRow extends Doc {
  /** Whether this row may be deleted; only ever a person never approved. */
  mayGo(): boolean {
    return false;
  }

  async beforeDelete(): Promise<void> {
    await super.beforeDelete();
    if (this.mayGo()) return;
    throw new ValidationError(
      `${this.schemaName} ${String(
        this.name
      )} is never deleted: it says what was approved, asked or answered. Nothing was changed.`
    );
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async beforeRename(): Promise<void> {
    throw new ValidationError(
      `${this.schemaName} ${String(
        this.name
      )} keeps its name: other rows and the approver log go by it. Nothing was changed.`
    );
  }
}

export class AskContact extends AskingRow {
  state?: string;
  mayGo(): boolean {
    return this.state === 'entered';
  }
}
export class AskLimits extends AskingRow {}
export class AskQuestion extends AskingRow {}
export class AskMessage extends AskingRow {}
export class AskReply extends AskingRow {}
