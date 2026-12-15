### Fixed

- **Vietnam households: the tax status's "from" day follows the company's year at New Year** (Refs #152). Where the server sends no year, the day now comes from the company's time zone, so in the first hours of 1 January it is the new year's first day, not the old one's.
