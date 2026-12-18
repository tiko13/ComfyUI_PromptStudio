import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import struct
import sys
import tempfile
import threading
import time
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SPEC = importlib.util.spec_from_file_location("setup_service", ROOT / "backend" / "setup_service.py")
SETUP = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(SETUP)


def tensor_file(path, *, krea=True, dtype="F16"):
    name = "txtfusion.projector.weight" if krea else "other.weight"
    header = json.dumps({name: {"dtype": dtype, "shape": [1], "data_offsets": [0, 2]}}).encode()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(struct.pack("<Q", len(header)) + header + b"ok")


class Paths:
    def __init__(self, root):
        self.root = Path(root)
        self.files = {}
        self.filename_list_cache = {}

    def get_filename_list(self, category):
        return [name for cat, name in self.files if cat == category]

    def get_full_path(self, category, name):
        return self.files.get((category, name))

    def get_folder_paths(self, category):
        return [str(self.root / category)]

    def add(self, category, name, data=b"fixture"):
        # Registered names intentionally use either separator style. They must
        # remain unchanged in serialized workflows, even on Linux.
        path = self.root / category / Path(*name.replace("\\", "/").split("/"))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        self.files[category, name] = str(path)
        return path


class SetupTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.paths = Paths(self.root / "models")
        self.user = self.root / "users" / "alice"
        self.catalog = SETUP.load_catalog()
        # Small verified fixture assets exercise acquisition without real weights.
        for asset in self.catalog["assets"]:
            asset["size"] = 7
            asset["sha256"] = hashlib.sha256(b"fixture").hexdigest()
        nodes = {n["type"]: object() for p in self.catalog["packs"] for n in SETUP.workflow_nodes(
            json.loads((ROOT / "setup" / "workflows" / p["file"]).read_text(encoding="utf-8")))}
        self.service = SETUP.SetupService(self.paths, nodes, catalog=self.catalog)

    def add_model(self, name="Krea2/custom.safetensors", dtype="F16"):
        path = self.paths.add("diffusion_models", name)
        tensor_file(path, dtype=dtype)
        return name

    def test_optional_controlnet_only_is_verified_without_installing_workflows(self):
        self.add_assets()
        self.service.nodes.update({name: object() for a in self.catalog['addons'] for name in a['classes']})
        request = {'packs': [], 'addons': ['qwen21_controlnet', 'controlnet_depth'],
                   'license_acceptances': {'qwen21_controlnet': self.catalog['addons'][0]['license']['id']}}
        plan = self.service.plan(self.user, request)
        self.assertEqual(plan['blockers'], [])
        self.assertEqual({r['id'] for r in plan['requirements']}, {'qwen21_controlnet', 'controlnet_depth'})
        self.service.start(self.user, request)
        job = self.wait_job()
        self.assertEqual(job['status'], 'awaiting_validation')
        self.assertEqual(job['workflows'], [])
        result = self.service.finish(self.user, job['id'], [])
        self.assertEqual(result['job']['status'], 'complete')
        self.assertFalse((self.user / 'workflows').exists())

    def test_optional_controlnet_license_and_unknown_addons_fail_closed(self):
        plan = self.service.plan(self.user, {'packs': [], 'addons': ['qwen21_controlnet']})
        self.assertTrue(any('license' in error for error in plan['blockers']))
        with self.assertRaisesRegex(ValueError, 'Unknown optional'):
            self.service.plan(self.user, {'packs': [], 'addons': ['unreviewed']})

    def test_setup_turbo_is_official_eight_step_only(self):
        packs = [p for p in self.catalog['packs'] if 'turbo' in p['id'] and p['id'].startswith('qwen')]
        self.assertEqual(len(packs), 5)
        for pack in packs:
            self.assertIn('Official Turbo INT8', pack['name'])
            self.assertTrue(pack['file'].endswith('turbo8.json'))
            flow = self.service.workflow_source(pack['id'])
            kinds = {n['type'] for n in SETUP.workflow_nodes(flow)}
            self.assertIn('KCPP_QwenImage21OfficialTurboSampler', kinds)
            self.assertNotIn('KCPP_QwenImage21TurboLora', kinds)
        self.assertNotIn('qwen21_turbo4', self.service.assets)

    def add_assets(self, encoder="qwen3vl_4b_fp8"):
        self.add_model()
        for req in self.catalog["requirements"]:
            if req["id"] == "krea2": continue
            asset = self.service.assets[encoder if req["id"] == "encoder" else req["default_asset"]]
            self.paths.add(asset["category"], asset["relative_path"])

    def wait_job(self):
        root = str(self.user.resolve())
        self.service.workers[root].join(5)
        self.assertFalse(self.service.workers[root].is_alive())
        return self.service.status(self.user)["job"]

    def row(self, plan, identity):
        return next(row for row in plan["requirements"] if row["id"] == identity)

    def test_non_turbo_model_satisfies_all_workflows(self):
        name = self.add_model("Krea2RAW\\custom-raw.safetensors")
        plan = self.service.plan(self.user)
        row = self.row(plan, "krea2")
        self.assertEqual(row["choice"], name)
        self.assertEqual(row["download_bytes"], 0)
        self.assertEqual(row["used_by"], ["Create", "Edit", "Upscale"])

    def test_wrong_architecture_and_truncated_files_are_rejected(self):
        bad = self.paths.add("diffusion_models", "Krea2/not-krea.safetensors")
        tensor_file(bad, krea=False)
        truncated = self.paths.add("diffusion_models", "Krea2/broken.safetensors")
        tensor_file(truncated)
        truncated.write_bytes(truncated.read_bytes()[:-1])
        row = self.row(self.service.plan(self.user), "krea2")
        self.assertEqual(row["candidates"], [])
        self.assertEqual(len(row["rejected"]), 2)

    def test_int8_requires_registered_loader(self):
        self.add_model(dtype="I8")
        self.assertFalse(self.row(self.service.plan(self.user), "krea2")["candidates"])
        self.service.nodes["OTUNetLoaderW8A8"] = object()
        self.assertTrue(self.row(self.service.plan(self.user), "krea2")["candidates"])

    def test_fp8_and_bf16_are_interchangeable_and_selectable(self):
        for identity in ["qwen3vl_4b_fp8", "qwen3vl_4b_bf16"]:
            with self.subTest(identity=identity):
                self.paths.files.clear()
                asset = self.service.assets[identity]
                name = "shared\\" + asset["relative_path"]
                self.paths.add("text_encoders", name)
                row = self.row(self.service.plan(self.user), "encoder")
                self.assertEqual(row["choice"], name)
                self.assertEqual(row["download_bytes"], 0)
        self.paths.files.clear()
        for identity in ["qwen3vl_4b_fp8", "qwen3vl_4b_bf16"]:
            row = self.row(self.service.plan(self.user, {"choices": {"encoder": "__download__:" + identity}}), "encoder")
            self.assertEqual(row["download_asset"], identity)
            self.assertEqual(row["download_bytes"], 7)
        self.assertEqual(len(row["download_options"]), 2)

    def test_alternate_model_from_extra_path_keeps_registered_name(self):
        name = "external\\renamed.safetensors"
        path = self.root / "shared-models" / "renamed.safetensors"
        tensor_file(path)
        self.paths.files["diffusion_models", name] = str(path)
        self.assertEqual(self.row(self.service.plan(self.user), "krea2")["choice"], name)

    def test_workflow_selection_limits_requirements(self):
        plan = self.service.plan(self.user, {"packs": ["create"]})
        self.assertNotIn("upscaler", [row["id"] for row in plan["requirements"]])
        self.assertNotIn("identity_edit", [row["id"] for row in plan["requirements"]])
        self.assertEqual(plan["node_packs"], [])
        self.assertTrue(all(row["used_by"] == ["Create"] for row in plan["requirements"]))

    def test_textfusion_reuses_only_verified_copies_under_registered_names(self):
        self.add_assets()
        asset = self.service.assets["krea2_textfusion_refusal_reduction"]
        asset["sha256"] = hashlib.sha256(b"adapter").hexdigest()
        canonical = asset["relative_path"]
        for alternate in ("shared/renamed.safetensors", "shared\\renamed.safetensors"):
            with self.subTest(alternate=alternate):
                self.paths.add("loras", canonical, b"changed")
                self.paths.add("loras", alternate, b"invalid")
                request = {"packs": ["create", "upscale"]}
                row = self.row(self.service.plan(self.user, request), "textfusion")
                self.assertEqual(row["candidates"], [])
                self.assertEqual(row["status"], "blocked")
                self.paths.add("loras", alternate, b"adapter")
                self.paths.add("loras", canonical, b"another version")
                row = self.row(self.service.plan(self.user, request), "textfusion")
                self.assertEqual(row["choice"], alternate)
                self.assertEqual(row["download_bytes"], 0)
                with mock.patch.object(SETUP, "acquire_asset", side_effect=AssertionError("Unexpected download")):
                    self.service.start(self.user, request)
                    job = self.wait_job()
                self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
                for installed in job["workflows"]:
                    flow = json.loads((self.user / "workflows" / installed["path"]).read_text(encoding="utf-8"))
                    node = next(n for n in SETUP.workflow_nodes(flow)
                                if n.get("properties", {}).get("promptstudio_asset") == "textfusion")
                    self.assertEqual(node["widgets_values"][0], alternate)
                    self.assertEqual(node["widgets_values_named"]["lora_name"], alternate)
                self.service.finish(self.user, job["id"], [
                    {"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
                self.paths.add("loras", canonical, b"adapter")
                self.assertEqual(self.row(self.service.plan(self.user, request), "textfusion")["choice"], canonical)
                self.paths.files.pop(("loras", alternate))

    def test_raw_create_and_upscale_match_catalog_defaults(self):
        for pack in ("create", "upscale"):
            flow = self.service.workflow_source(pack)
            required = next(p["requirements"] for p in self.catalog["packs"] if p["id"] == pack)
            for requirement in self.catalog["requirements"]:
                if requirement["id"] not in required:
                    continue
                binding = requirement["binding"]
                asset = self.service.assets[requirement["default_asset"]]
                loader = next(n for n in SETUP.workflow_nodes(flow) if n["type"] == binding["type"])
                value = loader["widgets_values"][binding["index"]]
                self.assertEqual(value, loader["widgets_values_named"][binding["field"]])
                expected = asset["relative_path"]
                if requirement["id"] == "textfusion":
                    # Setup prefixes the installed adapter to hide it from the content picker.
                    download = asset["url"].split("?")[0].rsplit("/", 1)[1]
                    self.assertEqual(expected, f"Krea2/_{download}")
                    expected = f"Krea2/{download}"
                self.assertEqual(value.replace("\\", "/"), expected)
                for model in loader.get("properties", {}).get("models", []):
                    self.assertEqual(model["name"], value)
                    self.assertIn(value, model["url"])

    def test_unknown_choices_and_arbitrary_paths_are_rejected(self):
        for payload in [{"packs": ["../oops"]}, {"choices": {"encoder": "../file"}}, {"choices": {"encoder": "__download__:unknown"}}]:
            with self.assertRaises(ValueError): self.service.plan(self.user, payload)

    def test_missing_nodes_are_explained_per_workflow(self):
        del self.service.nodes["UltimateSDUpscale"]
        plan = self.service.plan(self.user)
        row = next(p for p in plan["node_packs"] if p["id"] == "ultimate")
        self.assertEqual(row["used_by"], ["Upscale"])
        self.assertEqual(row["missing"], ["UltimateSDUpscale"])
        self.assertTrue(any("Manager" in b for b in plan["blockers"]))

    def test_read_only_plan_does_not_create_user_files(self):
        self.service.plan(self.user)
        self.assertFalse(self.user.exists())

    def test_registered_node_with_missing_krea_capability_is_blocked(self):
        class OldClipLoader:
            @classmethod
            def INPUT_TYPES(cls):
                return {"required": {"type": (["stable_diffusion"],)}}
        self.service.nodes["CLIPLoader"] = OldClipLoader
        plan = self.service.plan(self.user)
        self.assertTrue(any("does not offer type = krea2" in b for b in plan["blockers"]))

    def test_reuse_verifies_and_binds_same_encoder_to_all_krea_workflows(self):
        self.add_assets()
        with mock.patch.object(SETUP, "acquire_asset", side_effect=AssertionError("Unexpected download")):
            self.service.start(self.user, {"packs": ["create", "edit", "upscale"]})
            job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
        for installed in job["workflows"]:
            flow = json.loads((self.user / "workflows" / installed["path"]).read_text())
            for node in SETUP.workflow_nodes(flow):
                if node["type"] == "CLIPLoader":
                    self.assertEqual(node["widgets_values"][0], "qwen3vl_4b_fp8_scaled.safetensors")
                    self.assertEqual(node["widgets_values_named"]["clip_name"], node["widgets_values"][0])
                if node["type"] == "KCPP_PromptStudioModelLoader":
                    self.assertEqual(node["widgets_values_named"]["unet_name"], "Krea2/custom.safetensors")
        results = [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]]
        self.service.finish(self.user, job["id"], results)
        self.assertEqual(self.service.status(self.user)["onboarding"], "complete")

    def test_edit_requires_new_patch_capability_but_create_does_not(self):
        class OldPatch:
            @classmethod
            def INPUT_TYPES(cls):
                return {"required": {"model": ("MODEL",)}}
        self.service.nodes["Krea2EditModelPatch"] = OldPatch
        plan = self.service.plan(self.user, {"packs": ["edit"]})
        self.assertTrue(any("target_latent" in b for b in plan["blockers"]))
        self.assertEqual(plan["node_packs"][0]["status"], "update")
        plan = self.service.plan(self.user, {"packs": ["create"]})
        self.assertFalse(any("target_latent" in b for b in plan["blockers"]))
        class NewPatch:
            @classmethod
            def INPUT_TYPES(cls):
                return {"optional": {"target_latent": ("LATENT",)}}
        self.service.nodes["Krea2EditModelPatch"] = NewPatch
        self.assertFalse(any("target_latent" in b for b in self.service.plan(self.user)["blockers"]))

    def test_frontend_edit_controls_do_not_require_backend_registration(self):
        self.service.nodes.pop("PromptStudioInput")
        plan = self.service.plan(self.user, {"packs": ["edit"]})
        self.assertFalse(any("PromptStudioInput" in b for b in plan["blockers"]))

    def test_identity_alias_keeps_registered_path_and_separate_textfusion(self):
        for name in ("shared/krea2_identity_edit_v1_2.safetensors", "shared\\krea2_identity_edit_v1_2.safetensors"):
            with self.subTest(name=name):
                self.add_assets()
                asset = self.service.assets["krea2_identity_edit_v1_2"]
                self.paths.files.pop(("loras", asset["relative_path"]))
                self.paths.add("loras", name)
                self.service.start(self.user, {"packs": ["edit"]})
                job = self.wait_job()
                self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
                flow = json.loads((self.user / "workflows" / job["workflows"][0]["path"]).read_text(encoding="utf-8"))
                loras = {n["properties"]["promptstudio_asset"]: n["widgets_values"][0]
                         for n in SETUP.workflow_nodes(flow) if n["type"] == "LoraLoaderModelOnly"}
                self.assertEqual(set(loras), {"identity_edit", "textfusion"})
                self.assertEqual(loras["identity_edit"], name)
                textfusion = next(r for r in self.catalog["requirements"] if r["id"] == "textfusion")
                self.assertEqual(loras["textfusion"], self.service.assets[textfusion["default_asset"]]["relative_path"])
                self.service.finish(self.user, job["id"], [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
                self.paths.files.pop(("loras", name))

    def test_root_model_clears_folder_restriction(self):
        self.add_assets()
        self.paths.files.pop(("diffusion_models", "Krea2/custom.safetensors"))
        self.add_model("renamed.safetensors")
        self.service.start(self.user, {"packs": ["create"]})
        job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job["error"])
        flow = json.loads((self.user / "workflows" / job["workflows"][0]["path"]).read_text())
        loader = next(n for n in SETUP.workflow_nodes(flow) if n["type"] == "KCPP_PromptStudioModelLoader")
        self.assertEqual(loader["widgets_values_named"]["model_type"], "")

    def test_existing_workflow_is_preserved_and_repeat_setup_reuses_copy(self):
        self.add_assets()
        directory = self.user / "workflows"
        directory.mkdir(parents=True)
        target = directory / self.catalog["packs"][0]["file"]
        target.write_text('{"user_work": true}')
        self.service.start(self.user, {"packs": ["create"]})
        job = self.wait_job()
        self.assertIn("(Setup 1)", job["workflows"][0]["path"])
        self.assertEqual(json.loads(target.read_text()), {"user_work": True})
        self.service.finish(self.user, job["id"], [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
        self.service.start(self.user, {"packs": ["create"]})
        second = self.wait_job()
        self.assertEqual(second["workflows"][0]["path"], job["workflows"][0]["path"])
        self.assertEqual(len(list(directory.glob("*.json"))), 2)

    def test_reused_asset_checksum_failure_is_not_overwritten(self):
        self.add_assets()
        asset = self.service.assets["qwen3vl_4b_fp8"]
        path = self.paths.add("text_encoders", asset["relative_path"], b"changed")
        self.service.start(self.user, {})
        job = self.wait_job()
        self.assertEqual(job["status"], "failed")
        self.assertIn("Checksum", job["error"])
        self.assertEqual(path.read_bytes(), b"changed")

    def test_recovery_and_deferred_onboarding_are_per_user(self):
        self.service.dismiss(self.user)
        self.assertEqual(self.service.status(self.root / "bob")["onboarding"], "new")
        state = self.service._state(self.user)
        state["job"] = {"status": "running", "started_at": time.time()}
        self.service._save(self.user)
        fresh = SETUP.SetupService(self.paths, self.service.nodes, catalog=self.catalog)
        recovered = fresh.status(self.user)
        self.assertEqual(recovered["onboarding"], "deferred")
        self.assertEqual(recovered["job"]["status"], "interrupted")

    def test_duplicate_start_joins_active_job(self):
        self.add_assets()
        entered, release = threading.Event(), threading.Event()
        def verify(*args, **kwargs):
            entered.set()
            release.wait(3)
            return True
        with mock.patch.object(SETUP, "verified_file", side_effect=verify):
            first = self.service.start(self.user, {})
            self.assertTrue(entered.wait(2))
            second = self.service.start(self.user, {})
            self.assertEqual(first["job"]["id"], second["job"]["id"])
            release.set()
            self.wait_job()

    def test_pause_retains_partial_and_resume_keeps_encoder_precision(self):
        self.add_assets()
        asset = self.service.assets["qwen3vl_4b_fp8"]
        old = self.paths.files.pop(("text_encoders", asset["relative_path"]))
        Path(old).unlink()
        entered, release = threading.Event(), threading.Event()
        def download(selected, target, report):
            self.assertEqual(selected["id"], "qwen3vl_4b_fp8")
            target.parent.mkdir(parents=True, exist_ok=True)
            target.with_name(target.name + ".part").write_bytes(b"fix")
            entered.set(); release.wait(3)
            report(3, 7, "Downloading")
        with mock.patch.object(SETUP, "acquire_asset", side_effect=download):
            self.service.start(self.user, {"choices": {"encoder": "__download__:qwen3vl_4b_fp8"}})
            self.assertTrue(entered.wait(2))
            self.service.control(self.user, "pause")
            release.set()
            self.assertEqual(self.wait_job()["status"], "paused")
        target = self.service._target(asset)
        self.assertEqual(target.with_name(target.name + ".part").read_bytes(), b"fix")
        def finish(selected, destination, report):
            self.assertEqual(selected["id"], "qwen3vl_4b_fp8")
            self.paths.add("text_encoders", asset["relative_path"])
            report(7, 7, "Verified")
        with mock.patch.object(SETUP, "acquire_asset", side_effect=finish):
            self.service.control(self.user, "resume")
            self.assertEqual(self.wait_job()["status"], "awaiting_validation")

    def test_validation_failure_does_not_complete_onboarding(self):
        self.add_assets()
        self.service.start(self.user, {"packs": ["create"]})
        job = self.wait_job()
        results = [{"path": w["path"], "role": w["role"], "error": "Missing image output"} for w in job["workflows"]]
        self.service.finish(self.user, job["id"], results)
        state = self.service.status(self.user)
        self.assertEqual(state["job"]["status"], "awaiting_validation")
        self.assertEqual(state["onboarding"], "new")
        with self.assertRaises(ValueError): self.service.finish(self.user, job["id"], [])

    def test_supplied_workflow_prompts_are_clean_in_both_widget_formats(self):
        fields = {
            "KCPP_PromptAmplify": {"text": 0, "additional_instructions": 1, "style_modifier": 4, "framing_modifier": 6},
            "KCPP_PromptSlot": {"prompt": 0, "secondary_instructions": 2},
            "KCPP_PromptStudioUpscale": {"image_ref": 0, "prompt": 2, "secondary_instructions": 3},
            "KCPP_ChatImageInput": {"image_ref": 0},
            "KCPP_ChatImageReference": {"image_ref": 0},
            "CLIPTextEncode": {"text": 0},
            "Krea2EditGroundedEncode": {"prompt": 0, "system_prompt": 2},
            "TextEncodeQwenImage21": {"prompt": 0, "negative_prompt": 1},
            "TextEncodeFibo2": {"prompt": 0, "negative_prompt": 1},
            "StringConcatenate": {"string_a": 0, "string_b": 1},
        }
        for pack in self.catalog["packs"]:
            for node in SETUP.workflow_nodes(self.service.workflow_source(pack["id"])):
                for key, index in fields.get(node["type"], {}).items():
                    with self.subTest(pack=pack["id"], node=node["id"], field=key):
                        expected = ""
                        self.assertEqual(node["widgets_values"][index], expected)
                        self.assertEqual(node.get("widgets_values_named", {}).get(key, ""), expected)

    def qwen_request(self, *ids):
        return {"packs": list(ids), "license_acceptances": {
            p["id"]: p["license"]["id"] for p in self.catalog["packs"] if p["id"] in ids}}

    def test_fibo_shares_encoder_and_vae_and_checks_native_capabilities(self):
        ids = ["fibo2_dev_create", "fibo2_dev_edit", "fibo2_turbo_edit"]
        request = self.qwen_request(*ids)
        self.assertTrue(self.service.plan(self.user, {"packs": ids})["blockers"])
        self.paths.add("text_encoders", "qwen3vl_4b_fp8_scaled.safetensors")
        self.paths.add("vae", "flux2-vae.safetensors")
        plan = self.service.plan(self.user, request)
        self.assertEqual(plan["blockers"], [])
        self.assertEqual(plan["node_packs"], [])
        self.assertEqual({r["id"] for r in plan["requirements"]}, {"fibo2_dev", "fibo2_turbo", "encoder", "fibo2_vae"})
        self.assertEqual(plan["download_bytes"], 14, "Only the two missing checkpoint fixtures")
        self.assertEqual(self.row(plan, "encoder")["choice"], "qwen3vl_4b_fp8_scaled.safetensors")
        self.assertEqual(self.row(plan, "fibo2_vae")["download_bytes"], 0)
        self.service.nodes.pop("TextEncodeFibo2")
        self.assertTrue(any("TextEncodeFibo2" in b for b in self.service.plan(self.user, request)["blockers"]))
        self.assertFalse(self.service.plan(self.user, {"packs": ["create"]})["blockers"])
        self.service.nodes["TextEncodeFibo2"] = object()
        self.service.nodes["CLIPLoader"] = type("OldCLIPLoader", (), {
            "INPUT_TYPES": classmethod(lambda cls: {"required": {"type": (["krea2", "qwen_image"],)}})})
        self.assertTrue(any("fibo2" in b and "Update ComfyUI" in b for b in self.service.plan(self.user, request)["blockers"]))

    def test_fibo_setup_preserves_existing_names_and_installs_all_three_roles(self):
        # Registered names may come from Windows even when this test runs on Linux.
        choices = {"fibo2_dev": "Fibo2Dev\\fibo2_dev_bf16.safetensors",
                   "fibo2_turbo": "Fibo2EditTurbo/fibo2_edit_turbo_bf16.safetensors",
                   "encoder": "shared/qwen3vl_4b_fp8_scaled.safetensors",
                   "fibo2_vae": "shared\\flux2-vae.safetensors"}
        for req in self.catalog["requirements"]:
            if req["id"] in choices:
                self.paths.add(req["category"], choices[req["id"]])
        packs = [p for p in self.catalog["packs"] if p.get("family") == "FIBO 2"]
        request = {**self.qwen_request(*(p["id"] for p in packs)), "choices": choices}
        self.assertEqual(self.service.plan(self.user, request)["download_bytes"], 0)
        with mock.patch.object(SETUP, "acquire_asset", side_effect=AssertionError("Existing weights must be reused")):
            self.service.start(self.user, request)
            job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
        self.assertEqual([w["role"] for w in job["workflows"]], ["create", "edit", "edit"])
        for pack, installed in zip(packs, job["workflows"]):
            flow = json.loads((self.user / "workflows" / installed["path"]).read_text(encoding="utf-8"))
            nodes = {n["type"]: n for n in flow["nodes"]}
            for req in self.catalog["requirements"]:
                if req["id"] not in pack["requirements"]:
                    continue
                binding = req["binding"]
                node = nodes[binding["type"]]
                self.assertEqual(node["widgets_values_named"][binding["field"]], choices[req["id"]])
                self.assertEqual(node["widgets_values"][binding["index"]], choices[req["id"]])
            self.assertEqual(nodes["CLIPLoader"]["widgets_values_named"]["type"], "fibo2")
        self.service.finish(self.user, job["id"], [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
        self.assertEqual(self.service.status(self.user)["onboarding"], "complete")

    def test_same_named_official_vae_variant_is_reused_with_its_own_checksum(self):
        self.add_assets()
        variant = self.service.assets["flux2_vae_diffusers"]
        variant["size"] = len(b"variant!")
        variant["sha256"] = hashlib.sha256(b"variant!").hexdigest()
        self.paths.add("vae", "flux2-vae.safetensors", b"variant!")
        request = self.qwen_request("fibo2_dev_edit")
        plan = self.service.plan(self.user, request)
        row = self.row(plan, "fibo2_vae")
        self.assertEqual(row["candidates"][0]["asset_id"], "flux2_vae_diffusers")
        self.assertEqual(row["download_bytes"], 0)
        self.assertEqual(row["rejected"], [])
        with mock.patch.object(SETUP, "acquire_asset", side_effect=AssertionError("Do not download a duplicate VAE")):
            self.service.start(self.user, request)
            job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
        # Matching size alone must still fail checksum verification at setup.
        self.service.finish(self.user, job["id"], [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
        self.paths.add("vae", "flux2-vae.safetensors", b"tampered")
        self.service.start(self.user, request)
        self.assertEqual(self.wait_job()["status"], "failed")

    def test_qwen_is_opt_in_and_acceptance_is_required_for_each_workflow(self):
        plan = self.service.plan(self.user)
        default_ids = {p["id"] for p in plan["packs"]}
        self.assertTrue({"create", "edit", "upscale"}.issubset(default_ids))
        self.assertTrue(default_ids.isdisjoint(p["id"] for p in self.catalog["packs"] if p.get("license")))
        self.assertEqual({p["id"] for p in plan["available_packs"]}, {p["id"] for p in self.catalog["packs"]})
        ids = ["qwen21_create_base25", "qwen21_edit_turbo8"]
        request = self.qwen_request(*ids)
        request["license_acceptances"].pop(ids[1])
        for missing in (None, {}, {ids[1]: True}, {ids[1]: "old-license"}, request["license_acceptances"]):
            payload = {"packs": ids}
            if missing is not None:
                payload["license_acceptances"] = missing
            with self.assertRaisesRegex(ValueError, "non-commercial"):
                self.service.start(self.user, payload)
        self.assertFalse(self.service.workers)
        self.assertIsNone(self.service.status(self.user)["job"])
        self.assertFalse(self.service.plan(self.user, self.qwen_request(*ids))["blockers"])
        empty = self.service.plan(self.user, {"packs": []})
        self.assertEqual(empty["requirements"], [])
        with self.assertRaisesRegex(ValueError, "Select at least"):
            self.service.start(self.user, {"packs": []})

    def test_qwen_dependencies_are_shared_and_turbo_is_optional(self):
        # Match the real ComfyUI backend registry: canvas notes are frontend-only.
        self.service.nodes.pop("MarkdownNote", None)
        base = self.service.plan(self.user, self.qwen_request("qwen21_create_base25", "qwen21_edit_base40"))
        self.assertEqual({r["id"] for r in base["requirements"]}, {"qwen21", "qwen21_encoder", "qwen21_vae"})
        turbo = self.service.plan(self.user, self.qwen_request("qwen21_create_turbo8", "qwen21_edit_turbo8"))
        self.assertEqual(turbo["blockers"], [])
        self.assertEqual({r["id"] for r in turbo["requirements"]}, {"qwen21_turbo", "qwen21_encoder", "qwen21_vae"})
        self.assertEqual(turbo["download_bytes"], 21)
        self.assertEqual(turbo["node_packs"], [])
        self.service.nodes.pop("TextEncodeQwenImage21")
        self.assertTrue(any("TextEncodeQwenImage21" in b for b in self.service.plan(self.user, self.qwen_request("qwen21_create_base25"))["blockers"]))
        self.assertFalse(self.service.plan(self.user, {"packs": ["create"]})["blockers"])

    def test_all_qwen_workflows_install_with_correct_roles_and_clean_inputs(self):
        self.add_assets()
        packs = [p for p in self.catalog["packs"] if p.get("family") == "Qwen Image 2.1"]
        self.service.start(self.user, self.qwen_request(*(p["id"] for p in packs)))
        job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
        self.assertEqual(len(job["workflows"]), 15)
        for pack, installed in zip(packs, job["workflows"]):
            self.assertEqual(installed["role"], pack["role"])
            flow = json.loads((self.user / "workflows" / installed["path"]).read_text(encoding="utf-8"))
            self.assertNotIn("QwenImage21_Comparison", json.dumps(flow))
            nodes = {n["type"]: n for n in flow["nodes"]}
            for requirement in self.catalog["requirements"]:
                if requirement["id"] not in pack["requirements"]:
                    continue
                binding = requirement["binding"]
                node = nodes[binding["type"]]
                self.assertEqual(node["widgets_values_named"][binding["field"]], node["widgets_values"][binding["index"]])
            if pack["role"] == "edit":
                self.assertEqual(nodes["KCPP_ChatImageInput"]["widgets_values_named"]["image_ref"], "")
                # Setup preserves the source template's edit resolution policy.
                source = self.service.workflow_source(pack["id"])
                encoder = next(n for n in source["nodes"] if n["type"] == "TextEncodeQwenImage21")
                self.assertEqual(nodes["TextEncodeQwenImage21"]["widgets_values_named"]["resolution"], encoder["widgets_values_named"]["resolution"])
            if "turbo8" in pack["id"]:
                self.assertIn("KCPP_QwenImage21OfficialTurboSampler", nodes)
                self.assertNotIn("ModelSamplingFlux", nodes)
                self.assertNotIn("KCPP_PromptStudioSampler", nodes)
                self.assertNotIn("KCPP_QwenImage21TurboLora", nodes)
        self.service.finish(self.user, job["id"], [{"path": w["path"], "role": w["role"], "error": ""} for w in job["workflows"]])
        self.assertEqual(self.service.status(self.user)["onboarding"], "complete")

    def test_qwen_choices_and_license_survive_restart_and_resume(self):
        self.add_assets()
        for asset_id in ("qwen21_bf16", "qwen21_encoder_bf16"):
            asset = self.service.assets[asset_id]
            self.paths.add(asset["category"], "shared\\" + Path(asset["relative_path"]).name)
        request = self.qwen_request("qwen21_edit_base40")
        request["choices"] = {"qwen21": "shared\\qwen_image_2.1_bf16.safetensors",
                              "qwen21_encoder": "shared\\qwen3vl_8b_bf16.safetensors"}
        entered, release = threading.Event(), threading.Event()
        def verify(*args, **kwargs):
            entered.set()
            release.wait(3)
            return True
        with mock.patch.object(SETUP, "verified_file", side_effect=verify):
            self.service.start(self.user, request)
            self.assertTrue(entered.wait(2))
            self.service.control(self.user, "pause")
            release.set()
            self.assertEqual(self.wait_job()["status"], "paused")
        fresh = SETUP.SetupService(self.paths, self.service.nodes, catalog=self.catalog)
        self.service = fresh
        fresh.control(self.user, "resume")
        job = self.wait_job()
        self.assertEqual(job["status"], "awaiting_validation", job.get("error"))
        self.assertEqual(job["request"]["license_acceptances"], request["license_acceptances"])
        flow = json.loads((self.user / "workflows" / job["workflows"][0]["path"]).read_text(encoding="utf-8"))
        loader = next(n for n in flow["nodes"] if n["type"] == "KCPP_PromptStudioModelLoader")
        self.assertEqual(loader["widgets_values_named"]["unet_name"], request["choices"]["qwen21"])
        self.assertEqual(loader["widgets_values_named"]["model_type"], "shared")


if __name__ == "__main__": unittest.main()
