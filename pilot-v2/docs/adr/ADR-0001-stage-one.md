# ADR 0001. Isolated JVM engine and audited catalog

Accepted for stage 1. The reference tree is 116ce079be2aedc2cca8c642ad6b49aa767470f3.

## Decision
Keep all new application sources under pilot-v2. Build eight Gradle modules with Kotlin 2.1 and Java 21.
The core-domain module owns typed values, immutable blueprints, instance components, action providers and domain ports.
The components model weapons, equipment, light, material parts, magic, containers, keys and consumables independently.
The core-rules module validates recipes and state. Infrastructure cannot relax those checks.
The catalog-store adapter reads an immutable, SHA-256-pinned catalog. A separate writable SQLite file uses WAL for campaigns.
The observer-projection module discloses facts per actor. Only projected data reaches world-skin for presentation.
The ai-director adapter validates untrusted JSON. The server-app composition root connects these ports.
The arch-tests module enforces dependency direction and tests the composed runtime.

## Alternatives and risks
Changing journal mode on the source catalog changes pinned bytes. Keep that file read-only and activate WAL on saves.
Sharing TypeScript application code with the JVM would preserve implicit UI dependencies. Reuse signed-off data and test vectors.
Reference-only facts cannot authorize combat. Unknown mechanics remain unavailable until a verified adapter exists.
Future combat, protocol transport and clients retain their separate acceptance gates.

## Rollback
Retain the original worktree, catalog and backups. Stop the new process and reopen the previous copy with its original pin.
Do not silently downgrade a campaign or promote the stage branch before the required checks pass.
