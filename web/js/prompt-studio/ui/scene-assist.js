import {suggestScene} from "../generation/scene-assist.js";
import {installDialogFocus} from "./dialog-focus.js";

// Keep previews separate from history until the user accepts one batch.
export function openSceneAssist(context) {
  const {doc, el, button, task, entry, imageUrl, size, signal, draft, drawBoxes, accept} = context;
  const edit = task==="edit", photo = task==="photo";
  const controller = new AbortController();
  const dialog = el("dialog","",doc.body,"ps-spatial-editor ps-scene-assist");
  const title = edit ? "Scene assist" : photo ? "Build from photo" : "Describe from photo";
  dialog.setAttribute("aria-label", title);
  const body = el("div","",dialog,"ps-assist-body");
  el("h2", title, body);
  el("p", edit ? "Describe a change or start a scene. Use “this” for the selection."
    : photo ? "Add people, objects and readable text to the draft. The full photo goes to your selected vision model."
    : "Your selected vision model will describe the boxed subject using the full linked photo.", body,"ps-spatial-muted");
  const preview = el("div","",body,"ps-spatial-canvas");
  preview.style.aspectRatio = size.width+" / "+size.height;
  preview.style.width = "min(100%, "+(35*size.width/size.height)+"dvh)";
  const compare = button("Show original",()=>{original=!original;draw();},body);
  let proposal, original = false;
  function draw() {
    preview.replaceChildren();
    if (entry) {
      const img = el("img","",preview,"ps-spatial-background");
      img.src = imageUrl(entry.image); img.alt = "Linked photo";
    }
    const show = proposal && !original;
    drawBoxes(preview, show ? proposal.elements : draft.elements, show ? proposal.changed : new Set(context.selectedIds));
    compare.hidden = !proposal;
    compare.textContent = original ? "Show proposal" : "Show original";
    preview.hidden = !entry && !draft.elements.length && !proposal;
  }
  const input = el("textarea","",body);
  input.rows = 2; input.maxLength = 4000;
  input.setAttribute("aria-label","Scene request");
  input.placeholder = edit ? "Move the cyclist to the left and add a red suitcase on the right."
    : photo ? "Optional focus, such as foreground subjects" : "Optional detail, such as fabric and color";
  const option = el("label",photo ? "Extract editable poses" : "Give new characters a standing pose",body,"ps-spatial-field");
  const poses = el("input","",option); poses.type = "checkbox";
  option.hidden = !context.allowPose || (!photo && !edit);
  if (context.moveGuide) el("p","Extracting poses moves the active guide into the scene when you accept.",body,"ps-spatial-muted");
  if (context.structureOnly) el("p","This workflow uses poses. Boxes and descriptions are editing aids.",body,"ps-spatial-muted");
  const status = el("div","",body); status.setAttribute("role","status");
  const list = el("ul","",body);
  const actions = el("div","",dialog,"ps-spatial-footer");
  const close = () => dialog.close();
  button("Cancel",close,actions);
  const run = button("Preview",suggest,actions);
  const apply = button("Use changes",()=>{
    try {accept(proposal); close();}
    catch (error) {status.textContent=error.message;apply.disabled=true;}
  },actions);
  function reset() {
    original=false; proposal=null; list.replaceChildren(); status.textContent="";
    run.className="ps-spatial-primary"; run.disabled=edit && !input.value.trim();
    apply.hidden=true; draw();
  }
  input.oninput = () => {
    if(proposal) reset();
    run.disabled=edit && !input.value.trim();
  };
  poses.onchange=reset;
  async function suggest() {
    reset();
    run.disabled=input.disabled=poses.disabled=true;
    try {
      const result = await suggestScene(context,input.value.trim(),poses.checked,controller.signal,
        message=>{status.textContent=message;});
      if (!dialog.open) return;
      proposal=result; draw();
      status.textContent="Review before adding to your draft.";
      for (const change of proposal.changes) el("li",change,list);
      apply.hidden=apply.disabled=false;
      run.className=""; apply.className="ps-spatial-primary";
      body.scrollTop=0; apply.focus({preventScroll:true});
    } catch (error) {
      status.textContent = error.name==="AbortError" ? "Analysis timed out. Try again." : error.message;
      status.scrollIntoView({block:"nearest"});
    } finally {run.disabled=input.disabled=poses.disabled=false;}
  }
  signal.addEventListener("abort",close,{once:true});
  dialog.addEventListener("close",()=>{
    controller.abort();signal.removeEventListener("abort",close);dialog.remove();
  },{once:true});
  installDialogFocus(dialog); reset(); dialog.showModal();
  if (edit) input.focus();
}
