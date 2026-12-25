### Fixed

- **Your latest decision about a document counts** (Refs #383). After you had approved a draft and then rejected it, in another request or in a batch, it could still post on the earlier approval. Now a rejection takes back every earlier approval of that document, alone or in a batch. **At the update, an approved request that is older than a rejection of the same document stops posting; your agent has to ask again.**
  - **A batch** posts its other documents and says which it left out. With a journal entry left out, nothing of the batch posts, as entries can belong together.
  - **A Delegate** can't approve what a person rejected while it is still the same, nor, for seven days, any document of the same kind, customer or supplier and total. That also holds when your agent discards the document and makes it again. A journal entry has no customer or supplier, so there the kind and total decide. Goods without a value have no total, so for them only the same document counts.
  - A document that was rejected before says so on its page, and in a batch: who, when and why, and what has changed since.
