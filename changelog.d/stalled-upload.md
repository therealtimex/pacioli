### Fixed

- **An upload that stops halfway no longer holds up everybody else** (Refs #401). If a connection broke while a file or an entry was being sent, everything else in that company waited until the connection ended, for up to five minutes. Now Pacioli takes the whole request first, and one that sends nothing for 30 seconds is given up. If a great many large files are sent at the same moment, the last ones are asked to try again.
