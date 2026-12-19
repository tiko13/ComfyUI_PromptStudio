import copy
import hashlib
import tempfile
import unittest
from pathlib import Path
from test_setup_service import Paths, SETUP


class MossSetupTests(unittest.TestCase):
    def test_two_stage_binds_only_verified_public_assets(self):
        catalog = SETUP.load_catalog()
        packs = [p for p in catalog["packs"] if p["family"] == "MOSS Image"]
        self.assertEqual([p["id"] for p in packs], ["moss_two_stage"])
        pack = packs[0]
        self.assertEqual(pack["nodes"], [])
        self.assertEqual(set(pack["requirements"]), {"moss_sft", "moss_encoder", "fibo2_vae", "moss_control", "moss_4step"})
        requirements = {r["id"]: r for r in catalog["requirements"]}
        assets = {a["id"]: a for a in catalog["assets"]}
        self.assertEqual(requirements["fibo2_vae"]["default_asset"], "flux2_vae")
        for rows, expected in ((requirements, pack["requirements"]),
                               (assets, [requirements[r]["default_asset"] for r in pack["requirements"]])):
            self.assertEqual({k for k in rows if k.startswith("moss_")}, (set(expected) - {"fibo2_vae", "flux2_vae"}) | {"moss_pose"})
        addon, = [a for a in catalog["addons"] if a["id"] == "moss_pose"]
        self.assertEqual(addon["requirements"], ["moss_pose"])
        self.assertIn("TextEncodeMOSSImageEdit", addon["classes"])
        flow = SETUP.SetupService(None, {}, catalog=catalog).workflow_source(pack["id"])
        self.assertNotIn("id", flow)
        self.assertEqual(flow["extra"], {})
        nodes = list(SETUP.workflow_nodes(flow))
        pose, = [n for n in nodes if n["type"] == "PS_ApplyMOSSPose"]
        self.assertEqual(pose["widgets_values"], [""])
        self.assertEqual(pose["widgets_values_named"]["lora_name"], "")
        noise, = [n for n in nodes if n["type"] == "RandomNoise"]
        self.assertEqual(noise["widgets_values"][0], 0)
        self.assertEqual(noise["widgets_values_named"]["noise_seed"], 0)
        for key in pack["requirements"]:
            req = requirements[key]
            asset = assets[req["default_asset"]]
            self.assertRegex(asset["sha256"], r"^[0-9a-f]{64}$")
            self.assertRegex(asset["url"], r"/resolve/[0-9a-f]{40}/")
            binding = req["binding"]
            loader, = [n for n in nodes if n["type"] == binding["type"] and
                       n["properties"].get("promptstudio_asset") == binding.get("asset")]
            expected = asset["relative_path"]
            if key == "moss_4step":
                # Only the installed graph uses Setup's hidden adapter name.
                download = asset["url"].split("?")[0].rsplit("/", 1)[1]
                self.assertEqual(expected, f"MOSS/_{download}")
                expected = f"MOSS/{download}"
            self.assertEqual(loader["widgets_values"][binding["index"]], expected)
            self.assertEqual(loader["widgets_values_named"][binding["field"]], expected)

    def test_setup_reports_outdated_named_map_schema_and_encoder_enum(self):
        catalog = copy.deepcopy(SETUP.load_catalog())
        for asset in catalog["assets"]:
            asset["size"] = 7
            asset["sha256"] = hashlib.sha256(b"fixture").hexdigest()
        class OldStructure:
            @classmethod
            def INPUT_TYPES(cls): return {"required": {"width": ("INT",), "height": ("INT",)}}
        class OldClip:
            @classmethod
            def INPUT_TYPES(cls): return {"required": {"type": (["flux", "qwen_image"],)}}
        with tempfile.TemporaryDirectory() as directory:
            paths = Paths(Path(directory) / "models")
            service = SETUP.SetupService(paths, {}, catalog=catalog)
            flow = service.workflow_source("moss_two_stage")
            service.nodes.update({n["type"]: object() for n in SETUP.workflow_nodes(flow)})
            service.nodes.update(PS_StructureInput=OldStructure, CLIPLoader=OldClip)
            for asset in catalog["assets"]: paths.add(asset["category"], asset["relative_path"])
            plan = service.plan(Path(directory) / "user", {"packs": ["moss_two_stage"]})
            self.assertTrue(any("control_key" in error for error in plan["blockers"]))
            self.assertTrue(any("guide_types" in error for error in plan["blockers"]))
            self.assertTrue(any("moss_image" in error for error in plan["blockers"]))
