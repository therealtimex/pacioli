### Fixed

- **Setup checks the currency a company is actually created in, wherever it comes from** (Refs #168). A code no longer in use set in PACIOLI_CURRENCY (BGN, for example) is refused, naming the code that replaced it, when the server starts and on the setup page; a country without a currency of its own needs one given at start too, instead of silently getting Afghan afghani; and a further company is checked the same way. The setup page now says, in English, Vietnamese or Polish, which currency replaced a withdrawn one. Companies already set up keep their currency.
