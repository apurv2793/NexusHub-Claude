#!/usr/bin/env python3
"""Last Bell Scene 4 motion test: 9 clips from the owner's picks, plain first, then Motion Track IC-LoRA on the 5 guided shots.

One graph for both guides (distilled NVFP4, 8 steps, first frame in place 0.7), same seed per clip, so the only difference is the
guide. Pose (Union Control) is a separate last step once the node pack and pose videos exist. Records keep resuming: a clip already
done is skipped, so a run that hits its cutoff carries on in the next window.

Usage: python3 scene4.py dryrun
       python3 scene4.py window <cutoff HHMM>   (residents out, Manifold pause up; run by the window script)
       python3 scene4.py deliver                (guided clips under blind letters; the mapping stays in data/)
"""
import json
import random
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import video as v  # first-frame clip helpers; brings test1 as t

t = v.t
WORK = t.ROOT / 'data' / 'last-bell' / 'scene4-clips'
WORK.mkdir(parents=True, exist_ok=True)
t.LOG = open(WORK / 'run.log', 'a', buffering=1)
SPEC = json.loads((v.LB / 'scene4-v3.json').read_text())
PICKS = json.loads((v.LB / 'scene4-picks.json').read_text())
MOTION_LORA = 'ltx-2.3-22b-ic-lora-motion-track-control-ref0.5.safetensors'
SEED0 = 4000


def g_s4(prompt, image, seed, frames=121, prefix='cf_s4', tracks=None):
    """Plain, or with `tracks` the official Motion Track wiring: IC-LoRA on the model, drawn paths as an IC guide over the first frame."""
    g = v._base(prompt, frames, 'ltx-2.5-22b-distilled-transformer-nvfp4.safetensors')
    g.update({
        '8': {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': v.W, 'height': v.H, 'length': frames, 'batch_size': 1}},
        '20': {'class_type': 'LoadImage', 'inputs': {'image': image}},
        '21': {'class_type': 'ImageScale', 'inputs': {'image': ['20', 0], 'upscale_method': 'lanczos', 'width': v.W, 'height': v.H, 'crop': 'center'}},
        '22': {'class_type': 'LTXVPreprocess', 'inputs': {'image': ['21', 0], 'img_compression': 18}},
        '24': {'class_type': 'LTXVImgToVideoInplace', 'inputs': {'vae': ['2', 0], 'image': ['22', 0], 'latent': ['8', 0], 'strength': 0.7, 'bypass': False}},
    })
    model, pos, neg, vlat = ['1', 0], ['7', 0], ['7', 1], ['24', 0]
    if tracks:
        g.update({
            '50': {'class_type': 'LTXICLoRALoaderModelOnly', 'inputs': {'model': model, 'lora_name': MOTION_LORA, 'strength_model': 1.0}},
            '51': {'class_type': 'LTXVSparseTrackEditor', 'inputs': {'image': ['21', 0], 'points_store': json.dumps(tracks), 'coordinates': '[]', 'points_to_sample': frames}},
            '52': {'class_type': 'LTXVDrawTracks', 'inputs': {'tracks': ['51', 0], 'width': v.W, 'height': v.H}},
            '53': {'class_type': 'LTXAddVideoICLoRAGuide', 'inputs': {
                'positive': pos, 'negative': neg, 'vae': ['2', 0], 'latent': vlat, 'image': ['52', 0], 'frame_idx': 0, 'strength': 1.0,
                'latent_downscale_factor': ['50', 1], 'crop': 'disabled', 'use_tiled_encode': False, 'tile_size': 256, 'tile_overlap': 64}},
        })
        model, pos, neg, vlat = ['50', 0], ['53', 0], ['53', 1], ['53', 2]
    g.update({
        '10': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': vlat, 'audio_latent': ['9', 0]}},
        '11': {'class_type': 'LTXVDualCFGGuider', 'inputs': {'model': model, 'positive': pos, 'negative': neg, 'video_cfg': 1.0, 'audio_cfg': 1.0}},
        '12': {'class_type': 'SamplerEulerAncestral', 'inputs': {'eta': 0.0, 's_noise': 1.0}},
        '13': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': v.DISTILLED_SIGMAS}},
        '14': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '15': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['14', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['13', 0], 'latent_image': ['10', 0]}},
        '16': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['15', 1]}},
        '17': {'class_type': 'LTXVCropGuides', 'inputs': {'positive': pos, 'negative': neg, 'latent': ['16', 0]}},
    })
    return v._finish(g, ['17', 2], ['16', 1], prefix)


def jobs():
    """Every plain clip first, then the tracks clips: [(label, clip, seed, start picture, tracks or None)]."""
    pic = lambda c: v.LB / f'pictures-v{SPEC["version"]}' / 'candidates' / PICKS[c['frame']]
    seeded = [(c, SEED0 + i) for i, c in enumerate(SPEC['clips'])]
    plain = [(f'{c["id"]}/plain', c, s, pic(c), None) for c, s in seeded if 'plain' in c['guides']]
    guided = [(f'{c["id"]}/tracks', c, s, pic(c), SPEC['tracks'][c['id']]) for c, s in seeded if 'tracks' in c['guides']]
    return plain + guided


def run_window(cutoff):
    f = WORK / 'records.json'
    rec = json.loads(f.read_text()) if f.exists() else {}
    t.open_window('k6', 'last-bell-scene4-clips')
    t.log('scene 4 window | MemAvailable MB', t.mem())
    try:
        for label, c, seed, img, tracks in jobs():
            if rec.get(label, {}).get('files'):
                continue
            hm = time.strftime('%H%M')
            if hm >= cutoff and (hm < '1200' or cutoff >= '1200'):
                t.log(f'scene 4: cutoff {cutoff} reached, {label} and later not started')
                break
            try:
                rec[label] = v.clip(label, lambda p, i, s, frames: g_s4(p, i, s, frames=frames, tracks=tracks), c['videoPrompt'], img, seed, WORK / c['id'])
            except Exception as e:  # noqa: BLE001 — one failed clip must not lose the rest of the window
                rec[label] = {'error': str(e)[:400]}
                t.log(f'{label}: FAILED {e}')
            f.write_text(json.dumps(rec, indent=1))
    finally:
        rec['window'] = t.close_window()
        f.write_text(json.dumps(rec, indent=1))


def deliver():
    rec = json.loads((WORK / 'records.json').read_text())
    dst = v.LB / 'scene4-clips'
    dst.mkdir(exist_ok=True)
    mapping = {}
    for c in SPEC['clips']:
        done = [g for g in c['guides'] if rec.get(f'{c["id"]}/{g}', {}).get('files')]
        random.shuffle(done)
        for L, g in zip('ABC', done):
            name = f'{c["id"]}_clip-{L}' if len(c['guides']) > 1 else c['id']
            (dst / f'{name}.mp4').write_bytes((WORK / c['id'] / f'{g}__clip.mp4').read_bytes())
            mapping[name] = g
    (WORK / 'mapping.json').write_text(json.dumps(mapping, indent=1))
    t.log(f'scene 4: {len(mapping)} clips delivered to {dst}')


if __name__ == '__main__':
    step = sys.argv[1]
    if step == 'dryrun':
        js = jobs()
        for label, c, seed, img, tracks in js:
            assert img.exists(), img
            errs = t.validate(g_s4(c['videoPrompt'], 'start.png', seed, tracks=tracks))
            assert not errs, (label, errs)
            assert not tracks or all(0 <= p['x'] <= v.W and 0 <= p['y'] <= v.H for tr in tracks for p in tr), label
        assert [j[0] for j in js[:9]] == [f'S4-{n:02}/plain' for n in range(9, 18)] and len(js) == 14 and all('tracks' in j[0] for j in js[9:])
        print(len(js), 'clips OK')
    elif step == 'window':
        run_window(sys.argv[2])
    elif step == 'deliver':
        deliver()
