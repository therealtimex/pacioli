/**
 * Pacioli (issue 279): from here on, the VAT books don't show VAT moving
 * between a company's own VAT accounts as paid to the tax office. This
 * changes nothing in the file; that it ran, and when, is what
 * agent-tools/books/correctedTax.ts reads to say, under a book, what was
 * shown for this file before.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
