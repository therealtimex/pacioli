import packageJson from '../package.json';

/** SystemSettings' field: the oldest Pacioli that may open a company file. */
export const MIN_APP_VERSION = 'minAppVersion';
/** The release users see; `version` stays Frappe Books' (docs/versioning.md). */
export const RUNNING: string = packageJson.pacioliVersion;
