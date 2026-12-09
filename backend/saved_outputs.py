"""Recover dated Prompt Studio outputs by the submission ID embedded at queue time."""
from collections import defaultdict
from datetime import datetime, timedelta
import json
from pathlib import Path, PureWindowsPath
import re

from PIL import Image


def find_saved_outputs(root, submissions):
    if not isinstance(submissions, list) or len(submissions) > 100:
        raise ValueError("Expected up to 100 output lookups")
    root = Path(root).resolve()
    groups = defaultdict(lambda: defaultdict(set))
    for submission in submissions:
        if not isinstance(submission, dict):
            raise ValueError("Invalid output lookup")
        key = submission.get("id")
        if not isinstance(key, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", key):
            continue
        prefix = str(submission.get("prefix", "")).replace("\\", "/")
        if (not prefix or len(prefix) > 512 or PureWindowsPath(prefix).anchor
                or ".." in Path(prefix).parts or "%" in prefix or ":" in prefix):
            continue
        prefix = Path(prefix)
        day = datetime.fromtimestamp(int(submission["createdAt"]) / 1000).date()
        for date in (day, day + timedelta(days=1)):
            directory = (root / prefix.parent / date.isoformat()).resolve()
            if directory.is_relative_to(root):
                groups[directory][prefix.name].add(key)

    found = defaultdict(list)
    for directory, prefixes in groups.items():
        if not directory.is_dir():
            continue
        for path in sorted(directory.iterdir()):
            match = re.fullmatch(r"(.+)_[0-9]+_\.(png|webp)", path.name, re.IGNORECASE)
            if not match or match[1] not in prefixes or path.is_symlink() or not path.is_file():
                continue
            try:
                # Only open matching filenames. The embedded ID is the proof of
                # ownership; date, counter and prompt text can all be ambiguous.
                with Image.open(path) as image:
                    workflow = (image.info.get("workflow") if image.format == "PNG"
                                else image.getexif().get(0x010E))
                    if not isinstance(workflow, str):
                        continue
                    metadata = json.loads(workflow.removeprefix("Workflow:"))
                    key = metadata["extra"]["promptstudio_submission"]
                    if key in prefixes[match[1]]:
                        found[key].append({"filename": path.name, "subfolder": directory.relative_to(root).as_posix(),
                                           "type": "output", "width": image.width, "height": image.height})
            except (OSError, ValueError, KeyError, TypeError, SyntaxError):
                continue
    return dict(found)
