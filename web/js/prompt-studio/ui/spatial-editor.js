import {maskGeometry, reviewedSceneMask, sceneMaskSupported} from "../generation/scene-mask.js";
import {poseMaskEstimator} from "../generation/pose-mask.js";
import {openInpaintMaskEditor} from "./inpaint-mask-editor.js";
import {layoutBinding, normalizeEditorScene, normalizeSpatialInput, spatialContractKey} from "../generation/spatial-inputs.js";
import {detectedCharacters, filterPoseSize, poseThreshold, priorPoseCandidates, trackDetections} from "../generation/pose-filter.js";
import {poseFilterControls} from "./pose-filter-controls.js";
import {namedStructureInputs} from "../generation/workflow-capabilities.js";
import {bindSpatialCanvas} from "./spatial-editor-canvas.js";
import {sceneBinding, combinedPose, charactersFromPose} from "../generation/scene.js";
import {attachmentPoint, resolveAttachments} from "../generation/scene-attachments.js";
import {BODY_NAMES, defaultPose, renderPose} from "../generation/pose.js";
import {cropProjects, openPoseEditor} from "./pose-editor.js";
import {previewStructureGuide, isStructureReference} from "../generation/structure-guide.js";
import {installDialogFocus} from "./dialog-focus.js";
import {openSceneAssist} from "./scene-assist.js";
import {pickRecentGeneration} from "./recent-generations.js";
import {sceneRecovery} from "./scene-recovery.js";
import {choiceMediaKey} from "../generation/intermediate-choice.js";

export const SCENE_EDITOR_LABEL = "Scene editor";

// View state stays local. Only Apply publishes the draft to the chat store.
export function openSpatialEditor({profile, value, defaults, save, upload, imageUrl, aspect = 1, dimensions, ownerDocument = document, references, fetchApi}) {
  const win = ownerDocument.defaultView;
  if (!ownerDocument.querySelector('link[data-spatial-editor]')) {
    const css = ownerDocument.createElement("link"); css.rel = "stylesheet";
    css.href = new URL("../../../css/spatial-editor.css", import.meta.url).href;
    css.dataset.spatialEditor = "true"; ownerDocument.head.append(css);
  }
  const scene = sceneBinding(profile), layout = layoutBinding(profile) || scene, slots = namedStructureInputs(profile);
  const poseSlot = "$pose", abort = new AbortController();
  const size = dimensions || {width:1024,height:Math.round(1024/aspect)};
  const sourceList = () => [...(references?.entries() || []), ...draft.sources];
  const manualMask = scene?.structure && Array.isArray(profile.snapshot.output[scene.id].inputs.edit_mask);
  const portableScene = () => ({...draft, contract:"", wholeImagePose:undefined, sceneMask:undefined, poseFilter:undefined, poseProjects:undefined});
  const posed = () => draft.elements.filter(e => e.pose);
  let draft = normalizeEditorScene(value), selected = draft.elements[0]?.id || "";
  resolveAttachments(draft.elements,size);
  let selectedIds = selected ? [selected] : [];
  const initial = JSON.stringify([draft,references?.snapshot()]);
  const defaultView = () => ({
    mode: references?.primary ? "references" : layout ? "layout" : "maps", tool: "select",
    backgroundKey: "", mapKey: scene?.pose ? poseSlot : slots[0]?.key || "", opacity: .65, zoom: 1, pan: {x: 0, y: 0},
    expandedField: "", draggedId: "",
  });
  let past = [], future = [], busy = false;
  let {mode, tool, backgroundKey, mapKey, opacity, zoom, pan, expandedField, draggedId} = defaultView();
  const cleanups = [];
  const opener = ownerDocument.activeElement;
  const studio = opener?.closest?.("#promptstudio-prompt-studio") || ownerDocument.getElementById("promptstudio-prompt-studio");
  const el = (tag, text, parent, className) => {
    const node = ownerDocument.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    parent?.append(node); return node;
  };
  const button = (label, action, parent, key = label) => {
    const b = el("button", label, parent); b.type = "button"; b.dataset.focus = key;
    b.addEventListener("click", action); return b;
  };
  const dialog = el("dialog", "", null, "ps-spatial-editor");
  let overlapMenu = null;
  function closeOverlapMenu(focus = false) {
    overlapMenu?.remove(); overlapMenu = null;
    if (focus) canvas.focus({preventScroll: true});
  }
  function chooseOverlap({elements, clientX, clientY}) {
    closeOverlapMenu();
    if (!elements.length) return;
    overlapMenu = el("div", "", dialog, "ps-spatial-overlap-menu");
    overlapMenu.setAttribute("role", "menu"); overlapMenu.setAttribute("aria-label", "Segments under pointer");
    el("p", "Select segment · foreground first", overlapMenu, "ps-spatial-muted");
    const choices = elements.map(e => {
      const b = button(`${e.type}: ${label(e)}`, () => {closeOverlapMenu(); selectSegment(e.id);}, overlapMenu, `overlap-${e.id}`);
      b.setAttribute("role", "menuitemradio"); b.setAttribute("aria-checked", String(e.id === selected)); return b;
    });
    const bounds = dialog.getBoundingClientRect();
    overlapMenu.style.left = `${Math.max(8, Math.min(clientX - bounds.left + 8, bounds.width - overlapMenu.offsetWidth - 8))}px`;
    overlapMenu.style.top = `${Math.max(8, Math.min(clientY - bounds.top + 8, bounds.height - overlapMenu.offsetHeight - 8))}px`;
    overlapMenu.addEventListener("keydown", event => {
      if (["Escape", "Tab"].includes(event.key)) {event.preventDefault(); event.stopPropagation(); closeOverlapMenu(true);}
      else if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        const index = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 : (choices.indexOf(ownerDocument.activeElement) + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
        choices[index].focus();
      }
    });
    choices.find(b => b.getAttribute("aria-checked") === "true")?.focus();
    if (!overlapMenu.contains(ownerDocument.activeElement)) choices[0].focus();
  }
  dialog.addEventListener("pointerdown", event => {if (overlapMenu && !overlapMenu.contains(event.target)) closeOverlapMenu();}, true);
  function sizeDialog() {
    const bounds = studio?.getBoundingClientRect();
    const width = win.innerWidth, height = win.innerHeight;
    const visible = bounds && bounds.width > 0 && bounds.height > 0;
    const w = Math.max(1, Math.min(visible ? bounds.width - 48 : 1840, width - 32));
    const h = Math.max(1, Math.min(visible ? bounds.height - 48 : height * .94, height - 32));
    dialog.style.setProperty("--spatial-dialog-width", `${w}px`);
    dialog.style.setProperty("--spatial-dialog-height", `${h}px`);
    dialog.style.setProperty("--spatial-dialog-left", `${visible ? Math.max(w / 2 + 16, Math.min(width - w / 2 - 16, bounds.x + bounds.width / 2)) : width / 2}px`);
    dialog.style.setProperty("--spatial-dialog-top", `${visible ? Math.max(h / 2 + 16, Math.min(height - h / 2 - 16, bounds.y + bounds.height / 2)) : height / 2}px`);
    closeOverlapMenu();
  }
  const header = el("header", "", dialog, "ps-spatial-header"), heading = el("div", "", header);
  const title = el("h2", references ? SCENE_EDITOR_LABEL : "Layout and control maps", heading);
  title.id = `spatial-title-${Date.now()}`; dialog.setAttribute("aria-labelledby", title.id);
  dialog.classList.toggle("ps-scene-editor", Boolean(references));
  const headerActions = el("div", "", header, "ps-spatial-toolbar");
  const maximize = button("Maximize", () => {
    dialog.classList.toggle("is-maximized");
    maximize.textContent = dialog.classList.contains("is-maximized") ? "Restore size" : "Maximize";
    maximize.setAttribute("aria-pressed", String(dialog.classList.contains("is-maximized")));
  }, headerActions);
  maximize.setAttribute("aria-pressed", "false");
  const more = el("details", "", headerActions, "ps-spatial-more"); el("summary", "More", more);
  const menu = el("div", "", more, "ps-spatial-menu");
  dialog.addEventListener("pointerdown", event => {if (!more.contains(event.target)) more.open = false;});
  more.addEventListener("keydown", event => {
    if (event.key === "Escape" && more.open) {
      event.preventDefault(); event.stopPropagation(); more.open = false; more.querySelector("summary").focus();
    }
  });
  if (references) {
    const key = "promptstudio.scene.presets.v1";
    const presets = () => JSON.parse(win.localStorage.getItem(key) || "[]");
    const list = el("select","",menu); list.setAttribute("aria-label","Saved scenes");
    function reload() {
      list.replaceChildren(); el("option","Saved scenes on this browser",list).value="";
      for (const p of presets()) el("option",p.name,list).value=p.id;
    }
    try {reload();} catch {list.disabled=true;}
    const name=el("input","",menu); name.placeholder="New preset name"; name.maxLength=80; name.setAttribute("aria-label","Scene preset name");
    button("Save scene preset",()=>{
      try {
        if (!name.value.trim()) throw Error("Enter a preset name.");
        const items=presets(), id=crypto.randomUUID();
        if (items.some(p=>p.name===name.value.trim())) throw Error("Choose a different preset name.");
        items.push({id,name:name.value.trim(),scene:portableScene()});
        win.localStorage.setItem(key,JSON.stringify(items)); reload(); list.value=id; name.value="";
        status.textContent="Scene preset saved on this browser.";
      } catch(error){status.textContent=error.message;}
    },menu);
    button("Load preset",()=>{
      const preset=presets().find(p=>p.id===list.value); if(!preset)return;
      update(()=>{draft=normalizeSpatialInput(preset.scene);setSelection(draft.elements[0]?.id || "");mode=layout?"layout":"maps";});
      more.open=false;
    },menu);
    button("Delete preset",()=>{
      if(list.value && win.confirm("Delete the selected scene preset?")){
        win.localStorage.setItem(key,JSON.stringify(presets().filter(p=>p.id!==list.value)));reload();
      }
    },menu);
  }
  button("Export layout", () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(portableScene(), null, 2)], {type: "application/json"}));
    const a = el("a"); a.href = url; a.download = "studio-layout.json"; a.click();
    win.setTimeout(() => URL.revokeObjectURL(url), 1000); more.open = false;
  }, menu);
  const importInput = el("input", "", menu); importInput.type = "file"; importInput.accept = ".json"; importInput.hidden = true;
  importInput.setAttribute("aria-label", "Import layout");
  button("Import layout", () => importInput.click(), menu);
  importInput.addEventListener("change", async () => {
    const file = importInput.files[0]; if (!file || busy) return;
    setBusy(true, "Importing layout…");
    try {
      if (file.size > 1024 * 1024) throw new Error("Layout file is too large.");
      const next = normalizeSpatialInput(JSON.parse(await file.text()));
      delete next.wholeImagePose; delete next.sceneMask;
      update(() => {draft = next; setSelection(draft.elements[0]?.id || "");});
      status.textContent = "Layout imported. Apply changes to save.";
    } catch (error) {status.textContent = error.message;}
    finally {setBusy(false); importInput.value = ""; more.open = false;}
  });
  button("Reset to workflow", () => {update(() => {draft = normalizeSpatialInput(defaults); setSelection(draft.elements[0]?.id || "");}); more.open = false;}, menu);
  el("p", "Canvas: click the frontmost segment; Shift+click toggles selection. Delete · Ctrl+D · arrows / Shift+arrows act on the selection. Alt+click cycles overlaps; right-click lists them. Undo: Ctrl+Z. Redo: Ctrl+Shift+Z. Space + drag to pan.", menu, "ps-spatial-muted");
  const topbar = el("div", "", dialog, "ps-spatial-topbar");
  const tabs = el("div", "", topbar, "ps-spatial-toolbar"); tabs.setAttribute("role", "tablist"); tabs.setAttribute("aria-label", "Editor mode");
  const tabButtons = [];
  for (const [key, name, available] of [["references","References",references],["layout", references ? "Scene" : "Layout", layout], ["maps", "Control maps", slots.length || scene?.pose]]) {
    if (!available) continue;
    const b = button(name, () => {mode = key; dialog.dataset.sheet = ""; expandedField = ""; render();}, tabs);
    b.setAttribute("role", "tab"); b.id = `${title.id}-${key}`; b.dataset.mode = key; tabButtons.push(b);
    b.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const index = event.key === "Home" ? 0 : event.key === "End" ? tabButtons.length - 1 : (tabButtons.indexOf(b) + (event.key === "ArrowRight" ? 1 : -1) + tabButtons.length) % tabButtons.length;
      tabButtons[index].click(); tabButtons[index].focus();
    });
  }
  const historyTools = el("div", "", topbar, "ps-spatial-toolbar");
  const undo = button("Undo", () => history(false), historyTools), redo = button("Redo", () => history(true), historyTools);
  if (references) {
    historyTools.classList.add("ps-scene-history");
    for (const [control, icon] of [[undo,"↶"],[redo,"↷"]]) {
      control.title = control.textContent;
      control.setAttribute("aria-label",control.title);
      control.dataset.icon = icon;
    }
  }
  const panelTools = el("div", "", topbar, "ps-spatial-toolbar ps-spatial-panel-tools");
  const listToggle = button("Segments", () => togglePanel("list"), panelTools);
  const propertiesToggle = button("Properties", () => togglePanel("properties"), panelTools);
  const work = el("div", "", dialog, "ps-spatial-workspace");
  const refs = el("div", "", work, "ps-scene-references ps-reference-dialog");
  const refBody = el("div", "", refs, "ps-reference-body");
  work.id = `${title.id}-workspace`; work.setAttribute("role", "tabpanel");
  tabButtons.forEach(b => b.setAttribute("aria-controls", work.id));
  const left = el("aside", "", work, "ps-spatial-segments"); left.setAttribute("aria-label", "Segments and maps");
  const resetListWidth = splitter("list", "Resize segment panel");
  const center = el("section", "", work, "ps-spatial-center");
  const canvasTools = el("div", "", center, "ps-spatial-toolbar ps-spatial-canvas-tools");
  const viewport = el("div", "", center, "ps-spatial-viewport");
  const canvas = el("div", "", viewport, "ps-spatial-canvas");
  canvas.tabIndex = 0; canvas.setAttribute("role", "group");
  canvas.setAttribute("aria-label", "Layout canvas. Select or draw segments; Delete removes selection; arrow keys move selection.");
  const hint = el("p", "", center, "ps-spatial-canvas-hint");
  const resetPropertiesWidth = splitter("properties", "Resize properties panel");
  const inspector = el("aside", "", work, "ps-spatial-inspector"); inspector.setAttribute("aria-label", "Segment properties");
  // Source changes must not remount a draft or interrupt an open child editor.
  let keepSource;
  if (references?.source && references.sourceChanged) {
    const notice = el("div", "", dialog, "ps-spatial-warning ps-scene-source-change");
    notice.hidden = true;
    el("span","Edit source changed. Masks and targets still use the original image.",notice).setAttribute("role","status");
    const label = el("label","Keep original on Apply",notice,"ps-spatial-field");
    keepSource = el("input","",label); keepSource.type="checkbox";
    references.updateSourceNotice = () => {
      notice.hidden = !references.sourceChanged();
      if (notice.hidden) keepSource.checked = false;
    };
  }
  const footer = el("footer", "", dialog, "ps-spatial-footer");
  const feedback = el("div", "", footer, "ps-spatial-feedback");
  const dirty = el("span", "", feedback), status = el("span", "", feedback); status.setAttribute("role", "status");
  const footerActions = el("div", "", footer, "ps-spatial-toolbar");
  const recovery = sceneRecovery(win, profile, references, initial, () => ({
    ...snapshot(), mode, mapKey, backgroundKey, zoom, pan, opacity,
  }));
  const close = () => {
    if (busy) return;
    recovery?.finish(true);
    dialog.close();
  };
  dialog.addEventListener("close", () => {
    recovery?.finish(false);
    resizeObserver.disconnect(); studioObserver.disconnect();
    win.removeEventListener("resize", sizeDialog);
    cleanups.forEach(cleanup => cleanup()); unbindCanvas();
    dialog.remove(); opener?.focus?.();
  }, {once:true});
  const resetButton = references && button("Reset scene", resetScene, footerActions);
  if (resetButton) {
    resetButton.className = "ps-scene-reset";
    resetButton.title = "Clear references and restore scene defaults. Apply changes to save.";
  }
  const cancelButton = button("Cancel", close, footerActions);
  if (recovery) cancelButton.title = "Discard unapplied changes";
  const apply = button("Apply changes", () => {
    try {
      if (references?.loading()) throw Error("Wait for the reference upload to finish.");
      if (posed().length > 20) throw Error("Use up to 20 posed characters.");
      if (scene?.structure && draft.enabled && draft.poseStrength && posed().length) {
        if (references?.entries().some(r=>isStructureReference(r) && (r.guide?.strength ?? .8)>0)) throw Error("Disable the reference guide or set scene pose strength to zero.");
        if (profile.kind==="edit" && !manualMask) reviewedSceneMask(draft,profile,references?.source);
      }
      references?.updateSourceNotice?.();
      save(normalizeSpatialInput({...draft, contract: spatialContractKey(profile)}), keepSource?.checked, draft.poseFilter, draft.poseProjects); close();
    }
    catch (error) {status.textContent = error.message;}
  }, footerActions); apply.className = "ps-spatial-primary";

  function snapshot() {
    return {draft: structuredClone(draft), selected, selectedIds: [...selectedIds], refs:references?.snapshot(), expanded:references?.expanded()};
  }
  function resetScene() {
    if (references.loading()) {
      status.textContent = "Wait for the reference upload to finish.";
      return;
    }
    const before = snapshot();
    draft = normalizeEditorScene({...defaults, contract: spatialContractKey(profile)});
    resolveAttachments(draft.elements, size);
    setSelection(draft.elements[0]?.id || "");
    references.reset();
    if (JSON.stringify([before.draft, before.refs]) !== JSON.stringify([draft, references.snapshot()])) checkpoint(before);
    ({mode, tool, backgroundKey, mapKey, opacity, zoom, pan, expandedField, draggedId} = defaultView());
    if (keepSource) keepSource.checked = false;
    more.open = false;
    for (const control of menu.querySelectorAll("input, select")) control.value = "";
    dialog.dataset.sheet = "";
    dialog.classList.remove("hide-list", "show-list", "hide-properties", "show-properties");
    if (dialog.classList.contains("is-maximized")) maximize.click();
    resetListWidth(); resetPropertiesWidth();
    refs.scrollTop = left.scrollTop = inspector.scrollTop = canvasTools.scrollLeft = 0;
    status.textContent = "";
    render();
  }
  const recoveredMessage = "Draft recovered. Undo restores the applied scene.";
  function checkpoint(before = snapshot()) {
    if (status.textContent === recoveredMessage) status.textContent = "";
    past.push(before); if (past.length > 50) past.shift(); future = [];
  }
  function update(action) {
    const before = snapshot(); action(); draft = normalizeEditorScene(draft);
    resolveAttachments(draft.elements,size,before.draft.elements);
    if (JSON.stringify(before.draft) !== JSON.stringify(draft)) checkpoint(before);
    render();
  }
  function history(forward) {
    if (busy) return;
    const source = forward ? future : past, target = forward ? past : future;
    if (!source.length) return;
    if (references?.loading()) return;
    status.textContent = "";
    target.push(snapshot()); const saved=source.pop();
    ({draft, selected, selectedIds} = saved);
    references?.restore(saved.refs);
    references?.expand(saved.expanded);
    render();
  }
  function label(e) {return (e.type === "text" ? e.text : e.description).trim().slice(0, 80) || `Untitled ${e.type}`;}
  function signature() {return JSON.stringify(draft.elements.map(e => [e.id, e.x, e.y, e.width, e.height]));}
  function sync() {
    undo.disabled = busy || !past.length; redo.disabled = busy || !future.length;
    const stale = Object.values(draft.guides).some(g => g.layoutSignature && g.layoutSignature !== signature());
    const changed = JSON.stringify([draft,references?.snapshot()]) !== initial;
    recovery?.sync(changed);
    dirty.textContent = (changed ? "Unapplied changes" : "No unapplied changes") + (stale ? " · Layout changed: regenerate color map" : "");
    for (const box of canvas.querySelectorAll(".ps-spatial-box")) {
      const e = draft.elements.find(e => e.id === box.dataset.id);
      if (e) {
        const caption = box.querySelector(".ps-spatial-box-label"), text = label(e);
        if (caption.textContent !== text) caption.textContent = text;
        for (const [key, value] of Object.entries({left: `${e.x * 100}%`, top: `${e.y * 100}%`, width: `${e.width * 100}%`, height: `${e.height * 100}%`})) {
          if (box.style[key] !== value) box.style[key] = value;
        }
      }
    }
    for (const row of left.querySelectorAll("[data-segment]")) {
      const e = draft.elements.find(e => e.id === row.dataset.segment);
      if (e) {
        const caption = row.querySelector(".ps-spatial-segment-name"), text = label(e);
        if (caption.textContent !== text) caption.textContent = text;
      }
    }
    const current = draft.elements.find(e => e.id === selected);
    current?.palette.forEach((color, index) => {
      for (const name of [`Color ${index + 1}`, `Hex ${index + 1}`]) {
        const input = inspector.querySelector(`[aria-label="${name}"]`);
        if (input && input !== ownerDocument.activeElement) input.value = color;
      }
    });
  }
  function setBusy(next, message) {
    busy = next; work.inert = next; topbar.inert = next; menu.inert = next;
    work.setAttribute("aria-busy", String(next));
    if (resetButton) resetButton.disabled = next;
    apply.disabled = next; cancelButton.disabled = next; if (message) status.textContent = message;
    if (next) sync(); else render();
  }
  function togglePanel(name) {
    if (win.matchMedia("(max-width: 760px)").matches) dialog.dataset.sheet = dialog.dataset.sheet === name ? "" : name;
    else {
      const visible = win.getComputedStyle(name === "list" ? left : inspector).display !== "none";
      dialog.classList.toggle(`hide-${name}`, visible); dialog.classList.toggle(`show-${name}`, !visible);
    }
    syncPanels();
    for (const input of inspector.querySelectorAll("textarea")) grow(input);
  }
  function syncPanels() {
    const narrow = win.matchMedia("(max-width: 760px)").matches;
    center.inert = narrow && ["list", "properties"].includes(dialog.dataset.sheet);
    listToggle.setAttribute("aria-pressed", String(narrow ? dialog.dataset.sheet === "list" : win.getComputedStyle(left).display !== "none"));
    propertiesToggle.setAttribute("aria-pressed", String(narrow ? dialog.dataset.sheet === "properties" : win.getComputedStyle(inspector).display !== "none"));
  }
  function splitter(name, labelText) {
    const bar = el("div", "", work, `ps-spatial-splitter ps-spatial-splitter-${name}`);
    bar.tabIndex = 0; bar.setAttribute("role", "separator"); bar.setAttribute("aria-label", labelText); bar.setAttribute("aria-orientation", "vertical");
    const min = name === "list" ? 180 : 300, max = name === "list" ? 340 : 580;
    const defaultWidth = name === "list" ? 220 : 380;
    let width = defaultWidth, resizeFrame = 0, pendingWidth = width;
    cleanups.push(() => {if (resizeFrame) win.cancelAnimationFrame(resizeFrame);});
    bar.setAttribute("aria-valuemin", String(min)); bar.setAttribute("aria-valuemax", String(max)); bar.setAttribute("aria-valuenow", String(width));
    const resize = next => {width = Math.max(min, Math.min(max, next)); dialog.style.setProperty(`--spatial-${name}-width`, `${width}px`); bar.setAttribute("aria-valuenow", String(width));};
    bar.addEventListener("keydown", event => {if (["ArrowLeft", "ArrowRight"].includes(event.key)) {event.preventDefault(); resize(width + (event.key === "ArrowRight" ? 20 : -20) * (name === "list" ? 1 : -1));}});
    bar.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault(); const start = event.clientX, original = width; bar.setPointerCapture(event.pointerId);
      const paintResize = () => {resizeFrame = 0; resize(pendingWidth);};
      const move = ev => {
        pendingWidth = original + (ev.clientX - start) * (name === "list" ? 1 : -1);
        if (!resizeFrame) resizeFrame = win.requestAnimationFrame(paintResize);
      };
      pendingWidth = width;
      const end = () => {
        if (resizeFrame) {win.cancelAnimationFrame(resizeFrame); paintResize();}
        bar.removeEventListener("pointermove", move); bar.removeEventListener("pointerup", end); bar.removeEventListener("pointercancel", end);
      };
      bar.addEventListener("pointermove", move); bar.addEventListener("pointerup", end); bar.addEventListener("pointercancel", end);
    });
    return () => resize(defaultWidth);
  }
  function field(labelText, type, val, action, parent, live = false) {
    const row = el("label", "", parent, "ps-spatial-field"); el("span", labelText, row);
    const input = el(type === "textarea" ? "textarea" : "input", "", row);
    if (type !== "textarea") input.type = type;
    if (type === "checkbox") input.checked = val; else input.value = val;
    input.setAttribute("aria-label", labelText); input.dataset.focus = labelText;
    if (type === "textarea") {input.rows = 7; input.maxLength = 12000; input.classList.toggle("is-expanded", expandedField === labelText);}
    let editing = false;
    input.addEventListener(live ? "input" : "change", () => {
      const next = type === "checkbox" ? input.checked : type === "number" ? input.valueAsNumber : input.value;
      if (type === "number" && !Number.isFinite(next)) return;
      if (live) {if (!editing) {checkpoint(); editing = true;} action(next); sync(); if (type === "textarea") grow(input);}
      else update(() => action(next));
    });
    input.addEventListener("blur", () => {editing = false;});
    if (type === "textarea") {
      const expand = button(expandedField === labelText ? "Shrink editor" : "Expand editor", () => {
        expandedField = expandedField === labelText ? "" : labelText; input.classList.toggle("is-expanded", expandedField === labelText);
        expand.textContent = expandedField === labelText ? "Shrink editor" : "Expand editor"; grow(input); input.focus();
      }, row, `expand-${labelText}`); expand.className = "ps-spatial-text-action";
    }
    return input;
  }
  function grow(input) {input.style.height = "auto"; input.style.height = `${input.scrollHeight + 2}px`;}
  function select(labelText, options, val, action, parent, viewOnly = false) {
    const row = el("label", "", parent, "ps-spatial-field"); el("span", labelText, row);
    const input = el("select", "", row); input.setAttribute("aria-label", labelText); input.dataset.focus = labelText;
    for (const [value, name] of options) {const option = el("option", name, input); option.value = value;}
    input.value = val;
    input.addEventListener("change", () => viewOnly ? (action(input.value), render()) : update(() => action(input.value)));
    return input;
  }
  function setSelection(id, toggle = false, retain = false) {
    if (toggle) selectedIds = selectedIds.includes(id) ? selectedIds.filter(value => value !== id) : [...selectedIds, id];
    else if (!retain || !selectedIds.includes(id)) selectedIds = id ? [id] : [];
    selected = selectedIds.includes(id) ? id : selectedIds.at(-1) || "";
  }
  function selection() {return draft.elements.filter(e => selectedIds.includes(e.id));}
  function selectSegment(id, toggle = false) {
    setSelection(id, toggle); expandedField = ""; tool = "select";
    if (win.matchMedia("(max-width: 760px)").matches) dialog.dataset.sheet = "properties";
    refreshSelection(); renderCanvasTools(); canvas.dataset.tool = tool; updateCanvasHint(); canvas.focus({preventScroll: true});
  }
  function addHandles(box) {
    for (const edge of ["n", "ne", "e", "se", "s", "sw", "w", "nw"]) {
      const handle = el("span", "", box, `ps-spatial-resize ps-spatial-resize-${edge}`); handle.dataset.edge = edge;
    }
  }
  function refreshSelection() {
    closeOverlapMenu();
    for (const box of canvas.querySelectorAll(".ps-spatial-box")) {
      const active = selectedIds.includes(box.dataset.id);
      box.classList.toggle("selected", active);
      if (!active || selectedIds.length > 1) box.querySelectorAll(".ps-spatial-resize").forEach(handle => handle.remove());
      else if (draft.enabled && !box.querySelector(".ps-spatial-resize")) addHandles(box);
    }
    for (const row of left.querySelectorAll("[data-segment]")) row.setAttribute("aria-pressed", String(selectedIds.includes(row.dataset.segment)));
    renderInspector();
    for (const input of inspector.querySelectorAll("textarea")) grow(input);
    syncPanels();
  }
  function finishGesture(before, changed) {
    if (changed) {resolveAttachments(draft.elements,size,before.draft.elements); checkpoint(before);}
    // Geometry is already clamped by the gesture handler. Preserve the objects
    // captured by inspector listeners instead of normalizing/replacing the tree.
    const e = draft.elements.find(e => e.id === selected);
    if (e) for (const key of ["x", "y", "width", "height"]) {
      const input = inspector.querySelector(`[aria-label="${key} (%)"]`);
      if (input) input.value = String(Math.round(e[key] * 1000) / 10);
    }
    sync(); canvas.focus({preventScroll: true});
  }
  function add(type) {
    if (!draft.enabled || draft.elements.length >= 64) return;
    update(() => {const e = {id: crypto.randomUUID(), type, x: .1, y: .1, width: .35, height: type==="character" && references ? .75 : .2, description: "", text: "", palette: []}; draft.elements.push(e); setSelection(e.id);});
    if (win.matchMedia("(max-width: 760px)").matches) {dialog.dataset.sheet = "properties"; syncPanels();}
    inspector.querySelector("textarea")?.focus();
  }
  function remove() {
    if (!selected || !draft.enabled) return;
    update(() => {const index = draft.elements.findIndex(e => e.id === selected); draft.elements = draft.elements.filter(e => !selectedIds.includes(e.id)); setSelection(draft.elements[Math.min(index, draft.elements.length - 1)]?.id || "");});
  }
  function duplicate() {
    const items = selection();
    if (!items.length || !draft.enabled || draft.elements.length + items.length > 64) return;
    update(() => {
      const dx = Math.min(.02, ...items.map(e => 1 - e.width - e.x)), dy = Math.min(.02, ...items.map(e => 1 - e.height - e.y));
      const copies = items.map(e => ({...structuredClone(e), id: crypto.randomUUID(), x: e.x + dx, y: e.y + dy}));
      copies.forEach((copy, i) => {
        const project = draft.poseProjects?.[items[i].id];
        if (project?.schemaVersion === 1) draft.poseProjects[copy.id] = structuredClone(project);
      });
      for (const copy of copies) {
        if (!copy.attachment) continue;
        const index = items.findIndex(item => item.id === copy.attachment.parent);
        if (index >= 0) copy.attachment.parent = copies[index].id;
        else delete copy.attachment;
      }
      draft.elements.push(...copies); selectedIds = copies.map(e => e.id); selected = selectedIds.at(-1);
    });
  }
  function reorderSelection(delta) {
    update(() => {
      const items = delta > 0 ? [...draft.elements].reverse() : [...draft.elements];
      for (const e of items.filter(e => selectedIds.includes(e.id))) {
        const from = draft.elements.indexOf(e), to = from + delta;
        if (to >= 0 && to < draft.elements.length && !selectedIds.includes(draft.elements[to].id)) {
          [draft.elements[from], draft.elements[to]] = [draft.elements[to], draft.elements[from]];
        }
      }
    });
  }
  function reorder(id, target) {
    update(() => {const from = draft.elements.findIndex(e => e.id === id); if (from < 0 || target < 0 || target >= draft.elements.length || !draft.enabled) return; const [item] = draft.elements.splice(from, 1); draft.elements.splice(target, 0, item);});
  }

  function showScene() {
    mode="layout"; tool="select"; dialog.dataset.sheet=""; render();
  }
  function editCharacter(e) {
    const ratio = Math.min(8,Math.max(.125,e.width*size.width/(e.height*size.height)));
    const data=e.pose || defaultPose(Math.round(1024*Math.min(1,ratio)), Math.round(1024*Math.min(1,1/ratio)));
    openPoseEditor({doc:ownerDocument,data,single:true,imageUrl,fetchApi,project:draft.poseProjects?.[e.id],signal:abort.signal,
      valid:()=>dialog.open && draft.elements.includes(e),
      apply:({data,project})=>update(()=>{
        e.pose=data;
        draft.poseProjects={...draft.poseProjects,[e.id]:project};
      })});
  }
  function transferGuide(entry) {
    if (!scene?.structure || !isStructureReference(entry)) return;
    if (entry.use === "structure") {
      draft.sources.push({id:entry.id,image:entry.pose?.sourceImage || entry.image});
    }
    references.releaseGuide(entry);
  }
  async function extract(entry, {fromMap = false, addSource = false} = {}) {
    if(busy)return;
    setBusy(true,"Preparing editable pose…");
    try {
      const {data, skipped, detections} = entry.pose?.data ? entry.pose : await previewStructureGuide({
        ...entry,guide:{type:"pose",input:"photo",fit:"fit"},targeting:{reference:entry.targeting?.reference},
      },fetchApi,size,abort.signal,true,poseThreshold(draft));
      if(!dialog.open)return;
      const crops = [];
      const {items,candidates} = detections
        ? detectedCharacters(detections,size.width,size.height,entry.id,draft.elements.length)
        : {items:charactersFromPose(data,size.width,size.height,entry.id,(i,...crop)=>{crops[i]=crop;})};
      const projects = cropProjects(entry.pose,crops);
      if(items.length+posed().length>20 || items.length+draft.elements.length>64)throw Error("Too many characters in this scene.");
      if (scene.structure && entry.use === "structure" && draft.sources.length >= 64) throw Error("Remove a scene source before moving this guide.");
      update(()=>{
        draft.enabled=true;draft.elements.push(...items);setSelection(items[0].id);
        projects.forEach((project, i) => {
          if (project) {
            (draft.poseProjects ||= {})[items[i].id] = project;
          }
        });
        trackDetections(draft,candidates);
        if (addSource) draft.sources.push(entry);
        transferGuide(entry);
      });
      if (!fromMap) showScene();
      const added = items.length === 1 ? "1 pose added." : items.length+" poses added.";
      const detail = skipped ? "Skipped "+skipped+" small or empty "+(skipped === 1 ? "detection." : "detections.")
        : fromMap ? "Open Scene to edit joints." : "Select a character to edit its joints.";
      status.textContent = added+" "+detail;
    }catch(error){status.textContent=error.message;}
    finally{setBusy(false);}
  }
  function assist(task, entry) {
    if (busy || references.loading()) {status.textContent="Wait for the upload to finish.";return;}
    const before = JSON.stringify(snapshot());
    const moveGuide = task==="photo" && scene?.structure && isStructureReference(entry);
    openSceneAssist({task, entry, draft, selected, selectedIds, size, fetchApi, imageUrl,
      analysisSettings:references.analysisSettings, imageReferenceWithDimensions:references.imageReferenceWithDimensions,
      allowPose:scene?.pose || scene?.mask, structureOnly:scene?.structure, moveGuide,
      signal:abort.signal, doc:ownerDocument, el, button, drawBoxes,
      accept(proposal) {
        if (!dialog.open || references.loading() || JSON.stringify(snapshot())!==before) {
          throw Error("The scene changed. Close this preview and try again.");
        }
        const transfer = moveGuide && proposal.elements.some(e=>proposal.changed.has(e.id) && e.pose);
        if (transfer && entry.use==="structure" && draft.sources.length>=64) throw Error("Remove a scene source before moving this guide.");
        checkpoint();
        if (transfer) transferGuide(entry);
        draft.elements=proposal.elements;
        trackDetections(draft,proposal.candidates);
        draft=normalizeEditorScene(draft);
        selectedIds=draft.elements.filter(e=>proposal.changed.has(e.id)).map(e=>e.id);
        selected=selectedIds.at(-1) || "";
        if(task==="photo") backgroundKey="source:"+entry.id;
        showScene();
        status.textContent="Updated draft. Undo or apply changes.";
        canvas.focus();
      }});
  }
  function linkSource(entry, parent) {
    const controls=el("div","",parent,"ps-spatial-toolbar");
    if(layout && references.analysisSettings && !entry.pose) button("Build from photo",()=>assist("photo",entry),controls).disabled=!draft.enabled;
    if (scene?.pose || scene?.mask) button(entry.pose?"Move pose to scene":"Extract pose into scene",()=>extract(entry),controls);
    if(layout) {
      button("Add to scene",()=>{if(draft.elements.length>=64)return;
        const id=crypto.randomUUID(), r=entry.targeting?.reference || {};
        update(()=>{draft.enabled=true;draft.elements.push({id,type:"character",referenceId:entry.id,
          x:r.x??.25,y:r.y??.1,width:r.width??.5,height:r.height??.8,description:entry.instruction || ""});setSelection(id);});
        showScene();
      },controls);
      const linked=draft.elements.filter(e=>e.referenceId===entry.id);
      if(linked.length)button("Show linked · "+linked.length,()=>{setSelection(linked[0].id);showScene();},controls);
    }
    for (const slot of slots) {
      button("Use as "+slot.key+" map",()=>{
        mode="maps";mapKey=slot.key;setMap(slot, entry.image);
      },controls);
    }
  }
  async function addSources(files) {
    if (busy || !files?.length) return;
    setBusy(true,"Uploading scene sources…");
    try {
      if (draft.sources.length+files.length>64) throw Error("Use up to 64 scene sources.");
      const items=[];
      for (const file of files) {
        if (!file.type.startsWith("image/") || !file.size || file.size>20*1024*1024) throw Error("Choose images smaller than 20 MB.");
        items.push({id:crypto.randomUUID(),image:await upload(file)});
      }
      update(()=>draft.sources.push(...items));status.textContent="Scene sources added.";
    } catch (error) {status.textContent=error.message;}
    finally {setBusy(false);}
  }
  function recentButton(parent) {
    if (!references?.generationChat) return;
    const slot = mode === "maps" && slots.find(s => s.key === mapKey);
    const kind = slot && (draft.guides[slot.key]?.kind || slot.kinds[0]);
    const hint = mode !== "maps" ? undefined : !slot ? "Choose an image to extract editable poses."
      : kind === "depth" ? "Choose a photo for depth extraction." : "Choose an image to use as the color map.";
    button("Recent generations",()=>pickRecentGeneration({
      doc:ownerDocument,references,imageUrl,signal:abort.signal,el,button,hint,
      select(image) {
        if (!dialog.open || busy) return;
        if (slot) {
          setMap(slot, image, {kind, input:kind === "depth" ? "photo" : "prepared"});
          status.textContent = kind === "depth" ? "Depth will be extracted from this photo." : "Color map set.";
          return;
        }
        const existing = draft.sources.find(s=>choiceMediaKey(s.image)===choiceMediaKey(image));
        if (!existing && draft.sources.length>=64) {status.textContent="Remove a scene source first.";return;}
        const source = existing || {id:crypto.randomUUID(),image};
        if (mode === "maps") return extract(source, {fromMap:true, addSource:!existing});
        backgroundKey = "source:"+source.id;
        if (existing) render();
        else update(()=>draft.sources.push(source));
        status.textContent = mode==="layout" ? "Background set. Open References for pose and photo tools." : "Scene source ready.";
        if (mode==="layout") canvas.focus();
        else {
          const row = [...refBody.querySelectorAll(".ps-scene-source")].find(node=>node.dataset.sourceId===source.id);
          row?.querySelector("button")?.focus({preventScroll:true});
          row?.scrollIntoView({block:"nearest"});
        }
      },
    }),parent).disabled = busy || references.loading();
  }
  function renderSources(){
    recentButton(refBody);
    const area=el(references.primary ? "details" : "section","",refBody,"ps-scene-sources");
    if (references.primary) {
      el("summary","Scene sources · "+draft.sources.length,area);
      area.open = Boolean(draft.sources.length);
    } else el("h3","Scene sources",area);
    el("p","Use photos for poses or maps. Sources alone do not condition appearance.",area,"ps-spatial-muted");
    const file=el("input","",area);file.type="file";file.accept="image/*";file.hidden=true;file.multiple=true;
    file.setAttribute("aria-label","Upload scene sources");file.onchange=()=>addSources(file.files);
    button("+ Add photos · Drop or paste",()=>file.click(),area).className="ps-reference-add";
    area.ondragover=event=>event.preventDefault();
    area.ondrop=event=>{event.preventDefault();event.stopPropagation();addSources(event.dataTransfer.files);};
    area.onpaste=event=>{if(event.clipboardData.files.length){event.preventDefault();event.stopPropagation();addSources(event.clipboardData.files);}};
    const entries=references.primary ? draft.sources : sourceList();
    for (const entry of entries) {
      const row=el("div","",area,"ps-scene-source"), img=el("img","",row);
      row.dataset.sourceId=entry.id;
      img.src=imageUrl(entry.image);img.alt=entry.image.filename;
      const fields=el("div","",row);el("strong",entry.image.filename,fields);
      linkSource(entry,fields);
      if(draft.sources.includes(entry))button("Remove source",()=>update(()=>{
        draft.sources=draft.sources.filter(s=>s.id!==entry.id);
        for(const e of draft.elements)if(e.referenceId===entry.id)delete e.referenceId;
        if (draft.poseFilter) draft.poseFilter.candidates = draft.poseFilter.candidates.filter(c=>c.hidden?.referenceId!==entry.id);
      }),fields);
    }
  }
  function drawPeople(parent, pose, overlay=false) {
    const surface=el("canvas","",parent,"ps-scene-skeleton");
    surface.width=pose.canvas_width;surface.height=pose.canvas_height;
    renderPose(surface.getContext("2d"),pose,overlay);
    surface.setAttribute("aria-label",overlay?"Character pose":"Combined pose guide");
  }
  // Rendering helpers below only replace panels, never a field while typing.
  function renderList() {
    left.replaceChildren(); el("h3", mode === "layout" ? "Segments" : "Map inputs", left);
    if (mode === "maps") {
      if (scene?.pose) {
        const b=button("Pose guide · "+posed().length,()=>{mapKey=poseSlot;dialog.dataset.sheet="properties";render();},left,"pose-map");
        b.className="ps-spatial-map-row";b.setAttribute("aria-pressed",String(mapKey===poseSlot));
      }
      for (const slot of slots) {
        const b = button("", () => {
          mapKey = slot.key;
          if (win.matchMedia("(max-width: 760px)").matches) dialog.dataset.sheet = "properties";
          render();
        }, left, `map-${slot.key}`);
        b.className = "ps-spatial-map-row"; b.setAttribute("aria-pressed", String(mapKey === slot.key));
        if (draft.guides[slot.key]) {
          const img = el("img", "", b, "ps-spatial-map-thumb"); img.src = imageUrl(draft.guides[slot.key].image); img.alt = "";
        }
        el("span", `${slot.key} map`, b);
        el("small", draft.guides[slot.key]?.enabled ? "Enabled" : draft.guides[slot.key] ? "Disabled" : "No image", b);
      }
      return;
    }
    field(references ? "Use scene" : "Use layout", "checkbox", draft.enabled, v => {draft.enabled = v;}, left);
    const addTools = el("div", "", left, "ps-spatial-add-tools");
    for (const type of ["object", "character", "text"]) button(`Add ${type}`, () => add(type), addTools).disabled = !draft.enabled || draft.elements.length >= 64;
    if (draft.elements.length > 1) el("p", "Drag to reorder · front first", left, "ps-spatial-muted");
    const list = el("div", "", left, "ps-spatial-segment-list"); list.setAttribute("aria-label", "Segments, foreground first");
    for (const e of [...draft.elements].reverse()) {
      const b = button("", event => selectSegment(e.id, event.shiftKey), list, `segment-${e.id}`);
      b.className = "ps-spatial-segment"; b.dataset.segment = e.id; b.draggable = draft.enabled; b.setAttribute("aria-pressed", String(selectedIds.includes(e.id)));
      el("span", {object: "◇", character: "♙", text: "T"}[e.type], b, "ps-spatial-type-icon").setAttribute("aria-hidden", "true");
      const text = el("span", "", b); el("span", label(e), text, "ps-spatial-segment-name"); el("small", e.type+(e.pose?" · pose":""), text);
      b.addEventListener("dragstart", event => {draggedId = e.id; event.dataTransfer.setData("text/plain", e.id); event.dataTransfer.effectAllowed = "move";});
      b.addEventListener("dragover", event => {if (draggedId) {event.preventDefault(); event.dataTransfer.dropEffect = "move";}});
      b.addEventListener("drop", event => {event.preventDefault(); if (draggedId) reorder(draggedId, draft.elements.findIndex(x => x.id === e.id)); draggedId = "";});
      b.addEventListener("dragend", () => {draggedId = "";});
    }
    if (!draft.elements.length) el("p", "Add a segment or choose Draw and drag on the canvas.", list, "ps-spatial-empty");
  }
  function renderAttachment(e) {
    const parents = draft.elements.filter(item => item.type === "character");
    if (!parents.length) return;
    const link = e.attachment;
    const choices = parents.map((item,i) => [item.id, (i+1)+" · "+label(item)]);
    select("Attach to", [["","None"], ...choices], link?.parent || "", parent => {
      if (!parent) delete e.attachment;
      else e.attachment = {parent, joint:-1, dx:0, dy:0};
    }, inspector);
    if (!link) return;
    const parent = parents.find(item => item.id === link.parent);
    if (parent?.pose) {
      const joints = BODY_NAMES.map((name,i) => [String(i),name])
        .filter(([i]) => attachmentPoint(parent,Number(i),size));
      select("Anchor", [["-1","Box center"], ...joints], String(link.joint), joint => {
        e.attachment = {parent:parent.id,joint:Number(joint),dx:0,dy:0};
      }, inspector);
    }
    el("p","Drag the attached box to adjust its offset.",inspector,"ps-spatial-muted");
    if (link.dx || link.dy) button("Reset offset", () => update(() => {link.dx=link.dy=0;}), inspector);
    button("Detach", () => update(() => {delete e.attachment;}), inspector);
  }
  function renderInspector() {
    inspector.replaceChildren();
    if (mode === "maps") {renderMapInspector(); return;}
    const e = draft.elements.find(e => e.id === selected); el("h3", "Segment properties", inspector);
    if (!e) {el("p", "Select a segment to describe it, change its colors or set its position.", inspector, "ps-spatial-empty"); return;}
    const quickActions = el("div", "", inspector, "ps-spatial-toolbar ps-spatial-quick-actions");
    button("Duplicate", duplicate, quickActions).disabled = !draft.enabled || draft.elements.length + selectedIds.length > 64;
    const del = button("Delete", remove, quickActions); del.className = "ps-spatial-delete"; del.disabled = !draft.enabled;
    if (selectedIds.length > 1) {
      el("p", `${selectedIds.length} segments selected. Drag or use arrows to move together. Shift-click toggles selection. Select one segment to edit its properties.`, inspector, "ps-spatial-muted");
      button("Bring forward", () => reorderSelection(1), quickActions).disabled = !draft.enabled;
      button("Send backward", () => reorderSelection(-1), quickActions).disabled = !draft.enabled;
      return;
    }
    select("Element type", [["object", "Object"], ["character", "Character"], ["text", "Exact text"]], e.type, v => {e.type = v;}, inspector);
    if ((scene?.pose || scene?.mask) && e.type==="character") {
      const tools=el("div","",inspector,"ps-spatial-toolbar");
      button(e.pose?"Edit pose":"Add pose",()=>editCharacter(e),tools).disabled=!draft.enabled;
      if(e.pose)button("Detach pose",()=>update(()=>{delete e.pose;}),tools);
      if(scene.structure)el("p","This workflow uses the combined pose guide. Boxes and descriptions are editing aids.",inspector,"ps-spatial-muted");
    }
    if (scene && e.type !== "character") renderAttachment(e);
    if (references && sourceList().length) {
      select("Linked source",[["","None"],...sourceList().map((r,i)=>[r.id,(i+1)+" · "+r.image.filename])],e.referenceId||"",
        id=>{if(id)e.referenceId=id;else delete e.referenceId;},inspector);
      const source=sourceList().find(s=>s.id===e.referenceId);
      if (source) {
        const img=el("img","",inspector,"ps-scene-thumb");img.src=imageUrl(source.image);img.alt=source.image.filename;
        if (references.analysisSettings && !source.pose) button("Describe from photo",()=>assist("describe",source),inspector).disabled=!draft.enabled;
        el("p","Source link for editing. Appearance follows the workflow’s reference roles.",inspector,"ps-spatial-muted");
      }
    }
    if (e.type === "text") field("Exact text", "textarea", e.text, v => {e.text = v;}, inspector, true);
    const description = field("Description", "textarea", e.description, v => {e.description = v;}, inspector, true);
    description.placeholder = e.type === "text" ? "Describe the lettering, material and appearance…" : "Describe this segment’s subject, appearance and details…";
    el("h4", "Position and size", inspector);
    const geometry = el("div", "", inspector, "ps-spatial-geometry");
    for (const name of ["x", "y", "width", "height"]) {
      const input = field(`${name} (%)`, "number", Math.round(e[name] * 1000) / 10, v => {
        const isSize = name === "width" || name === "height";
        const other = {x: "width", y: "height", width: "x", height: "y"}[name];
        const prior = {...e};
        e[name] = Math.max(isSize ? .001 : 0, Math.min(1 - e[other], v / 100));
        resolveAttachments(draft.elements,size,[prior]);
      }, geometry, true);
      input.min = name === "width" || name === "height" ? "0.1" : "0"; input.max = "100"; input.step = "0.1";
      input.addEventListener("blur", () => {input.value = String(Math.round(e[name] * 1000) / 10);});
    }
    const align = el("div", "", inspector, "ps-spatial-toolbar");
    button("Center horizontally", () => update(() => {e.x = (1 - e.width) / 2;}), align);
    button("Center vertically", () => update(() => {e.y = (1 - e.height) / 2;}), align);
    if (scene?.mask) {
      const details = el("details","",inspector);
      el("summary","ComfyUI element ID",details);
      const id = el("input","",details);
      id.readOnly = true; id.value = e.id; id.setAttribute("aria-label","Element ID");
      id.addEventListener("focus",()=>id.select());
    }
    el("h4", "Appearance palette", inspector);
    el("p", "Desired subject colors, separate from control-map region IDs.", inspector, "ps-spatial-muted");
    const palette = el("div", "", inspector, "ps-spatial-palette");
    e.palette.forEach((color, index) => {
      const row = el("div", "", palette, "ps-spatial-color");
      field(`Color ${index + 1}`, "color", color, v => {e.palette[index] = v;}, row, true);
      const hex = field(`Hex ${index + 1}`, "text", color, v => {if (/^#[0-9a-f]{6}$/i.test(v)) {e.palette[index] = v; status.textContent = "";} else status.textContent = "Use a six-digit hex color, such as #3366aa.";}, row, true);
      hex.maxLength = 7;
      button("×", () => update(() => {e.palette.splice(index, 1);}), row, `remove-color-${index}`).setAttribute("aria-label", `Remove color ${index + 1}`);
    });
    button("Add color", () => update(() => {e.palette.push("#7cb8e8");}), palette).disabled = e.palette.length >= 5;
    const actions = el("div", "", inspector, "ps-spatial-toolbar ps-spatial-segment-actions");
    const index = draft.elements.indexOf(e);
    button("Bring forward", () => reorder(e.id, index + 1), actions).disabled = !draft.enabled || index === draft.elements.length - 1;
    button("Send backward", () => reorder(e.id, index - 1), actions).disabled = !draft.enabled || index === 0;
  }
  function setMap(slot, image, {kind = slot.kinds[0], input = "prepared", layoutSignature = ""} = {}) {
    update(() => {
      draft.guides[slot.key] = {image, kind, enabled:true, input, fit:draft.alignment, invert:false,
        ...(layoutSignature ? {layoutSignature} : {})};
    });
  }
  async function runUpload(file, slot, layoutSignature = "") {
    if (!file || busy) return;
    if (!file.type.startsWith("image/") || !file.size || file.size > 20 * 1024 * 1024) {status.textContent = "Choose an image smaller than 20 MB."; return;}
    setBusy(true, "Uploading control map…");
    try {
      const image = await upload(file);
      setMap(slot, image, {layoutSignature});
      status.textContent = "Map uploaded. Apply changes to save.";
    } catch (error) {status.textContent = error.message;}
    finally {setBusy(false);}
  }
  async function generateMap(slot) {
    if (busy) return;
    const sourceSignature = signature(), map = el("canvas");
    map.width = dimensions?.width || 1024; map.height = dimensions?.height || Math.max(16, Math.round(1024 / (aspect || 1)));
    const ctx = map.getContext("2d"); ctx.fillStyle = "#000000"; ctx.fillRect(0, 0, map.width, map.height);
    draft.elements.forEach((e, index) => {ctx.fillStyle = `hsl(${index * 137.508 % 360} 85% 55%)`; ctx.fillRect(Math.round(e.x * map.width), Math.round(e.y * map.height), Math.round(e.width * map.width), Math.round(e.height * map.height));});
    setBusy(true, "Creating color map…");
    try {
      const blob = await new Promise(resolve => map.toBlob(resolve, "image/png")); setBusy(false);
      if (!blob) throw new Error("Could not create the color map.");
      await runUpload(new File([blob], "layout-regions.png", {type: "image/png"}), {...slot, kinds: ["color"]}, sourceSignature);
    } catch (error) {setBusy(false); status.textContent = error.message;}
  }
  async function editSceneMask() {
    const source = references.source, geometry = maskGeometry(draft.elements);
    const entry = {pose:{data:combinedPose(draft.elements,size.width,size.height)},
      guide:{type:"pose",input:"prepared",fit:"fit",scope:"whole"}};
    const valid = () => dialog.open && !abort.signal.aborted && geometry === maskGeometry(draft.elements);
    setBusy(true,"Opening mask editor…");
    try {
      await openInpaintMaskEditor({doc:ownerDocument,source,mask:draft.sceneMask,imageUrl,fetchApi,signal:abort.signal,valid,
        estimate:poseMaskEstimator({entry,source,fetchApi,dimensions:()=>size,signal:abort.signal}),
        apply:mask => {
          update(()=>{draft.sceneMask={...mask,geometry};delete draft.wholeImagePose;});
          status.textContent="Mask reviewed. Apply changes to save.";
        }});
      status.textContent="";
    } catch (error) {status.textContent=error.message;}
    finally {setBusy(false);}
  }
  function renderMaskControls() {
    if (manualMask) {
      el("p","A connected ComfyUI node supplies the mask.",inspector,"ps-spatial-muted");
      return;
    }
    if (sceneMaskSupported(profile)) {
      const source = references?.source;
      const edit = button("Edit background mask",editSceneMask,inspector);
      edit.disabled = !source || !posed().length;
      let message = !source ? "Choose an edit source first." : !posed().length ? "Add a pose in Scene first." :
        "Review the original and new body positions. Include any props with the brush.";
      if (draft.sceneMask && !draft.wholeImagePose && !edit.disabled) {
        try {
          reviewedSceneMask(draft,profile,source);
          message = "Reviewed mask active. Unpainted pixels stay unchanged.";
        } catch (error) {message=error.message;}
      }
      el("p",message,inspector,"ps-spatial-muted");
      if (draft.sceneMask) button("Remove mask",()=>update(()=>{delete draft.sceneMask;}),inspector);
    }
    field("Allow whole-image pose edits without a background mask","checkbox",draft.wholeImagePose,v=>{draft.wholeImagePose=v;},inspector);
  }
  async function recoverPoseDetections() {
    if (busy) return;
    setBusy(true,"Checking recent pose results…");
    try {
      const response = await fetchApi("/history?max_items=50", {signal:abort.signal,cache:"no-store"});
      if (!response.ok) throw Error("Could not read ComfyUI history.");
      const history = await response.json();
      if (!dialog.open) return;
      const candidates = priorPoseCandidates(history, draft, size);
      const next = filterPoseSize({...draft,poseFilter:{candidates}},poseThreshold(draft));
      update(()=>Object.assign(draft,next));
      status.textContent = "Recovered detections. Lower Minimum pose size to show smaller figures.";
    } catch (error) {status.textContent=error.message;}
    finally {setBusy(false);}
  }
  function renderMapInspector() {
    if(mapKey===poseSlot){
      const guide = references?.primary && references.entries().find(isStructureReference);
      if (guide) {
        const label = guide.guide?.type || "edges";
        el("h3","Reference guide",inspector);
        el("p",label+" · strength "+(guide.guide?.strength ?? .8),inspector,"ps-spatial-muted");
        button("Edit in References",()=>{mode="references";references.expand(guide.id);render();},inspector);
        if (guide.pose) button("Move pose to scene",()=>extract(guide),inspector);
        if (guide.guide?.strength !== 0 && posed().length && draft.enabled && draft.poseStrength) {
          el("p","Only one guide can run. Set one strength to zero.",inspector,"ps-spatial-warning");
        }
      }
      el("h3","Combined pose guide",inspector);
      poseFilterControls({draft,parent:inspector,el,preview:renderCanvas,status,
        commit:next=>update(()=>Object.assign(draft,next))});
      if (!draft.poseFilter?.candidates.length && posed().some(e=>draft.sources.some(s=>s.id===e.referenceId))) {
        button("Recover prior detections",recoverPoseDetections,inspector);
      }
      el("p","All posed characters share this guide. Set strength to 0 to keep the poses without applying them.",inspector,"ps-spatial-muted");
      const strength=field("Pose strength","number",draft.poseStrength,v=>{draft.poseStrength=Math.min(1,Math.max(0,v));},inspector);
      strength.min=0;strength.max=1;strength.step=.05;
      if(scene.structure && profile.kind==="edit")renderMaskControls();
      el("p",!draft.enabled||!draft.poseStrength||!posed().length?"Pose guidance off":"Pose guidance active",inspector,"ps-spatial-muted");
      button("Edit characters",showScene,inspector);
      return;
    }
    const slot = slots.find(s => s.key === mapKey) || slots[0]; if (!slot) return;
    mapKey = slot.key; const g = draft.guides[slot.key]; el("h3", `${slot.key} map`, inspector);
    const drop = el("div", "", inspector, "ps-spatial-drop"); el("p", "Drop an image here", drop);
    const input = el("input", "", drop); input.type = "file"; input.accept = "image/png,image/jpeg,image/webp"; input.hidden = true; input.setAttribute("aria-label", `Upload ${slot.key} map`);
    button(g ? "Replace image" : "Choose image", () => input.click(), drop);
    input.addEventListener("change", () => runUpload(input.files[0], slot));
    drop.addEventListener("dragover", event => {event.preventDefault(); drop.classList.add("is-over");});
    drop.addEventListener("dragleave", () => drop.classList.remove("is-over"));
    drop.addEventListener("drop", event => {event.preventDefault(); drop.classList.remove("is-over"); runUpload(event.dataTransfer.files[0], slot);});
    if (layout && slot.kinds.includes("color")) {
      button("Create color map from layout", () => generateMap(slot), inspector).disabled = busy || !draft.enabled || !draft.elements.length;
      if (g?.layoutSignature && g.layoutSignature !== signature()) el("p", "Layout changed — regenerate this map to match the boxes.", inspector, "ps-spatial-warning");
    }
    if (g) {
      field(`Use ${slot.key} map`, "checkbox", g.enabled, v => {g.enabled = v;}, inspector);
      if (slot.kinds.length > 1) select(`${slot.key} map type`, slot.kinds.map(k => [k, k]), g.kind, v => {g.kind = v; g.input = "prepared"; g.invert = false; delete g.layoutSignature;}, inspector);
      if (g.kind === "depth") {
        select("Depth source", [["prepared", "Prepared depth map"], ["photo", "Extract from photo"]], g.input, v => {g.input = v;}, inspector);
        field("Invert depth", "checkbox", g.invert, v => {g.invert = v;}, inspector);
      }
      button(`Remove ${slot.key} map`, () => update(() => {delete draft.guides[slot.key];}), inspector);
    }
    select("Map alignment", [["fit", "Fit with padding"], ["crop", "Center crop"], ["stretch", "Stretch to canvas"]], draft.alignment, v => {draft.alignment = v; for (const guide of Object.values(draft.guides)) guide.fit = v;}, inspector);
    el("p", "Alignment applies to all maps. Match their framing. Color maps identify regions; depth uses near-white, far-black.", inspector, "ps-spatial-muted");
    if (g?.input === "photo") el("p", "Showing the source photo. Depth is extracted during generation using the optional depth extractor.", inspector, "ps-spatial-muted");
  }
  function renderCanvas(poseElements = draft.elements) {
    canvas.replaceChildren();
    const background = mode === "maps" ? draft.guides[mapKey] : canvasBackground();
    if (background) {
      const img = el("img", "", canvas, "ps-spatial-background"); img.src = imageUrl(background.image); img.alt = mode === "maps" ? `${mapKey} map preview` : ""; img.draggable = false;
      img.style.objectFit = !background.kind ? "contain" : draft.alignment === "crop" ? "cover" : draft.alignment === "stretch" ? "fill" : "contain";
      img.style.opacity = String(mode === "maps" ? 1 : opacity);
      if (background.kind === "depth" && background.invert && background.input !== "photo") img.style.filter = "invert(1)";
    }
    if (mode === "layout") drawBoxes(canvas,draft.elements,new Set(selectedIds));
    canvas.dataset.tool = mode === "maps" ? "pan" : tool;
    if(mode==="maps"&&mapKey===poseSlot&&poseElements.some(e=>e.pose))drawPeople(canvas,combinedPose(poseElements,size.width,size.height));
    else if (mode === "maps" && !background) el("div",mapKey===poseSlot?"Add a pose to a character in Scene":"Choose an image to preview this control map", canvas, "ps-spatial-canvas-empty");
    updateCanvasHint();
    sizeCanvas();
  }
  function drawBoxes(surface,elements,highlight) {
    for (const e of elements) {
      const box = el("div", "", surface, "ps-spatial-box"); box.dataset.id = e.id; box.classList.toggle("selected", highlight.has(e.id)); box.classList.toggle("is-disabled", !draft.enabled);
      Object.assign(box.style, {left: `${e.x * 100}%`, top: `${e.y * 100}%`, width: `${e.width * 100}%`, height: `${e.height * 100}%`});
      if(e.pose)drawPeople(box,e.pose,true);
      el("span", label(e), box, "ps-spatial-box-label");
      if (surface === canvas && e.id === selected && selectedIds.length === 1 && draft.enabled) addHandles(box);
    }
  }
  function updateCanvasHint() {
    hint.textContent = mode === "maps" ? "Preview uses the output framing. Disabled maps are not used for generation." : !draft.enabled ? "Layout is disabled. Enable it to use these segments." : tool === "draw" ? "Drag to draw an object. Choose its type and describe it in Properties." : "Drag to move · Shift+click to group · Right-click to pick overlapping boxes";
  }
  function sizeCanvas() {
    const width = Math.max(1, viewport.clientWidth - 48), height = Math.max(1, viewport.clientHeight - 48), ratio = aspect > 0 ? aspect : 1;
    const w = Math.min(width, height * ratio); canvas.style.width = `${w}px`; canvas.style.height = `${w / ratio}px`;
    positionCanvas();
  }
  function positionCanvas() {canvas.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;}
  function canvasBackground() {
    return draft.guides[backgroundKey] || sourceList().find(s => "source:"+s.id === backgroundKey);
  }
  function renderCanvasTools() {
    canvasTools.replaceChildren();
    if (mode === "maps") recentButton(canvasTools);
    if (mode === "layout") {
      if(references?.analysisSettings) button("Scene assist",()=>assist("edit"),canvasTools).disabled=!draft.enabled;
      recentButton(canvasTools);
      for (const [key, name] of [["select", "Select"], ["draw", "Draw"], ["pan", "Pan"]]) {
        const b = button(name, () => {tool = key; render(); canvas.focus();}, canvasTools);
        b.setAttribute("aria-pressed", String(tool === key)); b.disabled = !draft.enabled && key === "draw";
      }
      const options = [
        ...Object.keys(draft.guides).map(key => [key, key+" map"]),
        ...sourceList().map((entry,i) => ["source:"+entry.id, (i+1)+" · "+entry.image.filename]),
      ];
      if (options.length) select("Canvas background", [["", "Grid"], ...options], canvasBackground() ? backgroundKey : "", key => {backgroundKey = key;}, canvasTools, true);
      if (canvasBackground()) {
        const row = el("label", "Opacity", canvasTools, "ps-spatial-field"), slider = el("input", "", row);
        slider.type = "range"; slider.min = "0"; slider.max = "1"; slider.step = ".05"; slider.value = String(opacity); slider.setAttribute("aria-label", "Opacity");
        slider.addEventListener("input", () => {opacity = Number(slider.value); const img = canvas.querySelector("img"); if (img) img.style.opacity = String(opacity);});
      }
    }
    const zoomTools = el("div", "", canvasTools, "ps-spatial-toolbar ps-spatial-zoom");
    button("−", () => changeZoom(zoom / 1.25), zoomTools, "zoom-out").setAttribute("aria-label", "Zoom out");
    el("span", `${Math.round(zoom * 100)}%`, zoomTools);
    button("+", () => changeZoom(zoom * 1.25), zoomTools, "zoom-in").setAttribute("aria-label", "Zoom in");
    button("Fit canvas", () => {zoom = 1; pan = {x: 0, y: 0}; sizeCanvas(); renderCanvasTools();}, zoomTools);
  }
  function changeZoom(next) {zoom = Math.max(.25, Math.min(4, next)); sizeCanvas(); renderCanvasTools();}
  function render() {
    closeOverlapMenu();
    const active = ownerDocument.activeElement, focus = active?.dataset?.focus;
    const scrollLeft = left.scrollTop, scrollRight = inspector.scrollTop;
    selectedIds = selectedIds.filter(id => draft.elements.some(e => e.id === id));
    if (!selectedIds.includes(selected)) selected = selectedIds.at(-1) || "";
    for (const b of tabButtons) {b.setAttribute("aria-selected", String(b.dataset.mode === mode)); b.tabIndex = b.dataset.mode === mode ? 0 : -1;}
    work.setAttribute("aria-labelledby", `${title.id}-${mode}`); listToggle.textContent = mode === "layout" ? "Segments" : "Maps";
    for (const child of work.children) child.hidden = (child===refs) !== (mode==="references");
    panelTools.hidden=mode==="references";
    if(mode==="references"){references.render();sync();return;}
    refBody.replaceChildren();
    renderList(); renderInspector(); renderCanvasTools(); renderCanvas(); sync(); syncPanels();
    for (const input of inspector.querySelectorAll("textarea")) grow(input);
    left.scrollTop = scrollLeft; inspector.scrollTop = scrollRight;
    if (focus && active !== ownerDocument.activeElement) [...dialog.querySelectorAll("[data-focus]")].find(n => n.dataset.focus === focus)?.focus({preventScroll: true});
  }
  const unbindCanvas = bindSpatialCanvas({canvas, viewport, ownerDocument,
    getState: () => ({draft, selected, selectedIds, mode, tool, busy, pan}), snapshot,
    select: setSelection, refreshSelection, render, chooseOverlap,
    finish: finishGesture, size,
    cancel: before => {({draft, selected, selectedIds} = before); render();}, pan: next => {pan = next; positionCanvas();},
  });
  dialog.addEventListener("keydown", event => {
    if (busy || event.isComposing || event.defaultPrevented || event.target.closest("input, textarea, select, [contenteditable=true]")) return;
    const command = event.ctrlKey || event.metaKey;
    if (command && event.key.toLowerCase() === "z") {event.preventDefault(); history(event.shiftKey); return;}
    if (mode !== "layout" || !draft.enabled || !(event.target === canvas || event.target.closest(".ps-spatial-segment-list"))) return;
    if (event.key === "Delete" || event.key === "Backspace") {event.preventDefault(); remove(); canvas.focus();}
    else if (command && event.key.toLowerCase() === "d") {event.preventDefault(); duplicate(); canvas.focus();}
    else {
      const items = selection(), dx = {ArrowLeft: -1, ArrowRight: 1}[event.key] || 0, dy = {ArrowUp: -1, ArrowDown: 1}[event.key] || 0;
      if (items.length && (dx || dy)) {
        event.preventDefault(); const before = snapshot();
        const x = Math.max(-Math.min(...items.map(e => e.x)), Math.min(1 - Math.max(...items.map(e => e.x + e.width)), dx * (event.shiftKey ? .05 : .005)));
        const y = Math.max(-Math.min(...items.map(e => e.y)), Math.min(1 - Math.max(...items.map(e => e.y + e.height)), dy * (event.shiftKey ? .05 : .005)));
        for (const e of items) {e.x += x; e.y += y;}
        finishGesture(before, x !== 0 || y !== 0);
      }
    }
  });
  // File inputs also bubble "cancel" when the chooser is dismissed.
  dialog.addEventListener("cancel", event => {
    if (event.target === dialog && busy) event.preventDefault();
  });
  const resizeObserver = new win.ResizeObserver(() => {
    sizeCanvas(); syncPanels();
    for (const input of inspector.querySelectorAll("textarea")) grow(input);
  }); resizeObserver.observe(viewport);
  const studioObserver = new win.ResizeObserver(sizeDialog);
  if (studio) studioObserver.observe(studio);
  win.addEventListener("resize", sizeDialog);
  if(references){
    Object.assign(references,{checkpoint,sync,renderSources,linkSource,addSources,active:()=>mode==="references"});
    references.mount(dialog);
    installDialogFocus(dialog);
  }
  dialog.addEventListener("close",()=>abort.abort(),{once:true});
  const saved = recovery?.read();
  if (saved) {
    checkpoint();
    ({draft, selected, selectedIds} = saved);
    references.restore(saved.refs);
    if (typeof saved.expanded === "string" || saved.expanded === null) references.expand(saved.expanded);
    if (tabButtons.some(b => b.dataset.mode === saved.mode)) mode = saved.mode;
    if (slots.some(s => s.key === saved.mapKey) || (scene?.pose && saved.mapKey === poseSlot)) mapKey = saved.mapKey;
    if (typeof saved.backgroundKey === "string") backgroundKey = saved.backgroundKey;
    if (saved.zoom >= .25 && saved.zoom <= 4) zoom = Number(saved.zoom);
    if (saved.opacity >= 0 && saved.opacity <= 1) opacity = Number(saved.opacity);
    if (Number.isFinite(saved.pan?.x) && Number.isFinite(saved.pan?.y)) pan = saved.pan;
    status.textContent = recoveredMessage;
  }
  sizeDialog(); ownerDocument.body.append(dialog); dialog.showModal(); render();
  return dialog;
}
