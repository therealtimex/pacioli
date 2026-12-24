### Fixed

- **Pacioli starts in seconds, on a small machine too** (Refs #374). It used to translate its own source at every start: about 15 seconds on a fast Mac, and more than the 30 seconds RealTimeX waits after an update on a small server, which then went back to the old version. Now that is done once, when Pacioli is built. Held to a fifth of the CPU, an update that took 80 seconds takes 4 to 8, with its backup.
  - It needs about a quarter of the memory it needed just after a start.
  - `/api/health` names the version also while Pacioli starts and while it waits for its first company.
  - The scripts that check a company file, such as `yarn books:unposted`, work in the installed app; before, they stopped with an error there.
  - The plugin's README says what to look at after an install and an update: the version, the backup made just before it, and in which workspaces Pacioli's skill is on.
