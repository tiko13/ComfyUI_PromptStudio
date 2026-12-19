import {openSpatialEditor, SCENE_EDITOR_LABEL} from "./spatial-editor.js";
import {spatialDefaults, spatialValue} from "../generation/spatial-inputs.js";
import {hasSpatialEditor, referenceActivity, spatialActivity} from "../generation/scene-activity.js";
import {bindSceneActivity} from "./scene-activity.js";
import {sceneBinding} from "../generation/scene.js";
import { normalizeImageReference } from "../chat/image-reference.js";
import { choiceMediaKey } from "../generation/intermediate-choice.js";
import { supportsEditReference } from "../generation/edit-reference.js";
import { referenceInputDescriptors, workflowReferenceValues } from "../generation/reference-inputs.js";
import { qwenReferenceAdapter, editableReferences as normalizeQwenReferences, REFERENCE_ROLES } from "../generation/qwen-references.js";
import { structureAdapter, isStructureReference } from "../generation/structure-guide.js";
import { structureControls } from "./structure-controls.js";
import { poseInpaintAdapter } from "../generation/workflow-capabilities.js";
import { referenceTargeting } from "./reference-targeting.js";
import { maskAdapter } from "../generation/reference-targeting.js";
import { installDialogFocus } from "./dialog-focus.js";
import { referenceImageEditor } from "./reference-image-editor.js";
import { defaultPose, normalizePose } from "../generation/pose.js";
import { openPoseEditor } from "./pose-editor.js";
import { previewStructureGuide } from "../generation/structure-guide.js";
import { coalesceFrame } from "../core/scheduling.js";

export function createEditReferenceController({panel, tile: suppliedTile, activeChat: liveChat, findChat: lookup, selectedProfile, sceneEditor,
  upload, imageUrl, beforeChange: stage = () => {}, changed, refresh, report, fetchApi = (...args) => fetch(...args), sourceImage = () => null, analysisSettings = null, guideDimensions = () => ({}), clearChatDropState = () => {}}) {
  let session = null;
  const activeChat = () => session?.chat || liveChat();
  const findChat = id => session && session.chat.id === id ? session.chat : lookup(id);
  const beforeChange = chat => session?.chat === chat ? session.checkpoint() : stage(chat);
  const unified = profile => Boolean(sceneEditor && hasSpatialEditor(profile));
  const tile = suppliedTile || panel.querySelector("#promptstudio-edit-reference");
  const editorLabel = sceneEditor ? SCENE_EDITOR_LABEL : "References";
  const picker = tile.querySelector("input"), choose = tile.querySelector(".promptstudio-edit-reference-choose");
  const remove = tile.querySelector(".promptstudio-edit-reference-remove"), image = tile.querySelector("img"), caption = tile.querySelector("small");
  let doc = panel.ownerDocument;
  function ensureStyle() { if (!doc.querySelector('link[data-reference-inputs]')) {
    const style = doc.createElement("link"); style.rel = "stylesheet";
    style.href = new URL("../../../css/reference-inputs.css", import.meta.url).href;
    style.dataset.referenceInputs = "true"; doc.head.append(style);
  } }
  ensureStyle();
  const prepareTile = doc.createElement("button"); prepareTile.type = "button"; prepareTile.textContent = "Crop / mask…";
  prepareTile.className = "ps-reference-prepare-open"; prepareTile.setAttribute("aria-label", "Crop or mask reference image"); prepareTile.hidden = true;
  prepareTile.addEventListener("click", () => openDialog()); tile.append(prepareTile);
  const pending = new Map();
  let pickerTarget = null, dialog = null, dialogContext = "", expanded = null, previewAbort = null;
  const managed = profile => Boolean(qwenReferenceAdapter(profile) || structureAdapter(profile));
  const referenceLimit = profile => qwenReferenceAdapter(profile)?.limit ?? (structureAdapter(profile) ? 1 : 0);
  const roleLabels = profile => qwenReferenceAdapter(profile)?.roles || REFERENCE_ROLES;
  const limitMessage = profile => `This workflow accepts up to ${referenceLimit(profile)} references${profile?.kind === "edit" ? " in addition to the edited image" : ""}.`;
  const el = (tag, text, className) => { const item = doc.createElement(tag); if (text) item.textContent = text; if (className) item.className = className; return item; };
  // A generation can update the next edit source even while composing in Create.
  // Only switching chats or workflows ends the current editing session.
  const context = () => {
    const profile = selectedProfile();
    return JSON.stringify([liveChat()?.id, profile?.id, profile?.kind]);
  };
  const editorSource = () => session ? session.source : sourceImage();
  const editorDimensions = () => guideDimensions(editorSource());
  const loading = id => [...pending.values()].some(job => job.chatId === id);
  const target = (slot = null, qwen = false) => ({chatId: activeChat()?.id, profile: selectedProfile(), slot, qwen});
  const jobKey = destination => JSON.stringify([destination.chatId, destination.profile.id, destination.qwen ? "qwen" : destination.slot]);
  function values(chat, profile) {
    const result = workflowReferenceValues(chat, profile);
    if (supportsEditReference(profile)) result[referenceInputDescriptors(profile.snapshot)[0].id] = normalizeImageReference(chat?.editReferenceImage);
    return result;
  }
  function storeInput(chat, profile, id, value) {
    beforeChange(chat);
    chat.workflowReferences ||= {};
    chat.workflowReferences[profile.id] = {...chat.workflowReferences[profile.id], [id]: value};
    if (supportsEditReference(profile)) chat.editReferenceImage = value;
  }
  const updateActivity = sceneEditor && bindSceneActivity(choose, disabled => {
    const chat = liveChat();
    if (!chat || dialog?.open) return;
    if (disabled) chat.sceneEditorDisabled = true;
    else delete chat.sceneEditorDisabled;
    changed(chat);
    sceneEditor.save();
    render();
    refresh();
  });
  function render() {
    if (doc !== panel.ownerDocument) { dialog?.close(); doc = panel.ownerDocument; ensureStyle(); }
    const chat = liveChat(), profile = selectedProfile(), scene = unified(profile);
    const descriptors = referenceInputDescriptors(profile?.snapshot), qwen = managed(profile);
    const popup = Boolean(scene || qwen || descriptors.length > 1);
    const entries = qwen ? normalizeQwenReferences(chat?.qwenEditReferences) : [];
    const slots = values(chat, profile);
    const inputs = Object.values(slots).filter(Boolean);
    const editor = Boolean(sceneEditor && popup);
    const rows = editor ? referenceActivity(profile, descriptors, slots, entries) : [];
    if (scene) rows.push(...spatialActivity(chat, profile));
    const disabled = chat?.sceneEditorDisabled === true;
    const status = disabled ? "Disabled" : "Active";
    const reference = entries[0]?.image || inputs[0], busy = loading(chat?.id);
    tile.hidden = !scene && !qwen && !descriptors.length;
    tile.dataset.filled = String(Boolean(reference)); tile.setAttribute("aria-busy", String(busy));
    choose.disabled = busy && (!popup || scene);
    choose.classList.toggle("ps-scene-trigger", editor);
    updateActivity?.(context(), busy ? [] : rows, disabled);
    if (rows.length) choose.setAttribute("aria-description", [status, ...rows, disabled ? "Right-click to re-enable all" : "Right-click to disable all"].join(". "));
    else choose.removeAttribute("aria-description");
    choose.setAttribute("aria-label", popup ? editorLabel : reference ? "Replace edit reference image" : "Upload edit reference image (optional)");
    if (editor) choose.removeAttribute("title");
    else choose.title = popup ? "Edit references and workflow image inputs" : (descriptors[0]?.label || "Reference") + " — upload or drop an image";
    caption.textContent = busy ? "Uploading…" : editor ? SCENE_EDITOR_LABEL : popup ? "References (" + (entries.length + inputs.length) + ")" : reference ? "Replace" : descriptors[0]?.label || "Optional";
    if (rows.length) caption.append(el("span", status, disabled ? "ps-scene-disabled" : "ps-scene-active"));
    remove.hidden = popup || (!reference && !busy); image.hidden = !reference;
    prepareTile.hidden = popup || !reference; prepareTile.disabled = busy;
    if (reference) { if (image.getAttribute("src") !== imageUrl(reference)) image.src = imageUrl(reference); image.alt = reference.filename; }
    else { image.removeAttribute("src"); image.alt = ""; }
    if (dialog && dialogContext !== context()) dialog.close();
    else session?.updateSourceNotice?.();
  }
  const refreshPresentation = coalesceFrame(() => { render(); refresh(); }, () => panel.ownerDocument.defaultView);
  function notify(chat, continuous = false) {
    if (session?.chat === chat) return session.sync();
    changed(chat, { continuous });
    if (continuous) refreshPresentation();
    else { render(); refresh(); }
  }
  async function attach(files, destination = null, expected = null) {
    if (!destination) {
      const profile = selectedProfile(), descriptors = referenceInputDescriptors(profile?.snapshot);
      if (managed(profile)) destination = target(null, true);
      else if (descriptors.length === 1) destination = target(descriptors[0].id);
      else { openDialog(); return session?.addSources(files); }
    }
    if (!destination.chatId || !destination.profile) return;
    const list = [...(files || [])]; if (!list.length) return;
    if ((!destination.qwen || destination.slot) && list.length !== 1) return report("Choose one image for this reference input.", "warning");
    if (list.some(file => !file.type.startsWith("image/") || !file.size || file.size > 20 * 1024 * 1024)) return report("Choose images smaller than 20 MB each.", "warning");
    const editing = session;
    const owner = findChat(destination.chatId); if (!owner) return;
    const key = jobKey(destination);
    if (pending.has(key)) return;
    if (destination.qwen && !destination.slot && normalizeQwenReferences(owner.qwenEditReferences).length + list.length > referenceLimit(destination.profile)) return report(limitMessage(destination.profile), "warning");
    const job = {chatId: destination.chatId}; pending.set(key, job); render(); refresh(); if (dialog?.open) renderDialog();
    try {
      const uploaded = [];
      for (const file of list) uploaded.push(normalizeImageReference(await upload(file)));
      if (uploaded.some(value => !value)) throw new Error("Image upload returned an invalid reference.");
      if (editing !== session || (editing && !dialog?.open)) return;
      const current = findChat(destination.chatId);
      if (!current || pending.get(key) !== job) return;
      if (expected) {
        const latest = destination.qwen ? normalizeQwenReferences(current.qwenEditReferences).find(e => e.id === destination.slot)?.image : values(current, destination.profile)[destination.slot];
        if (JSON.stringify(latest) !== JSON.stringify(expected)) return;
      }
      if (destination.qwen) {
        beforeChange(current);
        const entries = normalizeQwenReferences(current.qwenEditReferences);
        if (destination.slot) {
          const entry = entries.find(item => item.id === destination.slot);
          if (!entry) return; // Removed during the upload; never resurrect it.
          entry.image = uploaded[0];
          if (entry.pose) entry.guide = {...entry.guide, input: "photo"};
          delete entry.pose;
          if (expected) entry.targeting = entry.targeting?.target ? {...entry.targeting, reference: null} : null;
          else {entry.targeting = null; entry.editMask = null;}
          current.qwenEditReferences = entries;
        } else {
          if (entries.length + uploaded.length > referenceLimit(destination.profile)) throw new Error(limitMessage(destination.profile));
          current.qwenEditReferences = [...entries, ...uploaded.map(image => ({id: crypto.randomUUID(), image, role: Object.keys(roleLabels(destination.profile))[0] || "custom", instruction: "", ...((!qwenReferenceAdapter(destination.profile) || qwenReferenceAdapter(destination.profile)?.guideOnly) && !entries.some(isStructureReference) && image === uploaded[0] ? {use: "structure"} : {})}))];
        }
      } else storeInput(current, destination.profile, destination.slot, uploaded[0]);
      if (destination.qwen) expanded = current.qwenEditReferences.at(-1)?.id;
      notify(current);
    } catch (error) { report(error.message || String(error), "error"); }
    finally { if (pending.get(key) === job) pending.delete(key); render(); refresh(); if (dialog?.open) renderDialog(); }
  }
  function selectFiles(destination) { pickerTarget = destination; picker.multiple = destination.qwen && !destination.slot; picker.click(); }
  async function editPose(entry = null) {
    const chat = activeChat(), profile = selectedProfile(), atOpen = context(), abort = previewAbort?.signal;
    const expected = entry ? JSON.stringify(normalizeQwenReferences(chat.qwenEditReferences).find(e => e.id === entry.id)) : null;
    const valid = () => dialog?.open && !abort?.aborted && context() === atOpen && findChat(chat.id) === chat
      && (!entry || JSON.stringify(normalizeQwenReferences(chat.qwenEditReferences).find(e => e.id === entry.id)) === expected);
    let data, original, source = entry?.pose?.sourceImage || null, region = entry?.pose?.sourceRegion || null;
    if (entry?.pose) {data = entry.pose.data; original = entry.pose.original;}
    else if (entry) {
      const extracted = await previewStructureGuide(entry, fetchApi, {width: 768, height: 1024}, abort, true);
      data = normalizePose(extracted.data); original = data; source = entry.image; region = extracted.sourceRegion;
      if (!data || !data.people.length) throw Error("No editable pose was detected. Try a clearer photo or Add pose.");
    } else {
      const size = await editorDimensions(), resolution = size?.resolution || {};
      const aspect = String(resolution.aspect_ratio || "3:4").match(/(\d+)\s*:\s*(\d+)/);
      const width = Number(size?.width || resolution.resolution_width || aspect?.[1] || 3), height = Number(size?.height || resolution.resolution_height || aspect?.[2] || 4);
      const ratio = Math.max(.125, Math.min(8, width / height));
      data = defaultPose(Math.round(ratio >= 1 ? 1024 : 1024*ratio), Math.round(ratio >= 1 ? 1024/ratio : 1024)); original = data;
    }
    if (!valid()) return;
    openPoseEditor({doc, data, original, project:entry?.pose?.project, fetchApi, sourceImage: source, sourceRegion: region, imageUrl, valid, signal: abort,
      apply: async ({file, ...pose}) => {
        if (!valid()) throw Error("The reference changed. Close the editor and reopen it.");
        const image = normalizeImageReference(await upload(file));
        if (!image) throw Error("Pose upload returned an invalid image. Try applying again.");
        if (!valid()) throw Error("The reference changed while saving. Your newer reference was kept.");
        const entries = normalizeQwenReferences(chat.qwenEditReferences);
        if (!entry && (entries.length >= referenceLimit(profile) || entries.some(isStructureReference))) throw Error("Only one structure guide can be active. Change the existing guide to Reference first.");
        const saved = entry ? entries.find(e => e.id === entry.id) : {id: crypto.randomUUID(), role: "pose", instruction: "", use: "structure", guide: {type: "pose", input: "prepared", strength: .8, fit: "fit", scope: "whole"}};
        saved.pose = {version: 1, ...pose, image};
        saved.image = saved.use === "both" && source ? source : image;
        saved.guide = {...saved.guide, type: "pose", input: "prepared"};
        if (saved.use === "structure" && saved.targeting) saved.targeting = {...saved.targeting, reference: null};
        if (!entry) entries.push(saved);
        beforeChange(chat);
        chat.qwenEditReferences = entries; expanded = saved.id; notify(chat); renderDialog();
      }});
  }
  function renderDialog() {
    if (!dialog?.open || (session && !session.active())) return;
    const chat = activeChat(), profile = selectedProfile(), body = dialog.querySelector(".ps-reference-body");
    const focusLabel = body.contains(doc.activeElement) ? doc.activeElement.getAttribute("aria-label") : null;
    const openOptions = new Set([...body.querySelectorAll("details[open][data-guide-options]")].map(node => node.dataset.guideOptions));
    body.replaceChildren();
    function row(label, reference, destination, inputLabel, poseEntry = null) {
      const item = el("div", "", "ps-reference-row"), preview = el("img"), fields = el("div", "", "ps-reference-fields");
      const imageTile = el("button", "", "ps-reference-image"), heading = el("div", "", "ps-reference-heading");
      imageTile.type = "button"; imageTile.setAttribute("aria-label", poseEntry ? "Edit pose " + label.toLowerCase() : inputLabel);
      imageTile.title = poseEntry ? "Edit the saved pose" : "Click to choose, drop an image, or focus here and press Ctrl+V";
      imageTile.disabled = loading(chat.id);
      preview.alt = label; preview.hidden = !reference; if (reference) preview.src = imageUrl(reference);
      imageTile.append(preview, el("span", poseEntry ? "Edit pose" : reference ? "Replace · Drop / Ctrl+V" : "Drop image\nor Ctrl+V", "ps-reference-image-hint"));
      imageTile.dataset.filled = String(Boolean(reference));
      imageTile.addEventListener("click", () => {if (poseEntry) void editPose(poseEntry).catch(error => report(error.message, "error")); else selectFiles(destination);});
      for (const name of ["dragenter", "dragover", "dragleave", "drop"]) imageTile.addEventListener(name, event => {
        event.preventDefault(); event.stopPropagation(); imageTile.dataset.dragActive = String(name === "dragenter" || name === "dragover");
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        if (name === "drop" && !poseEntry) attach(event.dataTransfer?.files, destination);
      });
      item.addEventListener("paste", event => {if (event.clipboardData?.files.length) {event.preventDefault(); event.stopPropagation(); if(!poseEntry)attach(event.clipboardData.files, destination);}});
      heading.append(el("strong", label)); fields.append(heading); item.append(imageTile, fields); body.append(item);
      if (reference) {
        const editor = referenceImageEditor({doc, image: reference, imageUrl, label,
          valid: () => dialog?.open && dialogContext === context() && !loading(chat.id),
          apply: file => attach([file], destination, reference)});
        // Managed references put this inside their collapsed detail below.
        if (!destination.qwen) fields.append(editor);
        return {item, fields, heading, editor};
      }
      return {item, fields, heading};
    }
    if (managed(profile)) {
      const entries = normalizeQwenReferences(chat.qwenEditReferences);
      body.append(el("h3", "References · " + entries.length + "/" + referenceLimit(profile)));
      if (managed(profile) && entries.length > referenceLimit(profile)) body.append(el("small", limitMessage(profile) + " Remove a reference before generating."));
      entries.forEach((entry, index) => {
        const {item, fields, heading, editor} = row("Reference " + (index + 1), entry.image, target(entry.id, true), "Replace reference " + (index + 1), entry.pose ? entry : null);
        item.classList.add("ps-reference-compact");
        const detail = el("div", "", "ps-reference-detail"); detail.hidden = expanded !== entry.id;
        const toggle = el("button", "Reference " + (index + 1), "ps-reference-toggle"); toggle.type = "button";
        toggle.setAttribute("aria-expanded", String(!detail.hidden)); toggle.setAttribute("aria-label", "Expand reference " + (index + 1));
        toggle.addEventListener("click", () => {expanded = expanded === entry.id ? null : entry.id; renderDialog();});
        const summary = el("small", isStructureReference(entry) ? "Structure guide (ControlNet)" + (entry.use === "both" ? " + " + (roleLabels(profile)[entry.role] || entry.role) : "") : (roleLabels(profile)[entry.role] || entry.role) + (entry.instruction ? " · " + entry.instruction : ""));
        summary.className = "ps-reference-summary";
        heading.replaceChildren(toggle);
        fields.append(summary); item.append(detail);
        session?.linkSource(entry, detail);
        if (entry.semanticTurn) {
          const scope = el("small", "From chat · this edit and its rerolls");
          const keep = el("button", "Keep for future edits"); keep.type = "button";
          keep.addEventListener("click", () => {
            const saved = chat.qwenEditReferences?.find(e => e.id === entry.id);
            beforeChange(chat);
            if (saved) delete saved.semanticTurn;
            notify(chat); renderDialog();
          });
          detail.append(scope, keep);
        }
        const save = (patch, redraw = false) => {
          const saved = chat.qwenEditReferences?.find(e => e.id === entry.id);
          if (saved) {beforeChange(chat); Object.assign(saved, patch); Object.assign(entry, patch); notify(chat, !redraw); if (redraw) renderDialog();}
        };
        const sourceAtOpen = editorSource();
        const validContext = () => dialog?.open && dialogContext === context() && choiceMediaKey(sourceAtOpen) === choiceMediaKey(editorSource());
        detail.append(structureControls({doc, entry, index, profile, entries, save, fetchApi, imageUrl, report, editPose: () => editPose(entry),
          sourceImage: sourceAtOpen, validContext, dimensions: editorDimensions, signal: previewAbort?.signal}));
        if (entry.use !== "structure") {
          const role = el("select"); role.setAttribute("aria-label", "Role for reference " + (index + 1));
          for (const [value, label] of Object.entries(roleLabels(profile))) {const option = el("option", label); option.value = value; role.append(option);}
          role.value = entry.role;
          role.addEventListener("change", () => save({role: role.value}, true));
          detail.append(role);
          if (!qwenReferenceAdapter(profile)) {role.disabled = true; detail.append(el("small", "Reference instructions are inactive here. Select a workflow with Reference Prompt Settings to use them."));}
        }
        const instruction = el("textarea"); instruction.rows = 1; instruction.maxLength = 4000;
        instruction.setAttribute("aria-label", "Instruction for reference " + (index + 1)); instruction.value = entry.instruction;
        instruction.placeholder = entry.use === "structure" ? "Optional: apply this pose to the person on the left" : entry.role === "custom" ? "Describe what to use from this reference" : "Optional: take the left person's jacket for the dark-haired person in the source";
        instruction.addEventListener("input", () => save({instruction: instruction.value}));
        if (!entry.pose) detail.append(editor);
        else if (entry.pose.sourceImage) {
          const replace = el("button", "Replace reference photo"); replace.type = "button";
          replace.addEventListener("click", () => selectFiles(target(entry.id, true))); detail.append(replace);
        }
        detail.append(instruction, referenceTargeting({doc, entry, index, sourceImage: sourceAtOpen, imageUrl, save, fetchApi,
          analysisSettings, maskSupported: Boolean(maskAdapter(profile)) && !(entry.guide?.type === "pose" && isStructureReference(entry) && poseInpaintAdapter(profile)), validContext,
          signal: previewAbort?.signal,
          structure: isStructureReference(entry), edit: profile?.kind === "edit"}));
        const clear = el("button", "×", "ps-reference-remove"); clear.type = "button"; clear.setAttribute("aria-label", "Remove reference " + (index + 1));
        clear.addEventListener("click", () => {beforeChange(chat); chat.qwenEditReferences = chat.qwenEditReferences.filter(e => e.id !== entry.id); notify(chat); renderDialog();}); heading.append(clear);
      });
      if (managed(profile)) {
        const add = el("button", loading(chat.id) ? "Uploading…" : "+ Add references · Drop / Ctrl+V", "ps-reference-add"); add.type = "button"; add.disabled = entries.length >= referenceLimit(profile) || loading(chat.id);
        add.setAttribute("aria-label", "Add reference images"); add.addEventListener("click", () => selectFiles(target(null, true))); body.append(add);
        if (structureAdapter(profile)) {
          const pose = el("button", "+ Add pose", "ps-reference-add"); pose.type = "button";
          pose.disabled = entries.length >= referenceLimit(profile) || loading(chat.id) || entries.some(isStructureReference);
          pose.title = entries.some(isStructureReference) ? "One structure guide can be active. Change the existing guide to Reference first." : "Start with an editable standing pose. No photo needed.";
          pose.addEventListener("click", () => {void editPose().catch(error => report(error.message, "error"));}); body.append(pose);
        }
        if (profile.kind === "edit" && structureAdapter(profile) && editorSource() && !entries.some(isStructureReference) && entries.length < referenceLimit(profile)) {
          const reuse = el("button", "Use edit source as structure guide", "ps-reference-add"); reuse.type = "button";
          reuse.addEventListener("click", () => {const entry = {id: crypto.randomUUID(), image: normalizeImageReference(editorSource()), use: "structure", role: "custom", instruction: ""};
            beforeChange(chat);
            chat.qwenEditReferences = [...entries, entry]; expanded = entry.id; notify(chat); renderDialog();}); body.append(reuse);
        }
      }
    }
    const descriptors = referenceInputDescriptors(profile?.snapshot);
    if (descriptors.length) {
      body.append(el("h3", "Workflow inputs"));
      const saved = values(chat, profile);
      for (const descriptor of descriptors) {
        const {fields, heading} = row(descriptor.label, saved[descriptor.id], target(descriptor.id), "Choose image for " + descriptor.label);
        const clear = el("button", "×", "ps-reference-remove"); clear.type = "button"; clear.disabled = !saved[descriptor.id] || loading(chat.id); clear.setAttribute("aria-label", "Clear " + descriptor.label);
        clear.addEventListener("click", () => {storeInput(chat, profile, descriptor.id, null); notify(chat); renderDialog();}); heading.append(clear);
        fields.append(el("span", saved[descriptor.id]?.filename || "Choose an image for this workflow input.", "ps-reference-filename"));
      }
    }
    session?.renderSources();
    for (const details of body.querySelectorAll("details[data-guide-options]")) details.open = openOptions.has(details.dataset.guideOptions);
    if (focusLabel) [...body.querySelectorAll("[aria-label]")].find(control => control.getAttribute("aria-label") === focusLabel)?.focus({preventScroll: true});
  }
  function mount(current) {
    dialog = current;
    const controller = previewAbort;
    current.addEventListener("close", () => {
      controller.abort();
      current.remove();
      if (dialog === current) {dialog = null; session = null; pickerTarget = null; render();}
    }, {once:true});
    const accepts = () => session ? session.active() : managed(selectedProfile());
    current.addEventListener("dragover", event => {if (accepts()) event.preventDefault();});
    for (const type of ["drop", "paste"]) current.addEventListener(type, event => {
      const files = (event.dataTransfer || event.clipboardData)?.files;
      if (!accepts() || !files?.length) return;
      event.preventDefault(); event.stopPropagation();
      if (managed(selectedProfile())) attach(files, target(null, true));
      else session.addSources(files);
    });
  }
  function openUnified(profile) {
    const owner = liveChat(), source = profile.kind === "edit" ? normalizeImageReference(sourceImage()) : null;
    const dimensions = source?.width && source?.height ? {width:source.width,height:source.height} : sceneEditor.dimensions();
    const fields = ({id, qwenEditReferences, workflowReferences, editReferenceImage, sceneEditorDisabled}) =>
      structuredClone({id, qwenEditReferences, workflowReferences, editReferenceImage, sceneEditorDisabled});
    const original = JSON.stringify([fields(owner), owner.spatialInputs]);
    const draft = fields(owner);
    const references = {
      recentChats: () => sceneEditor.recentChats?.(owner) || [],
      generationChat: id => !id ? liveChat() : lookup(id) || sceneEditor.loadChatDetail?.(id),
      sourceChanged: () => Boolean(source && choiceMediaKey(source) !== choiceMediaKey(sourceImage())),
      analysisSettings, imageReferenceWithDimensions:sceneEditor.imageReferenceWithDimensions,
      chat: draft, source, primary: managed(profile), mount, render: renderDialog, expand: id => {expanded = id;},
      expanded: () => expanded,
      snapshot: () => fields(draft), restore: saved => Object.assign(draft, fields(saved)),
      reset() {
        expanded = null;
        if (draft.qwenEditReferences?.length) draft.qwenEditReferences = [];
        if (draft.workflowReferences) delete draft.workflowReferences[profile.id];
        if (supportsEditReference(profile)) draft.editReferenceImage = null;
        delete draft.sceneEditorDisabled;
      },
      entries: () => normalizeQwenReferences(draft.qwenEditReferences),
      loading: () => loading(owner.id),
      releaseGuide(entry) {
        draft.qwenEditReferences = references.entries().flatMap(item => {
          if (item.id !== entry.id) return [item];
          if (item.use !== "both") return [];
          delete item.pose;
          delete item.guide;
          return [{...item, use:"reference"}];
        });
      },
    };
    session = references;
    openSpatialEditor({ownerDocument:doc, profile, references, dimensions, aspect:dimensions.width/dimensions.height,
      value: {...spatialValue(owner, profile), ...(sceneBinding(profile) ? {poseFilter:owner.spatialInputs?.$scene?.poseFilter, poseProjects:owner.spatialInputs?.$scene?.poseProjects} : {})},
      defaults: spatialDefaults(profile), upload, imageUrl, fetchApi,
      save(value, keepSource, poseFilter, poseProjects) {
        const current = liveChat();
        if (dialogContext !== context() || current?.id !== owner.id || original !== JSON.stringify([fields(current), current.spatialInputs])) {
          throw Error("The chat changed during editing. Reopen Scene editor to use the latest changes.");
        }
        const changedSource = references.sourceChanged();
        if (changedSource && !keepSource && ((value.sceneMask && !value.wholeImagePose)
            || references.entries().some(entry => entry.targeting?.target || entry.editMask?.enabled))) {
          throw Error("Choose Keep original on Apply or remove the original image’s mask and targets.");
        }
        stage(current);
        if (changedSource && keepSource) {
          current.selectedSource = source;
          current.autoAdvanceGenerationId = "";
        }
        Object.assign(current, fields(draft));
        current.spatialInputs ||= {};
        current.spatialInputs[profile.id] = value;
        if (sceneBinding(profile)) {
          const {enabled, elements, sources, poseStrength} = value;
          current.spatialInputs.$scene = {enabled, elements, sources, poseStrength, ...(poseFilter ? {poseFilter} : {}), ...(poseProjects ? {poseProjects} : {})};
        }
        changed(current); sceneEditor.save(); refresh();
      },
    });
  }
  function openDialog() {
    if (dialog || !liveChat()) return;
    dialogContext = context(); previewAbort = new AbortController(); expanded = normalizeQwenReferences(activeChat()?.qwenEditReferences)[0]?.id || null;
    if (unified(selectedProfile())) return openUnified(selectedProfile());
    dialog = el("dialog", "", "ps-reference-dialog"); dialog.setAttribute("aria-label", editorLabel);
    const header = el("header"), close = el("button", "Done"); close.type = "button";
    header.append(el("h2", editorLabel), close); dialog.append(header, el("div", "", "ps-reference-body"));
    doc.body.append(dialog); installDialogFocus(dialog); const current = dialog;
    close.addEventListener("click", () => current.close());
    mount(current);
    current.showModal(); renderDialog();
  }
  choose.addEventListener("click", () => {const profile = selectedProfile(), descriptors = referenceInputDescriptors(profile?.snapshot); if (unified(profile) || managed(profile) || descriptors.length > 1) openDialog(); else if (descriptors.length) selectFiles(target(descriptors[0].id));});
  picker.addEventListener("change", () => {if (pickerTarget || !unified(selectedProfile())) attach(picker.files, pickerTarget); pickerTarget = null; picker.value = "";});
  picker.addEventListener("cancel", () => {pickerTarget = null;});
  remove.addEventListener("click", () => {
    const chat = activeChat(), profile = selectedProfile(), slot = referenceInputDescriptors(profile?.snapshot)[0]?.id;
    if (!chat || !slot) return; pending.delete(jobKey(target(slot))); storeInput(chat, profile, slot, null); notify(chat); choose.focus();
  });
  for (const eventName of ["dragenter", "dragover", "dragleave", "drop"]) tile.addEventListener(eventName, event => {
    event.preventDefault(); event.stopPropagation(); clearChatDropState(); tile.dataset.dragActive = String(eventName === "dragenter" || eventName === "dragover");
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy"; if (eventName === "drop") attach(event.dataTransfer?.files);
  });
  tile.addEventListener("paste", event => {if (event.clipboardData?.files.length) {event.preventDefault(); event.stopPropagation(); attach(event.clipboardData.files);}});
  return {render, uploading: loading, attach, close: () => dialog?.close()};
}
