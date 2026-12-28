/**
 * Pacioli (issue 423): from here on tax on a bill that the supplier isn't paid
 * no longer lowers [23] of the VAT return, on an account that isn't for VAT by
 * its number. This changes nothing in the file; when it ran is what
 * agent-tools/vatReturnChanges.ts reads to say which bills an earlier version
 * showed otherwise.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
