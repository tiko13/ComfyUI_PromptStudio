import {normalizeImageReference} from "../chat/image-reference.js";
import {supportsEditReference} from "./edit-reference.js";
import {normalizeQwenReferences, qwenReferenceAdapter, REFERENCE_ROLES} from "./qwen-references.js";
import {referenceInputDescriptors, workflowReferenceValues} from "./reference-inputs.js";
import {maskAdapter} from "./reference-targeting.js";
import {sceneBinding, sceneMaskSelections} from "./scene.js";
import {layoutBinding, normalizeSpatialInput, spatialValue} from "./spatial-inputs.js";
import {GUIDE_TYPES, isStructureReference, structureAdapter} from "./structure-guide.js";
import {namedStructureInputs, poseInpaintAdapter} from "./workflow-capabilities.js";

export function hasSpatialEditor(profile) {
  return Boolean(profile?.snapshot && (sceneBinding(profile) || layoutBinding(profile) || namedStructureInputs(profile).length));
}

// The bypass belongs to the chat. A standalone image picker and Upscale
// have their own inputs and never participate in the Scene editor toggle.
export function sceneEditorDisabled(chat, profile) {
  return chat?.sceneEditorDisabled === true && ["create", "edit"].includes(profile?.kind)
    && Boolean(hasSpatialEditor(profile) || qwenReferenceAdapter(profile) || structureAdapter(profile)
      || referenceInputDescriptors(profile.snapshot).length > 1);
}

export function sceneGenerationInputs(chat, profile) {
  const disabled = sceneEditorDisabled(chat, profile);
  const owner = disabled ? null : chat;
  return {
    ...(disabled ? {sceneEditorDisabled:true} : {}),
    referenceImage: supportsEditReference(profile) ? normalizeImageReference(owner?.editReferenceImage) : null,
    workflowReferenceInputs: workflowReferenceValues(owner, profile),
    qwenReferences: (qwenReferenceAdapter(profile) || structureAdapter(profile)) ? normalizeQwenReferences(owner?.qwenEditReferences) : [],
    // Empty data also overrides layout defaults authored in the workflow.
    spatialInputs: disabled ? normalizeSpatialInput({enabled:false}) : spatialValue(chat, profile),
  };
}

const percent = strength => Number((strength * 100).toFixed(2)) + "%";
const brief = text => {
  const value = String(text || "").trim().replace(/\s+/g, " ");
  return value.length > 80 ? value.slice(0, 79) + "…" : value;
};
const file = image => image.subfolder ? image.subfolder + "/" + image.filename : image.filename;

export function spatialActivity(chat, profile) {
  const rows = [];
  const {enabled, elements, poseStrength, guides, sceneMask, wholeImagePose, alignment} = spatialValue(chat, profile);
  const scene = sceneBinding(profile);
  const label = e => {
    const name = brief(e.type === "text" ? e.text || e.description : e.description);
    return e.type + " " + (elements.indexOf(e) + 1) + (name ? " — " + name : "");
  };
  if (enabled && elements.length) {
    if (layoutBinding(profile) || scene?.layout) {
      for (const e of elements) rows.push("Layout · " + label(e));
    }
    const posed = elements.filter(e => e.pose);
    if (scene?.pose && poseStrength > 0 && posed.length) {
      for (const e of posed) rows.push("Pose " + percent(poseStrength) + " · " + label(e));
      const input = profile.snapshot.output[scene.id].inputs;
      if (scene.structure && input.source && !input.edit_mask && !wholeImagePose && sceneMask) {
        rows.push("Background mask · " + file(sceneMask.image));
      }
    }
    if (scene?.mask) {
      for (const {mode, selected} of sceneMaskSelections(profile, scene, elements)) {
        rows.push("Scene mask (" + mode + ") · " + selected.map(label).join(", "));
      }
    }
  }
  // Color and depth are independent of the Use scene switch.
  for (const {key, kinds} of namedStructureInputs(profile)) {
    const guide = guides[key];
    if (!guide?.enabled || !kinds.includes(guide.kind)) continue;
    const type = guide.kind === "color" ? "Color" : "Depth";
    rows.push(type + " map" + (key === guide.kind ? "" : " (" + key + ")") + " · " + file(guide.image)
      + " · " + alignment + (guide.kind === "depth" && guide.invert ? ", inverted" : ""));
  }
  return rows;
}

export function referenceActivity(profile, descriptors, inputs, entries) {
  const rows = descriptors.filter(d => inputs[d.id]).map(d => d.label + " · " + file(inputs[d.id]));
  if (!entries.length) return rows;
  const adapter = qwenReferenceAdapter(profile), structure = structureAdapter(profile);
  const types = structure?.explicit && profile.snapshot.output[structure.inputId].inputs.guide_types;
  const native = poseInpaintAdapter(profile);
  entries.forEach((entry, index) => {
    const semantic = adapter?.limit && !adapter.guideOnly && entry.use !== "structure";
    const guide = isStructureReference(entry) && entry.guide;
    const guided = structure && guide && guide.strength > 0
      && (!types || String(types).split(",").some(t => t.trim() === guide.type));
    const details = [];
    if (semantic) details.push(adapter.roles?.[entry.role] || REFERENCE_ROLES[entry.role] || entry.role);
    if (guided) details.push(GUIDE_TYPES[guide.type] + " guide " + percent(guide.strength));
    if (details.length) {
      if (entry.targeting?.reference && (semantic || !entry.pose)) details.push("reference region");
      if (profile.kind === "edit" && entry.targeting?.target) details.push("source target");
      const image = !semantic && guide.type === "pose" && entry.pose ? entry.pose.image : entry.image;
      rows.push("Reference " + (index + 1) + " · " + details.join(" · ") + " — " + file(image)
        + (entry.instruction.trim() ? " · " + brief(entry.instruction) : ""));
    }
    const mask = entry.editMask;
    if (!mask?.enabled) return;
    if (native && guide?.type === "pose") {
      if (guided && (guide.preserve_background ?? native.preserveBackground)) rows.push("Background mask · " + file(mask.image));
    } else if (mask.mode !== "painted" && maskAdapter(profile)) {
      rows.push("Edit mask · " + file(mask.image));
    }
  });
  return rows;
}
