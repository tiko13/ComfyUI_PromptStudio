import importlib.util
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch


class PoseLibraryTests(unittest.TestCase):
    def setUp(self):
        root = Path(__file__).resolve().parents[1] / "backend"
        spec = importlib.util.spec_from_file_location("pose_fixture.pose_presets", root / "pose_presets.py")
        self.lib = importlib.util.module_from_spec(spec)
        # Import using an isolated package so tests never target live or development configuration.
        import sys
        import types
        package = types.ModuleType("pose_fixture")
        package.__path__ = [str(root)]
        with patch.dict(sys.modules, {"pose_fixture": package}):
            spec.loader.exec_module(self.lib)
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.lib.preset_storage.USER_DIR = Path(temp.name)
        self.path = Path(temp.name) / "pose_presets.json"
        self.request = self.lib.request
        self.item = {"name": "Example", "version": 1, "preset": {"expression": {"controls": {"smileLeft": 0.3}}}}

    def test_create_update_conflicts_and_delete_are_individual(self):
        self.assertEqual(self.request("GET"), {"entries": []})
        self.assertFalse(self.path.exists())
        original = self.request("POST", self.item)
        with self.assertRaises(self.lib.Conflict):
            self.request("POST", dict(self.item, name="example"))
        other = self.request("POST", dict(self.item, name="Other"))
        updated = self.request("PUT", dict(original, name="New"))
        self.assertNotEqual(updated["revision"], original["revision"])
        for method in ("PUT", "DELETE"):
            with self.assertRaises(self.lib.Conflict):
                self.request(method, original)
        self.assertEqual(self.request("GET")["entries"], [updated, other])
        self.request("DELETE", updated)
        self.assertEqual(json.loads(self.path.read_text())["items"], [other])
        self.request("DELETE", other)
        self.assertEqual(self.request("GET")["entries"], [])

    def test_complete_presets_keep_off_frame_points_but_validate_confidence(self):
        points = [-12, 14, 1, 520, 600, 0.9] + [0] * 48
        pose = {"people": [{"pose_keypoints_2d": points}]}
        project = {"schemaVersion": 1, "topologyId": "openpose18", "coordinateConvention": "pixels",
                   "canvas": {"width": 512, "height": 512}, "personOrder": ["one"],
                   "currentPose": pose, "originalPose": pose, "original": {},
                   "editsByPerson": {"one": {}}, "signature": "example"}
        entry = {"version": 1, "name": "Turn", "project": project}
        self.request("POST", entry)
        self.assertEqual(self.request("GET")["entries"][0]["project"], project)
        for index, value in ((0, float("inf")), (2, 1.1)):
            with self.subTest(index=index), self.assertRaises(ValueError):
                points[index], old = value, points[index]
                try:
                    self.request("POST", dict(entry, name="Invalid"))
                finally:
                    points[index] = old

    def test_rejects_bad_data_and_keeps_corrupt_library_intact(self):
        for item in (dict(self.item, image="photo.png"), dict(self.item, name=" "),
                     dict(self.item, preset={"body": [[0, 0]]}), dict(self.item, preset={"extra": {}}),
                     {"version": 1, "name": "Example", "project": {"schemaVersion": 1}}):
            with self.assertRaises(ValueError):
                self.request("POST", item)
        self.path.write_bytes(b"invalid")
        with self.assertRaises(ValueError):
            self.request("POST", self.item)
        self.assertEqual(self.path.read_bytes(), b"invalid")
