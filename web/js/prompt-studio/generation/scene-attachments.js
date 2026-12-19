// Coordinates in the pose file are pixels. A character box is a normalized
// letterbox shared by the preview, the guide and any attached elements.
export function poseFrame(box, width, height) {
  const {canvas_width:w, canvas_height:h} = box.pose;
  const scale = Math.min(box.width * width / w, box.height * height / h);
  return {scale, origin:[(box.x + box.width/2)*width - w*scale/2, (box.y + box.height/2)*height - h*scale/2]};
}

export function attachmentPoint(parent, joint, {width, height}) {
  if (parent?.type !== "character") return null;
  if (joint === -1) return [parent.x + parent.width/2, parent.y + parent.height/2];
  const points = parent.pose?.people[0].pose_keypoints_2d;
  if (!Number.isInteger(joint) || !points?.[joint*3+2]) return null;
  const {scale, origin} = poseFrame(parent, width, height);
  return [(origin[0]+points[joint*3]*scale)/width, (origin[1]+points[joint*3+1]*scale)/height];
}

export function normalizeAttachment(value) {
  if (typeof value?.parent !== "string" || !value.parent || !Number.isInteger(value.joint)
      || value.joint < -1 || value.joint >= 18) return null;
  const offset = n => Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0;
  return {parent:value.parent, joint:value.joint, dx:offset(value.dx), dy:offset(value.dy)};
}

// An explicit child move changes its offset. Moving both together must not
// double-translate the child. Keep offsets intact at a clipped canvas edge.
export function resolveAttachments(elements, size, before = []) {
  if (!elements.some(e => e.attachment)) return;
  const byId = new Map(elements.map(e => [e.id,e]));
  const previous = new Map(before.map(e => [e.id,e]));
  const moved = e => {
    const old = previous.get(e.id);
    return old && ["x","y","width","height"].some(key => old[key] !== e[key]);
  };
  for (const e of elements) {
    const link = e.attachment;
    if (!link) continue;
    const parent = byId.get(link.parent);
    const point = attachmentPoint(parent, link.joint, size);
    if (e.type === "character" || !point) {
      delete e.attachment;
      continue;
    }
    if (moved(e) && !moved(parent)) {
      link.dx = e.x + e.width/2 - point[0];
      link.dy = e.y + e.height/2 - point[1];
    }
    e.x = Math.max(0, Math.min(1-e.width, point[0]+link.dx-e.width/2));
    e.y = Math.max(0, Math.min(1-e.height, point[1]+link.dy-e.height/2));
  }
}
