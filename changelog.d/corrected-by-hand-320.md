### Fixed

- **Prepaid and deferred: a schedule that you already corrected by hand isn't named again** (Refs #320). When a second bill on the same account was returned, Pacioli asked you to correct both. Following that for both took the first one's months out of the cost twice. Now it names only the one that still needs it, with its amount, and how to take it back once. Where your books can't tell which one was corrected, it says so and gives the total that is left.
  - **For your agent:** link such an entry to the return (`links`), so that Pacioli knows what it corrects.
