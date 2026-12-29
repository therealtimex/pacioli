/**
 * Pacioli: from here on VAT on sales on an account below 33311, such as
 * 33311-01, counts in the lists, the VAT return and the calendar (issue 427).
 * This changes nothing in the file; when it ran is what
 * agent-tools/vat/below33311.ts reads to say which returns were filed before.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
