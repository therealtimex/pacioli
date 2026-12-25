/**
 * Pacioli (issue 298): from here on the VAT return leaves the VAT on a foreign
 * contractor's bill out of [24], as it counts the VAT withheld for them. This
 * changes nothing in the file; when it ran is what
 * agent-tools/vatReturnChanges.ts reads to say which periods an earlier
 * version can have shown with that VAT deducted.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
