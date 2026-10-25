
## Results

| Date | Test | Result | Evidence |
|---|---|---|---|
| 26 Oct 2026 02:38 | L2 baseline | **Created** | `~/ai-video-k6/inventory/baseline-2026-10-26.sha256` on 419c: 92,465 files (both ComfyUI installs: models, code, custom_nodes, venvs; excludes caches of compiled Python, .git, input/output/temp/user) |
| 26 Oct 2026 02:38 | Model provenance | **Pass (15/15)** | Every new model file's sha256 equals the publisher's Hugging Face hash: LTX-2.5 ×4 (Lightricks; owner browser download, verified on Mac and again on 419c), FLUX.2-klein-4B ×3, Wan 2.2 TI2V-5B ×3 (repo renamed to Comfy-Org/Wan-2.2), SeedVR2-3B ×2, Kandinsky VSR ×3. Unofficial mirror comfyicu/LTX-2.5 rejected (2 hashes differ from Lightricks) |
| 26 Oct 2026 02:10 | T13 (custom nodes) | **Pass** | No `api.ltx.video`, `GemmaAPITextEncode`, `pickle.load(s)`, `requests.get/post`, `urllib.request`, `http.client` or `socket.connect` in `custom_nodes/` (kandinsky6, kandinsky6_sr @ b15e2aa). Both packs' downloaders run only on an explicit `{"confirm": true}` POST. Graphs: re-run when NexusHub's own graphs exist |
