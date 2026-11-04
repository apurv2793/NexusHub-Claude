#!/usr/bin/env python3
"""
Minimal driver for MiniMax H3 on a local ComfyUI server.
Builds the flat API-format node graphs (mirroring the official T2V/I2V and R2V
templates, exported from ComfyUI's own workflow_templates package) and submits
them over HTTP, polling until the render finishes.

This is the "script" half of the hybrid setup: same graphs the visual template
uses, callable headlessly for repeatable/batched runs (single shots, or chained
storyboard shots).
"""
import argparse
import json
import mimetypes
import sys
import time
import urllib.request
import urllib.error

COMFY = "http://127.0.0.1:8188"

VAE_VIDEO = "minimax_h3_video_vae_fp16.safetensors"
VAE_AUDIO = "minimax_h3_audio_vae_fp32.safetensors"
CLIP_FILE = "qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors"
UNET_FL2VA = "minimax_h3_fl2va_pruned_int8_convrot.safetensors"
UNET_REF2VA = "minimax_h3_ref2va_pruned_int8_convrot.safetensors"
LORA_FL2V_TURBO = "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors"
LORA_REF2V_TURBO = "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors"


def _post(path, payload=None, data=None, headers=None):
    url = COMFY + path
    if data is None:
        data = json.dumps(payload).encode("utf-8")
        headers = {"Content-Type": "application/json"}
    req = urllib.request.Request(url, data=data, headers=headers or {}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")
        raise RuntimeError(f"POST {path} -> HTTP {e.code}: {body}") from None


def _get(path):
    with urllib.request.urlopen(COMFY + path, timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def upload_image(local_path, subfolder=""):
    """Upload a local image into ComfyUI's input/ dir. Returns the filename to use in LoadImage."""
    import uuid
    boundary = uuid.uuid4().hex
    with open(local_path, "rb") as f:
        content = f.read()
    ctype = mimetypes.guess_type(local_path)[0] or "application/octet-stream"
    fname = local_path.split("/")[-1]
    parts = []
    parts.append(f"--{boundary}\r\n".encode())
    parts.append(
        f'Content-Disposition: form-data; name="image"; filename="{fname}"\r\n'
        f"Content-Type: {ctype}\r\n\r\n".encode()
    )
    parts.append(content)
    parts.append(b"\r\n")
    if subfolder:
        parts.append(f"--{boundary}\r\n".encode())
        parts.append(b'Content-Disposition: form-data; name="subfolder"\r\n\r\n')
        parts.append(subfolder.encode())
        parts.append(b"\r\n")
    parts.append(f"--{boundary}\r\n".encode())
    parts.append(b'Content-Disposition: form-data; name="overwrite"\r\n\r\n')
    parts.append(b"true\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    body = b"".join(parts)
    resp = _post(
        "/upload/image",
        data=body,
        headers={"Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    return resp["name"]


def _load_image_node(nid, filename):
    return {nid: {"class_type": "LoadImage", "inputs": {"image": filename}}}


def build_t2v_i2v_graph(prompt, width=864, height=480, duration_s=5.0, seed=1000,
                          turbo=True, first_frame=None, last_frame=None,
                          filename_prefix="video/h3_test"):
    length = _frame_length(duration_s)
    g = {}
    g["1"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_VIDEO}}
    g["2"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_AUDIO}}
    g["3"] = {"class_type": "UNETLoader", "inputs": {"unet_name": UNET_FL2VA, "weight_dtype": "default"}}
    g["4"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": CLIP_FILE, "type": "minimax", "device": "default"}}

    model_ref = ["3", 0]
    steps = 20
    if turbo:
        g["5"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": ["3", 0], "lora_name": LORA_FL2V_TURBO, "strength_model": 1.0}}
        model_ref = ["5", 0]
        steps = 8

    i2v_inputs = {
        "clip": ["4", 0], "vae": ["1", 0], "prompt": prompt,
        "width": width, "height": height, "length": length,
    }
    if first_frame:
        g["20"] = {"class_type": "LoadImage", "inputs": {"image": first_frame}}
        i2v_inputs["first_frame"] = ["20", 0]
    if last_frame:
        g["21"] = {"class_type": "LoadImage", "inputs": {"image": last_frame}}
        i2v_inputs["last_frame"] = ["21", 0]
    g["6"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": i2v_inputs}

    g["7"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}}
    g["8"] = {"class_type": "BasicScheduler",
              "inputs": {"model": model_ref, "scheduler": "simple", "steps": steps, "denoise": 1.0}}
    g["9"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}}
    g["10"] = {"class_type": "BasicGuider", "inputs": {"model": model_ref, "conditioning": ["6", 0]}}
    g["11"] = {"class_type": "SamplerCustomAdvanced",
               "inputs": {"noise": ["9", 0], "guider": ["10", 0], "sampler": ["7", 0],
                          "sigmas": ["8", 0], "latent_image": ["6", 1]}}
    g["12"] = {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["1", 0]}}
    g["13"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["11", 0], "vae": ["2", 0]}}
    g["14"] = {"class_type": "CreateVideo",
               "inputs": {"images": ["12", 0], "fps": 24.0, "audio": ["13", 0],
                          "bit_depth": "auto", "color_space": "sRGB"}}
    g["15"] = {"class_type": "SaveVideo",
               "inputs": {"video": ["14", 0], "filename_prefix": filename_prefix,
                          "format": "auto", "codec": "auto"}}
    return g, "15"


def build_r2v_graph(prompt, ref_images, width=864, height=480, duration_s=5.0, seed=2000,
                     turbo=True, ref_image_size="match", filename_prefix="video/h3_r2v_test"):
    length = _frame_length(duration_s)
    g = {}
    g["1"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_VIDEO}}
    g["2"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_AUDIO}}
    g["3"] = {"class_type": "UNETLoader", "inputs": {"unet_name": UNET_REF2VA, "weight_dtype": "default"}}
    g["4"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": CLIP_FILE, "type": "minimax", "device": "default"}}

    model_ref = ["3", 0]
    steps = 20
    if turbo:
        g["5"] = {"class_type": "LoraLoaderModelOnly",
                   "inputs": {"model": ["3", 0], "lora_name": LORA_REF2V_TURBO, "strength_model": 1.0}}
        model_ref = ["5", 0]
        steps = 4

    r2v_inputs = {
        "clip": ["4", 0], "vae": ["1", 0], "audio_vae": ["2", 0], "prompt": prompt,
        "width": width, "height": height, "length": length, "ref_image_size": ref_image_size,
    }
    for i, fname in enumerate(ref_images[:9]):
        nid = f"30{i}"
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": fname}}
        r2v_inputs[f"ref_images.ref_image_{i}"] = [nid, 0]
    g["6"] = {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": r2v_inputs}

    g["7"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}}
    g["8"] = {"class_type": "BasicScheduler",
              "inputs": {"model": model_ref, "scheduler": "simple", "steps": steps, "denoise": 1.0}}
    g["9"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}}
    g["10"] = {"class_type": "BasicGuider", "inputs": {"model": model_ref, "conditioning": ["6", 0]}}
    g["11"] = {"class_type": "SamplerCustomAdvanced",
               "inputs": {"noise": ["9", 0], "guider": ["10", 0], "sampler": ["7", 0],
                          "sigmas": ["8", 0], "latent_image": ["6", 1]}}
    g["12"] = {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["1", 0]}}
    g["13"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["11", 0], "vae": ["2", 0]}}
    g["14"] = {"class_type": "CreateVideo",
               "inputs": {"images": ["12", 0], "fps": 24.0, "audio": ["13", 0],
                          "bit_depth": "auto", "color_space": "sRGB"}}
    g["15"] = {"class_type": "SaveVideo",
               "inputs": {"video": ["14", 0], "filename_prefix": filename_prefix,
                          "format": "auto", "codec": "auto"}}
    return g, "15"


def _frame_length(duration_s):
    n = max(5, round(duration_s * 24))
    while n % 17 != 5:
        n += 1
    return n


def submit_and_wait(graph, poll_every=5, timeout=3600):
    resp = _post("/prompt", {"prompt": graph})
    if "error" in resp:
        raise RuntimeError(f"ComfyUI rejected the graph: {json.dumps(resp['error'], indent=2)}")
    pid = resp["prompt_id"]
    print(f"[h3] queued prompt_id={pid}", file=sys.stderr)
    start = time.time()
    while time.time() - start < timeout:
        hist = _get(f"/history/{pid}")
        if pid in hist:
            entry = hist[pid]
            status = entry.get("status", {})
            if status.get("completed") or status.get("status_str") == "success":
                return entry
            if status.get("status_str") == "error":
                raise RuntimeError(f"Generation failed: {json.dumps(status, indent=2)}")
        time.sleep(poll_every)
        elapsed = int(time.time() - start)
        print(f"[h3] ...still running ({elapsed}s elapsed)", file=sys.stderr)
    raise TimeoutError(f"Timed out after {timeout}s waiting for prompt {pid}")


def output_video_path(history_entry):
    outputs = history_entry.get("outputs", {})
    for _, node_out in outputs.items():
        # SaveVideo reports its output under "images" (with animated=[true]), not "videos"/"gifs"
        for key in ("videos", "gifs", "images"):
            for v in node_out.get(key, []) or []:
                sub = v.get("subfolder", "")
                return f"/home/admin/ai-video/ComfyUI/output/{sub}/{v['filename']}" if sub else \
                       f"/home/admin/ai-video/ComfyUI/output/{v['filename']}"
    return None


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["t2v", "i2v", "r2v"])
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--width", type=int, default=864)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--duration", type=float, default=5.0)
    ap.add_argument("--seed", type=int, default=1000)
    ap.add_argument("--first-frame", default=None, help="local image path for I2V first_frame")
    ap.add_argument("--last-frame", default=None, help="local image path for I2V last_frame")
    ap.add_argument("--ref-image", action="append", default=[], help="local image path(s) for R2V refs")
    ap.add_argument("--prefix", default=None)
    ap.add_argument("--no-turbo", action="store_true")
    args = ap.parse_args()

    prefix = args.prefix or f"video/h3_{args.mode}_test"

    if args.mode in ("t2v", "i2v"):
        ff = upload_image(args.first_frame) if args.first_frame else None
        lf = upload_image(args.last_frame) if args.last_frame else None
        graph, _ = build_t2v_i2v_graph(args.prompt, args.width, args.height, args.duration,
                                        args.seed, turbo=not args.no_turbo,
                                        first_frame=ff, last_frame=lf, filename_prefix=prefix)
    else:
        refs = [upload_image(p) for p in args.ref_image]
        graph, _ = build_r2v_graph(args.prompt, refs, args.width, args.height, args.duration,
                                    args.seed, turbo=not args.no_turbo, filename_prefix=prefix)

    entry = submit_and_wait(graph)
    path = output_video_path(entry)
    print(f"[h3] DONE -> {path}")
    print(path)


def build_storyboard_graph(ref_images, shots, width=864, height=480, turbo=True,
                            skip_tail_frames=6, seed_base=5000,
                            filename_prefix="video/h3_storyboard"):
    """
    ref_images: list of local-or-uploaded filenames for the character/style reference sheet
                (used to lock identity for shot 1, via R2V).
    shots: list of {"prompt": str, "duration": float} -- shot 1 uses R2V with ref_images,
           every shot after chains in-graph from the previous shot's last decoded frame via I2V.
    Everything (all shots + final concat) runs as ONE ComfyUI job.
    """
    g = {}
    g["V1"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_VIDEO}}
    g["V2"] = {"class_type": "VAELoader", "inputs": {"vae_name": VAE_AUDIO}}
    g["C1"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": CLIP_FILE, "type": "minimax", "device": "default"}}

    # shot 1: R2V, using the reference sheet to lock character/style identity
    g["U_ref"] = {"class_type": "UNETLoader", "inputs": {"unet_name": UNET_REF2VA, "weight_dtype": "default"}}
    ref_model = ["U_ref", 0]
    ref_steps = 20
    if turbo:
        g["L_ref"] = {"class_type": "LoraLoaderModelOnly",
                       "inputs": {"model": ["U_ref", 0], "lora_name": LORA_REF2V_TURBO, "strength_model": 1.0}}
        ref_model = ["L_ref", 0]
        ref_steps = 4

    r2v_inputs = {
        "clip": ["C1", 0], "vae": ["V1", 0], "audio_vae": ["V2", 0], "prompt": shots[0]["prompt"],
        "width": width, "height": height, "length": _frame_length(shots[0]["duration"]),
        "ref_image_size": "match",
    }
    for i, fname in enumerate(ref_images[:9]):
        nid = f"REF{i}"
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": fname}}
        r2v_inputs[f"ref_images.ref_image_{i}"] = [nid, 0]
    g["S1_cond"] = {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": r2v_inputs}
    _add_sampler_chain(g, "S1", ref_model, "S1_cond", ref_steps, seed_base, filename_prefix + "_shot1")
    last_video_node = "S1_create"
    last_frame_source = "S1_decode"  # VAEDecode IMAGE output node id

    # shot 2+: fl2va I2V, chained in-graph from the previous shot's own decoded last frame
    g["U_fl"] = {"class_type": "UNETLoader", "inputs": {"unet_name": UNET_FL2VA, "weight_dtype": "default"}}
    fl_model = ["U_fl", 0]
    fl_steps = 20
    if turbo:
        g["L_fl"] = {"class_type": "LoraLoaderModelOnly",
                     "inputs": {"model": ["U_fl", 0], "lora_name": LORA_FL2V_TURBO, "strength_model": 1.0}}
        fl_model = ["L_fl", 0]
        fl_steps = 8

    video_nodes = ["S1_create"]
    for i, shot in enumerate(shots[1:], start=2):
        sid = f"S{i}"
        g[f"{sid}_lastframe"] = {"class_type": "MiniMaxH3GetLastFrame",
                                  "inputs": {"video": [last_video_node, 0], "skip_tail_frames": skip_tail_frames}}
        g[f"{sid}_cond"] = {"class_type": "MiniMaxH3ImageToVideo",
                             "inputs": {"clip": ["C1", 0], "vae": ["V1", 0], "prompt": shot["prompt"],
                                        "width": width, "height": height,
                                        "length": _frame_length(shot["duration"]),
                                        "first_frame": [f"{sid}_lastframe", 0]}}
        _add_sampler_chain(g, sid, fl_model, f"{sid}_cond", fl_steps, seed_base + i, filename_prefix + f"_shot{i}")
        video_nodes.append(f"{sid}_create")
        last_video_node = f"{sid}_create"

    # final: join every shot into one file
    concat_inputs = {"skip_tail_frames": skip_tail_frames}
    for i, vn in enumerate(video_nodes):
        concat_inputs[f"videos.video_{i}"] = [vn, 0]
    g["CONCAT"] = {"class_type": "MiniMaxH3ConcatVideos", "inputs": concat_inputs}
    g["SAVE"] = {"class_type": "SaveVideo",
                 "inputs": {"video": ["CONCAT", 0], "filename_prefix": filename_prefix + "_FULL",
                            "format": "auto", "codec": "auto"}}
    return g, "SAVE"


def _add_sampler_chain(g, sid, model_ref, cond_node, steps, seed, save_prefix):
    g[f"{sid}_sampler"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}}
    g[f"{sid}_sched"] = {"class_type": "BasicScheduler",
                          "inputs": {"model": model_ref, "scheduler": "simple", "steps": steps, "denoise": 1.0}}
    g[f"{sid}_noise"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}}
    g[f"{sid}_guider"] = {"class_type": "BasicGuider", "inputs": {"model": model_ref, "conditioning": [cond_node, 0]}}
    g[f"{sid}_adv"] = {"class_type": "SamplerCustomAdvanced",
                        "inputs": {"noise": [f"{sid}_noise", 0], "guider": [f"{sid}_guider", 0],
                                   "sampler": [f"{sid}_sampler", 0], "sigmas": [f"{sid}_sched", 0],
                                   "latent_image": [cond_node, 1]}}
    g[f"{sid}_decode"] = {"class_type": "VAEDecode", "inputs": {"samples": [f"{sid}_adv", 0], "vae": ["V1", 0]}}
    g[f"{sid}_decodeaudio"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": [f"{sid}_adv", 0], "vae": ["V2", 0]}}
    g[f"{sid}_create"] = {"class_type": "CreateVideo",
                           "inputs": {"images": [f"{sid}_decode", 0], "fps": 24.0, "audio": [f"{sid}_decodeaudio", 0],
                                      "bit_depth": "auto", "color_space": "sRGB"}}
