#!/usr/bin/env python3
"""SkyReels V2 I2V 14B 720P vs LTX-2.5 on the test-1 reel, group B only (CineForge, owner yes 16 Dec 2026).

Same scenes, seeds, opening frames and prompts as test-1 (scripts/compare/test1.py): S1 beach-view, S2 beach-walk,
S3 knockout; seeds 1001/1002/1003; full_prompt(sc). Group A (text only) is skipped: SkyReels I2V needs a start picture.

test-1's opening frames and LTX clips are no longer on the Mac (raw/ and refs/ empty since 27 Oct), so window 1 re-makes
the frames (FLUX.2-klein, same seeds and references) and window 2 re-renders the three LTX-2.5 B clips. Each LTX clip's
sha256 is compared with test-1's record: a match proves frames and clip are byte-identical to test-1.

Windows (separate, so ComfyUI frees everything between engines):
  w1: FLUX portraits + opening frames, then SkyReels S2 → S3 → S1 (movement first if the cutoff hits)
      1280×720, 121 frames, 24 fps, 50 steps, CFG 5.0, shift 5.0, uni_pc/simple.
  w2: LTX-2.5 B-S2, B-S3, B-S1 (test-1's exact graph).
No ssh: Manifold marker and memory come from the render agent's /health, residents are unloaded/reloaded over Ollama's
HTTP API. Hard stop 03:30 UAE: no clip starts unless it can finish by then, and each render's timeout ends before it.
Steps: dryrun | run | calibrate | run480 | deliver | restore
"""
import hashlib
import json
import random
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).parent))
import test1 as t  # noqa: E402  (scenes, prompts, FLUX/LTX graphs, agent/upload/render helpers)

WORK = t.ROOT / 'data' / 'comparison' / 'skyreels-v2'
DELIVER = Path.home() / 'CineForge-data' / 'comparison' / 'skyreels-v2'
for d in (WORK / 'raw', WORK / 'refs'):
    d.mkdir(parents=True, exist_ok=True)
LOG = open(WORK / 'run.log', 'a', buffering=1)
UAE = ZoneInfo('Asia/Dubai')
OLLAMA = 'http://100.96.87.0:11434'
ORDER = ['S2', 'S3', 'S1']
T1 = json.loads((t.WORK / 'records.json').read_text())
FORBIDDEN = ('api.ltx.video', 'GemmaAPITextEncode', 'pickle.load', 'requests.post')  # T13 on our own graphs


def log(*a):
    line = f'{datetime.now(UAE):%H:%M:%S} ' + ' '.join(str(x) for x in a)
    print(line)
    LOG.write(line + '\n')


t.log = log  # test1's render()/upload() log here, never into test-1's run.log


def hard_stop():
    now = datetime.now(UAE)
    stop = now.replace(hour=3, minute=30, second=0, microsecond=0)
    return stop if now < stop else stop + timedelta(days=1)


def seconds_left(margin=600):
    """Seconds a render may use: ends 10 min before 03:30 so the window closes and residents reload in time."""
    return int((hard_stop() - datetime.now(UAE)).total_seconds()) - margin


def health():
    return t.agent('GET', '/health')[1]


def ollama(path, body=None, timeout=300):
    req = urllib.request.Request(OLLAMA + path, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read() or b'{}')


def loaded():
    try:
        return [m['name'] for m in ollama('/api/ps')['models']]
    except Exception as e:  # noqa: BLE001
        log('ollama /api/ps failed:', e)
        return None


def unload_residents():
    for m in t.RESIDENTS:
        ollama('/api/generate', {'model': m, 'keep_alive': 0})
    time.sleep(15)
    log('residents unloaded; still loaded:', loaded(), '| MemAvailable MB', health().get('memAvailableMB'))


def restore_residents():
    for _ in range(3):
        for m in t.RESIDENTS:
            if m not in (loaded() or []):
                log('loading', m)
                ollama('/api/generate', {'model': m, 'prompt': '', 'keep_alive': -1}, timeout=600)
                time.sleep(10)
        now = loaded() or []
        if all(m in now for m in t.RESIDENTS):
            log('residents restored and verified:', now, '| MemAvailable MB', health().get('memAvailableMB'))
            return True
    log('WARNING residents not all loaded:', loaded())
    return False


def records():
    p = WORK / 'records.json'
    return json.loads(p.read_text()) if p.exists() else {}


def save_records(r):
    (WORK / 'records.json').write_text(json.dumps(r, indent=1))


def g_skyreels(sc, image, steps=50, width=1280, height=720, length=121):
    g = {
        '1': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'Wan2_1-SkyReels-V2-I2V-14B-720P_fp8_e4m3fn.safetensors', 'weight_dtype': 'fp8_e4m3fn'}},
        '2': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'umt5_xxl_fp8_e4m3fn_scaled.safetensors', 'type': 'wan', 'device': 'default'}},
        '3': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'wan_2.1_vae.safetensors'}},
        '4': {'class_type': 'ModelSamplingSD3', 'inputs': {'model': ['1', 0], 'shift': 5.0}},
        '5': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': t.full_prompt(sc)}},
        '6': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['2', 0], 'text': f'{t.WAN_NEG}, {t.AVOID}'}},
        '20': {'class_type': 'LoadImage', 'inputs': {'image': image}},
        '21': {'class_type': 'CLIPVisionLoader', 'inputs': {'clip_name': 'clip_vision_h.safetensors'}},
        '22': {'class_type': 'CLIPVisionEncode', 'inputs': {'clip_vision': ['21', 0], 'image': ['20', 0], 'crop': 'none'}},
        '7': {'class_type': 'WanImageToVideo', 'inputs': {'positive': ['5', 0], 'negative': ['6', 0], 'vae': ['3', 0], 'width': width, 'height': height,
                                                          'length': length, 'batch_size': 1, 'clip_vision_output': ['22', 0], 'start_image': ['20', 0]}},
        '8': {'class_type': 'KSampler', 'inputs': {'model': ['4', 0], 'seed': t.SCENES[sc]['seed'], 'steps': steps, 'cfg': 5.0, 'sampler_name': 'uni_pc',
                                                   'scheduler': 'simple', 'positive': ['7', 0], 'negative': ['7', 1], 'latent_image': ['7', 2], 'denoise': 1.0}},
        '9': {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': ['8', 0], 'vae': ['3', 0], 'tile_size': 512, 'overlap': 64, 'temporal_size': 64, 'temporal_overlap': 8}},
        '10': {'class_type': 'CreateVideo', 'inputs': {'images': ['9', 0], 'fps': 24}},
        '11': {'class_type': 'SaveVideo', 'inputs': {'video': ['10', 0], 'filename_prefix': 'cf_skyreels', 'format': 'mp4', 'codec': 'h264'}},
    }
    return g


ENGINES = {
    'skyreels-v2': ('SkyReels V2 I2V 14B 720P fp8', {'status': 'cleared', 'reasons': ['Skywork Community License: commercial use, royalty-free, no output claims; no military/unlawful use; PRC law']}, g_skyreels),
    # owner 19 Dec: "generate in 480p to get speed and structure; quality finishing can be done later"
    'skyreels-480': ('SkyReels V2 I2V 14B 720P fp8 @ 832x480x81', {'status': 'cleared', 'reasons': ['Skywork Community License: commercial use, royalty-free, no output claims; no military/unlawful use; PRC law']},
                     lambda sc, image: g_skyreels(sc, image, 50, 832, 480, 81)),
    'ltx25': ('LTX-2.5 22B distilled NVFP4', T1['B-S1-ltx25']['licence'], t.g_ltx),
}


def frames_step():
    """FLUX portraits (seeds 11, 12) then the three opening frames (seeds 1001–1003), exactly as test-1's refs_step."""
    rec = records()
    for who, desc, seed in (('stella', t.STELLA, 11), ('bella', t.BELLA, 12)):
        out = WORK / 'refs' / f'{who}-portrait.png'
        if out.exists():
            continue
        prompt = f'Photorealistic full-body portrait of a {desc}, standing on a sunny beach, neutral pose, facing the camera, natural daylight, sharp focus.'
        assert prompt == T1[f'ref:{who}']['prompt'], f'{who}: prompt differs from test-1'
        files, st = t.render(t.g_flux(prompt, seed, 832, 1216), f'FLUX portrait {who}')
        out.write_bytes(files[0][1])
        rec[f'ref:{who}'] = {'seed': seed, 'sha256': hashlib.sha256(files[0][1]).hexdigest(), 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB')}
        save_records(rec)
    names = [t.upload(WORK / 'refs' / 'stella-portrait.png'), t.upload(WORK / 'refs' / 'bella-portrait.png')]
    for sc in ORDER:
        out = WORK / 'refs' / f'{sc}-opening-frame.png'
        if out.exists():
            continue
        assert t.SCENES[sc]['frame'] == T1[f'ref:{sc}-frame']['prompt'], f'{sc}: frame prompt differs from test-1'
        files, st = t.render(t.g_flux(t.SCENES[sc]['frame'], t.SCENES[sc]['seed'], 1280, 720, refs=names), f'FLUX opening frame {sc}')
        out.write_bytes(files[0][1])
        rec[f'ref:{sc}-frame'] = {'test1Sha256': None,  # test-1 never recorded frame hashes: the LTX clip match is the proof
                                  'seed': t.SCENES[sc]['seed'], 'sha256': hashlib.sha256(files[0][1]).hexdigest(), 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB')}
        save_records(rec)


def clips_step(key, est_seconds, stop_on_error=False):
    label, lic, build = ENGINES[key]
    rec = records()
    for sc in ORDER:
        cid = f'B-{sc}-{key}'
        if rec.get(cid, {}).get('status') == 'done' and (WORK / 'raw' / f'{cid}.mp4').exists():
            continue
        left = seconds_left()
        if left < est_seconds:
            log(f'SKIP {cid}: {left} s left before the 03:30 hard stop, need about {est_seconds} s')
            rec[cid] = {'engine': label, 'engineKey': key, 'scene': sc, 'status': 'skipped', 'reason': 'hard stop 03:30 UAE'}
            save_records(rec)
            continue
        image = t.upload(WORK / 'refs' / f'{sc}-opening-frame.png')
        t0 = time.monotonic()
        try:
            files, st = t.render(build(sc, image), cid, timeout=min(left, 7200), k6=False)
        except RuntimeError as e:
            log('FAILED', cid, e)
            rec[cid] = {'engine': label, 'engineKey': key, 'scene': sc, 'status': 'failed', 'error': str(e)[:500]}
            save_records(rec)
            if stop_on_error:  # CineForge 16 Dec: a SkyReels load/graph error stops the series (no blind retries)
                log(f'STOP {key}: first error ends this engine\'s clips')
                return
            continue
        vid = next(d for n, d in files if n.endswith('.mp4'))
        (WORK / 'raw' / f'{cid}.mp4').write_bytes(vid)
        sha = hashlib.sha256(vid).hexdigest()
        rec[cid] = {'engine': label, 'engineKey': key, 'group': 'B', 'scene': sc, 'seed': t.SCENES[sc]['seed'], 'status': 'done',
                    'renderSeconds': st['renderSeconds'], 'wallSeconds': round(time.monotonic() - t0, 1),
                    'minMemAvailableMB': st.get('minMemAvailableMB'), 'windowId': st.get('windowId'), 'licence': lic, 'sha256': sha,
                    'drift': drift(WORK / 'raw' / f'{cid}.mp4', WORK / 'refs' / f'{sc}-opening-frame.png')}
        if key == 'ltx25':
            rec[cid]['test1Sha256'] = T1[cid]['sha256']
            rec[cid]['identicalToTest1'] = sha == T1[cid]['sha256']
        save_records(rec)
        est_seconds = max(est_seconds, int(st['renderSeconds'] * 1.1))


def ssim(a, b, a_opts=()):
    out = subprocess.run(['ffmpeg', '-v', 'info', *a_opts, '-i', str(a), '-i', str(b), '-lavfi',
                          '[0:v]scale=1280:720,format=gray[x];[1:v]scale=1280:720,format=gray[y];[x][y]ssim', '-frames:v', '1', '-f', 'null', '-'],
                         capture_output=True, text=True).stderr
    m = [l for l in out.splitlines() if 'SSIM' in l and 'All:' in l]
    return float(m[-1].split('All:')[1].split()[0]) if m else None


def drift(clip, frame):
    """How far the clip moves away from its opening frame: SSIM of the first and the last frame vs the opening frame
    (1.0 = identical). A low first-frame SSIM means the engine did not start from the picture."""
    return {'firstFrameSSIM': ssim(clip, frame), 'lastFrameSSIM': ssim(clip, frame, ('-sseof', '-0.1'))}


def window(wid, body):
    h = health()
    if h.get('markers', {}).get('/var/tmp/manifold-gpu-job'):
        raise SystemExit('Manifold holds the GPU — not starting')
    if h.get('window'):
        raise SystemExit(f'another window is open: {h["window"]}')
    unload_residents()
    code, r = t.agent('POST', '/window/open', {'install': 'k6', 'windowId': wid}, timeout=400)
    log('window open', wid, code, json.dumps(r)[:600])
    if code != 200:
        raise SystemExit(f'window refused: {r}')
    try:
        body()
    finally:
        code, rep = t.agent('POST', '/window/close', {}, timeout=120)
        net = rep.get('network', {})
        log(f'window closed {wid}: T14 blockedAttempts={net.get("blockedAttempts")} destinations={net.get("destinations")} '
            f'inventoryClean={net.get("inventory", {}).get("clean")} minMemAvailableMB={rep.get("minMemAvailableMB")} guardTripped={rep.get("memoryGuardTripped")}')
        rec = records()
        rec.setdefault('windows', {})[wid] = rep
        save_records(rec)


def t13(graphs):
    blob = json.dumps(graphs)
    hits = [w for w in FORBIDDEN if w in blob]
    log('T13 (our graphs):', 'PASS' if not hits else f'FAIL {hits}')
    return not hits


def run():
    log('hard stop', hard_stop().isoformat(), '| seconds usable now', seconds_left())
    if not t13([g_skyreels(sc, 'x.png') for sc in ORDER] + [t.g_ltx(sc, 'x.png') for sc in ORDER]):
        raise SystemExit('T13 failed')
    try:
        window('skyreels-w1', lambda: (frames_step(), clips_step('skyreels-v2', 1800, stop_on_error=True)))
        if seconds_left() > 900:
            window('skyreels-w2', lambda: clips_step('ltx25', 300))
        else:
            log('SKIP LTX window: too close to the hard stop')
    finally:
        restore_residents()
    rec = records()
    shas = [v['sha256'] for k, v in rec.items() if isinstance(v, dict) and v.get('status') == 'done' and k.startswith('B-')]
    log('duplicate-checksum check:', 'PASS' if len(shas) == len(set(shas)) else 'FAIL (two clips are identical)')
    for k, v in rec.items():
        if k.startswith('B-'):
            log(k, v.get('status'), v.get('renderSeconds'), 's', v.get('minMemAvailableMB'), 'MB', v.get('drift'), v.get('identicalToTest1', ''))


CALIB = [  # (name, steps, width, height, length): two step counts at full size give seconds per step; one small size for sizing options
    ('full-2steps', 2, 1280, 720, 121),
    ('full-6steps', 6, 1280, 720, 121),
    ('480p-81f-6steps', 6, 832, 480, 81),
]


def calibrate():
    """Owner 19 Dec: measure SkyReels speed before re-running. Times a few short renders of S2, then estimates a full clip."""
    log('hard stop', hard_stop().isoformat(), '| seconds usable now', seconds_left())
    res = {}

    def body():
        image = t.upload(WORK / 'refs' / 'S2-opening-frame.png')
        for name, steps, w, h, n in CALIB:
            left = seconds_left()
            if left < 600:
                log(f'SKIP {name}: {left} s left before the hard stop')
                break
            try:
                _, st = t.render(g_skyreels('S2', image, steps, w, h, n), f'calib-{name}', timeout=min(left, 3600), k6=False)
            except RuntimeError as e:
                log('FAILED', name, e)
                res[name] = {'status': 'failed', 'error': str(e)[:500]}
                break
            res[name] = {'status': 'done', 'steps': steps, 'size': f'{w}x{h}x{n}', 'renderSeconds': st['renderSeconds'], 'minMemAvailableMB': st.get('minMemAvailableMB')}
            log(f'{name}: {st["renderSeconds"]} s, minMemAvailable {st.get("minMemAvailableMB")} MB')

    try:
        window('skyreels-calib', body)
    finally:
        restore_residents()
    a, b = res.get('full-2steps', {}), res.get('full-6steps', {})
    if a.get('status') == b.get('status') == 'done':
        per = (b['renderSeconds'] - a['renderSeconds']) / 4
        fixed = a['renderSeconds'] - 2 * per
        res['estimate'] = {'secondsPerStepFull': round(per, 1), 'fixedSeconds': round(fixed, 1), 'full50StepsSeconds': round(fixed + 50 * per)}
        log('estimate:', res['estimate'])
    rec = records()
    rec['calibration'] = res
    save_records(rec)


def tags(f):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format_tags:stream_tags', '-of', 'json', str(f)], capture_output=True, text=True, check=True).stdout
    return json.dumps(json.loads(out)).lower()


def blind_copy(src, dst):
    """Stage 1 method: stream copy with all metadata dropped (ComfyUI writes the whole graph into the mp4), then prove it."""
    tmp = dst.with_suffix('.tmp.mp4')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(src), '-map', '0', '-map_metadata', '-1', '-map_chapters', '-1',
                    '-fflags', '+bitexact', '-c', 'copy', str(tmp)], check=True)
    left = tags(tmp)
    assert not any(w in left for w in ('prompt', 'workflow', 'cf_', 'seed', 'comfy')), f'{dst.name}: metadata left: {left[:200]}'
    tmp.replace(dst)
    return hashlib.sha256(dst.read_bytes()).hexdigest()


def deliver():
    """Blind pairs per scene (SkyReels vs LTX-2.5, letters shuffled per scene); the mapping stays in WORK."""
    rec = records()
    (DELIVER / 'clips').mkdir(parents=True, exist_ok=True)
    (DELIVER / 'refs').mkdir(parents=True, exist_ok=True)
    rng = random.SystemRandom()
    mapping = {}
    for sc in ['S1', 'S2', 'S3']:
        done = [f'B-{sc}-{k}' for k in ENGINES if rec.get(f'B-{sc}-{k}', {}).get('status') == 'done']
        if len(done) < 2:
            log(f'{sc}: only {done} done — not delivered (a blind pair needs both)')
            continue
        rng.shuffle(done)
        for cid, L in zip(done, rng.sample('ABCDEFGHJKLMNPQRSTUVWXYZ', len(done))):
            name = f'B-bench_{sc}-{t.SCENES[sc]["slug"]}_clip-{L}.mp4'
            mapping[name] = {'clip': cid, 'deliveredSha256': blind_copy(WORK / 'raw' / f'{cid}.mp4', DELIVER / 'clips' / name)}
    for f in sorted((WORK / 'refs').glob('*-opening-frame.png')):
        (DELIVER / 'refs' / f.name).write_bytes(f.read_bytes())
    (WORK / 'mapping.json').write_text(json.dumps(mapping, indent=1))
    log(f'delivered {len(mapping)} clips to {DELIVER} (metadata stripped and checked); mapping kept in {WORK}')


if __name__ == '__main__':
    step = sys.argv[1]
    if step == 'dryrun':
        for sc in ORDER:
            g = g_skyreels(sc, 'frame.png')
            print('skyreels', sc, len(g), 'nodes; known-node check:', t.validate({k: v for k, v in g.items() if v['class_type'] in t.OI}) or 'OK')
        print('hard stop', hard_stop(), 'seconds usable', seconds_left(), '| health', health(), '| ollama loaded', loaded())
        t13([g_skyreels(sc, 'x.png') for sc in ORDER])
    elif step == 'run':
        run()
    elif step == 'deliver':
        deliver()
    elif step == 'run480':
        log('hard stop', hard_stop().isoformat(), '| seconds usable now', seconds_left())
        try:
            window('skyreels-480', lambda: clips_step('skyreels-480', 2400, stop_on_error=True))
        finally:
            restore_residents()
        for k, v in records().items():
            if k.endswith('skyreels-480'):
                log(k, v.get('status'), v.get('renderSeconds'), 's', v.get('minMemAvailableMB'), 'MB', v.get('drift'), v.get('error', ''))
    elif step == 'calibrate':
        calibrate()
    elif step == 'restore':
        restore_residents()
