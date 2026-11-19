#!/usr/bin/env python3
"""CineForge Stage 1 (brief: ~/CineForge/claude/docs/design/stage1-brief.md, 16 Nov; owner approval pending).

Which recipe makes people move like people? 4 shots (levels 2, 4, 5, 6) x 3 recipes x 3 seeds = 36 clips, camera still:
  R1 = test-2 V3 as it is (LTX official two-stage i2v: half size, x2 spatial upscaler, refine).
  R2 = test-2 V1 one-pass with the sampler's eta back to 1.0 (the node default; V1 had 0.0). Only that one setting changes.
  R3 = ComfyUI's official video_ltx2_5_flf2v template (comfyui_workflow_templates on 419c, ComfyUI 0.42.5), start AND end
       picture as guides (frame 0 and frame -1, strength 0.7), 8 distilled sigmas, cfg 1, euler ancestral eta 0 / s_noise 1,
       crop guides. Swaps from the template, recorded with every clip: distilled NVFP4 instead of int8 (the int8 distilled is not
       on 419c); prompt enhance off (Stage 0 dropped the rewriter, and its gemma4_e2b is not on 419c); 1280x704 not 1280x720
       (all recipes share the start picture); our LTX negative (the template's is about its robot demo; cfg 1 ignores it anyway);
       lanczos resize like R1/R2 instead of nearest-exact.
Pictures: FLUX.2-klein + QC v2 (test2.lastbell), start picture shared by all recipes, end picture for R3 only; the owner
approves all 8 before any clip. Seeds: the same 3 per shot for every recipe. Blind letters per shot, plus the S4-12 and
S4-13-A anchors; the letter map stays in data/ until the owner has rated.

419c rule (owner, 16 Nov, "5 conditions"), checked before EVERY render: no /var/tmp/manifold-gpu-job, MemAvailable >= 24 GB
(before residents are unloaded), nothing starts 04:30-07:45 or 18:10-18:45 UAE (covers gemma 05:30-07:00), swaps announced
to Manifold by the operator and undone by the end of the run.

Usage: python3 stage1.py dryrun
       python3 stage1.py spec                     (write the picture spec; no 419c)
       python3 stage1.py pictures <cutoff HHMM>   (owner-approved brief + slot; Gemma stays for QC, Qwen + Ornith out)
       python3 stage1.py test <cutoff HHMM>       (one R3 graph-proof clip from two existing Scene 4 pictures, before the owner
                                                   has approved Stage 1's pictures; not rated, not delivered; residents out)
       python3 stage1.py window <cutoff HHMM>     (all 36; owner-approved pictures + Manifold-agreed window)
       python3 stage1.py deliver
"""
import copy
import hashlib
import subprocess
import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import video as v  # graphs + clip helpers; brings test1 as t

t = v.t
WORK = t.ROOT / 'data' / 'last-bell' / 'stage1'
WORK.mkdir(parents=True, exist_ok=True)
t.LOG = open(WORK / 'run.log', 'a', buffering=1)
VER = 4  # pictures-v4 (scene 4 was v3)
SPEC_F = WORK / f'stage1-v{VER}.json'
PICS = v.LB / f'pictures-v{VER}'
FREEZES = (('0430', '0745'), ('1810', '1845'))
MIN_MEM_MB = 24_000
SIZES = ("Marcus (191 cm, heavy) is clearly taller and bulkier than Jax (178 cm, lean): Jax's eyes are level with Marcus's mouth.")
TALL = ("Height matters most: Marcus stands a full head taller than Jax (191 cm vs 178 cm). Both stand upright on the same "
        "mat; the top of Jax's head is level with Marcus's nose and Jax's eyes with Marcus's mouth; Marcus's shoulders sit clearly "
        "higher and wider.")  # owner 17 Nov: stronger height wording for L5 + L6-start (put first: FLUX weights early text more)
STILL = ('Photorealistic film still, cinematic arena lighting, 35mm, plain clothing, no text, no logos, no brand names, '
         'no lettering on clothing.')
LOOK_J = 'Jax: 26, 178 cm, lean, dark buzzcut, black trunks with neon-green trim.'
LOOK_JM = LOOK_J + ' Marcus: 41, 191 cm, heavy, greying beard, gold-and-black trunks.'
LIGHT = 'Realistic, cinematic arena lighting.'

# CineForge, 16 Nov (draft; the owner may still change shots): start = the moment BEFORE the move, end = the move complete.
SHOTS = {
    'L2': {'who': ['jax'],
           'start': 'Wide side-on shot in a wrestling ring, camera still: Jax alone in the left corner, weight on his back foot, '
                    'about to step toward centre ring.',
           'end': 'Edit the first reference picture: same shot, camera, ring, ropes, crowd and lighting. Jax is now at the far right ropes, near the right edge of the frame, finishing his last step, facing right.',
           'video': f'Jax walks across the ring from the left corner to the right ropes, arms swinging naturally, weight shifting '
                    f'with each step. Wide side-on shot, camera still. Look: {LOOK_J} {LIGHT} Sound: live arena crowd, footsteps '
                    f'on the canvas, no speech.'},
    'L4': {'who': ['jax', 'marcus'],
           'start': 'Wide side-on shot in a wrestling ring, camera still: Jax on the left and Marcus on the right, about 3 m apart, '
                    'both starting to walk toward each other.',
           'end': 'Edit the first reference picture: same shot, camera, ring, ropes, crowd and lighting. They have passed each other: Jax is now on the RIGHT, Marcus on the LEFT, backs '
                  'half-turned, each walking away toward the opposite side.',
           'video': f'Jax and Marcus walk toward each other and pass shoulder to shoulder without touching, each carrying on to the '
                    f'other side. Wide side-on shot, camera still. Look: {LOOK_JM} {LIGHT} Sound: live arena crowd, no speech.'},
    'L5': {'who': ['jax', 'marcus'],
           'start': 'Medium side-on two-shot in a wrestling ring, camera still: Jax and Marcus facing each other about 1 m apart, '
                    'Marcus starting to raise his right hand, Jax with his arms at his sides.',
           'end': 'Medium side-on two-shot in a wrestling ring, same camera: right hands clasped mid-handshake, both looking at '
                  'each other.',
           'video': f'Marcus reaches out and Jax takes his hand; they shake firmly, once up and down, then hold the grip. Medium '
                    f'side-on two-shot, camera still. Look: {LOOK_JM} {LIGHT} Sound: live arena crowd, no speech.'},
    'L6': {'who': ['jax', 'marcus'],
           'start': "Wide side-on shot in a wrestling ring, camera still: Marcus's two open hands pressed flat against Jax's chest, "
                    "elbows bent, about to push; Jax upright, arms at his sides. Not shaking hands, no fists, no grip. Staged, "
                    "choreographed wrestling, no injury.",
           'end': 'Edit the first reference picture: same shot, camera, ring, ropes, crowd and lighting. Jax flat on his back on the mat, Marcus standing over him with his arms still out. '
                  'Staged, choreographed wrestling, no injury.',
           'video': f'Marcus shoves Jax hard in the chest with both hands; Jax stumbles backward and falls flat onto his back on the '
                    f'mat. Staged, choreographed wrestling, no injury. Wide side-on shot, camera still. Look: {LOOK_JM} {LIGHT} '
                    f'Sound: live arena crowd, the thud on the canvas, no speech.'},
}
SEEDS = {lv: [5000 + int(lv[1]) * 10 + k for k in range(3)] for lv in SHOTS}
ANCHORS = {'S4-12': v.LB / 'scene4-clips' / 'S4-12.mp4', 'S4-13-A': v.LB / 'scene4-clips' / 'S4-13_clip-A.mp4'}
R3_SWAPS = ['distilled NVFP4 instead of the template int8 (not on 419c)', 'prompt enhance off (gemma4_e2b not on 419c)',
            '1280x704 instead of 1280x720', 'NexusHub LTX negative instead of the demo negative (cfg 1)', 'lanczos resize']


# 17 Nov remake (owner "Both": CineForge's 4 + the height re-run). Earlier records: qc-before-<time>.json.
TALL_IDS = {'L5-start', 'L5-end', 'L6-start'}               # TALL wording first in the prompt
SIZE_MINOR = {'L2-end', 'L4-end', 'L6-start', 'L6-end'}     # CineForge: Stage 1 tests movement; height failed 13/14 tries
MOVED = {'L2': 'Jax has walked from his start position to the far right ropes near the right edge of the frame, facing right',
         'L4': 'they have passed each other: Jax is now on the right, Marcus on the left, backs half-turned, walking apart',
         'L5': 'they now have their right hands clasped mid-handshake',
         'L6': 'Jax is now flat on his back on the mat and Marcus stands over him with his arms still out'}


def spec(strong=frozenset()):
    """Picture spec in test2.lastbell's per-scene format (characters come from prompts.json v2; portraits reused)."""
    frames = []
    for i, (lv, s) in enumerate(SHOTS.items()):
        for j, part in enumerate(('start', 'end')):
            n = len(s['who'])
            frames.append({'id': f'{lv}-{part}', 'characters': s['who'], 'expectPeople': n, 'seed': 2400 + i * 2 + j,
                           # End pictures take their start picture first, so camera, ring and lighting match: the 16 Nov proof (two
                           # unrelated Scene 4 pictures) cut mid-clip. Two-person start pictures add the line-up so Marcus stays taller
                           # (owner, CP2 16 Nov: "OK, add line-up"; it also carries Diane and the belt, so QC watches for extras).
                           'refs': ([f'{lv}-start'] if part == 'end' else []) + s['who'] + (['lineup'] if n == 2 and part == 'start' else []),
                           'action': s[part], 'sizeMinor': f'{lv}-{part}' in SIZE_MINOR and f'{lv}-{part}' in strong,
                           'pair': [f'{lv}-start', MOVED[lv]] if part == 'end' and f'{lv}-{part}' in strong else None,
                           'prompt': (f'{TALL} {s[part]} Crowd blurred in background. {STILL}' if f'{lv}-{part}' in strong & TALL_IDS else
                                      f'{s[part]} Crowd blurred in background. {SIZES if n == 2 else ""} {STILL}').replace('  ', ' ')})
    out = {'version': VER, 'film': 'last-bell', 'stage': 1, 'size': {'width': v.W, 'height': v.H}, 'frames': frames,
           'source': 'CineForge Stage 1 draft, 16 Nov; owner approval pending'}
    SPEC_F.write_text(json.dumps(out, indent=1))
    return out


def g_r2(prompt, image, seed, frames=121, prefix='cf_r2'):
    g = v.g_v1(prompt, image, seed, frames=frames, prefix=prefix)
    g['12']['inputs']['eta'] = 1.0  # the only change from V1
    return g


def g_r3(prompt, image, end_image, seed, frames=121, prefix='cf_r3'):
    """Official FLF2V: V1's one-pass base plus a second LTXVAddGuide with the end picture at frame -1 (template values)."""
    g = v.g_v1(prompt, image, seed, frames=frames, prefix=prefix)  # first-frame guide 0.7, eta 0 / s_noise 1, crop guides
    g.update({
        '25': {'class_type': 'LoadImage', 'inputs': {'image': end_image}},
        '26': {'class_type': 'ImageScale', 'inputs': {'image': ['25', 0], 'upscale_method': 'lanczos', 'width': v.W, 'height': v.H, 'crop': 'center'}},
        '27': {'class_type': 'LTXVPreprocess', 'inputs': {'image': ['26', 0], 'img_compression': 18}},
        '28': {'class_type': 'LTXVAddGuide', 'inputs': {'positive': ['23', 0], 'negative': ['23', 1], 'vae': ['2', 0], 'latent': ['23', 2],
                                                       'image': ['27', 0], 'frame_idx': -1, 'strength': 0.7}},
    })
    g['10']['inputs']['video_latent'] = ['28', 2]
    for nid in ('11', '17'):
        g[nid]['inputs']['positive'], g[nid]['inputs']['negative'] = ['28', 0], ['28', 1]
    return g


RECIPES = {'R1': v.g_v3, 'R2': g_r2, 'R3': g_r3}


# 17 Nov CP2 close (owner "Run what works"): 30 clips. R3 only where a start+end pair passed; L6 runs on the owner-accepted
# weak start picture under a clear name. CineForge: recipe-major (R1, R2, R3); clips a cutoff leaves undone finish later.
R3_LEVELS = ('L2', 'L5')
START = {'L6': 'L6-start-run.png'}


def start_pic(lv):
    return PICS / START.get(lv, f'{lv}-start.png')


def jobs():
    """Recipe-major (fewest model switches): [(label, level, recipe, seed)]."""
    return [(f'{lv}/{r}/s{seed}', lv, r, seed) for r in RECIPES for lv in SHOTS for seed in SEEDS[lv]
            if r != 'R3' or lv in R3_LEVELS]


def gate(cutoff):
    """None when a render may start under the owner's 5-condition rule, else the reason it may not."""
    hm = time.strftime('%H%M')
    for a, b in FREEZES:
        if a <= hm < b:
            return f'freeze {a}-{b}'
    if hm >= cutoff and (hm < '1200' or cutoff >= '1200'):
        return f'cutoff {cutoff}'
    if t.ssh('test -e /var/tmp/manifold-gpu-job && echo held') == 'held':
        return 'Manifold holds the GPU'
    return None


def mem_ok():
    m = t.mem()
    return (m or 0) >= MIN_MEM_MB, m


def clip(label, lv, recipe, seed):
    start = start_pic(lv)
    fn = RECIPES[recipe]
    extra = {}
    if recipe == 'R3':
        end = PICS / f'{lv}-end.png'
        name = f'{label.replace("/", "_")}_end.png'
        code, r = t.agent('PUT', f'/input/{name}', end.read_bytes())
        assert code == 200, r
        fn = lambda p, i, s, frames: g_r3(p, i, name, s, frames=frames)  # noqa: E731
        extra = {'endFrame': str(end), 'swapsFromTemplate': R3_SWAPS}
    out_dir = WORK / lv / recipe  # 17 Nov: per-recipe folder; v.clip names files by seed only (R1/R2/R3 overwrote each other)
    rec = v.clip(label, fn, SHOTS[lv]['video'], start, seed, out_dir)
    return {**rec, 'recipe': recipe, 'level': lv, **extra}


def run(cutoff, only=None):
    f = WORK / 'records.json'
    rec = json.loads(f.read_text()) if f.exists() else {}
    todo = [j for j in jobs() if not rec.get(j[0], {}).get('files') and (only is None or j[0] == only)]
    why = gate(cutoff)
    ok, m = mem_ok()
    if why or not ok:
        raise SystemExit(f'not starting: {why or f"MemAvailable {m} MB < {MIN_MEM_MB}"}')
    for _, lv, r, _ in todo:
        assert start_pic(lv).exists() and (r != 'R3' or (PICS / f'{lv}-end.png').exists()), f'{lv}: owner-approved pictures missing'
    def sha(k, r):
        return hashlib.sha256((WORK / r['level'] / r['recipe'] / r['files']['clip.mp4']).read_bytes()).hexdigest()
    seen = {sha(k, r): k for k, r in rec.items() if k != 'windows' and r.get('files')}  # Control Tower 17 Nov: check every clip
    t.unload_residents()
    try:
        t.open_window('k6', f'stage1-{time.strftime("%d%b%H%M")}')
        for label, lv, recipe, seed in todo:
            why = gate(cutoff)
            ok, m = mem_ok()  # 17 Nov (CineForge): check before every clip, not only at start; never squeeze under the floor
            if why or not ok:
                t.log(f'stage 1: {why or f"MemAvailable {m} MB < {MIN_MEM_MB}"}, {label} and later not started')
                break
            try:
                lost = rec.get(label, {}).get('lostRender')  # 17 Nov: keep the overwritten first render's record
                rec[label] = {**clip(label, lv, recipe, seed), **({'lostRender': lost} if lost else {})}
            except Exception as e:  # noqa: BLE001 — one failed clip must not lose the rest of the window
                rec[label] = {'error': str(e)[:400], 'recipe': recipe, 'level': lv}
                t.log(f'{label}: FAILED {e}')
            f.write_text(json.dumps(rec, indent=1))
            if rec[label].get('files'):
                h = sha(label, rec[label])
                if h in seen:
                    t.log(f'stage 1: STOP, {label} is byte-identical to {seen[h]} (naming bug?)')
                    break
                seen[h] = label
    finally:
        rec.setdefault('windows', []).append(t.close_window() if t.agent('GET', '/health')[1].get('window') else 'not opened')
        f.write_text(json.dumps(rec, indent=1))
        t.restore_residents()


def proof(cutoff):
    """Prove the R3 graph renders on 419c: S4-09 (start) to S4-10 (end), the owner's Scene 4 picks. Never rated or delivered."""
    why = gate(cutoff)
    ok, m = mem_ok()
    if why or not ok:
        raise SystemExit(f'not starting: {why or f"MemAvailable {m} MB < {MIN_MEM_MB}"}')
    picks = json.loads((v.LB / 'scene4-picks.json').read_text())
    start, end = (v.LB / 'pictures-v3' / 'candidates' / picks[k] for k in ('S4-09', 'S4-10'))
    prompt = ('Jax runs from the ropes toward Marcus, who waits in a low stance. Wide side-on shot, camera still. '
              f'Look: {LOOK_JM} {LIGHT} Sound: live arena crowd, no speech.')
    t.unload_residents()
    rec = {}
    try:
        t.open_window('k6', f'stage1-proof-{time.strftime("%d%b%H%M")}')
        code, r = t.agent('PUT', '/input/proof_end.png', end.read_bytes())  # uploads only while a window is open
        assert code == 200, r
        rec = v.clip('proof/R3', lambda p, i, s, frames: g_r3(p, i, 'proof_end.png', s, frames=frames), prompt, start, 5001, WORK / 'proof')
        rec.update(recipe='R3', endFrame=str(end), swapsFromTemplate=R3_SWAPS)
    except Exception as e:  # noqa: BLE001 — record the failure; residents still come back
        rec = {'error': str(e)[:600]}
        t.log(f'proof/R3: FAILED {e}')
    finally:
        rec['window'] = t.close_window() if t.agent('GET', '/health')[1].get('window') else 'not opened'
        (WORK / 'proof.json').write_text(json.dumps(rec, indent=1))
        t.restore_residents()
    print(json.dumps({k: rec.get(k) for k in ('renderSeconds', 'minMemAvailableMB', 'files', 'error')}, indent=1))


def tags(f):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', str(f)],
                         capture_output=True, text=True, check=True).stdout
    return json.dumps(json.loads(out)).lower()


def blind_copy(src, dst):
    """CineForge 17 Nov: ComfyUI writes the whole graph (recipe prefix, seed, picture names) into the mp4 'prompt' tag, so a
    byte copy is not blind. Stream-copy with all metadata dropped (picture and sound unchanged), then prove nothing is left."""
    tmp = dst.with_suffix('.tmp.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-map', '0', '-map_metadata', '-1', '-map_chapters', '-1',
                    '-fflags', '+bitexact', '-c', 'copy', str(tmp)], check=True)
    left = tags(tmp)
    assert not any(w in left for w in ('prompt', 'workflow', 'cf_', 'seed', 'comfy')), f'{dst.name}: metadata left: {left[:200]}'
    tmp.replace(dst)
    return hashlib.sha256(dst.read_bytes()).hexdigest()


def deliver():
    """Blind letters per shot (9 clips each) plus the two anchors under their own letters; the map stays in WORK."""
    rec = json.loads((WORK / 'records.json').read_text())
    dst = v.LB / 'stage1-clips'
    dst.mkdir(exist_ok=True)
    mapping = {}
    items = [(k, r) for k, r in rec.items() if k != 'windows' and r.get('files', {}).get('clip.mp4')]
    for lv in SHOTS:
        mine = [(k, r) for k, r in items if r['level'] == lv]
        random.shuffle(mine)
        for L, (k, r) in zip('ABCDEFGHJ', mine):
            mapping[f'{lv}_clip-{L}'] = {'label': k, 'recipe': r['recipe'], 'seed': r['seed'], 'renderSeconds': r.get('renderSeconds'),
                                         'deliveredSha256': blind_copy(WORK / lv / r['recipe'] / r['files']['clip.mp4'], dst / f'{lv}_clip-{L}.mp4')}
    anchors = list(ANCHORS.items())
    random.shuffle(anchors)
    for L, (name, src) in zip('XY', anchors):
        mapping[f'anchor_clip-{L}'] = {'label': name, 'anchor': True, 'deliveredSha256': blind_copy(src, dst / f'anchor_clip-{L}.mp4')}
    (WORK / 'mapping.json').write_text(json.dumps(mapping, indent=1))
    t.log(f'stage 1: {len(mapping)} clips delivered blind to {dst}')


if __name__ == '__main__':
    step = sys.argv[1]
    if step == 'dryrun':
        sp = spec()
        assert len(sp['frames']) == 8 and len(jobs()) == 30 and [j[2] for j in jobs()] == sorted(j[2] for j in jobs()) and all(src.exists() for src in ANCHORS.values())
        for name, fn in RECIPES.items():
            g = fn('x', 'start.png', 'end.png', 1) if name == 'R3' else fn('x', 'start.png', 1)
            errs = t.validate(g)
            assert not errs, (name, errs)
            print(name, len(g), 'nodes OK')
        r3 = g_r3('x', 's.png', 'e.png', 1)
        assert r3['28']['inputs']['frame_idx'] == -1 and r3['11']['inputs']['positive'] == ['28', 0] and r3['10']['inputs']['video_latent'] == ['28', 2]
        assert g_r2('x', 's.png', 1)['12']['inputs']['eta'] == 1.0 and v.g_v1('x', 's.png', 1)['12']['inputs']['eta'] == 0.0
        assert len({s for lv in SEEDS for s in SEEDS[lv]}) == 12
        outs = [(lv, r, f's{seed}') for _, lv, r, seed in jobs()]  # every clip writes its own file
        assert len(set(outs)) == len(outs) == 30, 'two clips share an output file'
        print('30 clips recipe-major, 2 anchors OK; spec at', SPEC_F)
    elif step == 'spec':
        print(json.dumps(spec(), indent=1))
    elif step == 'pictures':
        import test2  # FLUX + QC v2 loop; delivers to ~/CineForge-data/last-bell/pictures-v4
        variant = sys.argv[3] if len(sys.argv) > 3 else 'P1'
        only = sys.argv[4].split(',') if len(sys.argv) > 4 else []  # e.g. L5-start,L5-end,L6-start: redo with TALL wording
        spec(strong=set(only))
        redo = only or [f'{lv}-{p}' for lv, sh in SHOTS.items() if len(sh['who']) == 2 for p in ('start', 'end')]
        why = gate(sys.argv[2])
        ok, m = mem_ok()
        if why or not ok:
            raise SystemExit(f'not starting: {why or f"MemAvailable {m} MB"}')
        if variant == 'P2':  # move the P1 two-person records aside so lastbell re-renders them (start before end)
            qf = t.ROOT / 'data' / 'last-bell' / f'pictures-v{VER}' / 'qc.json'
            rec = json.loads(qf.read_text())
            keep = qf.with_name(f'qc-before-{time.strftime("%d%b%H%M")}.json' if only else 'qc-P1-two-person.json')
            if not keep.exists():
                keep.write_text(json.dumps({k: rec[k] for k in redo if k in rec}, indent=1))
                (PICS / keep.name).write_text(keep.read_text())
            qf.write_text(json.dumps({k: r for k, r in rec.items() if k not in redo}, indent=1))
        for mdl in ('qwen3.8:27b', 'ornith-1.5:35b'):  # Gemma stays for QC (27 Oct: FLUX + all residents dipped to 4.4 GB)
            t.ssh(f"curl -s localhost:11434/api/generate -d '{{\"model\":\"{mdl}\",\"keep_alive\":0}}' >/dev/null")
        try:
            t.open_window('k6', f'stage1-pictures-{time.strftime("%d%b%H%M")}')
            if variant == 'P2':  # owner 16 Nov: re-run the two-person pictures with FLUX base; P1 records kept beside qc.json
                test2.lastbell(sys.argv[2], only=','.join(redo), scene=str(SPEC_F), variant='P2')
            else:
                test2.lastbell(sys.argv[2], scene=str(SPEC_F))
        finally:
            if t.agent('GET', '/health')[1].get('window'):
                t.close_window()
            t.restore_residents()
    elif step == 'test':
        proof(sys.argv[2])
    elif step == 'restrip':  # 17 Nov: strip metadata from the current blind delivery, same letters (drift stays valid)
        mp = json.loads((WORK / 'mapping.json').read_text())
        dst = v.LB / 'stage1-clips'
        for name, m in mp.items():
            src = ANCHORS[m['label']] if m.get('anchor') else WORK / m['label'].split('/')[0] / m['recipe'] / f"{m['label'].split('/')[-1]}__clip.mp4"
            m['deliveredSha256'] = blind_copy(src, dst / f'{name}.mp4')
        (WORK / 'mapping.json').write_text(json.dumps(mp, indent=1))
        t.log(f'stage 1: {len(mp)} delivered clips re-copied with metadata stripped (same letters)')
    elif step == 'window':
        run(sys.argv[2])
    elif step == 'deliver':
        deliver()
