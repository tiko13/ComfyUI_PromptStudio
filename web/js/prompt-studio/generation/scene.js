import {capabilityNode, dependsOn} from "./workflow-capabilities.js";
import {detectedPose, normalizePose, PARTS, visibleJointBounds} from "./pose.js";
import {poseFrame} from "./scene-attachments.js";
import {reviewedSceneMask} from "./scene-mask.js";
import {preserveMaskOutput} from "./reference-targeting.js";

function sceneConsumers(profile, sourceId, type) {
  const graph = profile.snapshot.output;
  return Object.entries(graph).filter(([id, n]) => n.class_type === type
    && dependsOn(graph, n.inputs.scene, sourceId)
    && (!profile.resultNodeIds?.length || profile.resultNodeIds.some(result => dependsOn(graph, [result, 0], id))));
}

// Only consume inputs on a path to the selected output. A graph may use the
// document directly, or expose just the existing single structure guide.
export function sceneBinding(profile) {
  if (!profile || !["create", "edit"].includes(profile.kind)) return null;
  const source = capabilityNode(profile, "PS_SceneInput");
  if (source) {
    if (Array.isArray(source.inputs.scene_json)) return null; // upstream node owns it
    const uses = type => sceneConsumers(profile, source.id, type).length > 0;
    const mask = uses("PS_SceneMask");
    return {id:source.id, pose:uses("PS_ScenePose"), layout:uses("PS_SceneLayout"), ...(mask ? {mask} : {})};
  }
  const guide = capabilityNode(profile, "PS_StructureInput");
  if (guide
      && String(guide.inputs.guide_types ?? "pose").split(",").some(s => s.trim() === "pose")) {
    return {id:guide.id, pose:true, structure:true};
  }
  return null;
}

export function sceneMaskSelections(profile, binding, elements) {
  return sceneConsumers(profile, binding.id, "PS_SceneMask").map(([, node]) => {
    const {element_id, mode = "boxes"} = node.inputs;
    const selected = elements.filter(e => (!element_id || e.id === element_id) && (mode === "boxes" || e.pose));
    return {mode, selected};
  }).filter(mask => mask.selected.length);
}

export function scenePose(value) {
  const pose = normalizePose(value);
  if (!pose || pose.people.length !== 1) throw Error("Each character needs one editable skeleton.");
  return pose;
}

// Keep joints local to a character. Letterbox rather than stretching limbs
// when the output aspect or box dimensions change. Mirrors ScenePose.render.
export function combinedPose(elements, width, height) {
  const people = elements.filter(e => e.type === "character" && e.pose).map(e => {
    const [person] = e.pose.people;
    const {scale:k, origin:offset} = poseFrame(e, width, height);
    return Object.fromEntries(Object.keys(PARTS).map(key => [key, person[key].map((v,i,a) =>
      i%3 === 2 || !a[i-i%3+2] ? v : v*k + offset[i%3])]));
  });
  return {canvas_width:width, canvas_height:height, people};
}

export function charactersFromPose(data, width, height, referenceId, onCrop) {
  // Fresh detections are already filtered. Keep intentional differences in
  // scale when moving an edited reference into the scene.
  const pose = detectedPose(data, {keepSmall:true});
  const scale = Math.min(width/pose.canvas_width, height/pose.canvas_height);
  return pose.people.map((person, index) => {
    const {left, top, right, bottom} = visibleJointBounds(person);
    const pad = Math.max(4, Math.ceil((bottom-top)*.08));
    const x = Math.max(0, Math.floor(left)-pad), y = Math.max(0, Math.floor(top)-pad);
    const w = Math.min(pose.canvas_width, Math.ceil(right)+pad)-x;
    const h = Math.min(pose.canvas_height, Math.ceil(bottom)+pad)-y;
    for (const a of Object.values(person)) for (let i=0;i<a.length;i+=3) {
      if (a[i+2]) {a[i]-=x;a[i+1]-=y;}
    }
    onCrop?.(index, x, y, w, h);
    return {id:crypto.randomUUID(), type:"character", referenceId,
      x:.5 + (x-pose.canvas_width/2)*scale/width, y:.5 + (y-pose.canvas_height/2)*scale/height,
      width:w*scale/width, height:h*scale/height, pose:{canvas_width:w,canvas_height:h,people:[person]}};
  });
}

export function injectScene(snapshot, records, binding, doc, replacements, profile) {
  const node = snapshot.output[binding.id], field = binding.structure ? "reference_json" : "scene_json";
  const elements = doc.elements.map(({referenceId, ...e}) => ({...e,
    description:replacements.get(e.description) ?? e.description, text:replacements.get(e.text) ?? e.text}));
  const scene = {version:1, enabled:doc.enabled, poseStrength:doc.poseStrength, elements};
  let editMask;
  if (binding.structure) {
    if (!scene.enabled || !scene.poseStrength || !elements.some(e => e.pose)) return;
    if (node.inputs.reference_json) throw Error("Choose either scene poses or the active reference guide in Scene editor.");
    if (node.inputs.source && !doc.wholeImagePose && !node.inputs.edit_mask) {
      const source = snapshot.output[profile.imageNodeId]?.inputs.image_ref;
      editMask = reviewedSceneMask(doc,profile,source ? JSON.parse(source) : null);
      preserveMaskOutput(snapshot,profile);
    }
  }
  const value = JSON.stringify(binding.structure ? {scene, wholeImagePose:doc.wholeImagePose, editMask} : scene);
  node.inputs[field] = value;
  const saved = records.find(r => r.id === binding.id)?.node;
  if (saved) {
    saved.widgets_values_named = {...saved.widgets_values_named, [field]:value};
    if (Array.isArray(saved.widgets_values)) saved.widgets_values[binding.structure ? 2 : 0] = value;
  }
}
