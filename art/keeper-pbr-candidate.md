# Keeper material study

`keeper-pbr-candidate.py` makes an isolated, retained material study from an existing saved Blender Keeper source. It refuses an existing output directory. Run with Blender background mode and `--python-exit-code 1`, passing the source blend before `--python` and a fresh `--out-dir` after `--`.

The study preserves original geometry, UVs and every morph coordinate, records their hash before/after, replaces the active surface with a non-emissive Principled shader while retaining original nodes, exports a GLB and creates four native renders. The source file and active web asset are never written.

This pipeline **does not turn the current projected portrait relief into a genuine head**. The selected original artwork contains baked lighting and hair. No clean skin albedo, normal maps, extra expressions or anatomical components are invented. Successful material export cannot accept the character.

On 2026-12-23 Blender 5.3.1 exported and rendered the material study from a local source and reimported the GLB. The validator exited with code 2. Five gates still failed including 19 missing ARKit channels, head volume, mouth anatomy, separate eyeballs and separate hair/beard. Only the material gate improved. The study retains 10,032 vertices, 19,216 triangles and a depth/width ratio of 0.456. A fresh import confirmed 33 nonzero morphs with neutral starting weights.

Review `profile.png` before accepting any derivative: the relief and posterior sphere are separated. Compare `front.png` with `roundtrip-front.png`: hidden-render source eye-energy spheres are visible after GLB import. This candidate is a retained lighting study, **HOLD for integration**. A real original-character sculpt and native/browser/device visual acceptance remain required.
