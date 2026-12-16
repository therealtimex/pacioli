### Fixed

- **A serial-numbered unit can be shipped or moved on the day it was received** (Refs #185). Pacioli refused it with "Insufficient Quantity" although it was in stock. It now counts by day, as every other item does. A unit received the next day still can't be shipped today, and a unit can't be shipped twice. If you dated a shipment a day later to get round this, its date stays as you posted it.
