import {sha256Fallback} from "./sha256.js";
import {normalizeEditMask, validateTargetSource} from "./reference-targeting.js";
import {capabilityNode, poseInpaintAdapter} from "./workflow-capabilities.js";

// Keep review local to this source and pose. A pose can also change through
// another workflow sharing the scene, without ever reopening this editor.
export function maskGeometry(elements) {
  const geometry = elements.filter(e => e.pose || e.attachment)
    .map(({id,x,y,width,height,pose}) => [id,x,y,width,height,pose]);
  return sha256Fallback(new TextEncoder().encode(JSON.stringify(geometry)));
}

export function normalizeSceneMask(value) {
  const mask = normalizeEditMask(value);
  return mask?.mode === "painted" && mask.enabled && /^[a-f0-9]{64}$/.test(value.geometry)
    ? {...mask,geometry:value.geometry} : null;
}

export function sceneMaskSupported(profile) {
  const adapter = poseInpaintAdapter(profile);
  return Boolean(adapter && !profile.snapshot.output[adapter.guideId].inputs.edit_mask);
}

export function reviewedSceneMask(doc, profile, source) {
  if (doc.wholeImagePose) return null;
  const mask = doc.sceneMask;
  if (!mask || !sceneMaskSupported(profile)) {
    throw Error("Review a background mask or allow whole-image editing in Control maps.");
  }
  if (mask.geometry !== maskGeometry(doc.elements)) throw Error("Scene changed. Review the background mask again.");
  if (source) validateTargetSource([{use:"structure",guide:{type:"pose"},editMask:mask}],source);
  if (capabilityNode(profile,"PS_EditMask")?.inputs.mask_json) throw Error("Use one edit mask at a time.");
  return mask;
}
