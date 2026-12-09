// Summaries are display-only. Keep them out of editable records and save payloads.
export function sidebarRecords(summaries, loaded) {
  const rows = new Map(summaries);
  for (const record of loaded) rows.set(record.id, record);
  return [...rows.values()];
}

export function rememberSummaries(target, page, append = false) {
  if (!append) target.clear();
  for (const row of page.summaries || []) target.set(row.id, row);
}

export function detailLoader(load) {
  const pending = new Map();
  return id => {
    if (!pending.has(id)) pending.set(id, load(id).finally(() => pending.delete(id)));
    return pending.get(id);
  };
}
