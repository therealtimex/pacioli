/**
 * Pacioli (issue 391): from here on [22] of the VAT return, when it comes from
 * the books, leaves out foreign contractors' VAT on 1331 that no return
 * deducts, adds what a return deducted and nobody booked, and takes off a
 * refund booked in the period. This changes nothing in the file; when it ran is
 * what agent-tools/vatReturnChanges.ts reads to say which periods an earlier
 * version can have shown with another figure.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
