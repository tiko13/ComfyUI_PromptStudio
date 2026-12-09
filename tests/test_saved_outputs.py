from datetime import datetime
import json
from pathlib import Path
import tempfile
import unittest
from uuid import uuid4

from PIL import Image, PngImagePlugin

from backend.saved_outputs import find_saved_outputs


class SavedOutputTests(unittest.TestCase):
    def test_requires_exact_tag_for_png_and_webp(self):
        now = datetime.now()
        key = str(uuid4())
        with tempfile.TemporaryDirectory() as location:
            folder = Path(location) / now.date().isoformat()
            folder.mkdir()
            for index, tag in enumerate((key, str(uuid4()))):
                workflow = json.dumps({"extra": {"promptstudio_submission": tag}})
                image = Image.new("RGB", (4, 3))
                png = PngImagePlugin.PngInfo()
                png.add_text("workflow", workflow)
                image.save(folder / f"ComfyUI_{index:05}_.png", pnginfo=png)
                exif = image.getexif()
                exif[0x010E] = "Workflow:" + workflow
                image.save(folder / f"ComfyUI_{index:05}_.webp", exif=exif)
            query = {"id": key, "createdAt": int(now.timestamp() * 1000), "prefix": "ComfyUI"}
            images = find_saved_outputs(location, [query])[key]
            self.assertEqual([image["filename"] for image in images], ["ComfyUI_00000_.png", "ComfyUI_00000_.webp"])
            self.assertEqual(images[0]["subfolder"], folder.name)
            self.assertEqual(find_saved_outputs(location, [{**query, "prefix": "../ComfyUI"}]), {})
