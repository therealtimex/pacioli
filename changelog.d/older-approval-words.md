### Fixed

- **An approval from before an update: the refusal says more exactly why it is asked for again (Refs #457).** Nothing is posted without a new approval, as before.
  - A batch of documents approved in an old version, up to v0.4.55 for example, said of an invoice made from a goods receipt or shipment that it "changed after it was put in" the batch, though nobody had edited it. It now says what an approval covers since v0.4.90.
  - Where such a document also posts other amounts than were approved, the refusal says that too, and names them.
