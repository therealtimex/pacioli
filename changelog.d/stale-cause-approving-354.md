### Changed

- **Approvals: why a request no longer covers its document is said in more places** (Refs #354). What is approved, refused or posted stays the same.
  - Approving such a request is refused as before, and the refusal now names the cause where Pacioli knows it, as posting does: the request is from before v0.4.49, or an account's exchange rate moved. It only said that the document had changed.
  - In the list, a batch in which nobody edited anything reads "Out of date", and its line says how many documents it no longer covers, not that they changed.
  - When an entry of a batch can't be posted, a later one that nobody touched is no longer named as changed, and the batch reads "Can't post".
  - An exchange rate can also move because an entry was cancelled. The words say so now.
