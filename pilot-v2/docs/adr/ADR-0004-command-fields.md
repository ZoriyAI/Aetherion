# ADR 0004. Enforce the existing command contract

The supplied WebSocket schema lists turnId and stateVersion as optional on all messages.
The master specification requires both on every COMMAND. Bind the existing campaign, actor, turn and
version fields to COMMAND via a schema condition. Keep negotiation and heartbeat frames separate.
This is a schema check. It does not demonstrate transport, authorization or idempotent replay.
