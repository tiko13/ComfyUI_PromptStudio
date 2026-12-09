import asyncio
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest import mock

from test_regressions import load_modules


class ForbiddenWordsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.nodes, self.routes = load_modules(self.temp.name)
        self.rules = self.routes._forbidden_words
        self.path = Path(self.temp.name) / "forbidden_words.json"
        patcher = mock.patch.object(self.rules, "CONFIG_PATH", self.path)
        patcher.start()
        self.addCleanup(patcher.stop)

    def save(self, *rules):
        self.path.write_text(json.dumps({"forbidden_words": [
            {"name": name, "replacement": replacement} for name, replacement in rules
        ]}), encoding="utf-8")

    def test_case_boundaries_literal_punctuation_and_longest_phrase(self):
        self.save(("art", "painting"), ("fine art", "illustration"), ("C++", "Rust"))
        self.assertEqual(self.rules.enforce("FINE ART, art; cart, artist, C++."),
                         "illustration, painting; cart, artist, Rust.")

    def test_blank_replacement_rephrases_instead_of_deleting_and_fails_closed(self):
        self.save(("dreamlike", ""))
        rewrite = mock.Mock(return_value="A surreal forest")
        self.assertEqual(self.rules.enforce("A dreamlike forest", rewrite=rewrite), "A surreal forest")
        self.assertIn("A dreamlike forest", rewrite.call_args.args[0])
        rewrite = mock.Mock(return_value="A dreamlike forest")
        with self.assertRaisesRegex(ValueError, "dreamlike"):
            self.rules.enforce("A dreamlike forest", rewrite=rewrite)
        self.assertEqual(rewrite.call_count, 2)
        with self.assertRaises(ValueError):
            self.rules.enforce("A dreamlike forest")

    def test_duplicates_and_emerging_phrase(self):
        with self.assertRaises(ValueError):
            self.rules.normalize_rules([{"name": "cat"}, {"name": "CAT"}])
        self.save(("red", "blue"), ("blue sky", ""))
        with self.assertRaisesRegex(ValueError, "blue sky"):
            self.rules.enforce("red sky")

    def test_self_containing_literals_are_saved_applied_once_and_revalidated(self):
        spec = {"path": str(self.path), "collection": "forbidden_words", "text_field": "replacement", "label": "forbidden phrase"}
        with mock.patch.object(self.routes, "MUTATION_CONFIG_SPECS", {"forbidden_words": spec}):
            initial = self.routes._read_mutation_config()
            self.routes._update_mutation_config({"revision": initial["revision"], "category": "forbidden_words",
                "items": [{"name": "cat", "replacement": "fluffy cat", "replacement_mode": "verbatim"}]})
        rewrite = mock.Mock(side_effect=AssertionError("Completed literals must not need an LLM"))
        expected = "fluffy cat, fluffy cat; fluffy cats, catapult."
        result = self.rules.enforce("CAT, fluffy cat; fluffy cats, catapult.", rewrite=rewrite)
        self.assertEqual(result, expected)
        self.assertEqual(self.rules.enforce(result, rewrite=rewrite), expected)
        request = types.SimpleNamespace(content_length=100, json=mock.AsyncMock(return_value={"prompts": [result, "cat"]}))
        self.assertEqual(asyncio.run(self.routes.prompt_studio_validate_final_prompts(request)),
                         ({"prompts": [expected, "cat"]}, 200))
        self.assertEqual(self.nodes._apply_profile_wrappers(result, {}), expected)
        rewrite.assert_not_called()

    def test_literals_allow_other_forbidden_words_but_not_unprotected_occurrences(self):
        self.save(("cat", "dreamlike cat"), ("dreamlike", ""))
        self.assertEqual(self.rules.enforce("cat"), "dreamlike cat")
        with self.assertRaisesRegex(ValueError, "dreamlike"):
            self.rules.enforce("dreamlike cat and dreamlike forest")
        rewrite = mock.Mock(return_value="dreamlike cat and surreal forest")
        self.assertEqual(self.rules.enforce("cat and dreamlike forest", rewrite=rewrite),
                         "dreamlike cat and surreal forest")
        self.assertEqual(rewrite.call_count, 1)
        self.save(("cat", "cat"))
        self.assertEqual(self.rules.enforce("cat"), "cat")

    def test_literal_boundaries_punctuation_and_longest_source_phrase(self):
        self.save(("cat", "fluffy cat"), ("wild cat", "wild spotted cat"), ("C++", "modern C++"))
        expected = "wild spotted cat, fluffy cat, modern C++."
        self.assertEqual(self.rules.enforce("wild cat, CAT, C++."), expected)
        self.assertEqual(self.rules.enforce(expected), expected)
        self.assertEqual(self.rules.enforce("unfluffy cat"), "unfluffy fluffy cat")

    def test_missing_disabled_reload_and_malformed_file(self):
        self.assertEqual(self.rules.enforce("cat"), "cat")
        self.save(("cat", "dog"))
        self.assertEqual(self.rules.enforce("cat"), "dog")
        self.path.write_text('{"forbidden_words":[{"name":"cat","enabled":false}]}', encoding="utf-8")
        self.assertEqual(self.rules.enforce("cat"), "cat")
        self.path.write_text('{broken', encoding="utf-8")
        with self.assertRaises(ValueError):
            self.rules.enforce("cat")

    def test_explicit_modes_and_legacy_migration(self):
        rules = self.rules.normalize_rules([
            {"name": "cinematic", "replacement": "  Filmic  ", "replacement_mode": "verbatim"},
            {"name": "very", "replacement": "", "replacement_mode": "verbatim"},
            {"name": "dreamlike", "replacement": ""},
            {"name": "bright", "replacement": " vivid "},
        ])
        self.assertEqual([r["replacement_mode"] for r in rules], ["verbatim", "verbatim", "guidance", "verbatim"])
        rewrite = mock.Mock(side_effect=AssertionError("Verbatim must not call the LLM"))
        self.assertEqual(self.rules.enforce("CINEMATIC bright", rules=rules, rewrite=rewrite), "  Filmic   vivid")
        rewrite.assert_not_called()
        for mode in ("invalid", "", None):
            with self.assertRaisesRegex(ValueError, "Replacement mode"):
                self.rules.normalize_rules([{"name": "cat", "replacement_mode": mode}])

    def test_empty_replacement_requests_rephrase_in_both_modes(self):
        for mode in ("verbatim", "guidance"):
            for replacement in ("", "   "):
                rules = self.rules.normalize_rules([
                    {"name": "dreamlike", "replacement": replacement, "replacement_mode": mode},
                ])
                self.assertEqual(self.rules.apply_replacements("A dreamlike forest", rules), "A dreamlike forest")
                rewrite = mock.Mock(return_value="A surreal forest")
                self.assertEqual(self.rules.enforce("A dreamlike forest", rules=rules, rewrite=rewrite), "A surreal forest")
                self.assertIn("EITHER mode", rewrite.call_args.args[0])
                with self.assertRaisesRegex(ValueError, "dreamlike"):
                    self.rules.enforce("A dreamlike forest", rules=rules)

    def test_guidance_is_sent_to_llm_and_never_inserted_literally(self):
        guidance = "Describe dreamlike with concrete lighting and atmosphere"
        rules = self.rules.normalize_rules([
            {"name": "dreamlike", "replacement": guidance, "replacement_mode": "guidance"},
            {"name": "cinematic", "replacement": "filmic", "replacement_mode": "verbatim"},
        ])
        self.assertEqual(self.rules.apply_replacements("A dreamlike cinematic forest", rules), "A dreamlike filmic forest")
        rewrite = mock.Mock(return_value="A misty cinematic forest")
        self.assertEqual(self.rules.enforce("A dreamlike cinematic forest", rules=rules, rewrite=rewrite), "A misty filmic forest")
        self.assertIn(guidance, rewrite.call_args.args[0])
        self.assertIn('"replacement_mode": "guidance"', rewrite.call_args.args[0])
        with self.assertRaisesRegex(ValueError, "dreamlike"):
            self.rules.enforce("A dreamlike forest", rules=rules)

    def test_longer_guidance_phrase_is_not_partially_replaced(self):
        rules = self.rules.normalize_rules([
            {"name": "fine art", "replacement": "Describe the medium", "replacement_mode": "guidance"},
            {"name": "art", "replacement": "painting", "replacement_mode": "verbatim"},
        ])
        self.assertEqual(self.rules.apply_replacements("fine art and art", rules), "fine art and painting")

    def test_config_persistence_optional_replacement_revision_and_disabled(self):
        spec = {"path": str(self.path), "collection": "forbidden_words", "text_field": "replacement", "label": "forbidden phrase"}
        with mock.patch.object(self.routes, "MUTATION_CONFIG_SPECS", {"forbidden_words": spec}):
            initial = self.routes._read_mutation_config()
            saved = self.routes._update_mutation_config({"revision": initial["revision"], "category": "forbidden_words",
                "items": [{"name": "dreamlike", "replacement": "Describe dreamlike using light", "replacement_mode": "guidance"},
                          {"name": "cinematic", "replacement": " filmic ", "replacement_mode": "verbatim", "enabled": False}]})
            self.assertEqual(saved["forbidden_words"][0]["replacement_mode"], "guidance")
            self.assertEqual(saved["forbidden_words"][1]["replacement"], " filmic ")
            self.assertFalse(saved["forbidden_words"][1]["enabled"])
            self.assertEqual(saved, self.routes._read_mutation_config())
            self.assertEqual(json.loads(self.path.read_text()), {"version": 1, "items": saved["forbidden_words"]})
            with self.assertRaises(self.routes.StoreConflictError):
                self.routes._update_mutation_config({"revision": initial["revision"], "category": "forbidden_words", "items": []})

    def test_main_match_is_applied_before_style_and_output(self):
        self.save(("girl", "configured phrase"), ("dreamlike", ""))
        payload = {"mode": "render", "revision": "A woman", "style_modifier": "a girl in dreamlike light",
                   "embellishment_level": "None"}
        with mock.patch.object(self.routes, "_generate_kcpp", return_value="A woman in dreamlike light.") as generate:
            self.assertEqual(self.routes._revise(payload), "A woman in dreamlike light.")
            self.assertIn("a girl in dreamlike light", generate.call_args.args[0])
            self.assertNotIn("configured phrase", generate.call_args.args[0])
            for replacement in ("first phrase", "updated phrase"):
                self.save(("girl", replacement))
                self.routes._revise({**payload, "revision": "A girl"})
                self.assertIn("A " + replacement, generate.call_args.args[0])
                self.assertIn("a girl in dreamlike light", generate.call_args.args[0])
        self.assertEqual(self.nodes._apply_profile_wrappers("forest", {"final_prompt_prefix": "girl "}), "girl forest")

    def test_guidance_only_sees_main_and_matching_rules(self):
        self.save(("dreamlike", ""), ("girl", "configured phrase"))
        with mock.patch.object(self.routes, "_generate_kcpp", side_effect=["A misty forest", "A girl in dreamlike light"]) as generate:
            result = self.routes._revise({"mode": "render", "revision": "A dreamlike forest",
                "style_modifier": "A girl in sunset light", "embellishment_level": "None"})
        self.assertEqual(result, "A girl in dreamlike light")
        correction, render = [call.args[0] for call in generate.call_args_list]
        self.assertNotIn("girl", correction)
        self.assertIn("A misty forest", render)
        self.assertNotIn("configured phrase", render)

    def test_layout_request_uses_only_populated_enabled_verbatim_rules(self):
        self.path.write_text(json.dumps({"forbidden_words": [
            {"name": "cat", "replacement": "small cat"},
            {"name": "wild cat", "replacement_mode": "verbatim", "replacement": "lynx"},
            {"name": "paint cat", "replacement_mode": "guidance", "replacement": "use a medium"},
            {"name": "mist", "replacement_mode": "verbatim", "replacement": ""},
            {"name": "sign", "replacement": "poster", "enabled": False},
        ]}), encoding="utf-8")
        request = types.SimpleNamespace(json=mock.AsyncMock(return_value={
            "texts": ["WILD CAT in mist", "paint cat sign", "small cat and cats"]
        }))
        with mock.patch.object(self.routes, "_generate_kcpp", side_effect=AssertionError("Unexpected LLM call")):
            response = asyncio.run(self.routes.prompt_studio_prepare_layout_texts(request))
        self.assertEqual(response, ({"texts": ["lynx in mist", "paint small cat sign", "small cat and cats"]}, 200))
        request.json.return_value = {"texts": ["valid", {}]}
        self.assertEqual(asyncio.run(self.routes.prompt_studio_prepare_layout_texts(request))[1], 400)

    def test_direct_main_and_final_slots(self):
        self.save(("cinematic", "filmic"), ("dreamlike", ""))
        request = types.SimpleNamespace(content_length=100, json=mock.AsyncMock(return_value={"prompt": "Cinematic forest"}))
        self.assertEqual(asyncio.run(self.routes.prompt_studio_prepare_main_prompt(request)), ({"prompt": "filmic forest"}, 200))
        request.json.return_value = {"prompt": "dreamlike forest"}
        self.assertEqual(asyncio.run(self.routes.prompt_studio_prepare_main_prompt(request))[1], 400)
        self.assertEqual(self.nodes.KCPP_PromptSlot().get_prompt("cinematic forest")[0], "cinematic forest")

    def test_seeded_native_amplifier_reloads_main_rules(self):
        node = self.nodes.KCPP_PromptAmplify()
        before = node.IS_CHANGED(sampler_seed=42)
        self.save(("cat", "dog"))
        self.assertNotEqual(before, node.IS_CHANGED(sampler_seed=42))
        arguments = dict(text="a cat", additional_instructions="cat pattern", model_profile="General Natural Language",
            style_preset="None", style_modifier="", framing_preset="None", framing_modifier="",
            thinking_mode="Disabled", embellishment_level="None", kobold_url="http://localhost:5001",
            max_response_tokens=200, temperature=0.7, top_p=0.9, top_k=40, min_p=0.0, rep_pen=1.0,
            rep_pen_range=256, sampler_seed=42)
        with mock.patch.object(self.nodes, "_generate_kcpp", return_value="A dog on a cat patterned rug") as generate:
            self.assertEqual(node.amplify(**arguments)[0], "A dog on a cat patterned rug")
            self.assertIn("a dog", generate.call_args.args[0])
            self.assertIn("cat pattern", generate.call_args.args[0])


if __name__ == "__main__":
    unittest.main()
