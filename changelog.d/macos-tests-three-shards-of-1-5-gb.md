### Fixed

- **The macOS CI tests run in about 11 to 13 minutes, not 18 to 22** (imac-shard-plan). On GitHub's macOS runner (3 cores, 7 GB), `scripts/test.sh` now runs the suite in 3 shards with a 1.5 GB heap ceiling each, not 2 shards of 3 GB: a shard holds at most 160 spec files, not 250, and its heap ceiling is never under 1.5 GB, not 3 GB. The 3 GB ceilings promised more memory than that runner has, and the heaps grew into it. Measured there with every test passing: 631 and 772 s, against 1,099 to 1,298 s before.
