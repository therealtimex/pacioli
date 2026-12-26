### Fixed

- **A sales draft with a price rule can be changed after price rules were switched off for the whole company** (Refs #15). The update was refused, and only a new draft helped. It now takes the rule off and works the prices out again, and `update_draft_invoice` names the rule in `pricingRulesRemoved`, as it does when one rule is switched off. A draft that nobody updates keeps its rule's price.
