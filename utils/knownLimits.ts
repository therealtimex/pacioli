/**
 * The page of what a version of Pacioli doesn't do yet, or does wrong, as it
 * was published with that version: `version` is package.json's
 * pacioliVersion. Settings links to it and /api/health names it.
 */
export const knownLimitsPage = (version: string) =>
  `https://github.com/therealtimex/pacioli/blob/v${version}/docs/known-limits.md`;
