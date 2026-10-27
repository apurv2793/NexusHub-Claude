#!/usr/bin/env python3
"""CineForge upscale comparison — ComfyUI API graphs for two video upscalers (419c, ~/ai-video-k6/ComfyUI).

Input: a 5 s / 24 fps / 1280x704 H.264+AAC mp4 in ComfyUI's input dir. Output: 1920x1056 mp4 (H.264) with the
source audio, saved as cf_up_seedvr2_* / cf_up_k6vsr_*. 1920x1056 = exactly 1.5x of 1280x704 (same aspect, both sides
divisible by 16), so neither route pads, crops or squeezes.

g_seedvr2 — core SeedVR2 nodes, wired as the official template utility_seedvr2_3b_int8_upscale_video.json
  (comfyui_workflow_templates_json), with the local fp16 3B model instead of the template's int8 one:
  LoadVideo → GetVideoComponents → ResizeImageMaskNode (scale dimensions 1920x1056, lanczos) → SeedVR2Preprocess
  → VAEEncodeTiled (512/128/64/8, template) → SeedVR2TemporalChunk → SeedVR2Conditioning → KSampler (1 step, cfg 1,
  euler/simple, denoise 1 — template) → SeedVR2TemporalMerge → VAEDecodeTiled (512/128/64/8) → SeedVR2PostProcessing
  → CreateVideo (source audio + fps) → SaveVideo (mp4/h264).
  * Temporal chunking ON (template ships it switched off): manual 65 pixel frames (17 latent), overlap 3 latent
    frames. 120 frames → padded to 121 (4n+1, nodes_seedvr.py:75) → 31 latent frames → exactly 2 chunks (0-16, 14-30)
    with a 3-latent-frame Hann crossfade. Memory, from the auto-chunker's own constants (comfy/ldm/seedvr/constants.py:
    0.55 GiB per latent frame per output Mpx, 8.5 GiB reserved, 4x0.55 GiB margin; NOT measured): whole clip
    ≈ 31x0.55x2.03 ≈ 35 GiB + ~11 GiB ≈ 45 GiB; one 17-frame chunk ≈ 19 GiB + ~11 GiB ≈ 30 GiB. 'auto' sizes from
    free memory and on 75 GB free would likely pick the whole clip, so manual chunking keeps the peak well under budget.
  * color_correction_method 'lab' (node default, tooltip: "most faithful"); the template uses 'none'. Pass color='none'
    to match the template exactly.
  * Time: unknown (no figure in the source or template).

g_k6vsr — Kandinsky6 SR pack, wired exactly as the pack's example_workflows/Kandinsky 6.0 Video Super Resolution.json:
  LoadVideo → GetVideoComponents → UNETLoader (transformer) + Kandinsky6SRVAELoader + Kandinsky6LatentUpscalerLoader(2x)
  → Kandinsky6VSRUpscale → CreateVideo (node's images / frame_rate / audio) → SaveVideo (mp4/h264).
  * The pack only does 2x / 2.25x / 4x (nodes.py:53). We run 2x (1280x704 → 2560x1408, latent-upscaler route) and use
    the node's own target_resolution='fullhd': it fit-downscales (antialiased bilinear, aspect kept, output_resize.py
    fit_within) into the 1920x1080 bucket → exactly 1920x1056. Same as the example otherwise (seed→ours, steps 5,
    tiles_batch_size 1, overlap 0.2, use_nabla off). steps is not used by the distilled pi-Flow checkpoint (it always
    runs nfe=2, sampling.py:30).
  * FRAME COUNT: the node floors to 1+8k frames ≤121 (video_io.py clip_to_aligned_frames) → a 120-frame clip comes out
    as 113 frames (4.71 s); audio is trimmed to match. (121 input frames would stay 121.)
  * Memory: the README states none. The node's own coarse requests (nodes.py:352, "coarse upper bounds"): DiT ≈ 2.7 GiB
    of activations per tile, latent upscaler ≈ 1.4 GiB, VAE ≈ 17 x (1280x704) x 4 KiB ≈ 58 GiB — the VAE encodes the
    whole low-res clip in one pass (no tiling knob). Real peak: unknown; the VAE stage is the one to watch.
  * Time: unknown (README gives none; it suggests --use-sage-attention for speed).

NODE_SPECS transcribes every used node's API inputs/outputs from the 419c source (file:line). check(graph) validates a
graph against them. `python3 upscale.py` builds both graphs and runs check().
"""

SEEDVR2_UNET = 'seedvr2_3b_fp16.safetensors'
SEEDVR2_VAE = 'seedvr2_ema_vae_fp16.safetensors'
K6_DIR = 'Kandinsky-6.0-VSR-distilled2steps-5s-Diffusers'
W, H = 1920, 1056

# ------------------------------------------------------------------ node specs (transcribed from 419c source)
# required / optional: API input names. dynamic: DynamicCombo inputs → {selected option: (required nested, optional nested)};
# nested keys are dotted ("format.codec") and may themselves be dynamic. outputs: output order (link index).
_C = 'comfy_extras/nodes_video.py'
_CODEC = {'auto': ((), ()), 'h264': ((), ('encoding',)), 'av1': ((), ('encoding',))}  # nodes_video.py:76-132
_ENCODING = {'auto': ((), ()), 're-encode': (('crf',), ())}                           # nodes_video.py:85-99
NODE_SPECS = {
    # ---- core video I/O
    'LoadVideo': {'src': f'{_C}:341-366', 'required': ['file'], 'optional': [], 'outputs': ['VIDEO']},
    'GetVideoComponents': {'src': f'{_C}:308-338', 'required': ['video'], 'optional': [],
                           'outputs': ['images', 'audio', 'fps', 'bit_depth', 'color_space']},
    'CreateVideo': {'src': f'{_C}:206-261', 'required': ['images', 'fps'],
                    'optional': ['audio', 'bit_depth', 'color_space', 'codec'], 'outputs': ['VIDEO']},
    'SaveVideo': {'src': f'{_C}:135-203 (+ codec input 76-132)', 'required': ['video', 'filename_prefix', 'format'],
                  'optional': ['codec'],  # hidden legacy top-level codec, :158
                  'dynamic': {'format': {f: (('codec',), ()) for f in ('auto', 'mp4', 'mkv', 'webm')},
                              'format.codec': _CODEC, 'codec': _CODEC,
                              'format.codec.encoding': _ENCODING, 'codec.encoding': _ENCODING},
                  'outputs': ['video']},
    # ---- core image / latent / sampling
    'ResizeImageMaskNode': {'src': 'comfy_extras/nodes_post_processing.py:417-517 (ResizeType :261-270)',
                            'required': ['input', 'resize_type', 'scale_method'], 'optional': [],
                            'dynamic': {'resize_type': {
                                'scale by multiplier': (('multiplier',), ()),
                                'scale dimensions': (('width', 'height', 'crop'), ()),
                                'scale longer dimension': (('longer_size',), ()),
                                'scale shorter dimension': (('shorter_size',), ()),
                                'scale width': (('width',), ()), 'scale height': (('height',), ()),
                                'scale total pixels': (('megapixels',), ()),
                                'match size': (('match', 'crop'), ()),
                                'scale to multiple': (('multiple',), ())}},
                            'outputs': ['resized']},
    'UNETLoader': {'src': 'nodes.py:992-998', 'required': ['unet_name', 'weight_dtype'], 'optional': [], 'outputs': ['MODEL']},
    'VAELoader': {'src': 'nodes.py:776-838', 'required': ['vae_name'], 'optional': [], 'outputs': ['VAE']},
    'VAEEncodeTiled': {'src': 'nodes.py:399-415', 'required': ['pixels', 'vae', 'tile_size', 'overlap', 'temporal_size', 'temporal_overlap'],
                       'optional': [], 'outputs': ['LATENT']},
    'VAEDecodeTiled': {'src': 'nodes.py:348-383', 'required': ['samples', 'vae', 'tile_size', 'overlap', 'temporal_size', 'temporal_overlap'],
                       'optional': [], 'outputs': ['IMAGE']},
    'KSampler': {'src': 'nodes.py:1606-1624', 'required': ['model', 'seed', 'steps', 'cfg', 'sampler_name', 'scheduler',
                                                           'positive', 'negative', 'latent_image', 'denoise'],
                 'optional': [], 'outputs': ['LATENT']},
    # ---- core SeedVR2 (comfy_extras/nodes_seedvr.py)
    'SeedVR2Preprocess': {'src': 'comfy_extras/nodes_seedvr.py:136-158', 'required': ['resized_images'], 'optional': [],
                          'outputs': ['images']},
    'SeedVR2PostProcessing': {'src': 'comfy_extras/nodes_seedvr.py:161-224',
                              'required': ['images', 'original_resized_images', 'color_correction_method'], 'optional': [],
                              'outputs': ['images']},
    'SeedVR2Conditioning': {'src': 'comfy_extras/nodes_seedvr.py:363-414 (input id vae_conditioning, shown as "latent")',
                            'required': ['model', 'vae_conditioning'], 'optional': [], 'outputs': ['positive', 'negative']},
    'SeedVR2TemporalChunk': {'src': 'comfy_extras/nodes_seedvr.py:423-514', 'required': ['latent', 'temporal_overlap', 'chunking_mode'],
                             'optional': [], 'dynamic': {'chunking_mode': {'auto': ((), ()), 'manual': (('frames_per_chunk',), ())}},
                             'outputs': ['latents', 'temporal_overlap']},  # latents is an output list
    'SeedVR2TemporalMerge': {'src': 'comfy_extras/nodes_seedvr.py:517-599 (is_input_list)', 'required': ['latents', 'temporal_overlap'],
                             'optional': [], 'outputs': ['latent']},
    # ---- Kandinsky6 SR pack (custom_nodes/kandinsky6_sr/kandinsky6_vsr/nodes.py)
    'Kandinsky6SRVAELoader': {'src': 'kandinsky6_vsr/nodes.py:210-261', 'required': ['kvae_checkpoint'], 'optional': [],
                              'outputs': ['sr_vae']},
    'Kandinsky6LatentUpscalerLoader': {'src': 'kandinsky6_vsr/nodes.py:264-319', 'required': ['latent_upscaler_checkpoint', 'target_scale'],
                                       'optional': [], 'outputs': ['latent_upscaler']},
    'Kandinsky6VSRUpscale': {'src': 'kandinsky6_vsr/nodes.py:463-602',
                             'required': ['sr_model', 'sr_vae', 'images', 'seed', 'steps', 'tiles_batch_size', 'scale', 'overlap',
                                          'frame_rate', 'target_resolution'],
                             'optional': ['latent_upscaler', 'audio', 'use_nabla'],
                             'outputs': ['images', 'frame_rate', 'audio']},
}


def check(graph):
    """Return a list of problems (empty = OK); raises nothing. Validates classes, required inputs, input names, links."""
    errs = []
    for nid, node in graph.items():
        cls, ins = node.get('class_type'), node.get('inputs', {})
        spec = NODE_SPECS.get(cls)
        if spec is None:
            errs.append(f'{nid}: class {cls!r} not in NODE_SPECS')
            continue
        dyn = spec.get('dynamic', {})
        required, allowed = list(spec['required']), set(spec['required']) | set(spec['optional'])
        todo = [k for k in required + list(spec['optional']) if k in dyn and k in ins]
        while todo:  # expand selected DynamicCombo options (recursively, dotted names)
            key = todo.pop()
            opts = dyn[key]
            if ins[key] not in opts:
                errs.append(f'{nid} {cls}: {key}={ins[key]!r} not an option {sorted(opts)}')
                continue
            req, opt = opts[ins[key]]
            for sub in req:
                required.append(f'{key}.{sub}')
            for sub in (*req, *opt):
                allowed.add(f'{key}.{sub}')
                if f'{key}.{sub}' in dyn and f'{key}.{sub}' in ins:
                    todo.append(f'{key}.{sub}')
        for k in required:
            if k not in ins:
                errs.append(f'{nid} {cls}: missing required input {k!r}')
        for k, v in ins.items():
            if k not in allowed:
                errs.append(f'{nid} {cls}: unknown input {k!r}')
            if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int):
                src = graph.get(v[0])
                if src is None:
                    errs.append(f'{nid} {cls}.{k}: link to missing node {v[0]!r}')
                elif src.get('class_type') in NODE_SPECS and not 0 <= v[1] < len(NODE_SPECS[src['class_type']]['outputs']):
                    errs.append(f'{nid} {cls}.{k}: {src["class_type"]} has no output {v[1]}')
    return errs


def _save(prefix, video):
    # format.codec is the schema's nested (required) codec; top-level codec is the hidden legacy input (test1 style).
    return {'class_type': 'SaveVideo', 'inputs': {'video': video, 'filename_prefix': prefix, 'format': 'mp4',
                                                  'format.codec': 'h264', 'codec': 'h264'}}


def g_seedvr2(video_name, seed=1, chunk_frames=65, chunk_overlap=3, color='lab'):
    """SeedVR2 3B fp16 → 1920x1056. chunk_frames=None disables temporal chunking (whole clip in one pass)."""
    g = {
        '1': {'class_type': 'LoadVideo', 'inputs': {'file': video_name}},
        '2': {'class_type': 'GetVideoComponents', 'inputs': {'video': ['1', 0]}},
        '3': {'class_type': 'UNETLoader', 'inputs': {'unet_name': SEEDVR2_UNET, 'weight_dtype': 'default'}},
        '4': {'class_type': 'VAELoader', 'inputs': {'vae_name': SEEDVR2_VAE}},
        '5': {'class_type': 'ResizeImageMaskNode', 'inputs': {'input': ['2', 0], 'resize_type': 'scale dimensions', 'resize_type.width': W,
                                                              'resize_type.height': H, 'resize_type.crop': 'disabled', 'scale_method': 'lanczos'}},
        '6': {'class_type': 'SeedVR2Preprocess', 'inputs': {'resized_images': ['5', 0]}},
        '7': {'class_type': 'VAEEncodeTiled', 'inputs': {'pixels': ['6', 0], 'vae': ['4', 0], 'tile_size': 512, 'overlap': 128,
                                                         'temporal_size': 64, 'temporal_overlap': 8}},
    }
    lat = ['7', 0]
    if chunk_frames:  # chunks go to BOTH the conditioning and the sampler latent, as in the template
        g['8'] = {'class_type': 'SeedVR2TemporalChunk', 'inputs': {'latent': lat, 'temporal_overlap': chunk_overlap,
                                                                   'chunking_mode': 'manual', 'chunking_mode.frames_per_chunk': chunk_frames}}
        lat = ['8', 0]
    g.update({
        '9': {'class_type': 'SeedVR2Conditioning', 'inputs': {'model': ['3', 0], 'vae_conditioning': lat}},
        '10': {'class_type': 'KSampler', 'inputs': {'model': ['3', 0], 'seed': seed, 'steps': 1, 'cfg': 1.0, 'sampler_name': 'euler',
                                                    'scheduler': 'simple', 'positive': ['9', 0], 'negative': ['9', 1],
                                                    'latent_image': lat, 'denoise': 1.0}},
    })
    out = ['10', 0]
    if chunk_frames:
        g['11'] = {'class_type': 'SeedVR2TemporalMerge', 'inputs': {'latents': out, 'temporal_overlap': ['8', 1]}}
        out = ['11', 0]
    g.update({
        '12': {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': out, 'vae': ['4', 0], 'tile_size': 512, 'overlap': 128,
                                                          'temporal_size': 64, 'temporal_overlap': 8}},
        '13': {'class_type': 'SeedVR2PostProcessing', 'inputs': {'images': ['12', 0], 'original_resized_images': ['5', 0],
                                                                 'color_correction_method': color}},
        '14': {'class_type': 'CreateVideo', 'inputs': {'images': ['13', 0], 'audio': ['2', 1], 'fps': ['2', 2]}},
        '15': _save('cf_up_seedvr2', ['14', 0]),
    })
    return g


def g_k6vsr(video_name, seed=1):
    """Kandinsky 6.0 VSR distilled 2-step: 2x (latent-upscaler route) then the node's 'fullhd' fit → 1920x1056."""
    return {
        '1': {'class_type': 'LoadVideo', 'inputs': {'file': video_name}},
        '2': {'class_type': 'GetVideoComponents', 'inputs': {'video': ['1', 0]}},
        '3': {'class_type': 'UNETLoader', 'inputs': {'unet_name': f'{K6_DIR}/transformer/diffusion_pytorch_model.safetensors',
                                                     'weight_dtype': 'default'}},
        '4': {'class_type': 'Kandinsky6SRVAELoader', 'inputs': {'kvae_checkpoint': f'{K6_DIR}/vae/diffusion_pytorch_model.safetensors'}},
        '5': {'class_type': 'Kandinsky6LatentUpscalerLoader', 'inputs': {
            'latent_upscaler_checkpoint': f'{K6_DIR}/latent_upscaler/diffusion_pytorch_model.safetensors', 'target_scale': '2x'}},
        '6': {'class_type': 'Kandinsky6VSRUpscale', 'inputs': {
            'sr_model': ['3', 0], 'sr_vae': ['4', 0], 'images': ['2', 0], 'seed': seed, 'steps': 5, 'tiles_batch_size': 1,
            'scale': '2x', 'overlap': 0.2, 'frame_rate': ['2', 2], 'target_resolution': 'fullhd',
            'latent_upscaler': ['5', 0], 'audio': ['2', 1], 'use_nabla': False}},
        '7': {'class_type': 'CreateVideo', 'inputs': {'images': ['6', 0], 'audio': ['6', 2], 'fps': ['6', 1]}},
        '8': _save('cf_up_k6vsr', ['7', 0]),
    }


if __name__ == '__main__':
    graphs = {'seedvr2': g_seedvr2('clip.mp4'), 'seedvr2_nochunk': g_seedvr2('clip.mp4', chunk_frames=None),
              'k6vsr': g_k6vsr('clip.mp4')}
    for name, gr in graphs.items():
        problems = check(gr)
        assert not problems, (name, problems)
        print(f'{name}: {len(gr)} nodes OK —', ' → '.join(n['class_type'] for n in gr.values()))
    # the checker must actually catch mistakes
    bad = g_k6vsr('clip.mp4')
    del bad['6']['inputs']['scale']
    bad['7']['inputs']['fps'] = ['6', 3]
    bad['8']['inputs']['format.codec'] = 'prores'
    assert len(check(bad)) == 3, check(bad)
    print('check() self-test OK')


# ---- LTX "refine details" IC-LoRA (owner installed ComfyUI-LTXVideo @ 220e1d4, 28 Oct). Specs from that commit's source:
_LP = 'custom_nodes/ComfyUI-LTXVideo'
NODE_SPECS.update({
    'CLIPLoader': {'src': 'nodes.py (CLIPLoader)', 'required': ['clip_name', 'type'], 'optional': ['device'], 'outputs': ['CLIP']},
    'CLIPTextEncode': {'src': 'nodes.py (CLIPTextEncode)', 'required': ['clip', 'text'], 'optional': [], 'outputs': ['CONDITIONING']},
    'LTXVConditioning': {'src': 'comfy_extras/nodes_lt.py', 'required': ['positive', 'negative', 'frame_rate'], 'optional': [],
                         'outputs': ['positive', 'negative']},
    'EmptyLTXVLatentVideo': {'src': 'comfy_extras/nodes_lt.py', 'required': ['width', 'height', 'length', 'batch_size'],
                             'optional': [], 'outputs': ['LATENT']},
    'ImageScale': {'src': 'nodes.py (ImageScale)', 'required': ['image', 'upscale_method', 'width', 'height', 'crop'],
                   'optional': [], 'outputs': ['IMAGE']},
    'ImageFromBatch': {'src': 'comfy_extras/nodes_images.py:286-310', 'required': ['image', 'batch_index', 'length'], 'optional': [],
                       'outputs': ['IMAGE']},
    'ManualSigmas': {'src': 'comfy_extras/nodes_custom_sampler.py', 'required': ['sigmas'], 'optional': [], 'outputs': ['SIGMAS']},
    'KSamplerSelect': {'src': 'comfy_extras/nodes_custom_sampler.py', 'required': ['sampler_name'], 'optional': [], 'outputs': ['SAMPLER']},
    'LTXICLoRALoaderModelOnly': {'src': f'{_LP}/iclora.py:773-836', 'required': ['model', 'lora_name', 'strength_model'],
                                 'optional': [], 'outputs': ['model', 'latent_downscale_factor']},
    'LTXAddVideoICLoRAGuide': {'src': f'{_LP}/iclora.py:28-140',
                               'required': ['positive', 'negative', 'vae', 'latent', 'image', 'frame_idx', 'strength',
                                            'latent_downscale_factor', 'crop', 'use_tiled_encode', 'tile_size', 'tile_overlap'],
                               'optional': ['use_streaming', 'tile_frames'], 'outputs': ['positive', 'negative', 'latent']},
    'LTXVTiledFusionSampler': {'src': f'{_LP}/tiled_fusion_sampler.py:257-420',
                               'required': ['model', 'positive', 'negative', 'latents', 'sigmas', 'sampler', 'seed', 'cfg',
                                            'tile_width', 'tile_height', 'overlap_frac', 'blend_var', 'grid_cycle', 'tile_frames'],
                               'optional': ['vae', 'canvas_device'], 'outputs': ['output']},
})
REFINE_SIGMAS = '1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0'


def ltx_frames(n):
    """Largest 8k+1 frame count that fits n decoded frames (LTX latent rule)."""
    return ((n - 1) // 8) * 8 + 1


def g_refine(video_name, prompt, seed=1, w=1920, h=1056, frames=121):
    """Model-card recipe (LTX-2.5_V2V_TiledFusion_Upscale): lanczos the clip to the output size → IC-LoRA guide (factor from
    the loader, frame 0, strength 1) → tiled fusion sampler (1024×576 tiles, overlap 0.5, blend 0.05, 8 distilled sigmas,
    euler, cfg 1; LoRA 1.0 on the distilled model) → tiled decode (1024/128/256). Visuals only: the source audio is kept.
    ponytail: whole clip in one temporal window (121 frames); streaming 97-frame windows if clips get longer."""
    return {
        '1': {'class_type': 'LoadVideo', 'inputs': {'file': video_name}},
        '2': {'class_type': 'GetVideoComponents', 'inputs': {'video': ['1', 0]}},
        '19': {'class_type': 'ImageFromBatch', 'inputs': {'image': ['2', 0], 'batch_index': 0, 'length': frames}},  # LTX needs 8k+1
        '3': {'class_type': 'ImageScale', 'inputs': {'image': ['19', 0], 'upscale_method': 'lanczos', 'width': w, 'height': h, 'crop': 'disabled'}},
        '4': {'class_type': 'UNETLoader', 'inputs': {'unet_name': 'ltx-2.5-22b-distilled-transformer-nvfp4.safetensors', 'weight_dtype': 'default'}},
        '5': {'class_type': 'LTXICLoRALoaderModelOnly', 'inputs': {'model': ['4', 0], 'lora_name': 'ltx-2.5-22b-ic-lora-refine-details-1.0.safetensors', 'strength_model': 1.0}},
        '6': {'class_type': 'VAELoader', 'inputs': {'vae_name': 'ltx-2.5-video-vae-bf16.safetensors'}},
        '7': {'class_type': 'CLIPLoader', 'inputs': {'clip_name': 'gemma4-12b-with-proj-ltx-2.5-comfy-int8-convrot.safetensors', 'type': 'ltxv', 'device': 'default'}},
        '8': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['7', 0], 'text': prompt}},
        '9': {'class_type': 'CLIPTextEncode', 'inputs': {'clip': ['7', 0], 'text': 'blurry, low quality, artifacts, text, watermark'}},
        '10': {'class_type': 'LTXVConditioning', 'inputs': {'positive': ['8', 0], 'negative': ['9', 0], 'frame_rate': 24}},
        '11': {'class_type': 'EmptyLTXVLatentVideo', 'inputs': {'width': w, 'height': h, 'length': frames, 'batch_size': 1}},
        '12': {'class_type': 'LTXAddVideoICLoRAGuide', 'inputs': {
            'positive': ['10', 0], 'negative': ['10', 1], 'vae': ['6', 0], 'latent': ['11', 0], 'image': ['3', 0], 'frame_idx': 0,
            'strength': 1.0, 'latent_downscale_factor': ['5', 1], 'crop': 'disabled', 'use_tiled_encode': True, 'tile_size': 256,
            'tile_overlap': 64, 'use_streaming': False}},
        '13': {'class_type': 'ManualSigmas', 'inputs': {'sigmas': REFINE_SIGMAS}},
        '14': {'class_type': 'KSamplerSelect', 'inputs': {'sampler_name': 'euler'}},
        '15': {'class_type': 'LTXVTiledFusionSampler', 'inputs': {
            'model': ['5', 0], 'positive': ['12', 0], 'negative': ['12', 1], 'latents': ['12', 2], 'sigmas': ['13', 0],
            'sampler': ['14', 0], 'seed': seed, 'cfg': 1.0, 'tile_width': 1024, 'tile_height': 576, 'overlap_frac': 0.5,
            'blend_var': 0.05, 'grid_cycle': 1, 'tile_frames': 0, 'vae': ['6', 0], 'canvas_device': 'auto'}},
        '16': {'class_type': 'VAEDecodeTiled', 'inputs': {'samples': ['15', 0], 'vae': ['6', 0], 'tile_size': 1024, 'overlap': 128, 'temporal_size': 256, 'temporal_overlap': 32}},
        '17': {'class_type': 'CreateVideo', 'inputs': {'images': ['16', 0], 'audio': ['2', 1], 'fps': ['2', 2]}},
        '18': _save('cf_up_refine', ['17', 0]),
    }


if __name__ == '__main__':
    errs = check(g_refine('in.mp4', 'x'))
    assert not errs, errs
    assert (ltx_frames(121), ltx_frames(120), ltx_frames(241)) == (121, 113, 241)
    print('refine: OK —', ' → '.join(n['class_type'] for n in g_refine('in.mp4', 'x').values()))
