"""Private, installation-local RealPose library. Never used by prompt compilation."""
import json
import math
import uuid

from . import preset_storage

MAX_ENTRY = 512 * 1024
MAX_LIBRARY = 32 * 1024 * 1024


class Conflict(ValueError):
    pass


def _check(condition):
    if not condition:
        raise ValueError("Invalid pose preset.")


def _points(points, count):
    _check(isinstance(points, list) and len(points) == count)
    for point in points:
        _check(point is None or (isinstance(point, list) and len(point) == 2 and
                                all(type(v) in (float, int) and math.isfinite(v) for v in point)))


def _parts(parts):
    _check(isinstance(parts, dict) and parts and
           parts.keys() <= {"body", "expression", "leftHand", "rightHand"})
    for key, value in parts.items():
        if key == "body":
            _points(value, 18)
            _check(all(value[i] is not None for i in (1, 8, 11)))
        elif isinstance(value, dict) and set(value) == {"points"}:
            _points(value["points"], 68 if key == "expression" else 21)
        else:
            _check(isinstance(value, dict) and set(value) == {"controls"}
                   and isinstance(value["controls"], dict))


def _project(project):
    # The browser reconstructs and verifies calibrated geometry with RealPose.
    # Only single-person projects without document or photo metadata belong here.
    _check(isinstance(project, dict) and project.get("schemaVersion") == 1
           and project.get("topologyId") == "openpose18" and project.get("coordinateConvention") == "pixels")
    _check(set(project) == {"schemaVersion", "topologyId", "coordinateConvention", "canvas", "personOrder",
                            "currentPose", "originalPose", "original", "editsByPerson", "signature"})
    ids = project["personOrder"]
    _check(isinstance(ids, list) and len(ids) == 1 and isinstance(ids[0], str)
           and isinstance(project["editsByPerson"], dict) and list(project["editsByPerson"]) == ids)
    canvas = project["canvas"]
    _check(isinstance(canvas, dict) and all(type(canvas.get(k)) is int and 1 <= canvas[k] <= 8192
                                            for k in ("width", "height")))
    for key in ("currentPose", "originalPose"):
        pose = project[key]
        _check(isinstance(pose, dict) and set(pose) == {"people"})
        people = pose["people"]
        _check(isinstance(people, list) and len(people) == 1 and isinstance(people[0], dict))
        counts = {"pose_keypoints_2d": (54,), "hand_left_keypoints_2d": (63,),
                  "hand_right_keypoints_2d": (63,), "face_keypoints_2d": (204, 210)}
        for part, values in people[0].items():
            _check(part in counts and isinstance(values, list) and len(values) in counts[part]
                   and all(type(v) in (int, float) and math.isfinite(v) for v in values))
            # Complete projects retain finite off-frame landmarks. Only the
            # projected generation guide is restricted to the canvas.
            _check(all(0 <= confidence <= 1 for confidence in values[2::3]))


def _validate(data):
    _check(isinstance(data, dict) and type(data.get("version")) is int and data["version"] == 1)
    name = data.get("name")
    _check(isinstance(name, str) and name.strip() and len(name) <= 60 and all(ord(c) >= 32 for c in name))
    kind = "project" if "project" in data else "preset"
    _check(set(data) == {"id", "revision", "name", "version", kind})
    _check(all(isinstance(data[key], str) and data[key] for key in ("id", "revision")))
    _check(len(json.dumps(data, allow_nan=False, ensure_ascii=False).encode()) <= MAX_ENTRY)
    (_project if kind == "project" else _parts)(data.get(kind))


def request(method, data=None):
    path = preset_storage.USER_DIR / "pose_presets.json"
    with preset_storage.LOCK:
        if path.exists():
            _check(path.stat().st_size <= MAX_LIBRARY)
            doc = json.loads(path.read_text(encoding="utf-8-sig"))
            _check(isinstance(doc, dict) and set(doc) == {"version", "items"})
            items = preset_storage.items_from_document(doc, "items")
            for entry in items:
                _validate(entry)
            _check(len({e["id"] for e in items}) == len(items))
        else:
            items = []
        if method == "GET":
            return {"entries": items}
        _check(isinstance(data, dict) and method in ("POST", "PUT", "DELETE"))
        if method == "POST":
            _check("id" not in data and "revision" not in data)
            identity = uuid.uuid4().hex
        else:
            identity = data.get("id")
            old = next((e for e in items if e["id"] == identity), None)
            if not old or data.get("revision") != old["revision"]:
                raise Conflict("Preset changed or removed. Reopen Presets to refresh.")
        if method == "DELETE":
            items.remove(old)
            result = {"removed": True}
        else:
            result = {**data, "id": identity, "revision": uuid.uuid4().hex}
            _validate(result)
            result["name"] = result["name"].strip()
            if any(e["id"] != identity and e["name"].casefold() == result["name"].casefold() for e in items):
                raise Conflict("A preset with that name already exists.")
            if method == "POST":
                items.append(result)
            else:
                items[items.index(old)] = result
        encoded = json.dumps(preset_storage.document(items), ensure_ascii=False, indent=2)
        if len(encoded.encode()) + 1 > MAX_LIBRARY:
            raise ValueError("Pose library is full. Export and remove unused presets.")
        preset_storage.write_items(path, items)
        return result
