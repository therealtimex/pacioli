/**
 * Pacioli (issue 299): from here on each line of a sale has its own template's
 * tax in this file's VAT return. This changes nothing in the file; when it ran
 * is what agent-tools/vatReturnChanges.ts reads to name the sales that an
 * earlier version can have shown with other figures.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
