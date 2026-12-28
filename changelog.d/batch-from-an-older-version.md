### Fixed

- **A batch that waits from an older version** (Refs #133, Refs #271). If it holds a payment whose direction Pacioli corrected, the refusal says so again. And if that payment is discarded after such a refusal, the batch ends, as before v0.4.77: ask again for what is left in it.
