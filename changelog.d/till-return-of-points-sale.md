### Fixed

- **The till no longer pays back a return of a sale paid with loyalty points** (Refs #180). Such a return isn't supported yet, but the till accepted it and paid back more than the customer had paid. It now refuses when the sale is picked, before anything is recorded or paid. If an open session already holds one, discard that return before closing.
