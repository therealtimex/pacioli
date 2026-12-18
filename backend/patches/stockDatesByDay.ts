/**
 * Pacioli (issue 184): from here on, a stock document's date is stored as its
 * day. Older rows stay as they are: nothing records the time zone they were
 * saved in. This changes nothing in the file; that it ran, and when, is what
 * models/inventory/stockOrder.ts reads to keep the older rows in the order
 * their costs were worked out in.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };
