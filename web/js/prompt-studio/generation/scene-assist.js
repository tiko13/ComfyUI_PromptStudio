import {BODY_NAMES, LIMB_ENDS, posePoints, reachLimb, defaultPose} from "./pose.js";
import {detectedCharacters, poseThreshold} from "./pose-filter.js";
import {resolveAttachments} from "./scene-attachments.js";
import {normalizeSpatialInput} from "./spatial-inputs.js";
import {requestReferenceRegion} from "./reference-detection.js";
import {previewStructureGuide} from "./structure-guide.js";

const units = n => Math.round(n * 1000);
const name = e => (e.type === "text" ? e.text : e.description)?.slice(0, 60) || e.type;
const limbName = i => BODY_NAMES[i].toLowerCase();

// Source photos use the same centered contain fit as the canvas background.
export function photoFrame(photo, size) {
  const scale = Math.min(size.width / photo.width, size.height / photo.height);
  const width = photo.width * scale / size.width, height = photo.height * scale / size.height;
  return {x:(1-width)/2, y:(1-height)/2, width, height};
}

function place(box, frame) {
  return {...box, x:frame.x + box.x*frame.width, y:frame.y + box.y*frame.height,
    width:box.width*frame.width, height:box.height*frame.height};
}

// Only send numbered, bounded editing hints. IDs, graph settings, masks,
// image paths, full skeletons and attachment offsets stay in the editor.
export function sceneHints(elements, selection = [], frame = {x:0,y:0,width:1,height:1}) {
  return elements.map((e, i) => {
    const u = x => Math.max(0, Math.min(1000, units((x-frame.x)/frame.width)));
    const v = y => Math.max(0, Math.min(1000, units((y-frame.y)/frame.height)));
    const box = [u(e.x),v(e.y),u(e.x+e.width),v(e.y+e.height)];
    if (box[0]>=box[2] || box[1]>=box[3]) throw Error("Place the box over the subject in the linked photo first.");
    const hint = {number:i+1, type:e.type, box, description:e.description?.slice(0,500) || ""};
    if (e.type === "text") hint.text = e.text.slice(0,500);
    if (selection.includes(e.id)) hint.selected = true;
    if (e.attachment) hint.attachedTo = elements.findIndex(p => p.id===e.attachment.parent)+1;
    if (e.pose) {
      const points = posePoints(e.pose.people[0], "pose_keypoints_2d");
      hint.limbs = {};
      for (const end of LIMB_ENDS) {
        const chain = points.slice(end-2,end+1);
        if (chain.every(p=>p.visible)) hint.limbs[limbName(end)] = chain.map(p=>
          [units(p.x/e.pose.canvas_width),units(p.y/e.pose.canvas_height)]);
      }
    }
    return hint;
  });
}

// Translate a validated proposal into a detached, ordinary scene draft. Targets
// always refer to the original order, even after a deletion in the same batch.
export function sceneProposal({draft, size, task, entry, selected, poses = [], addPoses}, result) {
  if (result.clarification) throw Error(result.clarification);
  const photo = task === "photo";
  const frame = photo && photoFrame(result, size);
  const elements = structuredClone(draft.elements);
  const targets = photo ? poses.map(e=>place(e,frame))
    : task === "describe" ? elements.filter(e=>e.id===selected) : [...elements];
  if (photo) elements.push(...targets);
  const changes = [], changed = new Set();
  for (const {action, target, coords, value} of result.changes) {
    const [x,y,right,bottom] = coords.map(n=>n/1000);
    const box = {x,y,width:right-x,height:bottom-y};
    let e = targets[target-1];
    if (["object","character","text"].includes(action)) {
      e = {id:crypto.randomUUID(), type:action, ...(photo ? place(box,frame) : box),
        description:action==="text" ? "" : value, text:action==="text" ? value : ""};
      if (photo) e.referenceId = entry.id;
      if (addPoses && !photo && action==="character") e.pose = defaultPose();
      elements.push(e);
      changes.push("Add "+action+" · "+value);
    } else if (!e || !elements.includes(e)) {
      throw Error("The selected element is unavailable. Try again.");
    } else if (action === "remove") {
      elements.splice(elements.indexOf(e),1);
      changes.push("Remove · "+name(e));
    } else if (action === "box") {
      Object.assign(e,box);
      changes.push("Reposition · "+name(e));
    } else if (action === "describe" || action === "rewrite") {
      changes.push((photo ? "Add posed character" : action==="rewrite" ? "Change text" : "Describe "+name(e))+" · "+value);
      e[action==="rewrite" ? "text" : "description"] = value;
    } else {
      const end = LIMB_ENDS.find(i=>limbName(i)===action);
      if (!e.pose || !reachLimb(e.pose,0,end,{x:x*e.pose.canvas_width,y:y*e.pose.canvas_height})) {
        throw Error("That limb cannot move there within the pose frame. Try a smaller movement.");
      }
      changes.push("Move "+action+" · "+name(e));
    }
    changed.add(e.id);
  }
  if (elements.length>64 || elements.filter(e=>e.pose).length>20) throw Error("This proposal exceeds 64 elements or 20 poses. Try a smaller selection.");
  const next = normalizeSpatialInput({...draft, elements});
  resolveAttachments(next.elements, size, draft.elements);
  if (JSON.stringify(next.elements)===JSON.stringify(draft.elements)) throw Error("No changes to preview. Try a more specific request.");
  return {elements:next.elements, changes, changed};
}

export async function suggestScene(context, instruction, addPoses, signal, progress) {
  const {task,entry,draft,size,selected,selectedIds,fetchApi,analysisSettings} = context;
  const image = entry?.image;
  let elements = draft.elements, frame, poses = [], candidates;
  if (task === "photo") {
    if (addPoses) {
      progress("Extracting editable poses…");
      const {detections} = await previewStructureGuide({image,guide:{type:"pose",input:"photo",fit:"fit"}},fetchApi,size,signal,true,poseThreshold(draft));
      const {canvas_width,canvas_height} = detections.pose;
      ({items:poses,candidates} = detectedCharacters(detections,canvas_width,canvas_height,entry.id,draft.elements.length));
    }
    elements = poses;
  } else if (task === "describe") {
    elements = elements.filter(e=>e.id===selected);
    frame = photoFrame(await context.imageReferenceWithDimensions(image), size);
  }
  signal.throwIfAborted();
  progress(image ? "Reading the photo…" : "Planning scene edits…");
  const settings = Object.fromEntries(Object.entries(analysisSettings()).filter(([k])=>
    /^(llm_provider$|llamacpp_|ollama_|kobold_url$|keep_models_loaded$|request_timeout$)/.test(k)));
  const result = await requestReferenceRegion(fetchApi, "scene", {...settings, task, instruction,
    image, elements:sceneHints(elements,selectedIds,frame)},signal);
  const proposal = sceneProposal({...context,poses,addPoses},result);
  if (candidates) {
    const fit = photoFrame(result, size);
    for (const c of candidates) if (c.hidden) c.hidden = place(c.hidden, fit);
    proposal.candidates = candidates;
  }
  return proposal;
}
