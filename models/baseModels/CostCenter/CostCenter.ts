import { t } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ReadOnlyMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import { assertDimensionNotInUse, lineUses } from './dimensions';

/**
 * Pacioli (#42, lead core2-task r64/r65): a cost centre, a tree as accounts
 * are. A centre's parent is a group, and stays the one it was saved with,
 * so no centre is its own descendant (the self-link schemas/tests/
 * testLinkCycles allows), and a group keeps its children: it can't stop
 * being a group while it has any. Posting to a group centre is refused at
 * a document's save, as for group accounts (#42 P2); so a leaf on any line
 * or ledger row stays a leaf (lead core2-task r85).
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
    if (!Number(stored.isGroup) && this.isGroup) {
      await this.assertUnusedForGroup(name);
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

  /**
   * #42 P1 (verifier-2 r44 note 2, lead core2-task r85): a leaf on any
   * line (a draft's or an order's too) or ledger row stays a leaf. As a
   * group, its posted rows would read as the group's own next to its
   * children's, and a draft on it would be refused at its next save.
   */
  async assertUnusedForGroup(name: string) {
    const { lines, documents, ledgerRows } = await lineUses(
      this.fyo,
      'costCenter',
      name
    );
    if (!lines && !ledgerRows) {
      return;
    }
    const shown = 5;
    const named =
      documents.slice(0, shown).join(', ') +
      (documents.length > shown
        ? `, and ${documents.length - shown} more documents`
        : '');
    const uses = [
      ...(lines ? [`${lines} line${lines === 1 ? '' : 's'} (${named})`] : []),
      ...(ledgerRows
        ? [`${ledgerRows} ledger row${ledgerRows === 1 ? '' : 's'}`]
        : []),
    ].join(' and ');
    throw new ValidationError(
      t`Cost centre ${name} is used on ${uses}, so it stays a leaf: as a group, they would read as the group's own. Add a new group with new cost centres under it instead, and disable ${name} (disabled) to retire it.`
    );
  }
}
