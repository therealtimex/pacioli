/**
 * Pacioli (issue 379): from here on a debit note and a goods return for goods
 * at two prices ask whether they are the same goods, each on its own draft and
 * approval. This changes nothing in the file; when it ran is what
 * agent-tools/draftedBefore.ts reads to say which drafts were made before. Issue
 * 380 uses it for the time from which a value left without goods is said.
 */
async function execute() {
  // Nothing to change: the record of this run is what is needed.
}

export default { execute };

/** Issue 380's own, so that each of the two runs once. */
export const worthAloneSaid = { execute };
/** Issue 426: the same, for the value at which goods go back. */
export const returnsWorked = { execute };
/** Issue 425: the same, for a bill's rest without goods that went back. */
export const goodsBackSaid = { execute };
