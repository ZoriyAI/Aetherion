# Pilot 2 companion protocol

This directory contains pre-integration protocol checks. There is no installed Capacitor build,
mDNS service, microphone, native QR scanner or WebSocket server in this revision.

With Node 24 and client-i18n dependencies installed, run `npm --prefix mobile-shell run check`
from pilot-v2. The v2 schema owns the wire envelope. Reuse a single operation UUID as turnId,
keep action fields inside payload, verify context and monotonic version before consuming ACK.
A gap requires RESUME. An unacknowledged operation across a version change must be reconciled,
never replayed blindly. A guest item response uses a closed allowlist. This check supplements
the actual server projection and never grants privileges. Internal contracts for ACK/reconciliation
still require a round trip against the future Ktor service.

Follow ADR 0010. Apply device insets only to the root. Native and web layers must agree
which one owns them. Archive 07 needs screen-by-screen confirmation before art integration.
