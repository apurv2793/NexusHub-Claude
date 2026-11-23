#!/usr/bin/env python3
"""Generate the deep decision packs for pages 3-10 (same depth as page 1): baseline, review points, questions with
3 mockup options each + recommendation, a preview with the recommendations applied, and a sign-off pack."""
import os, sys
OUT = sys.argv[1]
CSS = """<link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@400;500;600&family=JetBrains+Mono:wght@400;600&family=Unbounded:wght@300;500&display=swap" rel="stylesheet">
<style>
:root{--cy:#00fff0;--mg:#ff3df2;--tx:#dffcff;--dim:#7fa9b2;--ln:rgba(0,255,240,.18);--cl:#ff9a5a;--qw:#ffd15a;--gm:#6fb6ff;--km:#3fe0d0;--mac:#9be7ff;--g4:#5affc0}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Chakra Petch",system-ui,sans-serif;background:radial-gradient(ellipse at 50% 0%,#0f2840,#03050a 60%) #03050a;color:var(--tx);font-size:13px;padding:18px 16px 70px;line-height:1.45}
.pg{max-width:1260px;margin:0 auto}
h1{font-family:Unbounded;font-weight:300;font-size:20px;color:var(--cy)}h2{font-family:Unbounded;font-weight:300;font-size:15px;color:var(--cy);margin:26px 0 6px}
.lead{color:var(--dim);margin:6px 0 10px;max-width:1100px}
.strip{font-size:12px;color:var(--dim);margin:2px 0 10px}.strip b{color:var(--cy)}
.base{display:grid;grid-template-columns:1fr 1fr;gap:12px}.base div{border:1px solid var(--ln);padding:10px 12px}.base h4{color:var(--cy);font-size:11.5px;letter-spacing:.08em;margin-bottom:4px}.base li{margin-left:16px;font-size:12px}
.qh{font-size:14px;color:var(--qw);margin:22px 0 2px}.qs{color:var(--dim);font-size:12px;margin-bottom:8px}
.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
.card{border:1px solid var(--ln);cursor:pointer;position:relative;display:flex;flex-direction:column}.card.sel{border-color:var(--cy);box-shadow:0 0 0 1px var(--cy)}
.card .rec{position:absolute;top:8px;right:8px;font:600 10px "JetBrains Mono";background:var(--cy);color:#000;padding:0 5px;z-index:2}
.nx{background:#05121a;color:var(--tx);font-size:11.5px;padding:10px;min-height:150px;border-bottom:1px solid var(--ln)}
.nx .d{color:var(--dim)}.nx .g{color:var(--g4)}.nx .a{color:var(--qw)}.nx .p{color:#ff9cf7}.nx .c{color:var(--cy)}
.nx .row{border-bottom:1px solid #13414a;padding:3px 0}.nx .box{border:1px solid #13414a;padding:6px;margin:4px 0;background:#0a1c25}
.nx .btn{display:inline-block;border:1px solid var(--cy);color:var(--cy);padding:0 6px;margin:2px 2px 0 0}.nx .btn.f{background:var(--cy);color:#000}
.nx .chip{display:inline-block;border:1px solid #13414a;padding:0 5px;margin:1px}
.nx .bar{display:inline-block;height:7px;background:var(--cy);vertical-align:middle;margin-right:4px}
.body{padding:10px}.body h3{font-size:12.5px;color:var(--cy);margin-bottom:3px}.body p{color:var(--dim);font-size:11.5px}
.prev{border:1px solid #234;background:rgba(0,16,22,.6);padding:14px;margin-top:8px}
.warn{border:1px solid var(--mg);color:#ff9cf7;padding:6px 10px;margin:6px 0;font-size:12px}
.pack{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:10px}.pack div{border:1px solid var(--ln);padding:10px 12px}.pack h4{color:var(--cy);font-size:11.5px;letter-spacing:.06em;margin-bottom:4px}.pack li{margin-left:16px;font-size:12px;margin-bottom:2px}
@media(max-width:900px){.cards,.base,.pack{grid-template-columns:1fr}}
</style>"""
JS = "<script>document.querySelectorAll('.cards').forEach(g=>g.querySelectorAll('.card').forEach(c=>c.onclick=()=>g.querySelectorAll('.card').forEach(x=>x.classList.toggle('sel',x===c))));</script>"

def page(n, name, today, points, questions, preview, pack):
    h = [f"<!doctype html><html><head><meta charset='utf-8'><title>Page {n} {name} pack</title>{CSS}</head><body><div class='pg'>",
         f"<div class='strip'>Design review · page {n} of 10 · <b>{name}</b> · decision pack (prepared; nothing decided)</div>",
         f"<h1>Page {n} · {name}</h1>",
         "<div class='base'><div><h4>TODAY (baseline)</h4><ul>" + "".join(f"<li>{t}</li>" for t in today) + "</ul></div>",
         "<div><h4>REVIEW POINTS ON THIS PAGE</h4><ul>" + "".join(f"<li>{p}</li>" for p in points) + "</ul></div></div>"]
    for qid, title, sub, opts in questions:
        h.append(f"<div class='qh'>{qid} · {title}</div><div class='qs'>{sub}</div><div class='cards'>")
        for letter, otitle, mock, desc, rec in opts:
            h.append(f"<div class='card'>{'<span class=rec>RECOMMENDED</span>' if rec else ''}<div class='nx'>{mock}</div><div class='body'><h3>{letter} · {otitle}</h3><p>{desc}</p></div></div>")
        h.append("</div>")
    h.append("<h2>Preview with the recommendations applied (not decided)</h2><div class='warn'>Shows the page if every recommended option is chosen; change any in the review.</div>")
    h.append(f"<div class='prev'>{preview}</div>")
    h.append("<h2>Sign-off pack</h2><div class='pack'>" + "".join(f"<div><h4>{k}</h4><ul>" + "".join(f"<li>{x}</li>" for x in v) + "</ul></div>" for k, v in pack) + "</div>")
    h.append(JS + "</div></body></html>")
    return "\n".join(h)

P = []
# ---------------- Page 3 Projects
P.append((3, "Projects", [
  "New project board: 5 linked blocks (Brief, Team, Toolbelt, Space &amp; rules, Start)",
  "Project home: Progress, Threads, History, Workspace (📁 not built), Toolbelt &amp; rules",
  "Planning session (thread 0) not built; ⤴ Spin off and planned threads not built"],
 ["AP-06/18 Stays inside NexusHub per project", "AP-28 setup per question (run.json)", "AP-30 run rating in history", "AP-32 history, retention, backups", "Page 1 NC-4: recipes open the launcher (projects can pre-fill it)"],
 [("PJ-1", "Where is \"Stays inside NexusHub\" set for a project?", "Manifold projects must stay inside; other projects may choose.", [
   ("A", "In Space &amp; rules", "<div class='c'>4 · Space &amp; rules</div><div class='box'><span class='g'>🔒 Stays inside NexusHub</span><br><span class='d'>Locked: this project is in Manifold</span></div><div class='box'>Other project:<br>☐ Stays inside NexusHub <span class='d'>(no cloud AIs, no cloud summaries)</span></div>", "Locked on when the product requires it; a plain switch for any other project. One place with the other rules.", True),
   ("B", "Only from the product", "<div class='box'>Product Manifold → 🔒 all its projects</div><div class='box d'>Projects elsewhere: cloud allowed, no switch</div>", "Simplest; a private non-Manifold project can't opt in.", False),
   ("C", "Asked in the Brief", "<div class='c'>1 · Brief</div><div class='box'>Is this private work that must stay on your machines?<br><span class='btn'>Yes</span><span class='btn'>No</span></div>", "Asked up front in plain words; same switch underneath. Can be missed later.", False)]),
  ("PJ-2", "How does a project show its history?", "History block on the project home.", [
   ("A", "List with filters", "<div class='row'>⚔ Debate · 24 Nov · ★4 · 3.2k tokens · <span class='btn'>Open files</span></div><div class='row'>◉ Single · 23 Nov · ★5 · tokens —</div><div class='row'>⛓ Code review v3 · 22 Nov · ★3</div><div class='d'>Filter: type ▾ · rating ▾ · thread ▾</div>", "Scan, filter, open any run's files. Tokens show \"—\" when unmeasured.", True),
   ("B", "Timeline", "<div>23 ─●──●──── 24 ─●─●─</div><div class='d'>dot size = tokens · colour = rating</div>", "Shows rhythm over time; detail one click away.", False),
   ("C", "Grouped by thread", "<div class='row'>Thread 1 · Pricing · 3 runs</div><div class='row'>Thread 2 · Launch plan · 1 run</div>", "Matches the project structure; harder to see the latest run.", False)]),
  ("PJ-3", "Comparing two runs", "From history: tick two runs, then Compare.", [
   ("A", "Side by side", "<div class='box'>Run A (opus) │ Run B (sonnet)<br>seats · answers · verdict 78 │ 84 · tokens 3.2k │ 2.1k</div>", "Same rows next to each other; good for model or prompt comparisons.", True),
   ("B", "Differences highlighted", "<div class='box'><span class='g'>+ weekly limits blast radius</span><br><span class='p'>− monthly saves process time</span></div>", "Shows what changed in the final answer; best for prompt tweaks.", False),
   ("C", "Scores only", "<div class='box'>A ★4 · 78 · 3.2k │ B ★5 · 84 · 2.1k</div>", "Fast; no detail.", False)]),
  ("PJ-4", "Keeping old runs", "Run folders grow; deletes always go to Trash (owner rule).", [
   ("A", "180 days, then Trash with Confirm", "<div class='box'>12 runs older than 180 days<br><span class='btn'>Move to Trash…</span> <span class='d'>asks first</span></div>", "Nothing leaves without your OK; ★ runs can be kept.", True),
   ("B", "Keep forever", "<div class='box d'>No automatic clean-up</div>", "Simplest; disk keeps growing.", False),
   ("C", "Archive after 90 days, keep ★ runs open", "<div class='box'>Archived (zip) · ★ runs stay open</div>", "Small and findable; reopening takes a step.", False)])],
 "<div style='display:grid;grid-template-columns:220px 1fr;gap:12px'><div class='nx' style='min-height:300px'><div class='c'>▦ Pricing study</div><div class='d'>Progress · Threads · <b class='c'>History</b> · Workspace · Rules</div></div><div class='nx' style='min-height:300px'><div class='box'><span class='g'>🔒 Stays inside NexusHub</span> <span class='d'>(set in Space &amp; rules)</span></div><div class='c'>History</div><div class='row'>☐ ⚔ Debate · 24 Nov · ★4 · 3.2k tokens · <span class='btn'>Open files</span></div><div class='row'>☐ ◉ Single · 23 Nov · ★5 · tokens —</div><div class='row'>☐ ⛓ Code review v3 · 22 Nov · ★3 · 1.1k</div><span class='btn'>Compare 2 selected</span> <span class='d'>Filter: type ▾ rating ▾ thread ▾</span><div class='box' style='margin-top:8px'>📁 Workspace: run folders · 12 runs older than 180 days <span class='btn'>Move to Trash…</span></div></div></div>",
 [("WHAT IT DOES", ["Space &amp; rules holds the privacy switch (locked for Manifold)", "History list with filters, open files, compare two", "Retention: 180 days → Trash with Confirm"]),
  ("BACKEND", ["run.json per question (plan step 2)", "Runs listed per project from data/runs", "Retention job proposes, never deletes", "Tier checked by the runner for every turn"]),
  ("FIT WITH THE GOAL", ["Every run is findable and comparable", "Private projects stay private by rule", "Disk stays under control"]),
  ("YOUR JOURNEY", ["New project → Space &amp; rules: switch (or locked)", "Project home → History → tick 2 → Compare", "Monthly: Move old runs to Trash (Confirm)"]),
  ("TESTS", ["Existing: workspace tests, journeys pj-*", "New: tier locked in Manifold; switch refuses cloud seats; history lists runs; compare opens both; retention never deletes without Confirm"]),
  ("GUIDE STEPS", ["Set privacy in Space &amp; rules", "Open a run's files", "Compare two runs", "Clean up old runs"])]))
# ---------------- Page 4 Recipes
P.append((4, "Recipes", [
  "Recipe studio: Describe / Stages / Canvas; ✓ Check with fixes; ▶ Test run; ★ to publish; versions; Retire to Trash",
  "Chat run type Recipe is a fixed chain today (NC-4 decided: published recipes drive chats, two doors)",
  "Claude drafting and Ask Claude declared \"not built yet\""],
 ["AP-11 recipes drive chats (plan step 6b)", "AP-17 context rule per stage", "AP-33/34/35 prompt blanks, size limits, fill once", "AP-38 judge / reviewer score 0–100", "AP-06 stays-inside check on recipes"],
 [("RC-1", "Editing a stage's prompt", "Each stage gets its own prompt template with blanks.", [
   ("A", "Prompt box with blank chips", "<div class='c'>Stage 2 · Review</div><div class='box'>Review <span class='chip c'>previous</span> against <span class='chip c'>brief</span>. Note <span class='chip c'>steer</span>. Score 0–100.</div><div class='d'>Blanks: question · brief · previous · opponent's last point · summary · steer · <span class='p'>{lessons} after D-4</span></div>", "Free writing; blanks are clickable chips; unknown ones flagged red by ✓ Check.", True),
   ("B", "Form fields", "<div class='row'>Goal: [ ]</div><div class='row'>Reads: [previous ▾]</div><div class='row'>Tone: [ ] · Length: [ ]</div>", "Guided; less freedom.", False),
   ("C", "Describe it; prompt drafted", "<div class='box'>\"Check the draft for missing risks\"</div><div class='d'>→ drafted prompt (local model) · edit</div>", "Fastest; you trust the draft.", False)]),
  ("RC-2", "How much a stage sees (context rule)", "Controls tokens and depth (AP-17).", [
   ("A", "Three choices", "<div class='box'>Sees: <span class='chip'>full answers</span> <span class='chip c'>summary</span> <span class='chip'>none</span></div><div class='d'>summary = written by a local model, labelled</div>", "Plain and testable.", True),
   ("B", "Slider", "<div>less ●──────○ more</div><div class='d'>tokens —</div>", "Fine control; harder to explain.", False),
   ("C", "Automatic with override", "<div class='box'>Auto: summary after round 2 · <span class='btn'>override</span></div>", "Least work; less predictable.", False)]),
  ("RC-3", "A recipe's track record", "So you can tell good recipes from weak ones.", [
   ("A", "Run list", "<div class='row'>24 Nov · ★4 · 78</div><div class='row'>22 Nov · ★3 · 64</div>", "Every run, linked.", False),
   ("B", "Stats card", "<div class='box'>12 runs · ★4.3 · judge avg 76 · tokens —</div>", "At a glance.", False),
   ("C", "Both", "<div class='box'>12 runs · ★4.3 · avg 76 <span class='btn'>see all runs</span></div>", "Card on top, list one click away.", True)]),
  ("RC-4", "Starting a recipe (NC-4 two doors)", "How \"▶ Run in a new chat\" behaves.", [
   ("A", "Opens the launcher pre-filled", "<div class='box'><span class='btn f'>▶ Run in a new chat</span> → New chat with this recipe, seats filled</div>", "Same launcher as New chat (decided NC-4); you check seats and press Start.", True),
   ("B", "Starts immediately", "<div class='box'>▶ Run → asks the question → runs</div>", "One click fewer; skips Before-you-start.", False),
   ("C", "Choose each time", "<div class='box'>▶ Run · ▶ Run with checks</div>", "Two buttons.", False)])],
 "<div style='display:grid;grid-template-columns:1fr 280px;gap:12px'><div class='nx' style='min-height:260px'><div class='c'>⧉ Code review v3 · published ★4 <span class='btn f'>▶ Run in a new chat</span></div><div class='box'>Stage 1 · Draft · ⌂ Laguna · sees: full</div><div class='box'>Stage 2 · Review · ☁ Claude sonnet · sees: <span class='chip c'>summary</span><br>Prompt: Review <span class='chip c'>previous</span> against <span class='chip c'>brief</span>. Score 0–100.</div><div class='box'>Stage 3 · Decide · ● You</div><div class='d'>✓ Check: blanks known · uses cloud AIs → can't run in stays-inside chats</div></div><div class='nx'><div class='c'>Track record</div><div class='box'>12 runs · ★4.3 · judge avg 76 · tokens —</div><span class='btn'>see all runs</span></div></div>",
 [("WHAT IT DOES", ["Per-stage prompt with blank chips", "Context rule per stage (full / summary / none)", "Stats card + run list", "▶ Run in a new chat opens the launcher pre-filled"]),
  ("BACKEND", ["Prompt templates in shared/prompts.ts (fill once, unknown refused, size limits)", "Recipe interpreter runs stages in chats (step 6b, large)", "Summaries via local models only", "Run stats from run.json / meta.json"]),
  ("FIT WITH THE GOAL", ["Recipes become the reusable way to run work", "Token use controlled per stage", "Quality visible per recipe"]),
  ("YOUR JOURNEY", ["Recipes → open → edit stage prompt (chips)", "Set what each stage sees", "▶ Run in a new chat → check seats → Start"]),
  ("TESTS", ["Existing: recipes.test, journeys", "New: unknown blank flagged; context rule respected; published recipe runs end to end; stats match runs"]),
  ("GUIDE STEPS", ["Edit a stage prompt", "Set what a stage sees", "Run a recipe in a chat"])]))
# ---------------- Page 5 Products
P.append((5, "Products", [
  "Control room per product (Manifold, Greyspace, CineForge, SIDESHOW): modules, keys, live calls, exams",
  "Owner, 24 Nov: game baseline moved from Greyspace Unity to the Ashbound modular engine"],
 ["AP-06/18 \"Stays inside NexusHub\" visible at product level", "Greyspace → Ashbound: product, exams and modules follow the game"],
 [("PR-1", "Showing \"Stays inside NexusHub\" on a product", "Manifold has the rule today.", [
   ("A", "Header badge + project marks", "<div class='c'>◆ Manifold <span class='g'>🔒 Stays inside NexusHub</span></div><div class='row'>Projects: Pricing 🔒 · Risk review 🔒</div>", "Seen wherever you look at the product.", True),
   ("B", "A Rules module", "<div class='box'>Rules · 🔒 stays inside · no cloud AIs · paper money only</div>", "All product rules together; one more tile.", False),
   ("C", "Banner", "<div class='box g'>This product stays inside NexusHub</div>", "Loud; takes space.", False)]),
  ("PR-2", "Which products stay inside NexusHub?", "Today only Manifold.", [
   ("A", "Manifold always; others per project", "<div class='row'>Manifold 🔒 always</div><div class='row d'>Ashbound · CineForge · SIDESHOW: per project</div>", "Matches today and PJ-1 A.", True),
   ("B", "Add the game", "<div class='row'>Manifold 🔒 · Ashbound 🔒</div>", "Keeps game code off cloud AIs.", False),
   ("C", "Everything stays inside by default", "<div class='row'>All 🔒 · cloud opt-in per project</div>", "Safest; more switching.", False)]),
  ("PR-3", "Greyspace → Ashbound", "The product should follow the game.", [
   ("A", "Rename and switch exams", "<div class='box'>◆ Ashbound · exams: Ashbound engine code ✓ · Unity exam retired</div>", "One product, current game, current exam.", True),
   ("B", "Two products", "<div class='row'>Greyspace (Unity, paused)</div><div class='row'>Ashbound (new)</div>", "History kept apart.", False),
   ("C", "Keep the name", "<div class='box'>Greyspace (content: Ashbound)</div>", "Least change; confusing.", False)])],
 "<div class='nx' style='min-height:240px'><div class='c'>◆ Manifold <span class='g'>🔒 Stays inside NexusHub</span></div><div class='d'>Uses · Live calls · Exams · Keys · Projects</div><div class='box'>Projects: Pricing 🔒 · Risk review 🔒</div><div class='box'>◆ Ashbound (was Greyspace) · exams: Ashbound engine code (new) · Unity exam retired · projects choose stays-inside</div></div>",
 [("WHAT IT DOES", ["Tier badge on product + project marks", "Manifold always stays inside; others per project", "Greyspace renamed Ashbound; exams switched"]),
  ("BACKEND", ["LOCAL_ONLY_PRODUCTS list (built)", "Product rename keeps ids stable", "Exam list per product (ashbound.engine_code)"]),
  ("FIT WITH THE GOAL", ["Rules visible where products are managed", "Products match the real work"]),
  ("YOUR JOURNEY", ["Products → Manifold: see 🔒", "Ashbound → Exams → see Inkling / Laguna scores"]),
  ("TESTS", ["Existing: products.test, journeys", "New: badge shows; rename keeps history; Unity exam hidden; Ashbound exam listed"]),
  ("GUIDE STEPS", ["What 🔒 means here", "Open the product's exams"])]))
# ---------------- Page 6 Models
P.append((6, "Models", [
  "Wall (cloud top, local below) and Use-case map; exams with sources; promote / retire gates; Try in a chat; Compare",
  "Inkling 2 Mini downloaded (Mac, Ollama) and on trial vs Laguna"],
 ["AP-60 new models proven by exams before joining", "AP-48 Antigravity's extra models (Claude, GPT-OSS)", "Thinking level (high / medium) as a test variable"],
 [("MD-1", "Trying a new model (like Inkling)", "From download to a decision.", [
   ("A", "Trial lane on the Wall", "<div class='box'>Trial · ⌂ Inkling 2 Mini vs ⌂ Laguna (main)<br>supervisor 68 │ 100 · checker 62 │ 96 · heartbeat 100 │ 100<br><span class='btn'>Promote…</span> <span class='btn'>Keep as candidate</span></div>", "Candidates sit next to the model they'd replace, exams queued on download.", True),
   ("B", "Trial report page", "<div class='box'>Report: scores · speed 42 t/s vs 3 t/s · memory 22 vs 71 GB · verdict</div>", "Deep detail; one more page.", False),
   ("C", "Today's flow", "<div class='box'>Candidate row · Compare</div>", "No new view.", False)]),
  ("MD-2", "Thinking level per local model", "Inkling thinks at \"high\" by default; medium is faster.", [
   ("A", "Each level is its own row", "<div class='row'>Inkling 2 Mini · high · exams 5/5</div><div class='row'>Inkling 2 Mini · medium · exams queued</div>", "Scores per level; use-case map can pick a level.", True),
   ("B", "One row with a switch", "<div class='row'>Inkling 2 Mini [high ▾]</div>", "Tidier; scores mix.", False),
   ("C", "Default only", "<div class='row'>Inkling 2 Mini</div>", "Simplest.", False)]),
  ("MD-3", "Antigravity's Claude / GPT models", "Available only owner-driven through Antigravity.", [
   ("A", "Listed under the Antigravity tile", "<div class='box'>☁ Gemini · Antigravity<br><span class='d'>also offers Claude opus/sonnet, GPT-OSS · you drive</span></div>", "Clear where they come from.", True),
   ("B", "Own tiles", "<div class='box'>☁ Claude (via Antigravity)</div>", "Easier to pick; can be confused with Claude Code.", False),
   ("C", "Hidden", "<div class='box d'>not shown</div>", "Avoids the question.", False)])],
 "<div class='nx' style='min-height:240px'><div class='c'>▦ Wall</div><div class='box'>☁ Claude Code · ☁ Kimi Code · ☁ Qwen (you drive) · ☁ Gemini · Antigravity (you drive; also Claude, GPT-OSS)</div><div class='box'>⌂ Laguna S 2.1 · main · Manifold supervisor 100</div><div class='box' style='border-color:#ffd15a'>Trial · ⌂ Inkling 2 Mini · high: supervisor 68 · checker 62 · heartbeat 100 · Ashbound code — · medium: queued <span class='btn'>Promote…</span></div></div>",
 [("WHAT IT DOES", ["Trial lane with side-by-side exams", "Rows per thinking level", "Antigravity extras listed under its tile"]),
  ("BACKEND", ["Exams auto-queued on download", "Thinking level sent per call (Ollama think)", "Registry rows per level"]),
  ("FIT WITH THE GOAL", ["No model joins without proof", "Speed vs quality visible"]),
  ("YOUR JOURNEY", ["Models → Trial lane → read scores → Promote or keep"]),
  ("TESTS", ["Existing: model-lifecycle, exams tests", "New: download queues exams; level rows scored separately; promote needs Confirm"]),
  ("GUIDE STEPS", ["Read a trial", "Promote with gates"])]))
# ---------------- Page 7 Machines
P.append((7, "Machines", [
  "Cards with memory bar and 24 GB floor (Mac counts LM Studio since PR 180), load / unload with Confirm, book a window, live console, 24 h schedule"],
 ["AP-25 chat turns per machine (concurrency)", "AP-26 parked turns (quiet hours, floor)"],
 [("MC-1", "Showing parked chat turns", "A local turn can wait for quiet hours or memory.", [
   ("A", "A line on the card", "<div class='box'>419c · <span class='a'>Chat turns parked: 1 (quiet hours until 07:45)</span></div>", "Plain and where you look.", True),
   ("B", "Queue in the live console", "<div class='box'>Queue ▮▮▯ · 1 parked</div>", "Detailed; easy to miss.", False),
   ("C", "On the schedule", "<div class='box'>07:45 ▣ parked turn runs</div>", "Shows when it will run.", False)]),
  ("MC-2", "How many chat turns at once per machine", "Memory floor 24 GB always applies.", [
   ("A", "One", "<div class='box'>1 per machine</div>", "Safest.", False),
   ("B", "A limit you set", "<div class='box'>419c [2 ▾] · Mac [1 ▾]</div>", "Your choice per machine.", False),
   ("C", "Memory-aware with a cap", "<div class='box'>As many as fit above the floor · max [3]</div>", "Uses the floor check already built; capped.", True)])],
 "<div class='nx' style='min-height:200px'><div class='box'>⌂ 419c · 3 loaded · 58 of 121 GB · <span class='a'>Chat turns parked: 1 (quiet hours until 07:45)</span> · running 1 of max 3</div><div class='box'>⌂ Mac · Laguna 71 GB + Inkling 22 GB · 93 of 128 GB · floor 24 GB kept · running 0 of max 3</div></div>",
 [("WHAT IT DOES", ["Parked line per card", "Concurrency by memory with a cap"]),
  ("BACKEND", ["Runner queue per machine (step 4)", "Floor check before each local turn"]),
  ("FIT WITH THE GOAL", ["Machines never overload; you see why a turn waits"]),
  ("YOUR JOURNEY", ["Machines → card shows parked turns → wait or book a window"]),
  ("TESTS", ["New: second turn parks when memory short; quiet hours park and resume; cap respected"]),
  ("GUIDE STEPS", ["Why is my chat turn waiting?"])]))
# ---------------- Page 8 Home
P.append((8, "Home", [
  "Living Core (cloud above, local below), day dial, Running now / Needs you / Memory / Usage, health chips, ticker"],
 ["AP-14/16/44 usage as NexusHub's share", "AP-51 Needs you for paste turns", "AP-25 running now", "Gemini branch → Antigravity"],
 [("HM-1", "Usage per tool", "NexusHub can't see your whole plan window.", [
   ("A", "Bar per tool, NexusHub's share", "<div><span class='bar' style='width:70px'></span>Claude 41k today</div><div><span class='bar' style='width:30px'></span>Qwen 18k (attributed)</div><div class='d'>Kimi — · Antigravity —</div>", "Honest: only what NexusHub sent.", True),
   ("B", "Sparkline over time", "<div>Claude ▁▂▅▃▆</div>", "Trends.", False),
   ("C", "Calls only", "<div>Claude 12 · Qwen 5 · Kimi 3 calls</div>", "Always measurable.", False)]),
  ("HM-2", "A Qwen / Antigravity turn waiting for you", "Home is where you land.", [
   ("A", "Needs-you item", "<div class='box'>Qwen turn · chat \"weekly?\" <span class='btn'>Open</span></div>", "In the list you use.", False),
   ("B", "Branch pulses + item", "<div class='box'><span class='a'>◉ Qwen branch pulses</span> + Needs-you item</div>", "At a glance and actionable.", True),
   ("C", "Ticker only", "<div class='box'>ticker: 1 waiting for your Enter</div>", "Quiet.", False)])],
 "<div class='nx' style='min-height:220px'><div class='c'>Living Core</div><div class='box'>☁ Claude ▶ · ☁ Qwen <span class='a'>⏎ waiting for you</span> · ☁ Gemini · Antigravity · ☁ Kimi (off)</div><div class='box'>Needs you: Qwen turn · chat \"weekly?\" <span class='btn'>Open</span></div><div class='box'>Usage (NexusHub's share today): Claude 41k · Qwen 18k (attributed) · Kimi — · Antigravity —</div></div>",
 [("WHAT IT DOES", ["Usage bars (NexusHub's share)", "Waiting turns pulse + Needs-you item", "Antigravity branch"]),
  ("BACKEND", ["Metering (step 3)", "Runner publishes waiting turns"]),
  ("FIT WITH THE GOAL", ["See what needs you in one glance", "Honest usage"]),
  ("YOUR JOURNEY", ["Home → pulse → Open → press Enter"]),
  ("TESTS", ["New: waiting turn appears; unmeasured shows —"]),
  ("GUIDE STEPS", ["What the pulsing branch means"])]))
# ---------------- Page 9 Settings
P.append((9, "Settings", [
  "Guardrails (incl. manifold-local-only, answers-are-data), keys, switches, appearance (motion, density), notifications, Trash &amp; backups, schedules, guides"],
 ["AP-10/57 terms page", "AP-15/29/31 memory page", "AP-32 retention", "AP-51 alert wording", "VS-1 themes, modules, layout presets"],
 [("ST-1", "Terms page", "One place for how NexusHub may use each tool.", [
   ("A", "One dated card per tool", "<div class='box'>Qwen Code · <span class='g'>you press Enter</span><br><span class='d'>Token Plan: interactive only · checked 15 Nov</span></div><div class='box'>Kimi Code · <span class='a'>owner to confirm</span></div>", "What it does, why allowed, when checked.", True),
   ("B", "A table", "<div class='row'>tool · use · basis · date</div>", "Compact.", False),
   ("C", "Inside Guardrails", "<div class='box'>Guardrails › Terms</div>", "One place for rules.", False)]),
  ("ST-2", "Memory page", "Lessons you approve (D-4 open).", [
   ("A", "Proposals + library", "<div class='box'>Proposed (3) <span class='btn'>Approve</span><span class='btn'>Edit</span><span class='btn'>Decline</span></div><div class='row'>Approved (12) · Expired (2)</div>", "Approve new ones, browse kept ones, expiry visible.", True),
   ("B", "Folders by model", "<div class='row'>Laguna (5) · Inkling (2)</div>", "Browse by model.", False),
   ("C", "Flat list", "<div class='row'>all lessons</div>", "Simplest.", False)]),
  ("ST-3", "Appearance (VS-1)", "Themes, module styles, layout presets.", [
   ("A", "Pick themes and presets", "<div class='box'>Holo · Daylight · Paper · Studio · per-page preset ▾</div>", "Choose from made themes.", False),
   ("B", "Theme editor", "<div class='box'>colours · fonts · corners · glow</div>", "Make your own.", False),
   ("C", "Both with live preview", "<div class='box'>Theme cards + Customise → editor with live preview</div>", "Quick picks and full control.", True)])],
 "<div style='display:grid;grid-template-columns:200px 1fr;gap:12px'><div class='nx'>🔒 Guardrails<br>📜 Terms<br>🧠 Memory<br>🎨 Appearance<br>🔔 Notifications<br>🗑 Trash</div><div class='nx'><div class='c'>🎨 Appearance</div><div class='box'>Theme: <span class='chip c'>Holo</span> Daylight Paper Studio · <span class='btn'>Customise…</span></div><div class='box'>Layout preset per page: New chat [comfortable ▾] · Existing chat [focus ▾]</div><div class='box'>Module style: cards [glass ▾] · buttons [outline ▾]</div></div></div>",
 [("WHAT IT DOES", ["Terms cards", "Memory proposals + library", "Appearance: themes, presets, editor"]),
  ("BACKEND", ["docs/TERMS-NOTES.md as source", "Memory service (step 7)", "Theme tokens + module variants (VS-1)"]),
  ("FIT WITH THE GOAL", ["Rules and learning visible and in your control", "Look changes without rebuilds"]),
  ("YOUR JOURNEY", ["Settings → Memory → Approve", "Appearance → pick theme → preset per page"]),
  ("TESTS", ["New: unapproved lesson unused; theme switch keeps tool colours; presets saved per page"]),
  ("GUIDE STEPS", ["Approve a lesson", "Change the theme"])]))
# ---------------- Page 10 Frame & Guides
P.append((10, "Frame &amp; Guides", [
  "Icon rail, SIT banner, ? Guide on every page (122 steps, also the journey tests), Inbox drawer"],
 ["AP-02 runs keep going (visible across pages)", "AP-51 your-turn badge", "AP-56 guides follow the new flow", "Helper look (6 ideas, open)"],
 [("FG-1", "\"Your turn\" across NexusHub", "Paste turns wait for you while you're on another page.", [
   ("A", "Badge on the Workspace rail icon", "<div class='box'>✦ Workspace <span class='a'>②</span></div>", "Small, always visible.", True),
   ("B", "Global counter", "<div class='box'>top-right: ⏎ 2 waiting</div>", "Bigger; new frame element.", False),
   ("C", "Through the helper", "<div class='box'>helper: \"2 turns wait for you\"</div>", "Depends on the helper choice.", False)]),
  ("FG-2", "Guides and the helper", "Guides are also the journey tests.", [
   ("A", "Keep separate", "<div class='box'>? Guide stays · helper separate</div>", "Nothing changes for guides.", False),
   ("B", "Helper plays the guides", "<div class='box'>? Guide → helper \"show me\" walk-through</div>", "One assistant; guides stay the tests underneath.", True),
   ("C", "Both entry points", "<div class='box'>? Guide + helper</div>", "Two ways in.", False)])],
 "<div class='nx' style='min-height:180px'><div class='box'>Rail: ⌂ · ✦ Workspace <span class='a'>②</span> · ◆ · ▦ · ⚙</div><div class='box'>? Guide → the helper walks you through this page (look decided in the helper session)</div></div>",
 [("WHAT IT DOES", ["Rail badge for waiting turns", "Helper plays the guides"]),
  ("BACKEND", ["Runner publishes waiting count", "Guide steps reused by the helper"]),
  ("FIT WITH THE GOAL", ["Nothing waits unnoticed", "One way to learn every page"]),
  ("YOUR JOURNEY", ["See ② → click → the chat's terminal"]),
  ("TESTS", ["New: badge equals waiting turns; guide replay still passes journeys"]),
  ("GUIDE STEPS", ["Follow the badge"])]))
names = {3: "13-page3-projects", 4: "14-page4-recipes", 5: "15-page5-products", 6: "16-page6-models", 7: "17-page7-machines", 8: "18-page8-home", 9: "19-page9-settings", 10: "20-page10-frame-guides"}
for n, name, today, points, qs, prev, pack in P:
    open(os.path.join(OUT, names[n] + ".html"), "w").write(page(n, name, today, points, qs, prev, pack))
# index of every mockup
items = sorted(f for f in os.listdir(OUT) if f.endswith(".html") and f != "index.html")
open(os.path.join(OUT, "index.html"), "w").write("<!doctype html><meta charset=utf-8><title>Design review mockups</title><body style='background:#03050a;color:#dffcff;font-family:system-ui;padding:20px'><h2 style='color:#00fff0'>Design review mockups</h2><ul>" + "".join(f"<li><a style='color:#9fefff' href='{f}'>{f}</a></li>" for f in items) + "</ul>")
print("written", len(P), "packs;", len(items), "mockups indexed")
