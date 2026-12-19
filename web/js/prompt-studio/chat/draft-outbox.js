import { installDialogFocus } from '../ui/dialog-focus.js';
import { storageSnapshot } from '../core/storage-snapshot.js';

// Durable intent only: recovering a record never executes a queue request.
const MAX_DRAFT_BYTES = 32 * 1024 * 1024;
export function draftTabKey(product, storage) {
  const key = 'promptstudio.draft.tab.v1';
  try {
    storage ||= globalThis.sessionStorage;
    let id = storage.getItem(key);
    if (!id) { id = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`; storage.setItem(key,id); }
    return `${product}:${id}`;
  } catch (_) { return `${product}:storage-unavailable`; }
}

export function createDraftOutbox(options = {}) {
  // An installed companion may never open. Start each isolated archive or
  // submission worker on its first operation, including startup recovery.
  let store;
  return Object.fromEntries(['put', 'putReceipt', 'get', 'list', 'keys', 'acknowledge', 'remove', 'close']
    .map(method => [method, (...args) => {
      if (method === 'close' && !store) return Promise.resolve();
      store ??= openDraftOutbox(options);
      const operation = store[method](...args);
      if (method === 'close') store = null;
      return operation;
    }]));
}

function openDraftOutbox({database='promptstudio-draft-outbox-v1', indexedDB=globalThis.indexedDB, worker=true, ownsRecords=false} = {}) {
  // Size checks/encoding and IndexedDB transactions run outside the UI thread.
  // Injected storage implementations and browsers without workers use the same
  // transaction implementation below, including its explicit failure reporting.
  if (worker && typeof Worker === 'function' && indexedDB === globalThis.indexedDB) {
    let client;
    try { client = new Worker(new URL('./draft-worker.js', import.meta.url), { type: 'module' }); } catch (_) { /* CSP fallback. */ }
    if (client) {
      let sequence = 0, failure = null;
      const pending = new Map();
      const baselines = new Map();
      client.onmessage = ({ data }) => {
        const request = pending.get(data.id);
        if (!request) return;
        pending.delete(data.id);
        if (data.error) request.reject(new Error(data.error));
        else request.resolve(data.result);
      };
      client.onerror = event => {
        failure = new Error(event.message || 'Background draft storage is unavailable. Export unsaved changes before closing.');
        for (const request of pending.values()) request.reject(failure);
        pending.clear();
      };
      const call = (method, args) => new Promise((resolve, reject) => {
        if (failure) { reject(failure); return; }
        const id = ++sequence;
        pending.set(id, { resolve, reject });
        try {
          let baseline;
          const records = args[1]?.chatBaseline;
          if ((method === 'put' || method === 'putReceipt') && records) {
            const previous = baselines.get(args[0]) || {};
            baseline = { updates: Object.entries(records).filter(([key, value]) => previous[key] !== value),
              removed: Object.keys(previous).filter(key => !Object.hasOwn(records, key)) };
            const record = { ...args[1] };
            delete record.chatBaseline;
            args = [args[0], record];
          }
          // An unchanged baseline can contain megabytes of serialized graphs.
          // Its worker copy is already current; only send changed entries.
          client.postMessage({ id, database, method, args, baseline });
          if (baseline) baselines.set(args[0], { ...records });
          if (method === 'close') baselines.clear();
        }
        catch (error) { pending.delete(id); reject(error); }
      });
      const methods = Object.fromEntries(['put', 'putReceipt', 'get', 'list', 'keys', 'acknowledge', 'remove', 'close']
        .map(method => [method, (...args) => call(method, args)]));
      // Slow IndexedDB writes must not accumulate unlimited cloned archives in
      // the worker's message queue. Keep only the latest pending checkpoint per
      // tab; all callers settle after that newer checkpoint is durable.
      const active = new Map(), queued = new Map();
      const send = (key, entry) => {
        active.set(key, (active.get(key) || 0) + 1);
        call('putReceipt', [key, entry.record]).then(
          result => entry.waiters.forEach(waiter => waiter.resolve(result)),
          error => entry.waiters.forEach(waiter => waiter.reject(error)),
        ).finally(() => {
          const remaining = active.get(key) - 1;
          if (remaining) { active.set(key, remaining); return; }
          active.delete(key);
          const next = queued.get(key);
          if (next) { queued.delete(key); send(key, next); }
        });
      };
      const flush = () => {
        for (const [key, entry] of queued) { queued.delete(key); send(key, entry); }
      };
      let exiting = false;
      const onPageHide = () => { exiting = true; flush(); };
      const onPageShow = () => { exiting = false; };
      globalThis.addEventListener?.('pagehide', onPageHide);
      globalThis.addEventListener?.('pageshow', onPageShow);
      const result = {
        ...methods,
        putReceipt(key, record) {
          return new Promise((resolve, reject) => {
            if (exiting || !active.has(key)) { send(key, {record, waiters:[{resolve, reject}]}); return; }
            const entry = queued.get(key) || {waiters:[]};
            // Preserve call-time metadata, sharing only immutable saved graphs.
            entry.record = storageSnapshot(record);
            entry.waiters.push({resolve, reject});
            queued.set(key, entry);
          });
        },
      };
      // Reads, acknowledgements, and explicit puts are ordering barriers.
      for (const method of ['put', 'get', 'list', 'keys', 'acknowledge', 'remove', 'close']) {
        result[method] = (...args) => {
          flush();
          const operation = methods[method](...args);
          if (method === 'close') return operation.finally(() => {
            globalThis.removeEventListener?.('pagehide', onPageHide);
            globalThis.removeEventListener?.('pageshow', onPageShow);
            client.terminate();
          });
          return operation;
        };
      }
      return result;
    }
  }
  let opening;
  const open = () => opening ||= new Promise((resolve,reject) => {
    if (!indexedDB) { reject(new Error('Durable browser storage is unavailable. Export your unsaved draft.')); return; }
    const request = indexedDB.open(database,1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts',{keyPath:'key'});
    request.onerror = () => { opening=null; reject(request.error); };
    request.onblocked = () => { opening=null; reject(new Error('Draft storage is blocked by another open Studio tab.')); };
    request.onsuccess = () => { request.result.onversionchange=()=>request.result.close(); resolve(request.result); };
  });
  const transaction = async (mode,operation) => {
    const db=await open();
    return new Promise((resolve,reject) => {
      const tx=db.transaction('drafts',mode);
      let result;
      tx.oncomplete=()=>resolve(result);
      tx.onerror=tx.onabort=()=>reject(tx.error || new Error('Draft storage could not be committed.'));
      operation(tx.objectStore('drafts'),value=>{result=value;});
    });
  };
  return {
    async putReceipt(key, record) {
      const saved = await this.put(key, record);
      return { mutation: saved.mutation, chatCount: saved.chats?.length || 0 };
    },
    async put(key,record) {
      // Worker messages already own their structured clone. Filter unchanged
      // records before taking a copy in the no-worker fallback too.
      let draft={...record,key,version:1,saved_at:Date.now()};
      if (draft.chatBaseline) {
        const baseline = draft.chatBaseline;
        draft.chats = draft.chats.filter(chat => {
          const value = baseline[chat.id];
          return !value || (typeof value === 'string' ? value : JSON.stringify(value)) !== JSON.stringify(chat);
        });
        draft.baseChats = draft.chats.map(chat => baseline[chat.id]).filter(Boolean)
          .map(value => typeof value === 'string' ? JSON.parse(value) : value);
        delete draft.chatBaseline;
      }
      if (!ownsRecords) draft = structuredClone(draft);
      if (new TextEncoder().encode(JSON.stringify(draft)).length>MAX_DRAFT_BYTES) throw new Error('Draft exceeds Prompt Studio’s 32 MiB recovery-copy limit. Server saving may still succeed. Export unsaved changes before closing.');
      return transaction('readwrite',(store,done)=>{ store.put(draft); done(draft); });
    },
    get: key => transaction('readonly',(store,done)=>{const request=store.get(key);request.onsuccess=()=>done(request.result||null);}),
    list: () => transaction('readonly',(store,done)=>{const request=store.getAll();request.onsuccess=()=>done(request.result);}),
    keys: () => transaction('readonly',(store,done)=>{const request=store.getAllKeys();request.onsuccess=()=>done(request.result);}),
    // A late server acknowledgement must not delete a newer local edit.
    acknowledge: (key,mutation) => transaction('readwrite',(store,done)=>{
      const request=store.get(key);request.onsuccess=()=>{
        const saved=request.result;
        if (saved && Number(saved.mutation)<=Number(mutation)) {store.delete(key);done(true);} else done(false);
      };
    }),
    remove: key => transaction('readwrite',(store,done)=>{store.delete(key);done(true);}),
    async close() { if(opening) (await opening).close(); opening=null; },
  };
}

export function exportDraft(record, ownerDocument=globalThis.document) {
  const encoded=JSON.stringify({version:1,exported_at:Date.now(),draft:record},null,2);
  const view=ownerDocument.defaultView;
  const url=view.URL.createObjectURL(new view.Blob([encoded],{type:'application/json'}));
  const link=ownerDocument.createElement('a');
  link.href=url;link.download=`promptstudio-draft-${Date.now()}.json`;link.click();
  view.setTimeout(()=>view.URL.revokeObjectURL(url),1000);
}

const storageFailures = new WeakMap();

function draftButton(doc, label, action) {
  const button = doc.createElement('button');
  button.type = 'button'; button.textContent = label;
  button.dataset.promptstudioAllowDisconnected = 'true';
  button.addEventListener('click', action);
  return button;
}

// Read directly from memory: even an oversized or blocked IndexedDB write can be inspected.
// Expand collections lazily and page long strings rather than rendering megabytes of JSON.
export function viewUnsavedDraft(record, doc = globalThis.document) {
  const element = (tag, text) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const dialog = element('dialog');
  dialog.className = 'promptstudio-draft-preview';
  dialog.setAttribute('aria-label', 'Unsaved draft');
  dialog.style.cssText = 'box-sizing:border-box;width:min(900px,94vw);max-width:94vw;max-height:85vh;overflow:hidden;flex-direction:column;background:#202127;color:#eee;border:1px solid #666;border-radius:10px;padding:20px;overflow-wrap:anywhere;font:14px/1.5 system-ui,sans-serif';
  const labels = { chats: 'Changed chats', baseChats: 'Previously saved chats', projects: 'Projects', base: 'Previously saved projects', composerText: 'Unsent message' };
  const fieldLabel = key => labels[key] || String(key).replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ');
  function field(key, value) {
    const row = element('details');
    row.style.cssText = 'margin:8px 0;padding-left:10px;border-left:1px solid #666;min-width:0';
    const collection = value !== null && typeof value === 'object';
    const keys = collection ? Object.keys(value) : null;
    const title = collection ? `${keys.length} ${Array.isArray(value) ? 'items' : 'fields'}`
      : String(value ?? '(empty)').slice(0, 120) + (String(value ?? '').length > 120 ? '…' : '');
    row.append(element('summary', `${fieldLabel(key)} — ${title}`));
    row.addEventListener('toggle', () => {
      if (!row.open || row.childElementCount > 1) return;
      if (collection) {
        let offset = 0;
        const more = draftButton(doc, 'Show more items', () => append());
        const append = () => {
          more.remove();
          const end = Math.min(offset + 40, keys.length);
          for (; offset < end; offset++) {
            const childKey = keys[offset];
            const child = value[childKey];
            const label = Array.isArray(value) ? `${offset + 1}${child?.name || child?.title ? ` · ${String(child.name || child.title).slice(0, 100)}` : ''}` : childKey;
            row.append(field(label, child));
          }
          if (offset < keys.length) row.append(more);
        };
        append();
      } else {
        const text = String(value ?? '(empty)');
        let offset = 0;
        const pre = element('pre');
        pre.style.cssText = 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:320px;overflow:auto;font:inherit';
        const position = element('p');
        const previous = draftButton(doc, 'Previous text', () => { offset -= 8000; render(); });
        const next = draftButton(doc, 'Next text', () => { offset += 8000; render(); });
        const render = () => {
          pre.textContent = text.slice(offset, offset + 8000) || '(empty)';
          position.textContent = `Characters ${text.length ? offset + 1 : 0}–${Math.min(offset + 8000, text.length)} of ${text.length}`;
          previous.disabled = offset === 0; next.disabled = offset + 8000 >= text.length;
        };
        render(); row.append(pre);
        if (text.length > 8000) row.append(position, previous, next);
      }
    });
    return row;
  }
  dialog.append(element('h2', 'Unsaved draft'), element('p', 'The recovery copy from when browser storage failed. Expand a section to inspect it. It can include whole chats or projects and their saved comparison versions. Your edits stay intact when you close this preview.'));
  const content = element('div');
  content.style.cssText = 'overflow:auto;min-height:0;flex:1';
  for (const [key, value] of Object.entries(record)) content.append(field(key, value));
  const actions = element('div');
  actions.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;flex-shrink:0;padding-top:12px;border-top:1px solid #666;margin-top:12px';
  actions.append(draftButton(doc, 'Export unsaved draft', () => exportDraft(record, dialog.ownerDocument)), draftButton(doc, 'Close', () => dialog.close()));
  dialog.append(content, actions);
  for (const button of actions.children) button.style.cssText = 'font:inherit;color:inherit;background:#353740;border:1px solid #777;border-radius:6px;padding:7px 12px;cursor:pointer';
  installDialogFocus(dialog);
  dialog.addEventListener('close', () => dialog.remove());
  doc.body.append(dialog); dialog.showModal(); dialog.style.display = 'flex';
}

export function clearDraftStorageFailure(container, record) {
  if (!container) return;
  const failure = storageFailures.get(container);
  // A late success must not clear a warning about newer edits.
  if (record && failure && Number(record.mutation) < Number(failure.record.mutation)) return;
  storageFailures.delete(container);
  container.querySelector('[data-draft-failure]')?.remove();
}

export function showDraftStorageFailure(container, record, message) {
  if (!container) return;
  let failure = storageFailures.get(container);
  if (failure?.message === message) {
    failure.record = record;
    if (failure.dismissed || container.querySelector('[data-draft-failure]')) return;
  } else {
    failure = { record, message, dismissed: false };
    storageFailures.set(container, failure);
  }
  container.querySelector('[data-draft-failure]')?.remove();
  const doc = container.ownerDocument;
  const notice = doc.createElement('div');
  notice.dataset.draftFailure = 'true'; notice.setAttribute('role', 'alert');
  const text = doc.createElement('p'); text.textContent = message;
  const dismiss = draftButton(doc, 'Dismiss warning', () => { failure.dismissed = true; notice.remove(); });
  dismiss.title = 'Hide this warning without deleting your edits. This does not save the draft.';
  notice.append(text,
    draftButton(doc, 'View draft', () => viewUnsavedDraft(failure.record, notice.ownerDocument)),
    draftButton(doc, 'Export unsaved draft', () => exportDraft(failure.record, notice.ownerDocument)), dismiss);
  container.prepend(notice);
}
