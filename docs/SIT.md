# SIT — the test copy of NexusHub

- **What:** a second NexusHub at http://127.0.0.1:3300, built from the branch being tested. The live one stays on :3200.
- **Data:** a copy of the live database taken when SIT was first started (`~/.nexushub-sit/COPIED_AT` says when).
  Nothing done in SIT reaches the live data. `bash scripts/sit.sh --fresh` takes a new copy.
- **Models:** SIT can chat with and test the real models, but it can never load, unload, free GPU memory or run
  benchmarks — those answer "SIT test copy: not done". Phone alerts and provider keys are not copied.
- **Start:** `bash scripts/sit.sh` (or the `nexushub-sit` preview in Claude Code). Stop: Ctrl-C.
- **POC results** from each page's "? Guide" are saved in `~/.nexushub-sit/poc-tests.json`.
