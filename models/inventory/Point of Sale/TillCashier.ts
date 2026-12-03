import { Doc } from 'fyo/model/doc';
import { ListViewSettings } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

/**
 * Pacioli (#65, lead tools-task r75): a cashier's draft-only sign-in for
 * the till, made, listed and revoked by the company's approver.
 *
 * Only the SHA-256 digest of the cashier's token is kept (64 hex
 * characters), never the token: the token is shown once, when made. The
 * digest never changes once saved, and a revocation is never undone (a
 * cashier who needs a sign-in again gets a new one).
 *
 * `madeAt`/`madeBy`, not `createdAt`/`createdBy`: those are base meta
 * fields, and a schema field of the same name breaks the table.
 *
 * `TillSession.cashierLogin` and `closedByLogin` link here; nothing here
 * links back (no load cycle: testLinkCycles).
 */
export class TillCashier extends Doc {
  fullName?: string;
  tokenDigest?: string;
  madeAt?: Date;
  madeBy?: string;
  revokedAt?: Date | null;
  revokedBy?: string | null;
  revokeReason?: string | null;

  async beforeSync(): Promise<void> {
    await super.beforeSync();
    if (!/^[0-9a-f]{64}$/.test(String(this.tokenDigest ?? ''))) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )}: tokenDigest is the SHA-256 of the sign-in (64 hex characters), never the sign-in itself.`
      );
    }
    if (this.notInserted) return;
    const [stored] = (await this.fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
      fields: ['tokenDigest', 'revokedAt'],
      filters: { name: this.name as string },
    })) as { tokenDigest: string; revokedAt: string | null }[];
    if (!stored) return;
    if (stored.tokenDigest !== this.tokenDigest) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )}: the sign-in can't be changed; revoke it and make a new one.`
      );
    }
    if (stored.revokedAt && !this.revokedAt) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )} was revoked; a revocation is never undone (make a new sign-in).`
      );
    }
  }

  static getListViewSettings(): ListViewSettings {
    return { columns: ['name', 'fullName', 'madeAt', 'revokedAt'] };
  }
}
