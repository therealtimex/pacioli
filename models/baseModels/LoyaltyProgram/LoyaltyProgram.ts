import { DocValue, DocValueMap } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { ListViewSettings, ValidationMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { CollectionRulesItems } from '../CollectionRulesItems/CollectionRulesItems';
import { getLoyaltyProgramStatusColumn } from '../../helpers';

export class LoyaltyProgram extends Doc {
  collectionRules?: CollectionRulesItems[];
  expiryDuration?: number;
  maximumUse?: number;
  used?: number;
  disabledByUsage?: boolean;
  status?: 'Active' | 'Expired' | 'Disabled' | 'Maxed';

  override async set(
    fieldname: string | DocValueMap,
    value?: DocValue | Doc[] | DocValueMap[],
    retriggerChildDocApplyChange = false
  ): Promise<boolean> {
    // #82: an explicit switch (including false -> false) or a new limit
    // owns the configuration. A later cancellation must not undo it.
    const configured =
      typeof fieldname === 'string' &&
      value !== undefined &&
      (fieldname === 'isEnabled' ||
        (fieldname === 'maximumUse' && value !== this.maximumUse));
    const changed = await super.set(
      fieldname,
      value,
      retriggerChildDocApplyChange
    );
    const cleared = configured
      ? await super.set('disabledByUsage', false)
      : false;
    return changed || cleared;
  }

  validations: ValidationMap = {
    used: (value: DocValue) => {
      const used = value as number;
      const maximumUse = this.maximumUse as number;

      if (used < 0) {
        throw new ValidationError('Used count cannot be negative');
      }

      if (maximumUse > 0 && used > maximumUse) {
        throw new ValidationError('Used count cannot exceed maximum use limit');
      }
    },
    maximumUse: (value: DocValue) => {
      const maximumUse = value as number;

      if (maximumUse < 0) {
        throw new ValidationError('Maximum use cannot be negative');
      }
    },
  };

  static getListViewSettings(): ListViewSettings {
    return {
      columns: ['name', getLoyaltyProgramStatusColumn(), 'fromDate', 'toDate'],
    };
  }
}
