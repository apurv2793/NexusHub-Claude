# Building art slots

Drop a picture here and the building shows it. No code change needed (docs/CITADEL-MODULES.md Part D).

| File | Size and look | Where it shows |
|---|---|---|
| `<id>.webp` | 1024 × 1024, transparent background, three-quarter view from about 35° above (the 3D camera's angle), warm painterly style, about one hex wide | 3D: a painted cut-out on the building's hex. Pixel: the room's backdrop |
| `<id>.pixel.png` | Optional pixel-art version of the room backdrop | Pixel only; used before the `.webp` |
| `<id>.glb` | A real 3D model (glTF binary), base at y = 0, about one hex wide | 3D: replaces the cut-out and the stand-in |

Until a file exists, the building uses a stand-in from the KayKit 3D pack or a labelled signpost. Each image should show the building's function and the live state it animates (below).

| id | Building · plain name | Phase | Must show (live state it animates) |
|---|---|---|---|
| `b01` | Oracle Keep · Home | P1 | Orb glow = system health; banner names any offline machine |
| `b02` | Arena · Live debate | P1 | Heroes duel; crowd = rounds done; “!” when agents ask you |
| `b03` | Quest Board · Debates list | P1 | Pinned notices: red = needs you, blue = running |
| `b04` | Trophy Hall · Answers | P1 | A chest per finished debate; glows 24 h when new |
| `b05` | Guild Halls · Panels | P2 | A hall per panel, banner in its colour, heroes idle inside |
| `b06` | Recruiting Hall · Panel editor | P2 | Notice of the last panel changed; scaffolding while a draft is unsaved |
| `b07` | War Table · Visual flow editor | P2 | Pieces on the map table mirror the panel last opened |
| `b08` | Seer’s Tower · Advisor | P2 | Crystal pulses while the advisor works |
| `b09` | Courier Station · Request queue | P3 | A courier on the road per running request |
| `b10` | Caravan Yard · Batches | P3 | Caravans; cargo loaded = tasks done |
| `b11` | Embassy · Services | P3 | A flag per product; a desk per service |
| `b12` | Harbour · Published APIs | P3 | A ship per API; sails up = accepting calls |
| `b13` | Armoury · Models & seats | P4 | A weapon per model; lit = loaded; lock = reserved |
| `b14` | Proving Grounds · Exam board | P4 | A training dummy per exam; struck while one runs |
| `b15` | Mine · Model catalog | P4 | An ore cart per candidate model |
| `b16` | Alchemist’s Lab · Training & versions | P4 | Flasks bubble while a shadow test runs |
| `b17` | Smithies · Machines & load | P4 | A forge per machine; fire = real memory load |
| `b18` | Bellows House · Model providers | P4 | A bellows per provider; pumping = online |
| `b19` | Clock Tower · Calendar | P4 | Clock shows time to the next booking; bell before a window |
| `b20` | Gatehouse · Settings | P4 | Gate open = signed in |
