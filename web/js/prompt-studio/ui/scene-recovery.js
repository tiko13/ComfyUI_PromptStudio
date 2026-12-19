import {choiceMediaKey} from "../generation/intermediate-choice.js";
import {sha256Fallback} from "../generation/sha256.js";
import {normalizeEditorScene, spatialContractKey} from "../generation/spatial-inputs.js";

// Keep recovery private to a tab. Never put an uncommitted scene in chat autosave.
const prefix = "promptstudio.scene.draft.v1.";
const memory = new WeakMap();
const digest = value => sha256Fallback(new TextEncoder().encode(value));

export function sceneRecovery(win, profile, references, initial, snapshot) {
  const id = references?.chat?.id;
  if (!id || !profile.id) return;
  if (!memory.has(win)) memory.set(win, new Map());
  const fallback = memory.get(win);
  const key = prefix + digest(JSON.stringify([id, profile.id, profile.kind, choiceMediaKey(references.source)]));
  const base = digest(JSON.stringify([spatialContractKey(profile), initial]));
  let timer, dirty = false, finished = false;

  function clear() {
    win.clearTimeout(timer);
    fallback.delete(key);
    try {win.sessionStorage.removeItem(key);} catch { /* Storage is disabled. */ }
  }
  function read() {
    let raw = fallback.get(key);
    try {raw ??= win.sessionStorage.getItem(key);} catch { /* Use memory only. */ }
    if (!raw) return;
    try {
      const saved = JSON.parse(raw);
      if (saved.base === base && saved.refs?.id === id && saved.draft?.version === 1 &&
          Array.isArray(saved.draft.elements) && Array.isArray(saved.selectedIds) &&
          (saved.refs.qwenEditReferences == null || Array.isArray(saved.refs.qwenEditReferences)) &&
          (saved.refs.workflowReferences == null || typeof saved.refs.workflowReferences === "object")) {
        saved.draft = normalizeEditorScene(saved.draft);
        return saved;
      }
    } catch { /* An incomplete record must never block the editor. */ }
    clear();
  }
  function flush() {
    win.clearTimeout(timer);
    if (!dirty || finished) return;
    const raw = JSON.stringify({...snapshot(), base});
    try {
      win.sessionStorage.setItem(key, raw);
      fallback.delete(key);
    } catch {
      // Avoid replaying an older revision on reload after a quota failure.
      clear();
      fallback.set(key, raw);
      if (fallback.size > 8) fallback.delete(fallback.keys().next().value);
    }
  }
  win.addEventListener("pagehide", flush);
  return {
    read,
    sync(changed) {
      if (finished || (!changed && !dirty)) return;
      dirty = changed;
      if (!dirty) return clear();
      win.clearTimeout(timer);
      timer = win.setTimeout(flush, 250);
    },
    finish(discard) {
      if (finished) return;
      win.removeEventListener("pagehide", flush);
      if (discard) clear();
      else flush();
      finished = true;
    },
  };
}
