### Fixed

- **A click right after an empty or half-typed date reaches its button** (Refs #403). Leaving such a date shows the form it wants, "Type the date as YYYY-MM-DD", and everything below moves down. That happened while you were still clicking, so the first click or tap on a button or box below the date could be lost. It now waits until your click has arrived.
