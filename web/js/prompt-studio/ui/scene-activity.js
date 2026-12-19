export function bindSceneActivity(button, toggle) {
  let rows = [], disabled = false, hovered = false, timer, tip, win, key;
  function dismiss() {
    win?.clearTimeout(timer);
    win?.removeEventListener("blur", dismiss);
    win?.removeEventListener("resize", dismiss);
    win?.removeEventListener("keydown", escape, true);
    tip?.remove();
    tip = null;
  }
  function escape(event) {
    if (event.key === "Escape") dismiss();
  }
  function leave(event) {
    if (event.relatedTarget && (button.contains(event.relatedTarget) || tip?.contains(event.relatedTarget))) return;
    hovered = false;
    dismiss();
  }
  function show() {
    if (!hovered || !rows.length || !button.isConnected || !button.matches(":hover") || button.disabled) return;
    const doc = button.ownerDocument;
    tip = doc.createElement("div");
    tip.className = "ps-scene-tooltip";
    tip.setAttribute("role", "tooltip");
    if (tip.showPopover) tip.setAttribute("popover", "manual");
    const add = (tag, text, parent = tip) => {
      const node = doc.createElement(tag);
      node.textContent = text;
      parent.append(node);
      return node;
    };
    add("strong", disabled ? "Disabled" : "Active for next generation").className = disabled ? "ps-scene-disabled" : "ps-scene-active";
    const list = add("ul", "");
    for (const row of rows) add("li", row, list);
    add("small", disabled ? "Right-click Scene editor to re-enable all" : "Right-click Scene editor to disable all");
    tip.addEventListener("pointerleave", leave);
    doc.body.append(tip);
    tip.showPopover?.();
    const rect = button.getBoundingClientRect();
    const above = rect.top >= win.innerHeight - rect.bottom;
    tip.style.maxHeight = Math.max(0, (above ? rect.top : win.innerHeight - rect.bottom) - 8) + "px";
    tip.style.left = Math.max(8, Math.min(rect.left, win.innerWidth - tip.offsetWidth - 8)) + "px";
    tip.style[above ? "bottom" : "top"] = (above ? win.innerHeight - rect.top : rect.bottom) + "px";
  }
  function schedule() {
    dismiss();
    if (!hovered || !rows.length) return;
    win = button.ownerDocument.defaultView;
    win.addEventListener("blur", dismiss);
    win.addEventListener("resize", dismiss);
    win.addEventListener("keydown", escape, true);
    timer = win.setTimeout(show, 300);
  }
  button.addEventListener("pointerenter", event => {
    if (event.pointerType !== "mouse" || tip) return;
    hovered = true;
    schedule();
  });
  button.addEventListener("pointerleave", leave);
  button.addEventListener("click", dismiss);
  button.addEventListener("contextmenu", event => {
    if (!rows.length || button.disabled) return;
    event.preventDefault();
    event.stopPropagation();
    dismiss();
    toggle(!disabled);
  });
  return (context, next, paused) => {
    const nextKey = JSON.stringify([context, next, paused]);
    if (key === nextKey && win === button.ownerDocument.defaultView) return;
    key = nextKey;
    rows = next;
    disabled = paused;
    schedule();
  };
}
