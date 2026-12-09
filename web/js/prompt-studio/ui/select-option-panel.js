/** A scrollable picker level. Render large catalogs in batches, including when
 * ArrowUp wraps directly from the first item to the last. */
export function createOptionPanel(list, entries, tree, level, back = null) {
  const panel = { list, entries, active: -1 };
  const doc = list.ownerDocument;
  const batchSize = 80;
  let start = 0;
  let end = 0;

  function rows(from, to) {
    const fragment = doc.createDocumentFragment();
    for (let index = from; index < to; index++) {
      const entry = entries[index];
      const row = doc.createElement("div");
      row.id = `${list.id}-${index}`;
      row.dataset.index = String(index);
      row.setAttribute("role", tree ? "treeitem" : "option");
      row.setAttribute("aria-setsize", String(entries.length));
      row.setAttribute("aria-posinset", String(index + 1));
      row.setAttribute("aria-selected", "false");
      if (tree) row.setAttribute("aria-level", String(level));
      if (entry.children) {
        row.setAttribute("aria-expanded", "false");
        row.setAttribute("aria-label", entry.label);
      }
      row.textContent = entry.label;
      row.title = entry.title || entry.label;
      fragment.append(row);
    }
    return fragment;
  }

  function appendBatch() {
    const next = Math.min(end + batchSize, entries.length);
    list.append(rows(end, next));
    end = next;
  }

  list.onscroll = () => {
    if (list.scrollTop < 40 && start > 0) {
      const previousHeight = list.scrollHeight;
      const next = Math.max(0, start - batchSize);
      const earlier = rows(next, start);
      if (back) back.after(earlier);
      else list.prepend(earlier);
      start = next;
      list.scrollTop += list.scrollHeight - previousHeight;
    }
    if (end < entries.length && list.scrollTop + list.clientHeight >= list.scrollHeight - 100) appendBatch();
  };

  panel.highlight = (index, scroll) => {
    const rowAt = i => list.children[i - start + (back ? 1 : 0)];
    if (panel.active >= start) rowAt(panel.active)?.setAttribute("aria-selected", "false");
    panel.active = index;
    if (index < 0 || !entries[index]) return null;
    if (index < start || index >= end + batchSize) {
      start = Math.max(0, index - batchSize + 1);
      end = start;
      list.replaceChildren();
      if (back) list.append(back);
    }
    while (index >= end) appendBatch();
    const row = rowAt(index);
    row.setAttribute("aria-selected", "true");
    if (scroll) {
      const bottom = row.offsetTop + row.offsetHeight;
      if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
      else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
    }
    return row;
  };
  if (back) list.append(back);
  appendBatch();
  return panel;
}
