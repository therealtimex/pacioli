### Fixed

- **An invoice or quote line refuses a discount amount below zero** (Refs #133). A negative discount raised the price without saying so. It is now refused as it is entered, and a draft saved with one before still opens but can't be saved or posted until the discount is 0 or more. Documents already posted are left as they are.
