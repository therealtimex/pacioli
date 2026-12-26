### Fixed

- **A backup that you moved out of the `backups` folder and put back stays there** (Refs #373). Pacioli removed it at the next start when it was old enough, without a word. Settings, Backups now shows where the folder is.
  - The surest way to keep a copy is still to rename it, so that its name starts with `manual-`: Pacioli never removes those.
  - It works from the first start with this version. Did you move copies out before that? Start once first, then put them back.
  - A copy that you move out and put back between two starts counts as never moved.
