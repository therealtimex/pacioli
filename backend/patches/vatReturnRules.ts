/**
 * Pacioli (issues 289 and 291): from here on, the VAT return counts sales on a
 * company's own clear tax templates, and purchase VAT on 1332 or held until
 * payment. This changes nothing in the file; that it ran, and when, is what
 * agent-tools/vatReturnChanges.ts reads to compare only periods that an
 * earlier version can have shown.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
