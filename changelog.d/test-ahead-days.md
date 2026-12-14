### Added

- **For developers: `./scripts/test.sh --ahead=<days>` runs the tests as if it were that many days later** (Refs #152). It finds a test that passes today and fails on a later day, before that day comes. The first line names the moment the run's clock starts at.
