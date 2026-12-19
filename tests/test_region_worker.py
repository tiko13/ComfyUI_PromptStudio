import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import reference_regions as regions


class RegionWorkerTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        (root / "backend").mkdir()
        (root / "backend" / "reference_region_worker.py").write_text("""
import json, sys, time
for line in sys.stdin:
    data = json.loads(line)
    if data == 'stall':
        time.sleep(60)
    if data == 'exit':
        sys.exit(1)
    print(json.dumps(dict(available=True, echo=data)), flush=True)
""", encoding="utf-8")
        change = patch.object(regions, "ROOT", root)
        change.start()
        self.addCleanup(change.stop)
        self.worker = regions._RegionWorker(max_jobs=2)
        self.addCleanup(self.worker.close)

    def test_worker_reuses_recycles_and_releases_idle_process(self):
        worker = self.worker
        self.assertEqual(worker.request("one", "model")["echo"], "one")
        first = worker.process
        self.assertEqual(worker.request("two", "model")["echo"], "two")
        self.assertIs(worker.process, first)
        worker.request("three", "model")
        self.assertIsNotNone(first.poll())
        second = worker.process
        worker.idle = 0.2
        worker.request("four", "changed-model")
        self.assertIsNotNone(second.poll())
        timer = worker.timer
        if timer:
            timer.join(5)
        self.assertIsNone(worker.process)

    def test_failure_and_timeout_allow_clean_restart(self):
        worker = self.worker
        self.assertFalse(worker.request("exit", "model")["available"])
        self.assertIsNone(worker.process)
        worker.timeout = 0.1
        with self.assertRaises(subprocess.TimeoutExpired):
            worker.request("stall", "model")
        self.assertIsNone(worker.process)
        worker.timeout = 10
        self.assertTrue(worker.request("fresh", "model")["available"])

    def test_mask_requires_verified_checkpoint_and_unchanged_source(self):
        source = regions.ROOT / "image.png"
        source.write_bytes(b"before")
        folders = types.SimpleNamespace(get_full_path=lambda *_: str(source))
        region = dict(x=0.1, y=0.1, width=0.5, height=0.5)
        with (patch.dict(sys.modules, {"folder_paths": folders}),
              patch.object(regions._worker, "request") as send):
            self.assertFalse(regions.run(source, region=region)["available"])
            send.assert_not_called()
            def change_source(*_):
                source.write_bytes(b"after")
                return {"available": True}
            send.side_effect = change_source
            with patch("backend.asset_acquisition.verified_file", return_value=True):
                with self.assertRaisesRegex(ValueError, "source changed"):
                    regions.run(source, region=region)
