# Historical v1 migration regression

The checked fixture in `arch-tests/src/test/resources/legacy-v1-544da1c/`
was produced by the unmodified `544da1c04ee9abb26ee7b0e094fc26f5adb1ffbd`
distribution, using its actual `ItemSession.create`, recipe decoder, blueprint
admission and SQLite storage. The generator is compiled against that distribution
and runs in a separate JVM containing only its jars. It does not call the current
v2 encoder or insert hand-written save rows. All players and recipes are synthetic.
`provenance.json` pins the historical runtime jars, catalog and generator;
`SHA256SUMS` pins the saved SQLite file and recipe inputs.

The three campaigns contain a custom key with a valid self identity link, a custom
empty container with a 37.5 lb capacity, and the reviewed club with a 20/40 ft light.
The old stage-one save represents one item per campaign. Cross-item container
contents cannot be created by that historical ItemSession; graph persistence has
separate coverage in `SnapshotComponentsTest`.

To regenerate into a **new retained directory**, supply the original distribution
and the classpath of the Kotlin 2.1.21 embeddable compiler with its dependencies:

```sh
python3 verification/legacy-v1/generate.py /path/to/historical/server-app-2.0.0-dev \
  /path/to/new-retained-output --compiler-classpath "$KOTLIN_COMPILER_CLASSPATH"
```

The compiler classpath includes kotlin-compiler-embeddable, kotlin-stdlib,
kotlin-script-runtime, kotlin-reflect, kotlin-daemon-embeddable, trove4j,
kotlinx-coroutines-core-jvm and JetBrains annotations. The historical distribution's
own catalog is required. New SQLite files can have different physical hashes due
to database history timestamps; compare provenance and logical campaign rows.
Never replace the checked historical fixture with a current-version save.

`HistoricalSnapshotMigrationTest` copies the checked file to a retained test
directory, opens all three v1 campaigns, proves resume does not modify their rows,
applies the production backup-aware `snapshotMigration`, independently reopens each
backup and checks its exact pre-migration v1 row, then closes/reopens catalog and
storage. Both recipe decoding and blueprint admission throw if called on that
restart. Identity, logical catalog pin, current physical catalog hash, state
version, actor HP, components, equipment and observer projection are checked.
The checked input's physical hash is unchanged after the test.

The v1 logical snapshot and registry pin is preserved. The v2 payload records the
physical hash of the current verified catalog, so a mechanically equivalent rebuilt
catalog requires no historical fixture mutation. Resume stays read-only; migration
is an explicit operator operation through `SqliteCampaignStorageAdapter.migrateSave`.
These are storage/application integration checks, not network or human acceptance.
