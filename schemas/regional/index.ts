import { SchemaStub } from 'schemas/types';
import IndianSchemas from './in';
import SwissSchemas from './ch';
import VietnamSchemas from './vn';
import UnitedStatesSchemas from './us';

/**
 * Regional Schemas are exported by country code.
 */
export default {
  in: IndianSchemas,
  ch: SwissSchemas,
  vn: VietnamSchemas,
  us: UnitedStatesSchemas,
} as Record<string, SchemaStub[]>;
