### Fixed

- **Till > Sell reaches a session left open on the company's first till** (Refs #228). The company's first till is the one with no name. If a till was named under Point of Sale while that till still had a session open, Sell listed only the named till. The open session couldn't be reached there to go on selling or to close it; Close the till and Till sessions still listed it. Sell now lists that till first, as the main till, until its session is posted. Once posted, only the named tills are listed, and a new session opens on a named till, as before.
