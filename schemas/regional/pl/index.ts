import { SchemaStub } from '../../types';
import AccountingSettings from './AccountingSettings.json';

/**
 * Pacioli task set1 (#129): a Polish company's NIP
 * (AccountingSettings.taxId), which prints already label "NIP". A Single's
 * field: one stored row once set, so a file made before reads it as empty,
 * with no migration.
 */
export default [AccountingSettings] as SchemaStub[];
