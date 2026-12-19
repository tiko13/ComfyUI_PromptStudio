import {completedImages} from "../chat/image-reference.js";
import {choiceMediaKey} from "../generation/intermediate-choice.js";
import {installDialogFocus} from "./dialog-focus.js";

export function recentGenerations(chat) {
  const seen = new Set(), results = [];
  for (const {message,image} of completedImages(chat)) {
    const key = choiceMediaKey(image);
    if (message.role === "user" || image.intermediate || image.type === "temp" || seen.has(key)) continue;
    seen.add(key);
    results.push({image, version:message.promptId || message.id});
    if (results.length === 12) break;
  }
  return results;
}

// Opening another chat here reads only its recent page. The current chat
// and its generation controls stay active throughout.
export function pickRecentGeneration({doc, references, imageUrl, signal, el, button, select, hint = "Choose an image to add to Scene sources."}) {
  const panel = el("dialog","",doc.body,"ps-spatial-editor ps-recent-generations");
  panel.setAttribute("aria-label","Recent generations");
  const header = el("div","",panel,"ps-spatial-header");
  el("h2","Recent generations",header);
  const close = () => panel.close();
  button("Cancel",close,header);
  const chats = el("select","",panel);
  chats.setAttribute("aria-label","Source chat");
  el("option","Current chat",chats).value = "";
  for (const chat of references.recentChats()) el("option",chat.title || "Untitled chat",chats).value = chat.id;
  chats.hidden = chats.options.length === 1;
  const status = el("p","",panel,"ps-spatial-muted");
  status.setAttribute("role","status");
  const grid = el("div","",panel,"ps-recent-grid");
  let request = 0;
  async function load() {
    const token = ++request;
    grid.replaceChildren();
    status.textContent = "Loading recent results…";
    try {
      const chat = await references.generationChat(chats.value);
      if (!panel.open || token !== request) return;
      if (!chat) throw Error("Chat unavailable. Choose another chat.");
      const results = recentGenerations(chat);
      status.textContent = results.length ? hint : "No saved generations in the recent messages.";
      for (const {image,version} of results) {
        const tile = button("",()=>{close();select(image);},grid);
        const label = image.subfolder ? image.subfolder+"/"+image.filename : image.filename;
        tile.title = label;
        tile.setAttribute("aria-label","Use "+label);
        tile.disabled = true;
        const thumb = el("img","",tile);
        const caption = el("span",image.filename,tile);
        thumb.alt = ""; thumb.loading = "lazy"; thumb.decoding = "async";
        thumb.onload = () => {tile.disabled = false;};
        thumb.onerror = () => {
          thumb.hidden = true;
          caption.textContent = "Image unavailable";
          tile.setAttribute("aria-label",label+" unavailable");
        };
        thumb.src = imageUrl(image,version);
      }
    } catch (error) {
      if (token === request && panel.open) status.textContent = error.message;
    }
  }
  chats.onchange = load;
  signal.addEventListener("abort",close,{once:true});
  panel.addEventListener("close",()=>{signal.removeEventListener("abort",close);panel.remove();},{once:true});
  installDialogFocus(panel); panel.showModal(); load();
}
