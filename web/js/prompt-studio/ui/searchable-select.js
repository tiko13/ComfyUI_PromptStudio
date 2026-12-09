import { createOptionPanel } from "./select-option-panel.js";

let nextId = 0;
const normalize = value => value.replaceAll("\\", "/").toLowerCase();
const clamp = (value, min, max) => Math.max(min, Math.min(value, max));

// Fixed popovers use layout-viewport coordinates. Zoom, panning and the
// on-screen keyboard can leave only part of that viewport visible.
function visibleBounds(doc) {
  const view = doc.defaultView;
  const viewport = view.visualViewport;
  const width = viewport?.width ?? doc.documentElement.clientWidth;
  const height = viewport?.height ?? doc.documentElement.clientHeight;
  const insetX = Math.min(8, width / 4);
  const insetY = Math.min(8, height / 4);
  const left = (viewport?.offsetLeft ?? 0) + insetX;
  const top = (viewport?.offsetTop ?? 0) + insetY;
  return {
    left, top, right: left + width - 2 * insetX, bottom: top + height - 2 * insetY,
    maxHeight: Math.min(480, height * 0.65, height - 2 * insetY),
  };
}

function folderEntries(items, folderType) {
  function folder(label) {
    return { label, folders: new Map(), files: [] };
  }
  const root = folder("");
  for (const item of items) {
    const parts = (item.path || item.name).replaceAll("\\", "/").split("/");
    parts.pop();
    // A typed catalog has already been scoped to its top-level model folder.
    if (folderType && folderType.trim() !== "*") parts.shift();
    let parent = root;
    for (const part of parts) {
      if (!parent.folders.has(part)) parent.folders.set(part, folder(part));
      parent = parent.folders.get(part);
    }
    parent.files.push({ label: item.label.split(/[\\/]/).at(-1), title: item.path || item.name, item });
  }
  function contents(parent) {
    const folders = Array.from(parent.folders.values()).sort((a, b) => a.label.localeCompare(b.label));
    return folders.map(child => ({ label: child.label, children: contents(child) })).concat(parent.files);
  }
  return contents(root);
}

/** Browse relative folders or search the whole catalog. Only leaves commit. */
export function createSearchableSelect({ items, label, placeholder, emptyText, onSelect, folderType }) {
  const root = document.createElement("div");
  root.className = "promptstudio-searchable-select";
  const input = document.createElement("input");
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = items.length ? placeholder : emptyText;
  input.disabled = !items.length;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-label", label);
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-expanded", "false");
  function popup(id) {
    const el = input.ownerDocument.createElement("div");
    el.id = id;
    el.className = "promptstudio-searchable-options";
    el.setAttribute("popover", "manual");
    return el;
  }
  const list = popup(`promptstudio-searchable-select-${++nextId}`);
  list.setAttribute("aria-label", label);
  list.hidden = true;
  input.setAttribute("aria-controls", list.id);
  const folders = folderEntries(items, folderType);
  const search = items.map(item => ({
    label: folderType?.trim() === "*" && !item.path ? item.name.replaceAll("\\", "/") : item.label,
    title: item.path || item.name, item, terms: normalize(`${item.label} ${item.name}`),
  }));
  const panels = [];
  let hoverTimer;
  let pendingRow;
  let positionFrame = 0;
  let positionView = null;
  let stopPositionTracking = () => {};

  function cancelHover() {
    clearTimeout(hoverTimer);
    pendingRow = null;
  }

  function trimAfter(panel) {
    cancelHover();
    while (panels.length > 1 && panels.at(-1) !== panel) {
      const child = panels.pop();
      child.anchor.setAttribute("aria-expanded", "false");
      child.anchor.removeAttribute("aria-owns");
      child.list.remove();
    }
  }

  function close() {
    stopPositionTracking();
    trimAfter(panels[0]);
    panels.length = 0;
    if (list.matches(":popover-open")) list.hidePopover();
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    input.value = "";
  }

  function sidePlacement(panel, screen) {
    const bounds = panel.list.getBoundingClientRect();
    const leftRoom = bounds.left - screen.left;
    const rightRoom = screen.right - bounds.right;
    const preferred = Math.min(256, screen.right - screen.left);
    const room = Math.max(leftRoom, rightRoom);
    const beside = room >= Math.min(160, preferred);
    const width = beside ? Math.min(preferred, room) : preferred;
    const leftward = leftRoom >= width && (panel.leftward || rightRoom < width);
    return {
      bounds, width, beside, leftward,
      left: clamp(leftward ? bounds.left - width : bounds.right, screen.left, screen.right - width),
    };
  }

  function positionChildren(screen = visibleBounds(input.ownerDocument)) {
    const ancestors = [];
    for (const child of panels.slice(1)) {
      const anchor = child.anchor.getBoundingClientRect();
      const { bounds, width, left, beside, leftward } = sidePlacement(child.parent, screen);
      if (anchor.bottom <= bounds.top || anchor.top >= bounds.bottom) {
        goBack(child);
        break;
      }
      child.leftward = leftward;
      // A direction change can put the new level over an earlier menu.
      child.back.hidden = beside && !ancestors.some(rect => left < rect.right && left + width > rect.left);
      ancestors.push(bounds);
      child.list.style.width = `${width}px`;
      child.list.style.maxHeight = `${screen.maxHeight}px`;
      child.list.style.left = `${left}px`;
      child.list.style.top = `${clamp(anchor.top, screen.top, screen.bottom - child.list.getBoundingClientRect().height)}px`;
    }
  }

  function positionList() {
    if (!input.isConnected || !input.getClientRects().length) {
      close();
      return;
    }
    const rect = input.getBoundingClientRect();
    // Standalone Studio moves controls out of its hidden ComfyUI host frame.
    // Resolve the current document after adoption, not the creation window.
    const screen = visibleBounds(input.ownerDocument);
    const gap = 4;
    const width = Math.min(Math.max(rect.width, 280), screen.right - screen.left);
    list.style.width = `${width}px`;
    const below = Math.max(0, screen.bottom - rect.bottom - gap);
    const above = Math.max(0, rect.top - gap - screen.top);
    const neededHeight = Math.min(screen.maxHeight, list.scrollHeight + 2);
    const upwards = below < neededHeight && above > below;
    list.style.maxHeight = `${Math.min(screen.maxHeight, upwards ? above : below)}px`;
    const height = list.getBoundingClientRect().height;
    list.style.left = `${clamp(rect.left, screen.left, screen.right - width)}px`;
    list.style.top = `${clamp(upwards ? rect.top - gap - height : rect.bottom + gap, screen.top, screen.bottom - height)}px`;
    positionChildren(screen);
  }

  function trackPosition() {
    stopPositionTracking();
    const doc = input.ownerDocument;
    positionView = doc.defaultView;
    let queued = false;
    const update = () => {
      if (input.ownerDocument !== doc) { trackPosition(); return; }
      if (queued || list.hidden) return;
      queued = true;
      positionFrame = positionView.requestAnimationFrame(() => { queued = false; if (!list.hidden) positionList(); });
    };
    doc.addEventListener('scroll', update, true);
    positionView.addEventListener('resize', update);
    positionView.visualViewport?.addEventListener('resize', update);
    positionView.visualViewport?.addEventListener('scroll', update);
    const resize = new positionView.ResizeObserver(update);
    const mutations = new positionView.MutationObserver(update);
    // Observe layout causes, not every progress tick elsewhere in the panel.
    for (let node = input; node; node = node.parentElement) {
      resize.observe(node);
      mutations.observe(node, {childList:true,attributes:true,attributeFilter:['class','style','hidden','open']});
    }
    stopPositionTracking = () => {
      doc.removeEventListener('scroll', update, true);
      positionView?.removeEventListener('resize', update);
      positionView?.visualViewport?.removeEventListener('resize', update);
      positionView?.visualViewport?.removeEventListener('scroll', update);
      resize.disconnect();mutations.disconnect();
      positionView?.cancelAnimationFrame(positionFrame);
    };
    update();
  }

  function highlight(panel, index, scroll = false) {
    const row = panel.highlight(index, scroll);
    if (row) input.setAttribute("aria-activedescendant", row.id);
    else input.removeAttribute("aria-activedescendant");
    return row;
  }

  function goBack(child) {
    trimAfter(child.parent);
    highlight(child.parent, child.parent.active);
  }

  function expand(panel, index, enter) {
    const anchor = highlight(panel, index, enter);
    let child = panels[panels.indexOf(panel) + 1];
    if (child?.anchor !== anchor) {
      trimAfter(panel);
      const entry = panel.entries[index];
      const el = popup(`${anchor.id}-group`);
      el.setAttribute("role", "group");
      el.setAttribute("aria-label", entry.label);
      const back = input.ownerDocument.createElement("button");
      back.type = "button";
      back.tabIndex = -1;
      back.className = "promptstudio-folder-back";
      back.textContent = `‹  ${entry.label}`;
      back.setAttribute("aria-label", `Back from ${entry.label}`);
      child = createOptionPanel(el, entry.children, true, panels.length + 1, back);
      Object.assign(child, { parent: panel, anchor, back });
      back.onclick = () => goBack(child);
      anchor.setAttribute("aria-expanded", "true");
      anchor.setAttribute("aria-owns", el.id);
      panels.push(child);
      root.append(el);
      el.showPopover();
      positionChildren();
    }
    if (enter) highlight(child, 0, true);
  }

  function choose(panel, index) {
    const entry = panel.entries[index];
    if (!entry) return;
    if (entry.children) expand(panel, index, true);
    else {
      close();
      onSelect?.(entry.item.name);
    }
  }

  function targetRow(event) {
    const row = event.target.closest("[data-index]");
    const panel = panels.find(p => p.list === row?.parentElement);
    return panel && { panel, row, index: Number(row.dataset.index) };
  }

  root.addEventListener("pointerdown", event => {
    if (event.target.closest("[popover]")) event.preventDefault();
  });
  root.addEventListener("click", event => {
    const target = targetRow(event);
    if (target) choose(target.panel, target.index);
  });
  function hoverRow(panel, index) {
    if (panel.entries[index].children) {
      // When a submenu must cover its trigger, wait for a click or tap.
      if (sidePlacement(panel, visibleBounds(input.ownerDocument)).beside) {
        expand(panel, index, false);
        return;
      }
    }
    if (panel.active !== index) {
      trimAfter(panel);
      highlight(panel, index);
    }
  }
  // React to mouse movement, not pointerover events caused by keyboard layout
  // changes. Allow a diagonal crossing of sibling rows on the way to a submenu.
  root.addEventListener("pointermove", event => {
    if (event.pointerType === "touch") return;
    const target = targetRow(event);
    if (pendingRow && pendingRow === target?.row) return;
    cancelHover();
    if (!target) return;
    const { panel, index, row } = target;
    const child = panels[panels.indexOf(panel) + 1];
    if (!child) hoverRow(panel, index);
    else if (child.anchor !== row) {
      pendingRow = row;
      hoverTimer = setTimeout(() => {
        cancelHover();
        if (row.isConnected) hoverRow(panel, index);
      }, 180);
    }
  });
  root.addEventListener("pointerleave", cancelHover);

  function open(query = "") {
    trimAfter(panels[0]);
    const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
    const entries = terms.length ? search.filter(entry => terms.every(term => entry.terms.includes(term))) : folders;
    const tree = !terms.length && folders.some(entry => entry.children);
    const role = tree ? "tree" : "listbox";
    list.setAttribute("role", role);
    input.setAttribute("aria-haspopup", role);
    list.replaceChildren();
    const panel = createOptionPanel(list, entries, tree, 1);
    panels.splice(0, panels.length, panel);
    if (!entries.length) {
      const empty = input.ownerDocument.createElement("div");
      empty.setAttribute("role", "status");
      empty.textContent = "No matching LoRAs";
      list.append(empty);
    }
    list.hidden = false;
    if (!list.matches(":popover-open")) list.showPopover();
    list.scrollTop = 0;
    positionList();
    if (list.hidden) return;
    trackPosition();
    input.setAttribute("aria-expanded", "true");
    highlight(panel, entries.length ? 0 : -1);
  }

  input.addEventListener("focus", () => { open(); input.select(); });
  input.addEventListener("click", () => { if (list.hidden) open(input.value); });
  input.addEventListener("input", () => open(input.value));
  input.addEventListener("blur", close);
  input.addEventListener("keydown", event => {
    if (event.isComposing) return;
    cancelHover();
    const deepest = panels.at(-1);
    const panel = deepest?.active < 0 && deepest.parent ? deepest.parent : deepest;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!panel) open();
      else if (panel.entries.length) {
        trimAfter(panel);
        const delta = event.key === "ArrowDown" ? 1 : -1;
        highlight(panel, (panel.active + delta + panel.entries.length) % panel.entries.length, true);
      }
    } else if (event.key === "ArrowRight" && panel?.entries[panel.active]?.children) {
      event.preventDefault();
      expand(panel, panel.active, true);
    } else if (event.key === "ArrowLeft" && deepest?.parent) {
      event.preventDefault();
      goBack(deepest);
    } else if (event.key === "Enter" && panel) {
      event.preventDefault();
      event.stopPropagation();
      choose(panel, panel.active);
    } else if (event.key === "Escape" && panel) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  });
  root.append(input, list);
  return { element: root };
}
