### Fixed

- **After another program has let go of the company file, Pacioli reads the settings again before the next step** (Refs #401). If nobody could even read the file while a setting was being changed, a page or a posting could go on with the value that had not been saved, until that setting was opened or changed again.
