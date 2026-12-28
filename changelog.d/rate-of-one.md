### Fixed

- **An exchange rate of 1 between two currencies is named** (Refs #436). Your agent could draft a bill made from a goods receipt so: 222,739 đồng became 222,739 dollars. Right only for two currencies of the same value; nothing is stopped.
  - The approval page says it before you approve, also when a posted document has a rate of 1 already.
  - Month end names the posted ones that are still open or dated in the month, and your agent's lists name all of them, also paid ones.
  - Year-end rates leave them out and say so, unless the rate given is about 1 too. Up to v0.4.78 one such bill gave a loss of nearly the whole rate.
