# ADR 0011 · Mobile session boundary

The contract in mobile-shell is a separate testable TypeScript client seam for
future WS v2. It neither authorizes observers nor calculates any rules. Version
gaps require resynchronization. Do not resend a mutation with a fresh ID on
reconnect. Server acknowledgements need a real Ktor round trip before protocol
acceptance. Device insets have one owner. The entry UI is delivered separately
by the LAN process. No APK or signed iOS build is implied by the adapter tests.
