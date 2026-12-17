### Fixed

- **A customer whose loyalty points are below zero can buy again** (Refs #214). Points go below zero when a sale is cancelled or returned after the customer has used the points it gave. From then on Pacioli refused to post any sale or credit note for them, even one that used no points, with a message like "only has -70 points". One such sale at a till also kept its whole session from posting. This could happen in versions up to 0.4.28. Nothing needs correcting: after the update, the documents that were refused can be posted.
  - **Using more points than the customer has** is still refused.
