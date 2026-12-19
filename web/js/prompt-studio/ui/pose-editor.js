import {createSession, loadProject, mountEditor, readPose, readPresetFile, saveProject, writePose} from "../vendor/realpose.js";
import {normalizePose, PARTS, poseFile, visibleJointBounds} from "../generation/pose.js";
import {installDialogFocus} from "./dialog-focus.js";

function fromPose(data) {
  return createSession(readPose(data, {topology:"openpose18", coordinates:"pixels"}));
}

export function projectedPose(session) {
  const raw = writePose(session.document, {flattenVisibility:true, includeDimensions:true});
  // Keep the full coordinates in saveProject. The Studio guide uses zero
  // confidence for missing joints on every edge, never a joint pinned to the border.
  for (const person of raw.people) {
    for (const key of Object.keys(PARTS)) {
      const points = person[key] || [];
      for (let i = 0; i < points.length; i += 3) {
        const x = points[i], y = points[i+1];
        if (x < 0 || y < 0 || x > raw.canvas_width || y > raw.canvas_height) {
          points[i] = points[i+1] = points[i+2] = 0;
        }
      }
    }
  }
  const data = normalizePose(raw);
  if (!data || !data.people.some(visibleJointBounds)) throw Error("Place at least one visible joint before applying.");
  return data;
}

// Legacy 2D data stays authoritative if another tool has changed the joints.
export function poseSession(data, original, project) {
  if (project?.schemaVersion === 1) {
    try {
      // Popouts can receive JSON from the host frame. Recreate plain objects
      // in this realm before RealPose validates their prototypes.
      const loaded = loadProject(structuredClone(project));
      const pose = projectedPose(loaded.session);
      if (pose.canvas_width === data.canvas_width && pose.canvas_height === data.canvas_height
          && pose.people.length === data.people.length && pose.people.every((person, i) =>
            Object.entries(person).every(([key, points]) =>
              points.every((v, j) => Math.abs(v - data.people[i][key][j]) < 1e-6)))) return loaded;
    } catch { /* Refit a damaged or incompatible project from its saved 2D guide. */ }
  }
  const session = fromPose(original);
  if (JSON.stringify(original) !== JSON.stringify(data)) session.restore(fromPose(data).snapshot());
  return {session, warnings:project ? ["The pose changed. Rebuilt controls from its saved joints."] : []};
}

// A transferred reference becomes one cropped local canvas per visible person.
// Rebase the rig's parent transform once and keep the new canvas as its reset point.
export function cropProjects(reference, crops) {
  if (!reference?.project) return [];
  const {session} = poseSession(reference.data, reference.original, reference.project);
  return session.document.people.filter((_, i) => visibleJointBounds(reference.data.people[i])).map(({id}, i) => {
    const local = session.isolate(id);
    if (!local.crop(...crops[i], 1, true).ok) return null;
    return saveProject(local.isolate(id));
  });
}

function personalLibrary(fetchApi, signal) {
  return async (method, data) => {
    const response = await fetchApi("/promptstudio/prompt-studio/pose-presets", {
      method, signal, cache:"no-store", headers:{"Content-Type":"application/json","X-RealPose":"presets"},
      body:data ? JSON.stringify(data) : undefined,
    });
    const result = structuredClone(await response.json());
    if (!response.ok) throw Error(result.error || "Cannot access pose presets.");
    if (method === "GET") {
      const entries = result.entries.filter(({name, preset, project}) => {
        try {
          if (project) return loadProject(project).session.document.people.length === 1;
          return !!readPresetFile({version:1, name, preset});
        } catch { return false; }
      });
      return {entries, skipped:result.entries.length - entries.length};
    }
    return result;
  };
}

async function backdrop(doc, editor, url, region) {
  const image = doc.createElement("img");
  image.src = url;
  await image.decode();
  const {x,y,width,height} = region || {x:0,y:0,width:1,height:1};
  const w = image.naturalWidth, h = image.naturalHeight;
  editor.setBackground(await createImageBitmap(image, Math.round(x*w), Math.round(y*h),
    Math.max(1,Math.round(width*w)), Math.max(1,Math.round(height*h))));
}

export function openPoseEditor({doc, data, original = data, project, sourceImage = null, sourceRegion = null,
  imageUrl, fetchApi = (...args) => fetch(...args), apply, valid = () => true, signal, single = false}) {
  const initial = normalizePose(original), current = normalizePose(data);
  if (!current?.people.length || !initial?.people.length) throw Error("This pose has no editable joint data.");
  const {session, warnings} = poseSession(current, initial, project);
  const trigger = doc.activeElement, dialog = doc.createElement("dialog");
  dialog.className = "ps-reference-dialog ps-pose-dialog";
  dialog.setAttribute("aria-label", "Edit pose");
  dialog.innerHTML = `<header><h2>Edit pose</h2><button type="button">Cancel</button></header>
    <div class="ps-realpose"></div>
    <footer><small role="status"></small><button type="button" class="ps-pose-apply">Apply pose</button></footer>`;
  const cancel = dialog.querySelector("header button"), save = dialog.querySelector("footer button");
  const status = dialog.querySelector("small"), mount = dialog.querySelector(".ps-realpose");
  const lifetime = new AbortController();
  doc.body.append(dialog);
  installDialogFocus(dialog);
  dialog.showModal();
  const editor = mountEditor(mount, session, {part:"body", fit:true, files:false, single, fixedCanvas:true,
    maxPeople:20, presetProvider:personalLibrary(fetchApi, lifetime.signal)});
  status.textContent = warnings.join(" ");
  if (sourceImage) backdrop(doc, editor, imageUrl(sourceImage), sourceRegion).catch(() => {
    if (dialog.open) status.textContent = "Photo unavailable. You can still edit the saved pose.";
  });
  const close = () => dialog.close();
  signal?.addEventListener("abort", close, {once:true});
  dialog.addEventListener("close", () => {
    lifetime.abort();
    signal?.removeEventListener("abort", close);
    editor.dispose();
    dialog.remove();
    if (trigger?.isConnected && !trigger.disabled) trigger.focus({preventScroll:true});
  }, {once:true});
  cancel.onclick = close;
  dialog.oncancel = event => { if (save.disabled) event.preventDefault(); };
  save.onclick = async () => {
    if (!valid() || save.disabled) return;
    try {
      if (session.active) throw Error("Finish the current adjustment before applying.");
      const pose = projectedPose(session), project = saveProject(session);
      if (single && pose.people.length !== 1) throw Error("Each character needs one person.");
      mount.inert = save.disabled = cancel.disabled = true;
      status.textContent = "Saving pose…";
      const file = single ? null : await poseFile(doc, pose);
      if (!valid() || !dialog.open) return;
      await apply({file, data:pose, project, original:initial, sourceImage, sourceRegion});
      close();
    } catch (error) {
      status.textContent = error.message;
    } finally {
      mount.inert = save.disabled = cancel.disabled = false;
    }
  };
  dialog.getPoseView = editor.getView;
  return dialog;
}
