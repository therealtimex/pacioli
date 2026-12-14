### Fixed

- **A document can be saved again after a save was refused, without reloading it.** When a save was refused (a missing value, or a check such as a discount below zero), fixing the problem and saving again said the document "has been modified after loading, please reload entry", though nothing had been saved. The next save now goes through.
