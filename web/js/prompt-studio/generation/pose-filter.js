import {DEFAULT_POSE_THRESHOLD, poseDetections} from "./pose.js";
import {choiceMediaKey} from "./intermediate-choice.js";
import {charactersFromPose} from "./scene.js";

export const poseThreshold = draft => draft.poseFilter?.minimum ?? DEFAULT_POSE_THRESHOLD;

// Keep only the original size and stable ID for visible characters. When a
// character is hidden, stash its current edited state and stacking position.
export function detectedCharacters(detections, width, height, referenceId, offset = 0) {
  const {pose, ratios, minimum} = detections;
  const items = [], candidates = [];
  for (const [i, person] of pose.people.entries()) {
    const [item] = charactersFromPose({...pose, people:[person]}, width, height, referenceId);
    const ratio = ratios[i];
    const candidate = {id:item.id, ratio};
    if (ratio >= minimum/100) items.push(item);
    else Object.assign(candidate, {hidden:item, index:offset+i});
    candidates.push(candidate);
  }
  return {items, candidates};
}

export function trackDetections(draft, candidates) {
  if (!candidates?.length) return;
  draft.poseFilter = {minimum:poseThreshold(draft), candidates:[...(draft.poseFilter?.candidates || []), ...candidates]};
}

// Filtering is local and reversible. A manual deletion or removal of a pose
// breaks its membership, and characters supporting props stay visible.
export function filterPoseSize(draft, minimum) {
  const attached = new Set(draft.elements.map(e => e.attachment?.parent));
  const visible = new Map(draft.elements.map((e,i) => [e.id,i]));
  const candidates = [], hide = new Set(), restore = [];
  for (const candidate of draft.poseFilter?.candidates || []) {
    const {id, ratio, hidden, index} = candidate;
    const position = visible.get(id);
    if (position === undefined && !hidden) continue;
    const item = draft.elements[position] || hidden;
    if (!item.pose) continue;
    if (ratio >= minimum/100 || attached.has(id)) {
      if (hidden) restore.push({item,index});
      candidates.push({id,ratio});
    } else {
      hide.add(id);
      candidates.push({id,ratio,hidden:item,index:position ?? index});
    }
  }
  const elements = draft.elements.filter(e => !hide.has(e.id));
  for (const {item,index} of restore.sort((a,b) => a.index-b.index)) elements.splice(index,0,item);
  if (elements.length > 64 || elements.filter(e => e.pose).length > 20) {
    throw Error("Up to 20 poses and 64 elements fit in this scene. Raise the minimum size or remove a character.");
  }
  return {elements, poseFilter:{minimum,candidates}};
}

// Older scenes saved only the poses that passed the filter. Reconstruct the
// missing set only when both the source file and all imported skeletons match.
export function priorPoseCandidates(history, draft, size) {
  for (const job of Object.values(history || {}).reverse()) {
    const graph = job?.prompt?.[2];
    const record = job?.outputs?.ps_structure_guide?.pose_json?.[0];
    const imageRef = graph?.ps_structure_source?.inputs?.image_ref;
    if (!record || !imageRef || graph.ps_structure_guide?.inputs?.targeting) continue;
    try {
      const key = choiceMediaKey(JSON.parse(imageRef));
      const source = draft.sources.find(s => choiceMediaKey(s.image) === key);
      if (!source) continue;
      const saved = draft.elements.filter(e => e.pose && e.referenceId === source.id);
      if (!saved.length) continue;
      const detections = poseDetections(JSON.parse(record).data);
      const batch = detectedCharacters(detections, size.width, size.height, source.id, draft.elements.indexOf(saved[0]));
      if (batch.items.length !== saved.length) continue;
      const ids = new Map();
      const unmatched = [...saved];
      for (const item of batch.items) {
        const index = unmatched.findIndex(e => JSON.stringify(e.pose) === JSON.stringify(item.pose));
        if (index < 0) break;
        ids.set(item.id, unmatched.splice(index,1)[0].id);
      }
      if (unmatched.length) continue;
      return batch.candidates.map(c => c.hidden ? c : {...c, id:ids.get(c.id)});
    } catch { /* Continue past incompatible history entries. */ }
  }
  throw Error("No matching pose result in recent ComfyUI history. Extract the photo again to enable size adjustment.");
}
