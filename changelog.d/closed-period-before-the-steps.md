### Fixed

- **Pacioli checks the closed period before suggesting cancellations** (Refs #491, #492). If a goods receipt or supplier bill was dated on or before the closing date, Pacioli could tell your agent to cancel a later shipment or payment first. It now reports the closed period before suggesting any such steps. The update doesn’t restore documents already cancelled.
