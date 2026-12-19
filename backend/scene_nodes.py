"""Canvas-native scene document and independent layout and OpenPose outputs."""
import colorsys
import json
import math


def _number(value, low=0, high=1):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"Expected a scene number between {low} and {high}")
    return value


def scene_document(raw):
    doc = json.loads(raw or "{}")
    if not isinstance(doc, dict) or doc.get("version", 1) != 1:
        raise ValueError("Unsupported scene version")
    items = doc.get("elements", [])
    if not isinstance(items, list) or len(items) > 64:
        raise ValueError("Expected up to 64 scene elements")
    ids = set()
    for item in items:
        if not isinstance(item, dict) or item.get("type") not in ("character", "object", "text"):
            raise ValueError("Invalid scene element")
        key = item.get("id")
        if not isinstance(key, str) or not key or key in ids:
            raise ValueError("Scene elements need unique IDs")
        ids.add(key)
        for pos, size in (("x", "width"), ("y", "height")):
            if _number(item[pos]) + _number(item[size], .000001) > 1.000001:
                raise ValueError("Scene boxes must be inside the canvas")
    _number(doc.get("poseStrength", 1))
    return doc


class SceneInput:
    CATEGORY = "Prompt Studio/Scene"
    FUNCTION = "read"
    RETURN_TYPES = ("PS_SCENE",)
    DESCRIPTION = "Paste an exported scene or connect to a Studio workflow. Coordinates are normalized to the output canvas."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"scene_json": ("STRING", {"default": "", "multiline": True, "dynamicPrompts": False})}}

    def read(self, scene_json=""):
        return (scene_document(scene_json),)


class SceneLayout:
    CATEGORY = "Prompt Studio/Scene"
    FUNCTION = "layout"
    RETURN_TYPES = ("ARRAY", "STRING", "STRING")
    RETURN_NAMES = ("elements", "character_boxes", "layout_json")
    DESCRIPTION = "Connect elements and character_boxes to a layout compiler, or use layout_json for custom processing."

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"scene": ("PS_SCENE",)}}

    def layout(self, scene):
        boxes, characters = [], []
        for item in scene.get("elements", []) if scene.get("enabled", True) else []:
            x, y = item["x"], item["y"]
            if item["type"] == "character":
                characters.append(str(len(boxes) + 1))
            boxes.append({"type": "text" if item["type"] == "text" else "obj",
                          "desc": item.get("description", ""), "color_palette": item.get("palette", []),
                          "text": item.get("text", "") if item["type"] == "text" else "",
                          "bbox": [int(v * 1000 + .5) for v in (y, x, y + item["height"], x + item["width"])]})
        return boxes, ",".join(characters), json.dumps(boxes, ensure_ascii=False)


_PARTS = {"pose_keypoints_2d": 18, "hand_left_keypoints_2d": 21, "hand_right_keypoints_2d": 21,
          "face_keypoints_2d": 70}
_BONES = [(1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10),
          (1, 11), (11, 12), (12, 13), (1, 0), (0, 14), (14, 16), (0, 15), (15, 17)]


def _person(item, width, height):
    pose = item["pose"]
    pw, ph = (_number(pose[k], 1, 8192) for k in ("canvas_width", "canvas_height"))
    person, = pose["people"]
    scale = min(item["width"] * width / pw, item["height"] * height / ph)
    left = (item["x"] + item["width"] / 2) * width - pw * scale / 2
    top = (item["y"] + item["height"] / 2) * height - ph * scale / 2
    result = {}
    for key, count in _PARTS.items():
        src = person.get(key, [])
        if not isinstance(src, list) or len(src) % 3 or len(src) > 3 * count:
            raise ValueError("Invalid scene pose keypoints")
        points = []
        for i in range(0, len(src), 3):
            x, y, confidence = src[i:i + 3]
            points.extend([left + _number(x, 0, pw) * scale, top + _number(y, 0, ph) * scale,
                           _number(confidence)] if _number(confidence) else [0, 0, 0])
        result[key] = points + [0] * (count * 3 - len(points))
    return result


def _render(people, width, height):
    import numpy as np
    import torch
    from PIL import Image, ImageDraw
    image = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(image)
    radius = max(2, round(min(width, height) / 192))

    def color(hue, value=1):
        return tuple(round(v * 255) for v in colorsys.hsv_to_rgb(hue, 1, value))

    for person in people:
        for key in _PARTS:
            part = person[key]
            pts = [tuple(part[i:i + 2]) if part[i + 2] else None for i in range(0, len(part), 3)]
            body = key == "pose_keypoints_2d"
            if body:
                for i, (a, b) in enumerate(_BONES):
                    if pts[a] and pts[b]:
                        draw.line([pts[a], pts[b]], color(i / 18, .6), radius * 2)
            elif key.startswith("hand"):
                for i in range(20):
                    a, b = pts[i if i % 4 else 0], pts[i + 1]
                    if a and b:
                        draw.line([a, b], color(i / 20), max(1, radius // 2))
            r = radius if body else max(1, radius // 2)
            for i, point in enumerate(pts):
                if point:
                    x, y = point
                    fill = color(i / 18) if body else ("blue" if key.startswith("hand") else "white")
                    draw.ellipse((x - r, y - r, x + r, y + r), fill)
    return torch.from_numpy(np.array(image)).float().div_(255).unsqueeze(0)


class ScenePose:
    CATEGORY = "Prompt Studio/Scene"
    FUNCTION = "render"
    RETURN_TYPES = ("IMAGE", "FLOAT", "BOOLEAN", "STRING")
    RETURN_NAMES = ("guide", "strength", "enabled", "openpose_json")
    DESCRIPTION = "One OpenPose map for all posed characters. Connect output dimensions and a guide consumer with a disabled path. No pose returns None and zero strength."

    @classmethod
    def INPUT_TYPES(cls):
        pixels = ("INT", {"default": 1024, "min": 16, "max": 8192})
        return {"required": {"scene": ("PS_SCENE",), "width": pixels, "height": pixels}}

    def render(self, scene, width, height):
        _number(width, 16, 8192)
        _number(height, 16, 8192)
        strength = scene.get("poseStrength", 1.0) if scene.get("enabled", True) else 0
        people = [_person(e, width, height) for e in scene.get("elements", [])
                  if strength and e["type"] == "character" and e.get("pose")]
        if not people:
            return None, 0.0, False, ""
        if len(people) > 20:
            raise ValueError("Use up to 20 posed characters")
        data = {"canvas_width": width, "canvas_height": height, "people": people}
        return _render(people, width, height), float(strength), True, json.dumps(data)


class SceneMask:
    CATEGORY = "Prompt Studio/Scene"
    FUNCTION = "render"
    RETURN_TYPES = ("MASK", "BOOLEAN")
    RETURN_NAMES = ("mask", "active")
    DESCRIPTION = ("White selects scene boxes or estimated bodies. Leave element_id blank for all elements. "
                   "Copy an ID from Scene to isolate one element. Empty selections return a black mask and False. "
                   "Body masks are estimates, not reviewed edit masks.")

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {
            **ScenePose.INPUT_TYPES()["required"],
            "mode": (["boxes", "bodies", "bodies and props"],),
            "element_id": ("STRING", {"default": ""}),
            "body_padding": ("INT", {"default": 10, "min": 0, "max": 100}),
        }}

    def render(self, scene, width, height, mode="boxes", element_id="", body_padding=10):
        import numpy as np
        import torch
        from .pose_mask_estimate import anatomy_mask

        _number(width, 16, 8192)
        _number(height, 16, 8192)
        if mode not in ("boxes", "bodies", "bodies and props"):
            raise ValueError("Unknown scene mask mode")
        items = scene.get("elements", []) if scene.get("enabled", True) else []
        selected = [e for e in items if not element_id or e["id"] == element_id]
        poses = [e for e in selected if e["type"] == "character" and e.get("pose")]
        mask = torch.zeros((1, height, width), dtype=torch.float32)
        if mode != "boxes" and poses:
            data = {"canvas_width": width, "canvas_height": height,
                    "people": [_person(e, width, height) for e in poses]}
            bitmap = anatomy_mask(data, body_padding)
            mask[0] = torch.from_numpy(np.array(bitmap)).float().div_(255)
        if mode == "bodies and props":
            parents = {e["id"] for e in poses}
            selected = [e for e in items if e["type"] == "object"
                        and (e.get("attachment") or {}).get("parent") in parents]
        if mode != "bodies":
            for e in selected:
                left, top = int(width * e["x"]), int(height * e["y"])
                right = math.ceil(width * (e["x"] + e["width"]))
                bottom = math.ceil(height * (e["y"] + e["height"]))
                mask[:, top:bottom, left:right] = 1
        return mask, bool(mask.any())


class ApplyMOSSPose:
    CATEGORY = "Prompt Studio/Scene"
    FUNCTION = "apply"
    RETURN_TYPES = ("MODEL", "CONDITIONING", "CONDITIONING")
    RETURN_NAMES = ("model", "positive", "negative")
    DESCRIPTION = "Optional MOSS SFT pose LoRA. With no pose, forwards the original model and conditioning without loading any weights."

    @classmethod
    def INPUT_TYPES(cls):
        text = ("STRING", {"forceInput": True})
        return {"required": {"model": ("MODEL",), "positive": ("CONDITIONING",), "negative": ("CONDITIONING",),
                             "clip": ("CLIP",), "vae": ("VAE",), "prompt": text, "negative_prompt": text,
                             "guide": ("IMAGE",), "strength": ("FLOAT", {"forceInput": True}),
                             "lora_name": ("STRING", {"default": ""})}}

    def apply(self, model, positive, negative, clip, vae, prompt, negative_prompt, guide, strength, lora_name):
        if guide is None or not strength:
            return model, positive, negative
        import folder_paths
        from nodes import NODE_CLASS_MAPPINGS
        # Resolve the official adapter only when a pose actually needs it.
        lora_name = lora_name or "moss_image_sft_pose_control_lora.safetensors"
        names = folder_paths.get_filename_list("loras")
        matches = [n for n in names if n.replace(chr(92), "/").split("/")[-1] == lora_name]
        name = lora_name if lora_name in names else matches[0] if len(matches) == 1 else None
        if not name:
            raise ValueError("Install MOSS pose control in Settings > Run setup, or select an unambiguous LoRA name on Apply MOSS Pose.")
        encoder = NODE_CLASS_MAPPINGS.get("TextEncodeMOSSImageEdit")
        if encoder is None:
            raise ValueError("Update ComfyUI for Text Encode MOSS-Image Edit.")
        patched, = NODE_CLASS_MAPPINGS["LoraLoaderModelOnly"]().load_lora_model_only(model, name, _number(strength))

        def encode(text):
            return encoder.execute(clip=clip, vae=vae, prompt=text, edit_format="ai-toolkit",
                                   images={"image_1": guide}, image_strength=1.0)[0]
        return patched, encode(prompt), encode(negative_prompt)
