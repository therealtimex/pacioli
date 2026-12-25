### Fixed

- **The five scripts that check a company file run in the installed app** (Refs #374): `yarn books:unposted`, `books:outstanding`, `books:duplicate-barcodes`, `books:non-nfc` and `books:negative-stock-layers`. In the published versions, at least since v0.4.18, they stopped there with an error before they read anything; from a checkout of the source they ran. They no longer need zsh either, which many a Linux server doesn't have.
