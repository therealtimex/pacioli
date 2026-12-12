### Fixed
- **The owner's settings answer counts an investment value** ([#105](https://github.com/therealtimex/pacioli/issues/105) 105-3a, found with P5b): a value-only `POST /api/approvals/settings` said `changed: false` with no `actionId`, though it recorded one.
