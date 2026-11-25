import { SchemaStub } from 'schemas/types';
import IndianSchemas from './in';
import SwissSchemas from './ch';
import VietnamSchemas from './vn';

/**
 * Regional Schemas are exported by country code.
 */
export default {
  in: IndianSchemas,
  ch: SwissSchemas,
  vn: VietnamSchemas,
} as Record<string, SchemaStub[]>;
