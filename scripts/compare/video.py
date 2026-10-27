#!/usr/bin/env python3
"""Wed 28 Oct video window (owner-approved; Manifold agreed 22:45–~01:15 UAE, all residents out).

Order (priority; nothing new starts after CUTOFF so the residents are back before 01:15):
  0. Last Bell v2 sample frames (FLUX + QC v2, Gemma still loaded; Qwen + Ornith out) — test2.lastbell(..., 'sample')
  1. Gemma out → Last Bell sampleCut clips (6 × 5 s, V1 draft, 1280×704) from the owner's picks, else the QC-chosen v2 frame
  2. Test-2 Part 2 on the owner's 5 P1 picks: V1 (test-1 graph), V3 (LTX official two-stage i2v with the ×2 spatial
     upscaler), V4 (V1 + Gemma-enhanced prompt, computed BEFORE the window while Gemma is resident), V2 (dev int8, 20 steps, cfg 3/7)
  3. Part 3 speaker split (scene 2 as two shots; shot B starts from shot A's exact last frame), Part 4 (scene 2, 10 s)
  4. Upscalers on the V1 clips (Kandinsky VSR, SeedVR2) if upscale.py is present
  5. Reload Ornith → Gemma → Qwen and verify. Part 5 (LTX with residents loaded) runs only if MemAvailable then leaves
     LTX's measured 46 GB peak + the 8 GB guard; otherwise the measured headroom is recorded as the result.
"Refine details" IC-LoRA (owner installed ComfyUI-LTXVideo 220e1d4, 28 Oct) runs first among the upscalers. Not included: ×2 temporal (48 fps).

Usage: python3 video.py enhance     (before the window; uses resident Gemma)
       python3 video.py window      (in the window; run by the window script after the pictures step)
       python3 video.py deliver     (blind letters for test-2 clips; mapping kept private)
       python3 video.py dryrun
"""
import base64
import json
import random
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import test1 as t  # agent/render/window/resident helpers, test-1 scenes and LTX negative

WORK = t.ROOT / 'data' / 'comparison' / 'test-2' / 'video'
WORK.mkdir(parents=True, exist_ok=True)
t.LOG = open(WORK.parent / 'run.log', 'a', buffering=1)
REVIEW = Path.home() / 'CineForge-data' / 'comparison' / 'test-2'
LB = Path.home() / 'CineForge-data' / 'last-bell'
OLLAMA = 'http://100.96.87.0:11434'
CUTOFF = '0050'      # no new clip after 00:50 local
LTX_PEAK_MB = 46_000  # measured test-1 peak (residents out)
GUARD_MB = 8_000
LICENCE = {'status': 'caveats', 'reasons': ['LTX-2.x Community Licence: AI disclosure, keep marks, <US$10M revenue, AUP'],
           'accepted': {'by': 'owner', 'at': '2026-10-27', 'conditions': ['AI-made credit', '<US$10M revenue', 'AUP']}}
DISTILLED_SIGMAS = '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0'
STAGE2_SIGMAS = '0.85, 0.7250, 0.4219, 0.0'
W, H, FPS = 1280, 704, 24

# Owner's Part 1 picks (27 Oct, all P1 distilled) are the start frames for test-2 video.
PICKS = {sc: REVIEW / 'refs-review' / 'P1' / f'{sc}-opening-frame.png' for sc in ('S1', 'S2', 'S3')}
SPEAKER = {  # Part 3: one speaker per shot, camera on the speaker; shot B continues from shot A's last frame
    'S2a': ('Front tracking shot, the camera moves backwards in front of the two women walking along the shoreline at midday, '
            'waves washing over their feet; the camera drifts toward Bella. Bella, the woman with long straight dark-brown hair, '
            'sighs and says: "Can we stop? It\'s way too hot." Only Bella speaks; Stella stays silent and keeps walking.'),
    'S2b': ('Continuous shot, the camera swings toward Stella, the woman with long wavy platinum-blonde hair. Stella laughs and '
            'says: "Keep walking, you lazy bitch!" Only Stella speaks; Bella stays silent. Warm, realistic.'),
}


def _guide(g, pos, neg, vlat, image, strength=0.7):
    """test-1 conditioning: first-frame guide (official LTX-2.5 first/last-frame template, frame 0)."""
    g['20'] = {'class_type': 'LoadImage', 'inputs': {'image': image}}
    g['21'] = {'class_type': 'ImageScale', 'inputs': {'image': ['20', 0], 'upscale_method': 'lanczos', 'width': W, 'height': H, 'crop': 'center'}}
    g['22'] = {'class_type': 'LTXVPreprocess', 'inputs': {'image': ['21', 0], 'img_compression': 18}}
    g['23'] = {'class_type': 'LTXVAddGuide', 'inputs': {'positive': pos, 'negative': neg, 'vae': ['2', 0], 'latent': vlat, 'image': ['22', 0], 'frame_idx': 0, 'strength': strength}}
    return ['23', 0], ['23', 1], ['23', 2]


def _base(prompt, frames, unet):
    return {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': unet, 'weight_dtype': 'default'}},
        '2': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ltx-2.5-video-vae-bf16.safetensors'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ltx-2.5-audio-vae-bf16.safetensors'}},
        '4': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors', 'type': 'ltxv', 'device': 'default'}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['4', 0], 'text': prompt}},
        '6': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['4', 0], 'text': t.LTX_NEG}},
        '7': {'class_type': 'LTXVConditioning', 'inputs': {'positive': ['5', 0], 'negative': ['6', 0], 'frame_rate': FPS}},
        '9': {'class_type': 'LTXVEmptyLatentAudio', 'inputs': {'frames_number': frames, 'frame_rate': FPS, 'batch_size': 1, 'audio_vae': ['3', 0]}},
    }


def _finish(g, vout, aout, prefix):
    """Decode, keep the EXACT last decoded frame as a lossless PNG (for chaining), and save H.264+AAC."""
    g.update({
        '40': {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': vout, 'vae': ['2', 0], 'tile_size': 512, 'overlap': 64, 'temporal_size': 64, 'temporal_overlap': 16}},
        '41': {'class_type': 'LTXVAudioVAEDecode', 'inputs': {'samples': aout, 'audio_vae': ['3', 0]}},
        '42': {'class_type': 'ImageFromBatch', 'inputs': {'image': ['40', 0], 'batch_index': -1, 'length': 1}},
        '43': {'class_type': 'SaveImage', 'inputs': {'images': ['42', 0], 'filename_prefix': f'{prefix}_lastframe'}},
        '44': {'class_type': 'CreateVideo', 'inputs': {'images': ['40', 0], 'audio': ['41', 0], 'fps': FPS}},
        '45': {'class_type': 'SaveVideo', 'inputs': {'video': ['44', 0], 'filename_prefix': prefix, 'format': 'mp4', 'codec': 'h264'}},
    })
    return g


def g_v1(prompt, image, seed, frames=121, prefix='cf_v1'):
    """V1 = test-1 LTX graph (distilled NVFP4, 8 steps, cfg 1, first-frame guide 0.7) at 1280×704."""
    g = _base(prompt, frames, 'ltx-2.5-22b-distilled-transformer-nvfp4.safetensors')
    g['8'] = {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': W, 'height': H, 'length': frames, 'batch_size': 1}}
    pos, neg, vlat = _guide(g, ['7', 0], ['7', 1], ['8', 0], image)
    g.update({
        '10': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': vlat, 'audio_latent': ['9', 0]}},
        '11': {'class_type': 'LTXVDualCFGGuider', 'inputs': {'model': ['1', 0], 'positive': pos, 'negative': neg, 'video_cfg': 1.0, 'audio_cfg': 1.0}},
        '12': {'class_type': 'SamplerEulerAncestral', 'inputs': {'eta': 0.0, 's_noise': 1.0}},
        '13': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': DISTILLED_SIGMAS}},
        '14': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '15': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['14', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['13', 0], 'latent_image': ['10', 0]}},
        '16': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['15', 1]}},
        '17': {'class_type': 'LTXVCropGuides', 'inputs': {'positive': pos, 'negative': neg, 'latent': ['16', 0]}},
    })
    return _finish(g, ['17', 2], ['16', 1], prefix)


def g_v2(prompt, image, seed, frames=121, prefix='cf_v2'):
    """V2 = full-quality dev model (int8): LTXVScheduler 20 steps, video cfg 3 / audio cfg 7 (node defaults), euler."""
    g = _base(prompt, frames, 'ltx-2.5-22b-dev-transformer-comfy-int8-convrot.safetensors')
    g['8'] = {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': W, 'height': H, 'length': frames, 'batch_size': 1}}
    pos, neg, vlat = _guide(g, ['7', 0], ['7', 1], ['8', 0], image)
    g.update({
        '10': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': vlat, 'audio_latent': ['9', 0]}},
        '11': {'class_type': 'LTXVDualCFGGuider', 'inputs': {'model': ['1', 0], 'positive': pos, 'negative': neg, 'video_cfg': 3.0, 'audio_cfg': 7.0}},
        '12': {'class_type': 'KSamplerSelect', 'inputs': {'sampler_name': 'euler'}},
        '13': {'class_type': 'LTXVScheduler', 'inputs': {'steps': 20, 'max_shift': 2.05, 'base_shift': 0.95, 'stretch': True, 'terminal': 0.1, 'latent': vlat}},  # video latent: token count sets the shift,
        '14': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '15': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['14', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['13', 0], 'latent_image': ['10', 0]}},
        '16': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['15', 1]}},
        '17': {'class_type': 'LTXVCropGuides', 'inputs': {'positive': pos, 'negative': neg, 'latent': ['16', 0]}},
    })
    return _finish(g, ['17', 2], ['16', 1], prefix)


def g_v3(prompt, image, seed, frames=121, prefix='cf_v3'):
    """V3 = LTX's official i2v template (video_ltx2_5_i2v): stage 1 at half size (img-to-video in place 0.7, 8 distilled
    sigmas), ×2 spatial latent upscaler, stage 2 at full size (in place 1.0, 3 refine sigmas); euler_ancestral; distilled NVFP4."""
    g = _base(prompt, frames, 'ltx-2.5-22b-distilled-transformer-nvfp4.safetensors')
    g.update({
        '20': {'class_type': 'LoadImage', 'inputs': {'image': image}},
        '21': {'class_type': 'ImageScale', 'inputs': {'image': ['20', 0], 'upscale_method': 'lanczos', 'width': W, 'height': H, 'crop': 'center'}},
        '22': {'class_type': 'LTXVPreprocess', 'inputs': {'image': ['21', 0], 'img_compression': 18}},
        '8': {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': W // 2, 'height': H // 2, 'length': frames, 'batch_size': 1}},
        '24': {'class_type': 'LTXVImgToVideoInplace', 'inputs': {'vae': ['2', 0], 'image': ['22', 0], 'latent': ['8', 0], 'strength': 0.7, 'bypass': False}},
        '10': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': ['24', 0], 'audio_latent': ['9', 0]}},
        '11': {'class_type': 'LTXVDualCFGGuider', 'inputs': {'model': ['1', 0], 'positive': ['7', 0], 'negative': ['7', 1], 'video_cfg': 1.0, 'audio_cfg': 1.0}},
        '12': {'class_type': 'KSamplerSelect', 'inputs': {'sampler_name': 'euler_ancestral'}},
        '13': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': DISTILLED_SIGMAS}},
        '14': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed}},
        '15': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['14', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['13', 0], 'latent_image': ['10', 0]}},
        '16': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['15', 0]}},
        '30': {'class_type': 'LatentUpscaleModelLoader', 'inputs': {'model_name': 'ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors'}},
        '31': {'class_type': 'LTXVLatentUpsampler', 'inputs': {'samples': ['16', 0], 'upscale_model': ['30', 0], 'vae': ['2', 0]}},
        '32': {'class_type': 'LTXVImgToVideoInplace', 'inputs': {'vae': ['2', 0], 'image': ['22', 0], 'latent': ['31', 0], 'strength': 1.0, 'bypass': False}},
        '33': {'class_type': 'LTXVConcatAVLatent', 'inputs': {'video_latent': ['32', 0], 'audio_latent': ['16', 1]}},
        '34': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': STAGE2_SIGMAS}},
        '35': {'class_type': 'RandomNoise', 'inputs': {'noise_seed': seed + 1}},
        '36': {'class_type': 'SamplerCustomAdvanced', 'inputs': {'noise': ['35', 0], 'guider': ['11', 0], 'sampler': ['12', 0], 'sigmas': ['34', 0], 'latent_image': ['33', 0]}},
        '37': {'class_type': 'LTXVSeparateAVLatent', 'inputs': {'av_latent': ['36', 0]}},
    })
    return _finish(g, ['37', 0], ['37', 1], prefix)


GRAPHS = {'V1': g_v1, 'V2': g_v2, 'V3': g_v3, 'V4': g_v1}

# ------------------------------------------------------------------ prompts


def enhance():
    """V4 prompts: Lightricks' LTX24 I2V system prompt on the resident Gemma 4 31B, with the start frame. Run BEFORE the window."""
    sysp = json.loads((t.ROOT / 'data' / 'ltx' / 'ltx24_prompts.json').read_text())['LTX24_I2V_SYSTEM_PROMPT']
    out = {}
    for sc, img in PICKS.items():
        body = {'model': 'gemma4:31b', 'stream': False, 'think': False, 'options': {'temperature': 0.7, 'num_predict': 600},
                'messages': [{'role': 'system', 'content': sysp},
                             {'role': 'user', 'content': t.full_prompt(sc), 'images': [base64.b64encode(img.read_bytes()).decode()]}]}
        req = urllib.request.Request(OLLAMA + '/api/chat', data=json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
        with urllib.request.urlopen(req, timeout=600) as r:
            out[sc] = json.loads(r.read())['message']['content'].strip()
        t.log(f'V4 enhanced prompt {sc}: {out[sc][:160]}…')
    (WORK / 'enhanced.json').write_text(json.dumps({'model': 'gemma4:31b', 'systemPrompt': 'LTX24_I2V', 'prompts': out}, indent=1))


def lb_clips():
    """Last Bell sampleCut: [(clip id, prompt, start-frame path, ownerPicked, seed)] in priority order."""
    spec = json.loads((LB / 'prompts.json').read_text())
    chars = {c['id']: c for c in spec['characters']}
    picks_f = LB / 'sample-picks.json'  # CineForge: {"<frame id>": "<file name in pictures-v2/>"}
    picks = json.loads(picks_f.read_text()) if picks_f.exists() else {}
    ver = spec.get('version', 1)
    out = []
    for i, c in enumerate(spec['sampleCut']['clips']):
        desc = ' '.join(f'{chars[w]["lockedText"]}' for w in c['characters'])
        prompt = f'{c["motion"]} {desc} Realistic, cinematic arena lighting. Sound: live arena crowd ambience, no music, no speech.'
        pick = picks.get(c['frame'])
        found = [d / Path(pick).name for d in (LB / f'pictures-v{ver}', LB / f'pictures-v{ver}' / 'candidates')
                 if pick and (d / Path(pick).name).exists()]
        if found:
            img, owner = found[0], True
        else:
            img, owner = LB / f'pictures-v{ver}' / f'{c["frame"]}.png', False
        out.append((c['id'], prompt, img, owner, 3000 + i))
    return out


# ------------------------------------------------------------------ window

def late():
    hm = time.strftime('%H%M')
    return CUTOFF <= hm < '1200'


def clip(label, graph_fn, prompt, img, seed, out_dir, frames=121):
    name = f'{label.replace("/", "_")}.png'
    code, r = t.agent('PUT', f'/input/{name}', Path(img).read_bytes())
    assert code == 200, r
    files, st = t.render(graph_fn(prompt, name, seed, frames=frames), label, timeout=3600)
    out_dir.mkdir(parents=True, exist_ok=True)
    rec = {'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'), 'seed': seed, 'frames': frames,
           'fps': FPS, 'width': W, 'height': H, 'promptSent': prompt, 'startFrame': str(img), 'licence': LICENCE, 'files': {}}
    for fname, data in files:
        kind = 'clip.mp4' if fname.endswith('.mp4') else 'last-frame.png'
        p = out_dir / f'{label.split("/")[-1]}__{kind}'
        p.write_bytes(data)
        rec['files'][kind] = p.name
    return rec


def run_window():
    rec_path = WORK / 'records.json'
    rec = json.loads(rec_path.read_text()) if rec_path.exists() else {}

    def save():
        rec_path.write_text(json.dumps(rec, indent=1))

    t.unload_residents()  # Gemma too: LTX ran with all residents out in test-1 (measured 45–46 GB peak)
    enh = json.loads((WORK / 'enhanced.json').read_text())['prompts'] if (WORK / 'enhanced.json').exists() else {}
    jobs = []
    for cid, prompt, img, owner, seed in lb_clips():
        jobs.append(('last-bell', cid, g_v1, prompt, img, seed, 121, {'ownerPicked': owner, 'variant': 'V1 draft'}))
    for v in ('V1', 'V3', 'V4', 'V2'):
        for sc in ('S1', 'S2', 'S3'):
            if v == 'V4' and sc not in enh:
                continue
            jobs.append(('test2', f'{v}/{sc}', GRAPHS[v], enh[sc] if v == 'V4' else t.full_prompt(sc), PICKS[sc],
                         t.SCENES[sc]['seed'], 121, {'variant': v, 'enhancer': {'model': 'gemma4:31b', 'systemPrompt': 'LTX24_I2V'} if v == 'V4' else None}))
    for v in ('V1', 'V2'):
        jobs.append(('test2', f'P3-{v}/S2a', GRAPHS[v], SPEAKER['S2a'], PICKS['S2'], 1002, 121, {'variant': v, 'part': 3}))
        jobs.append(('test2', f'P3-{v}/S2b', GRAPHS[v], SPEAKER['S2b'], ('chain', f'P3-{v}/S2a'), 1012, 121, {'variant': v, 'part': 3}))
        if v == 'V1':
            jobs.append(('test2', 'P4-V1/S2-10s', g_v1, t.full_prompt('S2'), PICKS['S2'], 1002, 241, {'variant': 'V1', 'part': 4}))

    t.open_window('k6', 'video-28oct')
    try:
        for group, label, fn, prompt, img, seed, frames, meta in jobs:
            key = f'{group}/{label}'
            if rec.get(key, {}).get('files'):
                continue
            if late():
                t.log(f'cutoff {CUTOFF}: {key} and later not started')
                break
            if isinstance(img, tuple):  # chain from the exact last frame of an earlier clip
                prev = rec.get(f'{group}/{img[1]}')
                if not prev:
                    t.log(f'{key}: skipped, {img[1]} missing')
                    continue
                img = WORK / img[1].split('/')[0] / prev['files']['last-frame.png']
            out_dir = (LB / 'clips') if group == 'last-bell' else WORK / label.split('/')[0]
            try:
                rec[key] = {**clip(label if group == 'test2' else f'LB-{label}', fn, prompt, img, seed, out_dir, frames), **meta}
            except Exception as e:  # noqa: BLE001 — one failed clip must not end the window
                rec[key] = {'error': str(e)[:400], **meta}
                t.log(f'{key}: FAILED {e}')
            save()
            if group == 'last-bell':
                (LB / 'clips' / 'clips.json').write_text(json.dumps({k.split('/', 1)[1]: v for k, v in rec.items() if k.startswith('last-bell/')}, indent=1))
        try:
            import upscale  # built separately; optional
            for sc in ('S1', 'S2', 'S3'):
                n = int(subprocess.run(['ffprobe', '-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries',
                                        'stream=nb_read_frames', '-of', 'csv=p=0', str(WORK / 'V1' / rec.get(f'test2/V1/{sc}', {}).get('files', {}).get('clip.mp4', 'none'))],
                                       capture_output=True, text=True).stdout.strip() or 121)
                refine = lambda v, _sc=sc, _n=n: upscale.g_refine(v, t.full_prompt(_sc), seed=t.SCENES[_sc]['seed'], frames=upscale.ltx_frames(_n))  # noqa: E731
                for name, fn in (('Refine', refine), ('VSR', upscale.g_k6vsr), ('SeedVR2', upscale.g_seedvr2)):
                    key = f'test2/{name}/{sc}'
                    src = rec.get(f'test2/V1/{sc}', {}).get('files', {}).get('clip.mp4')
                    if late() or rec.get(key, {}).get('files') or not src:
                        continue
                    code, r = t.agent('PUT', f'/input/up_{sc}.mp4', (WORK / 'V1' / src).read_bytes())
                    assert code == 200, r
                    try:
                        g = fn(f'up_{sc}.mp4')
                        errs = upscale.check(g)  # these nodes are outside object_info_k6.json; upscale.py carries their specs
                        if errs:
                            raise RuntimeError(f'graph invalid: {errs}')
                        files, st = t.render(g, key, timeout=3600, k6=False)
                        (WORK / name).mkdir(exist_ok=True)
                        for fname, data in files:
                            (WORK / name / f'{sc}__{fname}').write_bytes(data)
                        rec[key] = {'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB'),
                                    'files': {'clip.mp4': f'{sc}__{files[0][0]}'}, 'variant': name}
                    except Exception as e:  # noqa: BLE001
                        rec[key] = {'error': str(e)[:400], 'variant': name}
                        t.log(f'{key}: FAILED {e}')
                    save()
        except ImportError:
            t.log('upscalers: upscale.py not present — skipped')
    finally:
        rep = t.close_window()
        rec['window'] = rep
        save()
    t.restore_residents()
    free = t.mem()
    need = LTX_PEAK_MB + GUARD_MB
    rec['part5'] = {'memAvailableMBWithResidents': free, 'neededMB': need, 'ran': False,
                    'result': (f'not run: {free} MB free with all 3 residents loaded < {need} MB (LTX measured peak + guard) — '
                               'content_video stays "windows"') if free < need else 'eligible'}
    save()
    t.log('Part 5:', rec['part5']['result'])


def deliver():
    """Blind letters per scene group for test-2 clips; the mapping stays in WORK."""
    rec = json.loads((WORK / 'records.json').read_text())
    dst = REVIEW / 'clips'
    dst.mkdir(parents=True, exist_ok=True)
    mapping = {}
    letters = iter('ABCDEFGHJKLMNPQRSTUVWXYZ')
    groups = {}
    for key, r in rec.items():
        if key.startswith('test2/') and r.get('files', {}).get('clip.mp4'):
            label = key.split('/', 1)[1]
            groups.setdefault(label.split('/')[1], []).append((label, r))
    for grp, items in groups.items():
        random.shuffle(items)
        for label, r in items:
            L = next(letters)
            src = WORK / label.split('/')[0] / r['files']['clip.mp4']
            (dst / f'{grp}_clip-{L}.mp4').write_bytes(src.read_bytes())
            mapping[f'{grp}_clip-{L}'] = {'label': label, 'renderSeconds': r.get('renderSeconds'), 'minMemAvailableMB': r.get('minMemAvailableMB')}
    (WORK / 'mapping.json').write_text(json.dumps(mapping, indent=1))
    t.log(f'test-2 video: {len(mapping)} clips delivered blind to {dst}')


if __name__ == '__main__':
    step = sys.argv[1]
    if step == 'enhance':
        enhance()
    elif step == 'window':
        run_window()
    elif step == 'deliver':
        deliver()
    elif step == 'dryrun':
        for name, fn in GRAPHS.items():
            for frames in (121, 241):
                g = fn('x', 'start.png', 1, frames=frames)
                print(name, frames, len(g), t.validate(g) or 'OK')
        print(len(lb_clips()), 'last-bell clips;', [(c[0], c[3], Path(c[2]).name) for c in lb_clips()])
