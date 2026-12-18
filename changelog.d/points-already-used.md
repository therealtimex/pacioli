### Added

- **A warning when loyalty points were already used** (Refs #197). When you cancel a sale, or take its goods back, after the customer has used the points it gave, Pacioli now says so: on which sales they were used, how many points, and what they were worth. You see it on the approval page, in a batch, and afterwards on the document's own page; the agent gets it in its answer.
  - **In a batch,** a till session's too, each document is judged in the order the batch posts: after the points the documents before it earn, use or take back.
  - **It only warns.** You can still approve. The later sales don't change, and the points aren't taken off what the customer earns later.
  - **On the customer's loyalty page,** a notice names the sales that used such points, also ones from before this version.
