/**
 * Pacioli (issue 435): from here on VAT that is still unpaid takes nothing off
 * [22] of a later VAT return, where that can be proved. This changes nothing
 * in the file; when it ran is what agent-tools/vatReturnChanges.ts reads to
 * say which returns an earlier version can have shown with less.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
