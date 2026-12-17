### Fixed

- **When a cancel is refused because stock went below zero, the message gives the right date for the missing receipt** (Refs #194). It said the receipt could be dated the day stock went below zero. When that day is later than the document you are cancelling, the receipt must be dated before that day, and the message now says so.
