# ADR 0002. Shared message formatting contract

The owner approved Unicode-3.0 for code and CC-BY-4.0 only for data.
Use ICU4J behind the world-skin formatter adapter and intl-messageformat behind the TypeScript adapter.
Verify plural, select, interpolation and missing keys with a shared contract in both runtimes.
Include the original notices with distributions. Reject unknown or forbidden licenses.
The client package tests formatting only. It introduces no new gameplay interface.
