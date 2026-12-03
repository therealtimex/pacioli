import { t } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ReadOnlyMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { assertDimensionNotInUse } from './dimensions';

/**
 * Pacioli (#42, lead core2-task r64/r65): a cost centre, a tree as accounts
 * are. A centre's parent is a group, and stays the one it was saved with,
 * so no centre is its own descendant (the self-link schemas/tests/
 * testLinkCycles allows), and a group keeps its children: it can't stop
 * being a group while it has any. Posting to a group centre is refused at
 * a document's save, as for group accounts (#42 P2).
 */
export class CostCenter extends Doc {
  parentCostCenter?: string;
  isGroup?: boolean;
  disabled?: boolean;

  readOnly: ReadOnlyMap = {
    parentCostCenter: () => this.inserted,
  };

  /** #42 P2: one in use is refused in words; disable it to retire it. */
  async beforeDelete() {
    await assertDimensionNotInUse(this);
    await super.beforeDelete();
  }

  async validate() {
    await super.validate();
    const name = this.name ?? '';
    const parent = this.parentCostCenter || null;
    if (parent) {
      if (parent === name) {
        throw new ValidationError(
          t`Cost centre ${name} can't be its own parent.`
        );
      }
      const row = (
        (await this.fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
          fields: ['isGroup'],
          filters: { name: parent },
        })) as { isGroup?: unknown }[]
      )[0];
      if (row && !Number(row.isGroup)) {
        throw new ValidationError(
          t`Cost centre ${name}: its parent ${parent} isn't a group; a cost centre goes under a group.`
        );
      }
    }
    if (this.notInserted) {
      return;
    }
    // The stored row, not the cache (which may be this very instance).
    const stored = (
      (await this.fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['parentCostCenter', 'isGroup'],
        filters: { name },
      })) as { parentCostCenter?: unknown; isGroup?: unknown }[]
    )[0];
    if (!stored) {
      return;
    }
    const before = (stored.parentCostCenter as string | null) || null;
    if (before !== parent) {
      throw new ValidationError(
        t`Cost centre ${name} stays under ${
          before ?? 'no parent'
        }: a cost centre's parent can't change once it is saved.`
      );
    }
    if (Number(stored.isGroup) && !this.isGroup) {
      const children = (await this.fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['name'],
        filters: { parentCostCenter: name },
      })) as { name: string }[];
      if (children.length) {
        throw new ValidationError(
          t`Cost centre ${name} has cost centres under it (${children
            .map((c) => c.name)
            .join(', ')}), so it stays a group.`
        );
      }
    }
  }
}
