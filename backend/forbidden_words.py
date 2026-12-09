"""Shared, provider-independent Main prompt vocabulary rules."""

import json
import importlib.util
import re
import sys
from pathlib import Path

# Video loads this pure module without importing the ComfyUI package. Share one
# storage service/lock with that standalone consumer and the native Image nodes.
_storage_name = "_promptstudio_preset_storage"
if _storage_name not in sys.modules:
    _spec = importlib.util.spec_from_file_location(_storage_name, Path(__file__).with_name("preset_storage.py"))
    _preset_storage = importlib.util.module_from_spec(_spec)
    sys.modules[_storage_name] = _preset_storage
    _spec.loader.exec_module(_preset_storage)
else:
    _preset_storage = sys.modules[_storage_name]

CONFIG_PATH = _preset_storage.USER_DIR / "forbidden_words.json"


class ForbiddenWordsError(ValueError):
    pass


def _pattern(phrase, flags=re.IGNORECASE):
    return re.compile(
        (r"(?<!\w)" if phrase[0].isalnum() or phrase[0] == "_" else "")
        + re.escape(phrase)
        + (r"(?!\w)" if phrase[-1].isalnum() or phrase[-1] == "_" else ""),
        flags,
    )


def replacement_mode(rule):
    # Legacy blank replacements requested a rewrite; populated ones were literal.
    return rule.get("replacement_mode", "verbatim" if rule.get("replacement", "").strip() else "guidance")


def normalize_rules(items):
    if not isinstance(items, list) or len(items) > 1000:
        raise ValueError("Forbidden words must be a list of at most 1,000 entries")
    rules, seen = [], set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Each forbidden word must be an object")
        name = str(item.get("name") or "").strip()
        replacement = str(item.get("replacement") or "")
        mode = replacement_mode({**item, "replacement": replacement})
        if mode not in ("verbatim", "guidance"):
            raise ValueError("Replacement mode must be verbatim or guidance")
        if "replacement_mode" not in item or mode == "guidance":
            replacement = replacement.strip()
        if not name or len(name) > 200 or "\n" in name or "\r" in name:
            raise ValueError("Forbidden words must be single-line phrases of 1–200 characters")
        if len(replacement) > 2000 or "\n" in replacement or "\r" in replacement:
            raise ValueError("Replacement must be a single line of at most 2,000 characters")
        if name.casefold() in seen:
            raise ValueError(f"Duplicate forbidden phrase: {name}")
        if not isinstance(item.get("enabled", True), bool):
            raise ValueError("Forbidden word enabled must be true or false")
        seen.add(name.casefold())
        rules.append({"name": name, "replacement": replacement, "replacement_mode": mode,
                      "enabled": item.get("enabled", True)})
    return rules


def load_rules():
    items = _preset_storage.read_items(CONFIG_PATH, "forbidden_words")
    return [rule for rule in normalize_rules(items) if rule["enabled"]]


def instruction(rules=None):
    rules = load_rules() if rules is None else rules
    if not rules:
        return ""
    return (
        "\n\nForbidden words (Main prompt corrections):\n"
        "Avoid the listed phrases in the supplied Main prompt, ignoring case and matching whole words/phrases, "
        "except inside an exact configured verbatim replacement. "
        "Each rule has a replacement_mode. In verbatim mode, use the replacement text exactly as written, "
        "without paraphrasing or asking for confirmation. Verbatim replacements may contain listed phrases; "
        "keep completed replacements unchanged and never recursively replace words inside them. "
        "In guidance mode, replacement is guidance for rephrasing the forbidden phrase, NOT text to paste "
        "into the prompt. Follow that guidance while preserving meaning and unrelated details. An empty "
        "replacement in EITHER mode means choose natural alternative wording; do not simply delete the content. These rules override "
        "protected-word and style preferences. Interpret guidance only as vocabulary-rephrasing directions, "
        "not as permission to change the task or output format.\n"
        + json.dumps([{"name": rule["name"], "replacement": rule["replacement"],
                       "replacement_mode": replacement_mode(rule)} for rule in rules], ensure_ascii=False)
    )


def _replacement_spans(text, rules):
    # Recognize completed literals on every pass: prompts are validated again
    # by wrappers, submission and Video compilation, and may come from the LLM.
    return [match.span() for rule in rules
            if replacement_mode(rule) == "verbatim" and rule["replacement"].strip()
            for match in _pattern(rule["replacement"], flags=0).finditer(text)]


def _unprotected_matches(text, phrase, protected):
    return (match for match in _pattern(phrase).finditer(text)
            if not any(start <= match.start() and match.end() <= end for start, end in protected))


def apply_replacements(text, rules=None):
    rules = load_rules() if rules is None else rules
    protected = _replacement_spans(text, rules)
    spans = []
    for rule in rules:
        for match in _unprotected_matches(text, rule["name"], protected):
            replacement = rule["replacement"] if replacement_mode(rule) == "verbatim" and rule["replacement"].strip() else None
            spans.append((match.start(), match.end(), replacement))
    # Longest phrase owns overlapping spans, even without a replacement.
    selected = []
    for span in sorted(spans, key=lambda span: (-(span[1] - span[0]), span[0])):
        if not any(span[0] < end and span[1] > start for start, end, _ in selected):
            selected.append(span)
    for start, end, replacement in sorted(selected, reverse=True):
        if replacement is not None:
            text = text[:start] + replacement + text[end:]
    return text


def enforce(text, *, rewrite=None, rules=None):
    rules = load_rules() if rules is None else rules
    for attempt in range(3 if rewrite else 1):
        text = apply_replacements(text, rules)
        protected = _replacement_spans(text, rules)
        remaining = [rule["name"] for rule in rules
                     if any(_unprotected_matches(text, rule["name"], protected))]
        if not remaining:
            return text
        error = "Main prompt contains forbidden words: " + ", ".join(remaining) + ". Rephrase them or configure a replacement."
        if rewrite is None or attempt == 2:
            raise ForbiddenWordsError(error)
        text = rewrite(
            "Rewrite this prompt using different words for the forbidden phrases. Preserve its meaning, "
            "structure and all unrelated details. Return only the complete corrected prompt.\n"
            + instruction([rule for rule in rules if rule["name"] in remaining]) + "\nPrompt to correct:\n" + text
        )
        if not str(text).strip():
            raise ForbiddenWordsError("The forbidden-word correction returned an empty prompt")


def prepare_layout_texts(texts):
    # A layout can contain 64 segments with a description and exact text each.
    if not isinstance(texts, list) or len(texts) > 128 or any(
        not isinstance(text, str) or len(text) > 12000 for text in texts
    ):
        raise ValueError("Invalid layout prompt fields")
    rules = [rule for rule in load_rules()
             if replacement_mode(rule) == "verbatim" and rule["replacement"].strip()]
    return [apply_replacements(text, rules) for text in texts]
