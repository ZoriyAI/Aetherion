# Legacy author parity reference

`dnd2024_core_mechanics_v13.v14-original.ts` is the byte-identical source from
`engine/dnd2024_core_mechanics_v13.ts` in the owner's Master Kit v14.

SHA-256: `e40f3aec92a8bd032160d4c728560cd3ec7588f79bb79c25dcc5525fa7c82432`.

This reference intentionally retains the author's half-caster rounding and cloth
threshold errors. Only audit tooling and legacy parity tests import it. Production
imports use `../dnd2024_core_mechanics_v13.ts`, where those errors are corrected.
Parity with this snapshot establishes provenance, not D&D correctness.

The matching unmodified Python author oracle remains
`scripts/v14_master_dnd2024_world_physics_sim.py`, SHA-256
`3a60c8171012727bea5b41ecb8c1d2ea12a101c59fe5f2b58fd944e1b5db07f9`.
