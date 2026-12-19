import json
import unittest
from unittest.mock import Mock

from backend import scene_assist as assist


def change(action="describe", target=1, coords=(), value="Green jacket"):
    return dict(action=action, target=target, coords=list(coords), value=value)


class SceneAssistTests(unittest.TestCase):
    person = dict(number=1, type="character", box=[0, 0, 500, 900], limbs={"left ankle": []})

    def test_extract_supplies_one_photo_and_requires_descriptions_for_detected_people(self):
        image = {"filename": "sample.png", "type": "input"}
        response = dict(changes=[change(), change("text", 0, [10, 20, 200, 300], "OPEN")], clarification="")

        def consult(data, system, schema, validate_response):
            message, = data["messages"]
            self.assertEqual(message["images"], [image])
            self.assertEqual(json.loads(message["text"])["elements"], [self.person])
            self.assertNotIn("sample.png", message["text"])
            self.assertNotIn("remove", schema["properties"]["changes"]["items"]["properties"]["action"]["enum"])
            validate_response(response)
            return "", response

        result = assist.propose(dict(task="photo", elements=[self.person], image=image), consult, lambda _: (400, 500))
        self.assertEqual(result, {**response, "width": 400, "height": 500})
        with self.assertRaises(ValueError):
            assist.validate(dict(changes=response["changes"][1:], clarification=""), "photo", [self.person])

    def test_edit_is_text_only_and_can_ask_for_clarification(self):
        response = dict(changes=[], clarification="Which person?")
        consult = Mock(return_value=("", response))
        assist.validate(response, "edit", [])
        result = assist.propose(dict(task="edit", elements=[], instruction="Move her closer", image={},
                                     messages=[{"role": "assistant"}]), consult, None)
        self.assertEqual(result, response)
        self.assertNotIn("images", consult.call_args.args[0]["messages"][0])
        assist.validate(dict(changes=[change("left ankle", 1, [200, 300], "")], clarification=""), "edit", [self.person])

    def test_invalid_or_conflicting_proposals_rejected(self):
        remove = change("remove", value="")
        for edits in ([remove, change()], [change(), remove], [change(), change()], [change(target=2)],
                      [change(target=True)], [change("rewrite")], [change("right ankle", 1, [30, 30], "")],
                      [change("box", 1, [0, 100, 800, 30], "")], [change("object", 0, [0, 0, 1, 1001])],
                      [change("object", 0, [0, 0, 20, 10.1])], [{**change(), "pose": {}}], []):
            with self.subTest(edits=edits), self.assertRaises(ValueError):
                assist.validate(dict(changes=edits, clarification=""), "edit", [self.person])
        for mode in ("describe", "photo"):
            with self.assertRaises(ValueError):
                assist.validate(dict(changes=[remove], clarification=""), mode, [self.person])
        with self.assertRaises(ValueError):
            assist.validate(dict(changes=[change()], clarification="Which?"), "edit", [self.person])
