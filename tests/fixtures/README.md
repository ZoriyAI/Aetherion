# Retained original v8 encounter oracle

`v8_authentic_dnd2024_sim.original.py` is a byte-for-byte copy of the owner's
original `scripts/v8_authentic_dnd2024_sim.py` from Master Kit v8. It was restored
from `.local/kit-v8/aetherion_pilot_master_kit_v8/scripts/` on 2026-12-22.

SHA-256: `1f9b7db6f9b042a6f5e51caa08be41bb7b225b21d16e21d74044883a7dcd4039`.
This is the same digest already pinned by `strict-encounters.test.ts` before this
copy was made. The test verifies it before and after running its functions.

The fixture is author evidence, not a new implementation or generated expected
output. Tests use `runpy` with a non-main name and invoke only the encounter,
DPR-to-dice, and damage functions. They do not run the historic full simulation
or its private-document checks. The fixture's Python PRNG is confined to this
legacy test oracle; production dice keep using the secure rules-engine source.
