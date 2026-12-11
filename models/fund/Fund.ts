import { t } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

/**
 * Pacioli (#104 P1): a homeowners' association's fund (models/fund/funds.ts).
 * Its accounts are names, not links (an account links its fund; a link back
 * would make the two load each other, schemas/tests/testLinkCycles), so a
 * name is checked here: an account that exists, is no group, and is of the
 * root type its use needs.
 */
export class Fund extends Doc {
  kind?: string;
  balanceAccount?: string;
  interfundAccount?: string;
  operatingInterfundAccount?: string;

  async validate() {
    await super.validate();
    const uses: [string, string, string][] = [
      ['balanceAccount', 'Equity', 'fund balance account'],
      ['interfundAccount', 'Asset', 'interfund account'],
      [
        'operatingInterfundAccount',
        'Asset',
        "operating fund's interfund account",
      ],
    ];
    for (const [field, rootType, words] of uses) {
      const name = this.get(field) as string | undefined;
      if (!name) continue;
      const [row] = (await this.fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['rootType', 'isGroup'],
        filters: { name },
        limit: 1,
      })) as { rootType: string; isGroup: unknown }[];
      if (!row)
        throw new ValidationError(
          t`The ${this.name as string}'s ${words} "${name}" is not an account.`
        );
      if (row.isGroup || row.rootType !== rootType)
        throw new ValidationError(
          t`The ${
            this.name as string
          }'s ${words} must be an ${rootType} account, not a group; "${name}" is not.`
        );
    }
  }
}
