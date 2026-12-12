### Fixed

- **The test suite no longer runs out of memory as it grows** (imac-spec-leaks). The test runner kept every finished test, and with it everything that test's spec file had set up: its companies, servers and sample data. Run in one process, the suite's memory grew to 2.8 GB by its end, and the macOS runner had died at 2.6 GB. The test harness (tests/harness/isolate.ts) now lets go of what a spec file's tests held once they have finished, and the whole suite peaks at about 1 GB. No test changed.
