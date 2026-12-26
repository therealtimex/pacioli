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
 * digest never changes once saved, and a revocation is fixed once written:
 * never undone, moved or reworded (a cashier who needs a sign-in again gets
 * a new one). A cashier is never deleted: sessions name it. Its id is
 * `CSH-` + 8 lower-case hex characters, made by the server. Only `fullName`
 * may change (a typo); sessions keep their own `cashier` text. Issue 398: the
 * owner's key signs the row (`keyId`, `signature`), the name too, so whatever
 * changes it signs it again (agent-tools/cashierRow.ts).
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
  keyId?: string | null;
  signature?: string | null;

  async beforeSync(): Promise<void> {
    await super.beforeSync();
    // core-dev r64: a hand-made row can't take an arbitrary id.
    if (!/^CSH-[0-9a-f]{8}$/.test(String(this.name ?? ''))) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )}: an id is CSH- and 8 lower-case hex characters, made by the server.`
      );
    }
    if (!/^[0-9a-f]{64}$/.test(String(this.tokenDigest ?? ''))) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )}: tokenDigest is the SHA-256 of the sign-in (64 hex characters), never the sign-in itself.`
      );
    }
    if (this.notInserted) return;
    const [stored] = (await this.fyo.db.getAllRaw(ModelNameEnum.TillCashier, {
      fields: ['tokenDigest', 'revokedAt', 'revokedBy', 'revokeReason'],
      filters: { name: this.name as string },
    })) as {
      tokenDigest: string;
      revokedAt: string | null;
      revokedBy: string | null;
      revokeReason: string | null;
    }[];
    if (!stored) return;
    if (stored.tokenDigest !== this.tokenDigest) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )}: the sign-in can't be changed; revoke it and make a new one.`
      );
    }
    // core-dev r64 (A): once written, a revocation is fixed: its time, who
    // and why never change, and it is never cleared.
    const time = (v: unknown) => (v ? new Date(v as string).getTime() : null);
    const text = (v: unknown) => (v ? String(v) : null);
    if (
      stored.revokedAt &&
      (time(stored.revokedAt) !== time(this.revokedAt) ||
        text(stored.revokedBy) !== text(this.revokedBy) ||
        text(stored.revokeReason) !== text(this.revokeReason))
    ) {
      throw new ValidationError(
        `Till cashier ${String(
          this.name
        )} was revoked; a revocation is never undone or changed (make a new sign-in).`
      );
    }
  }

  // core-dev r64 (B): never deleted, linked from a session or not.
  async beforeDelete(): Promise<void> {
    await super.beforeDelete();
    throw new ValidationError(
      `Till cashier ${String(
        this.name
      )} is never deleted: revoke it instead (sessions name their cashier).`
    );
  }

  static getListViewSettings(): ListViewSettings {
    return { columns: ['name', 'fullName', 'madeAt', 'revokedAt'] };
  }
}
