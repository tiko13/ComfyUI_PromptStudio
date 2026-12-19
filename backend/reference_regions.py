"""On-demand object boxes and SAM masks in an isolated, bounded CPU worker."""
from collections import OrderedDict
from copy import deepcopy
import atexit
import json
from pathlib import Path
import subprocess
import sys
import threading
import time

ROOT = Path(__file__).resolve().parents[1]
MODEL_ROOT = ROOT / "user-data" / "reference_models"
CATEGORY = "promptstudio_reference_models"
_lock = threading.Lock()
_cache = OrderedDict()
_SAM_DIGEST = "ec2df62732614e57411cdcf32a23ffdf28910380d03139ee0f4fcbe91eb8c912"


class _RegionWorker:
    """Single caller under _lock. An idle timer never interrupts an active call."""

    def __init__(self, idle=60, timeout=180, max_jobs=16):
        self.idle, self.timeout, self.max_jobs = idle, timeout, max_jobs
        self.guard = threading.Lock()
        self.process = self.timer = self.identity = None
        self.jobs = 0

    def _stop(self):
        if self.timer:
            self.timer.cancel()
            self.timer = None
        child, self.process = self.process, None
        if child:
            if child.poll() is None:
                child.kill()
            child.wait()
            child.stdin.close()
            child.stdout.close()

    def close(self):
        # A shutdown must also unblock an in-flight pipe read. Never kill a
        # replacement process when an older watchdog fires.
        child = self.process
        if child is not None and child.poll() is None:
            child.kill()
        with self.guard:
            self._stop()

    def _expire(self):
        with self.guard:
            if self.timer is threading.current_thread():
                self._stop()

    def request(self, payload, identity):
        with self.guard:
            if self.timer:
                self.timer.cancel()
                self.timer = None
            if (self.process is None or self.process.poll() is not None
                    or self.identity != identity or self.jobs >= self.max_jobs):
                self._stop()
                self.process = subprocess.Popen(
                    [sys.executable, "-B", "-u", str(ROOT / "backend" / "reference_region_worker.py")],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                self.identity, self.jobs = identity, 0
            child = self.process
            expired = threading.Event()

            def terminate():
                expired.set()
                child.kill()

            watchdog = threading.Timer(self.timeout, terminate)
            watchdog.daemon = True
            watchdog.start()
            try:
                child.stdin.write(json.dumps(payload, allow_nan=False).encode("ascii") + b"\n")
                child.stdin.flush()
                line = child.stdout.readline(128 * 1024)
                if not line.endswith(b"\n"):
                    raise ValueError("No complete worker response")
                response = json.loads(line)
                if not isinstance(response, dict) or not isinstance(response.get("available"), bool):
                    raise ValueError("Invalid worker response")
            except (OSError, ValueError):
                self._stop()
                if expired.is_set():
                    raise subprocess.TimeoutExpired(child.args, self.timeout)
                return {"available": False, "reason": "Region analysis failed. Check the optional Transformers or Segment Anything installation."}
            finally:
                watchdog.cancel()
            self.jobs += 1
            self.timer = threading.Timer(self.idle, self._expire)
            self.timer.daemon = True
            self.timer.start()
            return response


_worker = _RegionWorker()
atexit.register(_worker.close)


def register_paths(paths):
    paths.folder_names_and_paths[CATEGORY] = ([str(MODEL_ROOT)], {".json", ".txt", ".safetensors"})


def run(path, *, query=None, region=None, output=None):
    from .asset_acquisition import sha256_file, verified_file
    from .qwen_edit import targeting_regions
    started = time.monotonic()
    if region is not None:
        targeting_regions({"target":region})
    if query is not None and (not isinstance(query,str) or not query.strip() or len(query)>120):
        raise ValueError("Enter a short object name, such as jacket or chair (up to 120 characters).")
    if query is None and region is None:
        raise ValueError("Select a region before creating a mask.")
    if not _lock.acquire(blocking=False):
        return {"available":False,"reason":"Region analysis is busy. Try again after it finishes."}
    try:
        path = Path(path)
        if path.stat().st_size > 32*1024*1024:
            raise ValueError("Image too large for region analysis")
        request={"path":str(path),"query":query,"region":region,"output":str(output) if output else None}
        if query is not None:
            assets=json.loads((ROOT/"setup"/"reference-assets.json").read_text())
            for asset in assets:
                if not verified_file(MODEL_ROOT/asset["relative_path"],asset["size"],asset["sha256"]):
                    return {"available":False,"reason":"Install Object detection (Grounding DINO Tiny) in Settings > Setup first."}
            request["model"]=str(MODEL_ROOT/"grounding-dino-tiny")
            model_stamp=[(a["sha256"],(MODEL_ROOT/a["relative_path"]).stat().st_mtime_ns) for a in assets]
        else:
            import folder_paths
            request["model"]=folder_paths.get_full_path("sams","sam_vit_b_01ec64.pth")
            if not request["model"]:
                return {"available":False,"reason":"SAM ViT-B is not installed in the host's SAM model directory."}
            if not verified_file(request["model"], 375042383, _SAM_DIGEST):
                return {"available":False,"reason":"SAM ViT-B failed verification. Install the original sam_vit_b_01ec64.pth checkpoint."}
            model_stamp=[_SAM_DIGEST]
        digest = sha256_file(path)
        key=json.dumps([digest,query,region,model_stamp],sort_keys=True)
        if query is not None and key in _cache:
            _cache.move_to_end(key)
            return {**deepcopy(_cache[key]), "cached":True, "elapsed_ms":round((time.monotonic()-started)*1000)}
        response = _worker.request(request, (request["model"], model_stamp))
        if response.get("available"):
            if path.stat().st_size > 32*1024*1024 or sha256_file(path) != digest:
                raise ValueError("The source changed during analysis. Try again.")
            if output:
                response["source_digest"] = digest
        response["elapsed_ms"] = round((time.monotonic()-started)*1000)
        if query is not None and response.get("available"):
            _cache[key]=response
            while len(_cache)>32:_cache.popitem(last=False)
        return response
    except subprocess.TimeoutExpired:
        return {"available":False,"reason":"Region analysis timed out; the CPU worker was stopped."}
    finally:
        _lock.release()


class ReferenceRegionComposite:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required":{"generated":("IMAGE",),"source":("IMAGE",),"mask_ref":("STRING",{"default":""}),
                            "source_ref":("STRING",{"default":""}),"source_digest":("STRING",{"default":""})}}
    RETURN_TYPES=("IMAGE",)
    FUNCTION="composite"
    CATEGORY="Prompt Studio/References"

    def composite(self,generated,source,mask_ref,source_ref,source_digest):
        import numpy as np
        import torch
        from PIL import Image
        from .nodes import _parse_chat_image_reference
        _,source_path=_parse_chat_image_reference(source_ref)
        from .asset_acquisition import sha256_file
        if sha256_file(source_path)!=source_digest:raise ValueError("The source file changed after mask creation. Create a new mask.")
        if source.shape[-1]!=3 or generated.shape[-1] not in (3,4):raise ValueError("Edit mask compositing currently requires an RGB source")
        _,path=_parse_chat_image_reference(mask_ref)
        with Image.open(path) as image:
            mask=torch.from_numpy(np.array(image.convert("L"),dtype=np.float32)/255).to(generated.device)
        # Keep source resolution: outside the mask these are the original pixels.
        h,w=source.shape[1:3]
        if tuple(mask.shape)!=(h,w):raise ValueError("Edit mask dimensions no longer match the source")
        if source.shape[0] not in (1,generated.shape[0]):raise ValueError("Source and generated image batches do not match")
        pixels=torch.nn.functional.interpolate(generated.float().movedim(-1,1),size=(h,w),mode="bilinear",align_corners=False).movedim(1,-1)
        base=source[:,:,:,:3].to(device=generated.device,dtype=torch.float32)
        weight=mask[None,:,:,None]
        if pixels.shape[-1]==4:weight=weight*pixels[:,:,:,3:4].clamp(0,1)
        return (base+(pixels[:,:,:,:3]-base)*weight,)
