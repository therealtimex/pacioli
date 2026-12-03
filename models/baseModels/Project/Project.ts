import { Doc } from 'fyo/model/doc';
import { assertDimensionNotInUse } from 'models/baseModels/CostCenter/dimensions';

/**
 * Pacioli (#42 P2): a project. Deleting one in use is refused in words,
 * naming what uses it; disable or close it to retire it. A closed or
 * disabled project is refused on a line (assertLineDimensions).
 */
export class Project extends Doc {
  party?: string | null;
  status?: 'open' | 'closed';
  disabled?: boolean;

  async beforeDelete() {
    await assertDimensionNotInUse(this);
    await super.beforeDelete();
  }
}
