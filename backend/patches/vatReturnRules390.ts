/**
 * Pacioli (issue 390): from here on [22] of the VAT return, when it comes from
 * the books, doesn't take off the VAT withheld for foreign contractors that is
 * still on 33311. This changes nothing in the file; when it ran is what
 * agent-tools/vatReturnChanges.ts reads to say which periods an earlier
 * version can have shown with the lower figure.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
