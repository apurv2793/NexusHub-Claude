#!/usr/bin/env python3
"""CineForge test-2, Part 1 (owner-approved 27 Oct): better pictures with a QC loop, before any video.

Brief: /Users/apurv2793/Claude only/cineforge-review/comparison-test-2-brief.md
  P1 = FLUX.2-klein-4B distilled (4 steps, cfg 1) · P2 = FLUX.2-klein-4B base (20 steps, cfg 5, negative prompt)
  For each picture (2 portraits, 3 opening frames): 4 candidates → resident Gemma 4 31B (vision, Ollama on 419c) checks
  limbs, hands, faces, wardrobe, who's-who against the locked descriptions → best passing one kept; if none passes, up
  to 2 more rounds of 4; otherwise the best is kept and flagged. Opening frames use that variant's chosen portraits.
  FLUX needs ~20 GB, so the window runs with the residents LOADED (Gemma does the checks) — memory guard stays on.
Output: data/comparison/test-2/pictures/{P1,P2}/ (all candidates + qc.json) and the review set in
~/CineForge-data/comparison/test-2/refs-review/ for the owner's choice (P1 or P2 per picture). Video parts follow
only after that review.

Usage: python3 test2.py pictures | lastbell [HHMM deadline] [sample|id,id]
"""
import base64
import json
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import test1 as t  # agent/render/upload/validate/window helpers and the locked brief text

WORK = t.ROOT / 'data' / 'comparison' / 'test-2'
DELIVER = Path.home() / 'CineForge-data' / 'comparison' / 'test-2'
(WORK / 'pictures').mkdir(parents=True, exist_ok=True)
t.LOG = open(WORK / 'run.log', 'a', buffering=1)
OLLAMA = 'http://100.96.87.0:11434'
ACCEPTED_LTX = {'status': 'caveats', 'reasons': ['LTX-2.x Community Licence: AI disclosure, keep marks, <US$10M revenue, AUP'],
                'accepted': {'by': 'owner', 'at': '2026-10-27', 'conditions': ['AI-made credit', '<US$10M revenue', 'AUP']}}

STELLA_WEAR = 'a white two-piece bikini (separate top and bottoms, not a one-piece) with thin gold straps'
BELLA_WEAR = 'a red two-piece bikini (red top and red bottoms, not a one-piece)'
NEG = ('one-piece swimsuit, extra limbs, extra arms, extra legs, extra hands, extra fingers, missing fingers, fused fingers, '
       'deformed hands, deformed feet, distorted face, duplicate person, third person, text, watermark, blurry')
PICTURES = {
    'stella-portrait': dict(seed=11, size=(832, 1216), refs=(), prompt=(
        f'Photorealistic full-body portrait of a 27-year-old woman, long wavy platinum-blonde hair, blue eyes, fair lightly tanned '
        f'skin, tall athletic build, wearing {STELLA_WEAR}. She stands on a sunny beach, neutral pose, arms relaxed at her sides, '
        f'facing the camera, natural daylight, sharp focus, anatomically correct, two arms, two legs, five fingers on each hand.')),
    'bella-portrait': dict(seed=12, size=(832, 1216), refs=(), prompt=(
        f'Photorealistic full-body portrait of a 27-year-old Latina woman, long straight dark-brown hair, brown eyes, olive-tan '
        f'skin, athletic build, wearing {BELLA_WEAR}. She stands on a sunny beach, neutral pose, arms relaxed at her sides, facing '
        f'the camera, natural daylight, sharp focus, anatomically correct, two arms, two legs, five fingers on each hand.')),
}
for sc, d in t.SCENES.items():
    PICTURES[f'{sc}-opening-frame'] = dict(seed=d['seed'], size=(1280, 720), refs=('stella-portrait', 'bella-portrait'), prompt=(
        d['frame'] + f' The woman on the left (Stella, platinum-blonde) wears {STELLA_WEAR}; the woman on the right (Bella, '
        f'dark-brown hair) wears {BELLA_WEAR}. Exactly two people, each with two arms and two legs, anatomically correct.'))
WHO = {'stella-portrait': f'one woman — Stella: {t.STELLA}', 'bella-portrait': f'one woman — Bella: {t.BELLA}'}


def g_flux(variant, prompt, seed, w, h, refs=()):
    base = variant == 'P2'
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'flux-2-klein-base-4b.safetensors' if base else 'flux-2-klein-4b.safetensors', 'weight_dtype': 'default'}},
        '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'qwen_3_4b.safetensors', 'type': 'flux2', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'flux2-vae.safetensors'}},
        '4': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': prompt}},
        '5': ({'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': NEG}} if base
              else {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': ['4', 0]}}),
    }
    pos, neg = ['4', 0], ['5', 0]
    for i, name in enumerate(refs):  # official edit templates: one ReferenceLatent per image (base: on both conditionings)
        g[f'r{i}'] = {'class_type': 'LoadImage', 'inputs': {'image': name}}
        g[f's{i}'] = {'class_type': 'ImageScaleToTotalPixels', 'inputs': {'image': [f'r{i}', 0], 'upscale_method': 'lanczos', 'megapixels': 1.0, 'resolution_steps': 1}}
        g[f'e{i}'] = {'class_type': 'VAEEncode', 'inputs': {'pixels': [f's{i}', 0], 'vae': ['3', 0]}}
        g[f'lp{i}'] = {'class_type': 'ReferenceLatent', 'inputs': {'conditioning': pos, 'latent': [f'e{i}', 0]}}
        pos = [f'lp{i}', 0]
        if base:
            g[f'ln{i}'] = {'class_type': 'ReferenceLatent', 'inputs': {'conditioning': neg, 'latent': [f'e{i}', 0]}}
            neg = [f'ln{i}', 0]
    if not base and refs:  # distilled: negative is the zeroed positive (with references), as in the official template
        g['5'] = {'class_type': 'ConditioningZeroOut', 'inputs': {'conditioning': pos}}
    g.update({
        '6': {'class_type': 'EmptyFlux2LatentImage', 'inputs': {'width': w, 'height': h, 'batch_size': 1}},
        '7': {'class_type': 'Flux2Scheduler', 'inputs': {'steps': 20 if base else 4, 'width': w, 'height': h}},
        '8': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '9': {'class_type': 'KSamplerSelect', 'inputs': {'sampler_name': 'euler'}},
        '10': {'class_type': 'CFGGuider', 'inputs': {'model': ['1', 0], 'positive': pos, 'negative': neg, 'cfg': 5.0 if base else 1.0}},
        '11': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['8', 0], 'guider': ['10', 0], 'sampler': ['9', 0], 'sigmas': ['7', 0], 'latent_image': ['6', 0]}},
        '12': {'class_type': 'VAEDecode', 'inputs': {'samples': ['11', 0], 'vae': ['3', 0]}},
        '13': {'class_type': 'SaveImage', 'inputs': {'images': ['12', 0], 'filename_prefix': f'cf_test2_{variant}'}},
    })
    return g


QC_SYSTEM = ('You are a strict visual quality inspector for a film studio. You check one generated image against the required '
             'description and report defects honestly. Count limbs and fingers carefully. Answer ONLY with JSON.')


def qc(name, png, expect=None, want_people=None, wardrobe='each person wears exactly the required swimwear, correct colours, two-piece not one-piece'):
    if expect:
        pass
    elif name in WHO:
        expect = WHO[name] + f'. Wardrobe must be exactly: {STELLA_WEAR if name.startswith("stella") else BELLA_WEAR}.'
    else:
        expect = (f'exactly two women. LEFT: Stella — {t.STELLA}; she wears {STELLA_WEAR}. RIGHT: Bella — {t.BELLA}; she wears '
                  f'{BELLA_WEAR}. Scene: {PICTURES[name]["prompt"][:400]}')
    user = ('Required: ' + expect + '\nCheck and return JSON with keys: people_count (int), limbs_ok (bool: every person has exactly '
            'two arms and two legs, no extra or missing limbs), hands_ok (bool: hands and fingers look natural), faces_ok (bool), '
            f'wardrobe_ok (bool: {wardrobe}), '
            'identity_ok (bool: right person in the right place, hair colours as required), score (0-10 overall fitness for the '
            'description), issues (list of short strings).')
    body = {'model': 'gemma4:31b', 'stream': False, 'think': False, 'format': 'json', 'options': {'temperature': 0},
            'messages': [{'role': 'system', 'content': QC_SYSTEM},
                         {'role': 'user', 'content': user, 'images': [base64.b64encode(png).decode()]}]}
    req = urllib.request.Request(OLLAMA + '/api/chat', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=300) as r:
        v = json.loads(json.loads(r.read())['message']['content'])
    want_people = want_people if want_people is not None else (1 if name in WHO else 2)
    v['pass'] = bool(v.get('people_count') == want_people and all(v.get(k) for k in ('limbs_ok', 'hands_ok', 'faces_ok', 'wardrobe_ok', 'identity_ok')))
    return v


def pictures():
    rec_path = WORK / 'pictures' / 'qc.json'
    rec = json.loads(rec_path.read_text()) if rec_path.exists() else {}
    for variant in ('P1', 'P2'):
        out_dir = WORK / 'pictures' / variant
        out_dir.mkdir(exist_ok=True)
        for name, spec in PICTURES.items():
            key = f'{variant}/{name}'
            if rec.get(key, {}).get('chosen'):
                continue
            refs = tuple(_upload_as(variant, r) for r in spec['refs'])
            cands = []
            for rnd in range(3):
                for k in range(4):
                    seed = spec['seed'] * 100 + rnd * 4 + k
                    files, st = t.render(g_flux(variant, spec['prompt'], seed, *spec['size'], refs=refs), f'{key} seed {seed}', timeout=600)
                    png = files[0][1]
                    p = out_dir / f'{name}__seed{seed}.png'
                    p.write_bytes(png)
                    try:
                        v = qc(name, png)
                    except Exception as e:  # noqa: BLE001 — a QC failure must not count as a pass
                        v = {'pass': False, 'score': 0, 'issues': [f'QC error: {e}']}
                    cands.append({'file': p.name, 'seed': seed, 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'), 'qc': v})
                    t.log(f'{key} seed {seed}: pass={v["pass"]} score={v.get("score")} issues={v.get("issues")}')
                if any(c['qc']['pass'] for c in cands):
                    break
            passing = [c for c in cands if c['qc']['pass']]
            best = max(passing or cands, key=lambda c: c['qc'].get('score') or 0)
            (out_dir / f'{name}.png').write_bytes((out_dir / best['file']).read_bytes())
            rec[key] = {'variant': variant, 'candidates': cands, 'chosen': best['file'], 'chosenPassedQC': bool(passing),
                        'engine': 'FLUX.2-klein-4B ' + ('base (20 steps, cfg 5, negative prompt)' if variant == 'P2' else 'distilled (4 steps)'),
                        'licence': {'status': 'cleared', 'reasons': ['Apache-2.0']}}
            rec_path.write_text(json.dumps(rec, indent=1))
            t.log(f'{key}: chose {best["file"]} (passed QC: {bool(passing)}, {len(cands)} candidates)')


LB_IN = Path.home() / 'CineForge-data' / 'last-bell'

# QC v2 (owner 27–28 Oct): hard checks fail a picture; small details only lower the score and are listed for the owner.
HARD = ('limbs_ok', 'hands_ok', 'faces_ok', 'pose_natural', 'no_text_or_logo', 'identity_ok')
QC2_SYSTEM = ('You are a strict visual quality inspector for a film studio. You check one generated image against the required '
              'description and report defects honestly. Count people, limbs and fingers carefully. Look for any letters, numbers, '
              'logos or brand marks anywhere in the image, including on clothing. Answer ONLY with JSON.')


def qc2(png, required, people, mood=None, action=None, sizes=None, belt=False, size_minor=False):
    """Returns the model's checks plus pass (hard checks only), hardFails[] and minorIssues[]."""
    keys = ['people_count (int: clearly visible people, a blurred background crowd does not count)',
            'limbs_ok (bool: every person has exactly two arms and two legs, none extra or missing)',
            'hands_ok (bool: hands and fingers look natural)', 'faces_ok (bool: faces undistorted)',
            'pose_natural (bool: no limb bent, twisted or placed in an anatomically impossible way)',
            'no_text_or_logo (bool: true only if there are NO letters, numbers, logos or brand marks anywhere)',
            'identity_ok (bool: each named person matches their description: age, build, hair, beard, clothing colours)',
            'wardrobe_details_ok (bool: small clothing details exactly as described)']
    if sizes:
        keys.append(f'relative_size_ok (bool: relative heights and builds as described: {sizes})')
    if belt:
        keys.append('belt_ok (bool: the belt is a black leather strap with a round gold plate, carried in hand or over a shoulder, '
                    'NOT worn on the chest and NOT a bare plate)')
    if action:
        keys.append(f'action_matches (bool: the image shows this exact moment: {action[:300]})')
    if mood:
        keys.append(f'mood_matches (bool: expressions as described: {mood})')
    user = ('Required: ' + required + '\nReturn JSON with keys: ' + '; '.join(keys) +
            '; score (0-10 overall fitness for the description); issues (list of short strings).')
    body = {'model': 'gemma4:31b', 'stream': False, 'think': False, 'format': 'json', 'options': {'temperature': 0},
            'messages': [{'role': 'system', 'content': QC2_SYSTEM},
                         {'role': 'user', 'content': user, 'images': [base64.b64encode(png).decode()]}]}
    req = urllib.request.Request(OLLAMA + '/api/chat', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=300) as r:
        v = json.loads(json.loads(r.read())['message']['content'])
    hard = list(HARD) + [k for k in ('belt_ok', 'action_matches') + (() if size_minor else ('relative_size_ok',)) if k in v]
    v['hardFails'] = (['people_count'] if v.get('people_count') != people else []) + [k for k in hard if v.get(k) is not True]
    v['minorIssues'] = [k for k in ('wardrobe_details_ok', 'mood_matches') + (('relative_size_ok',) if size_minor else ()) if k in v and v.get(k) is not True]
    v['pass'] = not v['hardFails']
    v['checker'] = 'gemma4:31b (QC v2)'
    return v


def pair_qc(start_png, end_png, moved):
    """CineForge 17 Nov: an end picture must keep its start's camera, ring and lighting AND show the move. Both hard."""
    user = ('Image 1 is the START picture, image 2 the END picture of one shot. Return JSON with keys: same_camera (bool: image 2 '
            'has the same camera position, framing, ring, ropes and lighting as image 1); moved_as_described (bool: compared with '
            f'image 1, the people in image 2 have visibly moved like this: {moved}); issues (list of short strings).')
    body = {'model': 'gemma4:31b', 'stream': False, 'think': False, 'format': 'json', 'options': {'temperature': 0},
            'messages': [{'role': 'system', 'content': QC2_SYSTEM},
                         {'role': 'user', 'content': user, 'images': [base64.b64encode(b).decode() for b in (start_png, end_png)]}]}
    req = urllib.request.Request(OLLAMA + '/api/chat', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(json.loads(r.read())['message']['content'])


def lastbell(deadline_hhmm, only=None, scene=None, variant='P1'):
    """Owner 27 Oct: Last Bell drafts (FLUX.2-klein distilled, the owner's pick) with the QC loop, from CineForge's prompts.json.
    v2+: line-up reference first, refs per frame, QC v2. A fresh record per prompts version; `only` = 'sample' (the sampleCut
    frames) or comma-separated frame ids. No new picture starts after deadline_hhmm (local; the window runs past midnight)."""
    spec = json.loads((LB_IN / 'prompts.json').read_text())
    base = spec.get('version', 1)
    if scene:  # 30 Oct: a per-scene spec (e.g. scene4-v3.json) brings its own frames/version over prompts.json's characters
        sc = json.loads((LB_IN / scene).read_text())
        spec.update(frames=sc['frames'], version=sc['version'], size=sc['size'])
    ver = spec.get('version', 1)
    work = t.ROOT / 'data' / 'last-bell' / f'pictures-v{ver}'
    work.mkdir(parents=True, exist_ok=True)
    chars = {c['id']: c for c in spec['characters']}
    sizes = '; '.join(f'{c["id"].capitalize()}: {c["lockedText"][:120]}' for c in spec['characters'])
    rec_path = work / 'qc.json'
    rec = json.loads(rec_path.read_text()) if rec_path.exists() else {}
    if scene:  # characters unchanged, so reuse prompts.json's portraits + line-up as refs instead of re-rendering them
        prev = t.ROOT / 'data' / 'last-bell' / f'pictures-v{base}'
        old = json.loads((prev / 'qc.json').read_text())
        for name in [f'portrait-{c["id"]}' for c in spec['characters']] + ['lineup']:
            if name in old and name not in rec:
                (work / f'{name}.png').write_bytes((prev / f'{name}.png').read_bytes())
                rec[name] = {**old[name], 'candidates': [], 'reusedFrom': f'pictures-v{base}'}
    run_tag = time.strftime('%d%H%M')
    def late():  # deadline before noon = the window runs past midnight; otherwise a same-day afternoon window
        hm = time.strftime('%H%M')
        return hm >= deadline_hhmm and (hm < '1200' or deadline_hhmm >= '1200')
    jobs = [(f'portrait-{c["id"]}', f'{c["portraitPrompt"]}. {c["lockedText"]} Anatomically correct, five fingers on each hand.',
             c['seed'], (832, 1216), (), f'one person — {c["lockedText"]}', 1, {}, 2) for c in spec['characters']]
    if 'lineup' in spec:
        lu = spec['lineup']
        desc = ' '.join(f'{chars[i]["lockedText"]}' for i in lu['characters'])
        jobs.append(('lineup', f'{lu["prompt"]} {desc}', lu['seed'], (1280, 704), tuple(lu['characters']),
                     f'exactly 4 people left to right {", ".join(lu["characters"])}. {desc}', lu['expectPeople'], {'sizes': sizes}, 2))
    want = None
    if only == 'sample':
        want = {c['frame'] for c in spec['sampleCut']['clips']}
    elif only:
        want = set(only.split(','))
    for f in spec['frames']:
        if want is not None and f['id'] not in want:
            continue
        who = [chars[i] for i in f['characters']]
        desc = ' '.join(f'{c["id"].capitalize()}: {c["lockedText"]}' for c in who)
        refs = tuple(r for r in f.get('refs', f['characters']))[:4]
        extra = {'mood': f.get('mood'), 'action': f.get('action', f['prompt'])[:300], 'belt': 'belt' in f['prompt'].lower(),
                 'sizes': sizes if len(who) >= 2 else None, 'size_minor': bool(f.get('sizeMinor')), 'pair': f.get('pair')}
        jobs.append((f['id'], f'{f["prompt"]} {desc}', f['seed'], (spec['size']['width'], spec['size']['height']), refs,
                     f'exactly {f["expectPeople"]} clearly visible people (blurred background crowd not counted). {desc} Scene: {f["prompt"][:500]}',
                     f['expectPeople'], extra, 2))
    try:
        for name, prompt, seed0, size, ref_ids, required, people, extra, rounds in jobs:
            if rec.get(name, {}).get('chosen'):
                continue
            if late():
                t.log(f'last-bell v{ver}: deadline {deadline_hhmm} reached — {name} and later not started')
                break
            refs = []
            for r in ref_ids:
                src = work / (f'{r}.png' if r == 'lineup' or r.endswith('-start') else f'portrait-{r}.png')  # stage 1: end pictures use their start picture
                if src.exists():
                    code, resp = t.agent('PUT', f'/input/LB{ver}-{src.name}', src.read_bytes())
                    assert code == 200, resp
                    refs.append(f'LB{ver}-{src.name}')
            cands = []
            for rnd in range(rounds):
                for k in range(4):
                    seed = seed0 * 100 + rnd * 4 + k
                    files, st = t.render(g_flux(variant, prompt, seed, *size, refs=tuple(refs)), f'last-bell-v{ver}/{name} {variant} seed {seed}', timeout=600)
                    p = work / f'{name}__{"" if variant == "P1" else variant + run_tag}seed{seed}.png'  # never overwrite an earlier run's candidates (17 Nov: same seeds did)
                    p.write_bytes(files[0][1])
                    try:
                        v = qc2(files[0][1], required, people, **{k: x for k, x in extra.items() if k != 'pair'})
                        if extra.get('pair'):
                            pv = pair_qc((work / f'{extra["pair"][0]}.png').read_bytes(), files[0][1], extra['pair'][1])
                            v['pairCheck'] = pv
                            v['hardFails'] += [k for k in ('same_camera', 'moved_as_described') if pv.get(k) is not True]
                            v['pass'] = not v['hardFails']
                    except Exception as e:  # noqa: BLE001 — a QC failure must not count as a pass
                        v = {'pass': False, 'score': 0, 'hardFails': ['qc_error'], 'minorIssues': [], 'issues': [f'QC error: {e}']}
                    cands.append({'file': p.name, 'seed': seed, 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'), 'qc': v})
                    t.log(f'last-bell-v{ver}/{name} seed {seed}: pass={v["pass"]} hard={v.get("hardFails")} minor={v.get("minorIssues")} score={v.get("score")}')
                if any(c['qc']['pass'] for c in cands):
                    break
            passing = [c for c in cands if c['qc']['pass']]
            best = max(passing or cands, key=lambda c: c['qc'].get('score') or 0)
            (work / f'{name}.png').write_bytes((work / best['file']).read_bytes())
            rec[name] = {'candidates': cands, 'chosen': best['file'], 'chosenPassedQC': bool(passing), 'refs': list(ref_ids),
                         'promptsVersion': ver, 'engine': 'FLUX.2-klein-4B ' + ('base (20 steps, cfg 5, negative prompt)' if variant == 'P2' else 'distilled (4 steps) — draft'),
                         'licence': {'status': 'cleared', 'reasons': ['Apache-2.0']}}
            rec_path.write_text(json.dumps(rec, indent=1))
            t.log(f'last-bell-v{ver}/{name}: chose {best["file"]} (passed QC: {bool(passing)})')
    finally:  # deliver whatever finished, even when a render fails mid-run (28 Oct: guard trip lost the delivery)
        dst = LB_IN / f'pictures-v{ver}'
        (dst / 'candidates').mkdir(parents=True, exist_ok=True)
        for name, r in rec.items():
            (dst / f'{name}.png').write_bytes((work / f'{name}.png').read_bytes())
            for c in r['candidates']:
                (dst / 'candidates' / c['file']).write_bytes((work / c['file']).read_bytes())
        (dst / 'qc.json').write_text(json.dumps(rec, indent=1))
        t.log(f'last-bell v{ver}: {len(rec)} pictures delivered to {dst}')


def _upload_as(variant, ref):
    """Upload this variant's chosen portrait under a variant-specific name (P1 and P2 must not overwrite each other)."""
    src = WORK / 'pictures' / variant / f'{ref}.png'
    code, r = t.agent('PUT', f'/input/{variant}-{ref}.png', src.read_bytes())
    assert code == 200, r
    return f'{variant}-{ref}.png'


def deliver_review():
    rec = json.loads((WORK / 'pictures' / 'qc.json').read_text())
    dst = DELIVER / 'refs-review'
    for variant in ('P1', 'P2'):
        (dst / variant / 'candidates').mkdir(parents=True, exist_ok=True)
        for name in PICTURES:
            src = WORK / 'pictures' / variant
            (dst / variant / f'{name}.png').write_bytes((src / f'{name}.png').read_bytes())
            for c in rec[f'{variant}/{name}']['candidates']:
                (dst / variant / 'candidates' / c['file']).write_bytes((src / c['file']).read_bytes())
    (dst / 'qc.json').write_text(json.dumps(rec, indent=1))
    t.log(f'review set delivered to {dst}')


if __name__ == '__main__':
    if sys.argv[1] == 'pictures':
        if t.ssh('test -e /var/tmp/manifold-gpu-job && echo held') == 'held':
            raise SystemExit('Manifold holds the GPU — not starting')
        r = t.open_window('k6', 'test2-pictures')  # residents stay loaded: FLUX ~20 GB, Gemma needed for QC
        t.log('T5 launch evidence:', json.dumps(r.get('launch'))[:400], '| MemAvailable MB', t.mem())
        try:
            pictures()
        finally:
            rep = t.close_window()
            net = rep.get('network', {})
            t.log(f'T14 network report: blockedAttempts={net.get("blockedAttempts")} inventoryClean={net.get("inventory", {}).get("clean")}')
        deliver_review()
    elif sys.argv[1] == 'lastbell':
        r = t.open_window('k6', 'last-bell-pictures')
        t.log('last-bell window | MemAvailable MB', t.mem())
        try:
            lastbell(sys.argv[2] if len(sys.argv) > 2 else '0005', sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] != 'all' else None,
                     sys.argv[4] if len(sys.argv) > 4 else None)
        finally:
            rep = t.close_window()
            net = rep.get('network', {})
            t.log(f'T14 network report: blockedAttempts={net.get("blockedAttempts")} inventoryClean={net.get("inventory", {}).get("clean")}')
    elif sys.argv[1] == 'dryrun':
        for v in ('P1', 'P2'):
            for name, spec in PICTURES.items():
                g = g_flux(v, spec['prompt'], 1, *spec['size'], refs=tuple(f'{v}-{r}.png' for r in spec['refs']))
                print(v, name, len(g), t.validate(g) or 'OK')
