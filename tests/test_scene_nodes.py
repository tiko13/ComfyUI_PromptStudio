import json
import sys
import unittest
from unittest.mock import Mock, patch

import torch

from backend.reference_nodes import StructureInput
from backend.scene_nodes import ApplyMOSSPose, SceneInput, SceneLayout, SceneMask, ScenePose


class SceneTests(unittest.TestCase):
    def setUp(self):
        # Some node tests install a fake torch for the ComfyUI runtime.
        modules = patch.dict(sys.modules, {"torch": torch})
        modules.start()
        self.addCleanup(modules.stop)
        pose = {"canvas_width": 100, "canvas_height": 100,
                "people": [{"pose_keypoints_2d": [50, 20, 1, 50, 50, 1]}]}
        person = dict(type="character", y=0, width=.5, height=1, pose=pose)
        self.scene, = SceneInput().read(json.dumps({"version": 1, "poseStrength": .7, "elements": [
            dict(id="sky", type="object", x=0, y=0, width=1, height=1),
            dict(person, id="a", x=0), dict(person, id="b", x=.5)]}))

    def test_independent_layout_and_pose(self):
        boxes, chars, layout = SceneLayout().layout(self.scene)
        self.assertEqual(chars, "2,3")
        self.assertEqual(boxes[1]["bbox"], [0, 0, 1000, 500])
        self.assertEqual(json.loads(layout), boxes)
        guide, strength, enabled, data = ScenePose().render(self.scene, 200, 200)
        self.assertTrue(enabled)
        self.assertEqual(strength, .7)
        self.assertEqual(tuple(guide.shape), (1, 200, 200, 3))
        for i, x in enumerate([50, 150]):
            self.assertEqual(json.loads(data)["people"][i]["pose_keypoints_2d"][:3], [x, 70, 1])
            self.assertGreater(float(guide[0, 70, x].sum()), 0)
        self.assertEqual(float(guide[0, 0].sum()), 0)

    def test_disabled_pose_is_passthrough_without_weights(self):
        for scene in ({}, dict(self.scene, enabled=False), dict(self.scene, poseStrength=0)):
            self.assertEqual(ScenePose().render(scene, 128, 128), (None, 0, False, ""))
        self.assertEqual(SceneLayout().layout(dict(self.scene, enabled=False))[0], [])
        args = object(), object(), object()
        self.assertEqual(ApplyMOSSPose().apply(*args, None, None, "", "", None, 0, "missing"), args)

    def test_structure_edit_requires_explicit_consent(self):
        record = {"scene": self.scene}
        with self.assertRaisesRegex(ValueError, "whole-image"):
            StructureInput().prepare(64, 64, json.dumps(record), source=object())
        record["wholeImagePose"] = True
        image, strength, *masks = StructureInput().prepare(64, 64, json.dumps(record), source=object())
        self.assertEqual(tuple(image.shape), (1, 64, 64, 3))
        self.assertEqual((strength, masks), (.7, [None, None]))

    def test_mask_is_independent_of_guide_strength_and_selects_by_stable_id(self):
        scene = dict(self.scene, poseStrength=0)
        node = SceneMask()
        mask, active = node.render(scene, 200, 200, element_id="b")
        self.assertTrue(active)
        self.assertEqual(tuple(mask.shape), (1, 200, 200))
        self.assertEqual(float(mask[:, :, :100].sum()), 0)
        self.assertEqual(float(mask[:, :, 100:].sum()), 20000)
        for doc, key in [(scene, "missing"), (dict(scene, enabled=False), "")]:
            mask, active = node.render(doc, 200, 200, element_id=key)
            self.assertFalse(active)
            self.assertEqual(float(mask.sum()), 0)
        points = [50, 20, 1, 50, 30, 1, 40, 30, 1, 36, 44, 1, 32, 54, 1, 60, 30, 1]
        scene["elements"][1]["pose"]["people"][0]["pose_keypoints_2d"] = points
        scene["elements"].append(dict(id="prop", type="object", x=.85, y=.85, width=.1, height=.1,
                                      attachment={"parent": "a", "joint": 4}))
        body, active = node.render(scene, 200, 200, "bodies", "a")
        self.assertTrue(active)
        self.assertEqual(float(body[0, 80, 50]), 1)
        self.assertEqual(float(body[0, 180, 180]), 0)
        combined, _ = node.render(scene, 200, 200, "bodies and props", "a")
        self.assertEqual(float(combined[0, 180, 180]), 1)
        with self.assertRaisesRegex(ValueError, "Too few body joints"):
            node.render(scene, 200, 200, "bodies and props", "b")
        scene["elements"][2]["pose"]["people"][0]["pose_keypoints_2d"] = points
        other, _ = node.render(scene, 200, 200, "bodies and props", "b")
        self.assertEqual(float(other[0, 180, 180]), 0)

    def test_scene_mask_uses_existing_review_and_native_inpaint_outputs(self):
        source = torch.zeros(1, 64, 64, 3)
        mask = torch.zeros(1, 64, 64)
        record = {"scene": self.scene, "editMask": {"enabled": True}}
        with patch("backend.pose_inpaint.reviewed_mask", return_value=mask) as review:
            result = StructureInput().prepare(64, 64, json.dumps(record), source)
            review.assert_called_once_with(record["editMask"], source)
            self.assertIs(result[2], source)
            self.assertIs(result[3], mask)
        with self.assertRaisesRegex(ValueError, "dimensions"):
            StructureInput().prepare(64, 64, json.dumps(record), source, edit_mask=mask[:, :10])
        record = {"scene": dict(self.scene, poseStrength=0)}
        self.assertEqual(StructureInput().prepare(64, 64, json.dumps(record), source), (None, 0, None, None))

    def test_moss_encodes_both_prompts_and_preserves_registered_path(self):
        loader, encoder, guide = Mock(), Mock(), object()
        loader.return_value.load_lora_model_only.return_value = ("patched",)
        encoder.execute.side_effect = lambda **kwargs: (kwargs["prompt"],)
        nodes = Mock(NODE_CLASS_MAPPINGS={"TextEncodeMOSSImageEdit": encoder, "LoraLoaderModelOnly": loader})
        for name, selection in (("models/pose.safetensors", "pose.safetensors"),
                                (r"models\pose.safetensors", "pose.safetensors"),
                                ("MOSS-Required/moss_image_sft_pose_control_lora.safetensors", "")):
            paths = Mock()
            paths.get_filename_list.return_value = [name]
            with patch.dict("sys.modules", nodes=nodes, folder_paths=paths):
                result = ApplyMOSSPose().apply("model", None, None, "clip", "vae", "a", "b", guide, .5, selection)
            self.assertEqual(result, ("patched", "a", "b"))
            loader.return_value.load_lora_model_only.assert_called_with("model", name, .5)
        for call in encoder.execute.call_args_list:
            self.assertEqual(call.kwargs["images"], {"image_1": guide})
            self.assertEqual(call.kwargs["edit_format"], "ai-toolkit")
