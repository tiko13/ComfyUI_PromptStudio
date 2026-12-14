import { api } from "/scripts/api.js";
import { requireHistoryIndex, prepareHistoryIndex } from "../ui/history-maintenance.js";
import { createDraftOutbox, draftTabKey, exportDraft, showDraftStorageFailure, clearDraftStorageFailure } from "./draft-outbox.js";
import { archiveDraft, showDraftReviews, draftDifferences, applyDraftDifference, draftChatLabel } from './draft-review.js';

import { CHAT_SYNC_CHANNEL, CHAT_MESSAGE_PAGE_SIZE } from "../core/constants.js";
import { state } from "../core/state.js";
import { consultMessagesAfterClear } from "../consult/model.js";

import { HISTORY_SAVE_TIMEOUT_MS, validateStoreResponse } from "./store-response.js";
import { newChatWorkflowSelections } from "../settings/workflow-defaults.js";
import { backgroundTask } from "../core/scheduling.js";
import { backgroundData } from "../core/background-data.js";
import { storageSnapshot, storageSignature, changedRecords } from "../core/storage-snapshot.js";
import { createSubmissionJournal } from "../generation/submission-journal.js";
import { interruptedSubmissionMessage } from "../generation/recovery.js";
import { rememberSummaries, detailLoader } from "./sidebar-records.js";

const CHAT_PAGE_SIZE = 20;
const CHAT_PAGE_MAX = 100;

export function createChatStoreController({
  activeChat,
  captureEditorSettings,
  deduplicateEmptyChats,
  imageReferenceKey,
  newChatStudioSettings,
  normalizeChat,
  pruneExpiredConsultMessages,
  refreshSecondaryInstructionsControl,
  refreshStudioStatus,
  refreshWorkflowControls,
  renderChatHistory,
  renderChatList,
  renderConsultHistory,
  restoreChatState,
  resumeConsultJobs,
  resumeSyncedGeneration,
  recoverStudioSubmissions,
  setStatus,
}) {
const acknowledgedChats = new Map();
const acknowledgedSignatures = new Map();
const draftOutbox = createDraftOutbox();
const submissionJournal = createSubmissionJournal('image', 'messages');
const loadChatDetail = detailLoader(async id => {
  const response = await api.fetchApi(`/promptstudio/prompt-studio/chats?chat_id=${encodeURIComponent(id)}&message_limit=${CHAT_MESSAGE_PAGE_SIZE}`);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Chat could not be opened.");
  requireHistoryIndex(data, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats);
  validateStoreResponse(data, 'chats');
  if (state.chatDeletedIds.has(id) || !state.chatSummaries.has(id)) return null;
  const current = state.chats.find(chat => chat.id === id);
  if (current) return current;
  const raw = data.chats.find(chat => chat.id === id);
  if (!raw) throw new Error("Chat could not be found.");
  if (data.revision < state.chatRevision) throw new Error("History changed while opening this chat. Select it again.");
  const chat = normalizeChat(raw);
  acknowledgeChats([raw], [chat]);
  state.chats.push(chat);
  return chat;
});
let messagePageVersion = 0;
let storeWriteFinished = Promise.resolve();
const loadEarlierMessages = detailLoader(async id => {
  const chat = state.chats.find(item => item.id === id);
  const window = chat?.messageWindow;
  if (!window?.remaining) return false;
  const params = new URLSearchParams({chat_id:id, message_limit:String(CHAT_MESSAGE_PAGE_SIZE),
    before_message:window.first, before_position:String(window.remaining)});
  let data;
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await api.fetchApi('/promptstudio/prompt-studio/chats?' + params);
    data = await response.json();
    if (!response.ok) throw new Error(data.error || "Earlier messages could not be loaded.");
    // Let an in-flight save install its own baseline before extending it.
    while (state.chatSaveInFlight) await storeWriteFinished;
    if (chat.messageWindow !== window || !state.chats.includes(chat)) return false;
    if (data.revision >= state.chatRevision) break;
    if (attempt) throw new Error("Chat history changed. Try loading earlier messages again.");
  }
  const page = data.chats?.find(item => item.id === id);
  if (!page?.messageWindow || !Array.isArray(page.messages)) throw new Error("Invalid message history page.");
  const previous = {...acknowledgedChats.get(id)};
  const before = unsubmitted.get(id);
  const submitted = () => before ? {...chat, ...before} : chat;
  const clean = acknowledgedSignatures.get(id) === storageSignature(submitted());
  const pageIds = new Set(page.messages.map(message => message.id));
  const trackedIds = window.trackedIds.filter(key => !pageIds.has(key));
  const tracked = new Set(trackedIds);
  const deleted = state.chatDeletedMessageIds.get(id);
  const existing = new Map(chat.messages.map(message => [message.id, message]));
  const older = normalizeChat({...page, updatedAt:chat.updatedAt}).messages;
  chat.messages = [
    ...chat.messages.filter(message => tracked.has(message.id)),
    ...older.filter(message => !deleted?.has(message.id)).map(message => existing.get(message.id) || message),
    ...chat.messages.filter(message => !tracked.has(message.id) && !pageIds.has(message.id)),
  ];
  chat.messageWindow = {...page.messageWindow, trackedIds};
  const saved = [...(previous.trackedMessages || []), ...previous.messages];
  previous.messages = [...saved.filter(message => tracked.has(message.id)), ...page.messages,
    ...saved.filter(message => !tracked.has(message.id) && !pageIds.has(message.id))];
  delete previous.trackedMessages;
  previous.messageWindow = chat.messageWindow;
  acknowledgedChats.set(id, previous);
  if (clean) acknowledgedSignatures.set(id, storageSignature(submitted()));
  messagePageVersion++;
  return true;
});
let draftMutation = 0;
let restoredComposerText = null;
let draftReviewInFlight = false;
let savedMutationVersion = state.chatMutationVersion;
let announcedRevision = 0;
let lastMaintenance = 0;
let dismissedSaveError = null;
let saveQueued = false;
// Background job results share a record with its editor. Preserve the last
// submitted value of each edited field until that chat is submitted again.
const unsubmitted = new Map();
function stageChatFields(chat, fields) {
  if (!chat) return;
  let before = unsubmitted.get(chat.id);
  if (!before) { before = {}; unsubmitted.set(chat.id, before); }
  for (const field of fields) {
    if (!Object.hasOwn(before, field)) before[field] = storageSnapshot(chat[field], field);
  }
}
function submittedChats() {
  return state.chats.map(chat => unsubmitted.has(chat.id) ? { ...chat, ...unsubmitted.get(chat.id) } : chat);
}
function submitChatFields(chat) {
  if (chat) unsubmitted.delete(chat.id);
}
function draftContainer() { return state.panel?.querySelector('.promptstudio-chat-sidebar'); }
function showChatFailure(error, loading = false) {
  if (!loading) {
    state.chatSaveError = error;
    if (dismissedSaveError === error.message) return;
  }
  setStatus(error.message || "Chat history could not be saved.", "warning");
  const container = draftContainer();
  if (!container) return;
  const attribute = loading ? 'data-chat-load-failure' : 'data-chat-save-failure';
  let notice = container.querySelector('[' + attribute + ']');
  const storageNotice = !loading && container.querySelector('[data-draft-failure]');
  if (storageNotice && notice !== storageNotice) {
    notice?.remove();
    notice = storageNotice;
    notice.setAttribute(attribute, 'true');
  }
  if (!notice) {
    notice = container.ownerDocument.createElement('div');
    notice.setAttribute(attribute, 'true');
    notice.setAttribute('role', 'alert');
    container.prepend(notice);
  }
  const text = container.ownerDocument.createElement('p');
  text.textContent = (error.message || error) + ' ' + (loading
    ? 'History is unavailable; new edits stay local until loading succeeds.'
    : 'Your edits remain in this tab. Retry saving or export them before closing.');
  const retry = container.ownerDocument.createElement('button');
  retry.type = 'button';
  retry.dataset.promptstudioAllowDisconnected = 'true';
  retry.textContent = loading ? 'Retry loading history' : 'Retry save';
  retry.addEventListener('click', async () => {
    retry.disabled = true;
    try {
      if (loading) await loadChats();
      else { saveChats({ immediate: true }); await state.chatSaveChain; }
    } finally { retry.disabled = false; }
  });
  if (storageNotice) {
    notice.querySelector('[data-save-retry]')?.remove();
    notice.querySelector('[data-save-detail]')?.remove();
    retry.dataset.saveRetry = 'true';
    text.dataset.saveDetail = 'true';
    notice.prepend(text, retry);
    notice.querySelector('button[title]')?.addEventListener('click', () => { dismissedSaveError = error.message; }, { once: true });
    return;
  }
  const download = container.ownerDocument.createElement('button');
  download.type = 'button';
  download.dataset.promptstudioAllowDisconnected = 'true';
  download.textContent = 'Export unsaved draft';
  download.addEventListener('click', () => exportDraft(draftRecord(), container.ownerDocument));
  notice.replaceChildren(text, retry, download);
  if (!loading) {
    const dismiss = container.ownerDocument.createElement('button');
    dismiss.type = 'button';
    dismiss.textContent = 'Dismiss warning';
    dismiss.dataset.promptstudioAllowDisconnected = 'true';
    dismiss.addEventListener('click', () => { dismissedSaveError = error.message; notice.remove(); });
    notice.append(dismiss);
  }
}
function draftRecord() {
  const record = {
    mutation: ++draftMutation, revision: state.chatRevision,
    activeChatId: state.activeChatId,
    chats: changedRecords(state.chats, acknowledgedSignatures),
    deletedChatIds: [...state.chatDeletedIds], deletedMessageIds: deletedMessageIdsPayload(),
    composerText: state.panel?.querySelector('#promptstudio-revision')?.value || '',
  };
  record.chatBaseline = Object.fromEntries(record.chats
    .filter(chat => acknowledgedChats.has(chat.id)).map(chat => [chat.id, acknowledgedChats.get(chat.id)]));
  return record;
}
async function writeDraft({ throwOnFailure = false } = {}) {
  const record = draftRecord();
  try {
    const receipt = await draftOutbox.putReceipt(draftTabKey('image'), record);
    delete record.chatBaseline;
    if (!receipt.chatCount && !record.composerText && !record.deletedChatIds.length && !Object.keys(record.deletedMessageIds).length) {
      await draftOutbox.acknowledge(draftTabKey('image'), record.mutation);
    }
    if (record.mutation === draftMutation) clearDraftStorageFailure(draftContainer(), record);
  }
  catch (error) {
    if (record.mutation === draftMutation) showDraftStorageFailure(draftContainer(),record,error.message);
    if (throwOnFailure) throw error;
  }
  return record;
}
function acknowledgeChats(chats, normalized = chats, live = normalized) {
  const current = new Map(live.map(chat => [chat.id, chat]));
  const baseline = new Map(normalized.map(chat => [chat.id, chat]));
  for (const chat of chats || []) {
    acknowledgedChats.set(chat.id, storageSnapshot(chat));
    const candidate = current.get(chat.id);
    // Loading an old format is not an edit. Migrate each chat when it is
    // actually changed; eagerly uploading a whole normalized page can exceed 100 MiB.
    const saved = baseline.get(chat.id) || chat;
    const equivalent = candidate === saved || (candidate && JSON.stringify(candidate) === JSON.stringify(saved));
    acknowledgedSignatures.set(chat.id, storageSignature(equivalent ? candidate : saved));
  }
}

async function readDraftReviewStore(ids) {
  const params = new URLSearchParams({sidebar:"1", limit:"1", include_active:"1"});
  for (const id of new Set(ids)) if (id) params.append("edited_chat", id);
  const response = await api.fetchApi('/promptstudio/prompt-studio/chats?' + params);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'History could not be loaded. Try again.');
  validateStoreResponse(data, 'chats');
  return { ...data, chats: data.chats.map(normalizeChat) };
}

async function reviewDifferences(draft) {
  const current = await readDraftReviewStore([draft.activeChatId, ...(draft.chats || []).map(chat => chat.id),
    ...(draft.deletedChatIds || []), ...Object.keys(draft.deletedMessageIds || {})]);
  const local = { chats: (draft.chats || []).map(normalizeChat) };
  const base = Array.isArray(draft.baseChats) ? { chats: draft.baseChats.map(normalizeChat) } : undefined;
  const items = draftDifferences(local, current, base);
  for (const id of draft.deletedChatIds || []) {
    const chat = current.chats.find(chat => chat.id === id);
    for (let index = items.length - 1; index >= 0; index--) if (items[index].path[1]?.id === id) items.splice(index, 1);
    if (chat) items.push({ id: `delete-chat:${id}`, path: ['chats', { id }], title: `${draftChatLabel(chat)} → Delete chat`, current: chat, value: undefined });
  }
  for (const [id, ids] of Object.entries(draft.deletedMessageIds || {})) {
    const chat = current.chats.find(chat => chat.id === id);
    for (const messageId of ids) {
      const message = chat?.messages?.find(message => message.id === messageId);
      if (message) {
        const path = ['chats', { id }, 'messages', { id: messageId }];
        const duplicate = items.findIndex(item => item.id === JSON.stringify(path));
        if (duplicate >= 0) items.splice(duplicate, 1);
        items.push({ id: JSON.stringify(path), path, title: `${draftChatLabel(chat)} → Delete message`, current: message, value: undefined });
      }
    }
  }
  if (draft.composerText) {
    const chat = current.chats.find(chat => chat.id === draft.activeChatId);
    const currentText = state.activeChatId === draft.activeChatId ? state.panel?.querySelector('#promptstudio-revision')?.value || '' : '';
    if (currentText !== draft.composerText) items.push({ id: 'composer', path: ['composerText'], title: `${draftChatLabel(chat)} → Unsent message`, current: currentText, value: draft.composerText });
  }
  return items;
}

async function applyReviewedDraft(item, draft) {
  if (state.busy || state.chatSyncInFlight) throw new Error('Wait for current work to finish, then apply this change.');
  if (item.id === 'composer') {
    const chat = state.chats.find(chat => chat.id === draft.activeChatId)
      || (await readDraftReviewStore([draft.activeChatId])).chats.find(chat => chat.id === draft.activeChatId);
    if (!chat) throw new Error('Restore the original chat from this draft first.');
    const input = state.panel?.querySelector('#promptstudio-revision');
    if (input.value !== item.current && input.value !== item.value) throw new Error('The unsent message changed. Open its original chat and refresh differences first.');
    if (!state.chats.some(saved => saved.id === chat.id)) state.chats.push(chat);
    state.activeChatId = chat.id;
    restoreChatState(chat); renderChatHistory(); renderConsultHistory(); renderChatList();
    input.value = item.value;
    await writeDraft({ throwOnFailure: true });
    return;
  }
  const operation = state.chatSaveChain.catch(() => {}).then(async () => {
    draftReviewInFlight = true;
    try { await applyReviewedChatDifference(item); }
    finally { draftReviewInFlight = false; }
  });
  state.chatSaveChain = operation.catch(() => {});
  return operation;
}

async function applyReviewedChatDifference(item) {
  // Check the reviewed value before flushing local saves, which may themselves merge history.
  const id = item.path[1].id;
  applyDraftDifference(await readDraftReviewStore([id]), item);
  if (state.chatMutationVersion !== savedMutationVersion) await persistChats();
  const mutation = state.chatMutationVersion;
  const current = await readDraftReviewStore([id]);
  const next = applyDraftDifference(current, item);
  if (mutation !== state.chatMutationVersion) throw new Error('History changed during review. Refresh differences and try again.');
  const selectedChat = next.chats.find(chat => chat.id === id);
  const chat = selectedChat ? normalizeChat(selectedChat) : null;
  if (chat) chat.updatedAt = Date.now();
  const response = await api.fetchApi('/promptstudio/prompt-studio/chats', {
    method: 'PUT', timeoutMs: HISTORY_SAVE_TIMEOUT_MS, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: current.revision, partial: true, chats: chat ? [chat] : [], deletedChatIds: chat ? [] : [id] }),
  });
  const result = await response.json();
  if (response.status === 409) throw new Error('Server history changed. Refresh differences and review this item again.');
  if (!response.ok) throw new Error(result.error || 'The change could not be saved. Try again.');
  validateStoreResponse(result);
  state.chatRevision = result.revision;
  if (chat) acknowledgeChats([chat]);
  else { acknowledgedChats.delete(id); state.chatSummaries.delete(id); }
  if (mutation === state.chatMutationVersion) {
    const index = state.chats.findIndex(saved => saved.id === id);
    if (!chat) { if (index >= 0) state.chats.splice(index, 1); acknowledgedChats.delete(id); }
    else { if (index >= 0) state.chats[index] = chat; else state.chats.push(chat); acknowledgeChats([chat]); }
    if (!state.chats.some(saved => saved.id === state.activeChatId)) state.activeChatId = state.chats[0]?.id || null;
    if (activeChat()) restoreChatState(activeChat());
    renderChatHistory(); renderConsultHistory(); renderChatList();
    refreshWorkflowControls(); refreshSecondaryInstructionsControl(); refreshStudioStatus();
  } else {
    // Background completion may add messages during the request. Retain those edits
    // while incorporating the reviewed field if it has not independently changed.
    try { state.chats = applyDraftDifference({ chats: state.chats }, item).chats; }
    catch (_) { /* A newer local edit owns this value and its scheduled save. */ }
  }
  state.chatSyncChannel?.postMessage({ type: 'chat-store-updated', revision: result.revision });
}

function showRecoveredDrafts() {
  return showDraftReviews({ container: draftContainer(), outbox: draftOutbox, key: draftTabKey('image'), differences: reviewDifferences, apply: applyReviewedDraft });
}
function chatPageUrl({ limit = CHAT_PAGE_SIZE, cursor = null, revision = null, includeActive = false, editedChats = [] } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: "0", sidebar: "1", message_limit:String(CHAT_MESSAGE_PAGE_SIZE) });
  if (cursor?.id) {
    params.set("before_activity", String(cursor.activity || 0));
    params.set("before_created", String(cursor.createdAt || 0));
    params.set("before_id", String(cursor.id));
  }
  if (revision != null) params.set("revision", String(revision));
  if (includeActive) params.set("include_active", "1");
  if (includeActive) params.set("include_pending", "1");
  if (includeActive && state.activeChatId) params.set("viewing_chat", state.activeChatId);
  if (includeActive) {
    const starts = Object.create(null);
    const readers = new Set([state.activeChatId, ...editedChats.map(chat => chat.id), ...unsubmitted.keys()]);
    for (const chat of state.chats) {
      if (!chat.messageWindow?.first || !readers.has(chat.id)) continue;
      const tracked = new Set(chat.messageWindow.trackedIds);
      starts[chat.id] = [chat.messageWindow.first, ...chat.messages.filter(m => !tracked.has(m.id)).slice(0, 3).map(m => m.id)];
    }
    if (Object.keys(starts).length) params.set("message_starts", JSON.stringify(starts));
    for (const id of new Set([...editedChats.map(chat => chat.id), ...unsubmitted.keys(),
      ...state.studioTurnBusyChatIds, ...[...state.studioPreparations.values()].map(item => item.chatId)])) {
      if (id) params.append("edited_chat", id);
    }
  }
  return `/promptstudio/prompt-studio/chats?${params}`;
}

function mergeChatMessages(remoteMessages, localMessages) {
  const merged = new Map();
  for (const message of [...remoteMessages, ...localMessages]) {
    const current = merged.get(message.id);
    if (!current) {
      merged.set(message.id, message);
      continue;
    }
    const newer = Number(message.updatedAt || message.createdAt) >= Number(current.updatedAt || current.createdAt)
      ? message
      : current;
    const older = newer === message ? current : message;
    const images = new Map();
    for (const image of [...(older.images || []), ...(newer.images || [])]) {
      const key = imageReferenceKey(image);
      if (key) images.set(key, image);
    }
    const combined = { ...older, ...newer, images: [...images.values()] };
    const finished = [newer, older].find(item => item.generationState === "complete" && item.images?.length);
    if (finished && newer.operationId === older.operationId && newer.text === interruptedSubmissionMessage) {
      Object.assign(combined, { promptId: finished.promptId, generationState: "complete", operationPhase: "complete",
        operationStatus: "Complete", text: finished.text || "" });
    }
    if (Array.isArray(older.variants) || Array.isArray(newer.variants)) {
      const variants = new Map();
      for (const variant of [...(older.variants || []), ...(newer.variants || [])]) {
        if (variant?.id) variants.set(variant.id, variant);
      }
      combined.variants = [...variants.values()].sort((left, right) => (
        Number(left.createdAt || 0) - Number(right.createdAt || 0)
        || String(left.id).localeCompare(String(right.id))
      ));
      const selectedVariantId = newer.variants?.[newer.variantIndex]?.id;
      const selectedIndex = combined.variants.findIndex((variant) => variant.id === selectedVariantId);
      combined.variantIndex = selectedIndex >= 0 ? selectedIndex : combined.variants.length - 1;
      combined.text = combined.variants[combined.variantIndex]?.text || combined.text;
      combined.proposal = combined.variants[combined.variantIndex]?.proposal || null;
      combined.generation = combined.variants[combined.variantIndex]?.generation || null;
    }
    merged.set(message.id, combined);
  }
  return [...merged.values()].sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id));
}

// Use the common baseline for independent edits. Keep the existing timestamp,
// variant and image merge rules for changes to the same value.
function rebaseChatValue(base, local, remote, combined) {
  const previous = JSON.stringify(base);
  if (JSON.stringify(local) === previous) return remote;
  if (JSON.stringify(remote) === previous) return local;
  if ([base, local, remote, combined].every(value => value && typeof value === "object" && !Array.isArray(value))) {
    const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);
    return Object.fromEntries([...keys].map(key => [key, rebaseChatValue(base[key], local[key], remote[key], combined[key])])
      .filter(([, value]) => value !== undefined));
  }
  if ([base, local, remote, combined].every(value => Array.isArray(value) && value.every(item => item?.id))) {
    const [before, ours, theirs] = [base, local, remote].map(items => new Map(items.map(item => [item.id, item])));
    const ordered = new Map(combined.map(item => [item.id, item]));
    for (const item of [...local, ...remote]) if (!ordered.has(item.id) && !before.has(item.id)) ordered.set(item.id, item);
    return [...ordered.values()].filter(item => !before.has(item.id) || (ours.has(item.id) && theirs.has(item.id)))
      .map(item => rebaseChatValue(before.get(item.id), ours.get(item.id), theirs.get(item.id), item));
  }
  return combined;
}

function mergeChatStores(remoteStore, localStore, baseline = null) {
  const remoteChats = Array.isArray(remoteStore?.chats) ? remoteStore.chats.map(normalizeChat) : [];
  const localChats = Array.isArray(localStore?.chats) ? localStore.chats.map(normalizeChat) : [];
  const merged = new Map(remoteChats.map((chat) => [chat.id, chat]));
  for (const localChat of localChats) {
    const remoteChat = merged.get(localChat.id);
    if (!remoteChat) {
      if (!baseline?.has(localChat.id)) merged.set(localChat.id, localChat);
      continue;
    }
    const newer = localChat.updatedAt >= remoteChat.updatedAt ? localChat : remoteChat;
    const older = newer === localChat ? remoteChat : localChat;
    const consultClearedAt = Math.max(
      Number(remoteChat.consultClearedAt || 0),
      Number(localChat.consultClearedAt || 0),
    );
    let combined = {
      ...older,
      ...newer,
      createdAt: Math.min(localChat.createdAt, remoteChat.createdAt),
      updatedAt: Math.max(localChat.updatedAt, remoteChat.updatedAt),
      messages: mergeChatMessages(remoteChat.messages, localChat.messages),
      consultClearedAt,
      consultMessages: consultMessagesAfterClear(
        mergeChatMessages(remoteChat.consultMessages, localChat.consultMessages),
        consultClearedAt,
      ),
    };
    if (baseline?.has(localChat.id)) {
      const base = normalizeChat(baseline.get(localChat.id));
      combined = rebaseChatValue(base, localChat, remoteChat, combined);
      if (remoteChat.messageWindow) combined.messageWindow = remoteChat.messageWindow;
      combined.consultMessages = consultMessagesAfterClear(combined.consultMessages, consultClearedAt);
      // A progress update from a second watcher cannot reopen a finished Consult job.
      const previousJob = base.consultPendingJob?.job_id;
      if (previousJob && combined.consultPendingJob?.job_id === previousJob) {
        if (remoteChat.consultPendingJob?.job_id !== previousJob) combined.consultPendingJob = remoteChat.consultPendingJob;
        else if (localChat.consultPendingJob?.job_id !== previousJob) combined.consultPendingJob = localChat.consultPendingJob;
      }
    }
    // A durable plot id is monotonic for the lifetime of its chat. Do not let a
    // stale normal-chat view erase it while resolving a cross-tab revision.
    const plotChat = localChat.plotId ? localChat : remoteChat.plotId ? remoteChat : null;
    if (plotChat) {
      combined.sessionMode = "plot";
      combined.plotId = plotChat.plotId;
      combined.plotDraft = plotChat.plotDraft || combined.plotDraft;
      combined.initialized = true;
      const summaries = [remoteChat.plotSummary, localChat.plotSummary]
        .filter((summary) => summary && typeof summary === "object" && !Array.isArray(summary));
      if (summaries.length) {
        combined.plotSummary = structuredClone(summaries.reduce((latest, summary) => (
          Number(summary.updatedAt || 0) >= Number(latest.updatedAt || 0) ? summary : latest
        )));
      }
    }
    merged.set(localChat.id, combined);
  }
  const activeChatId = localStore?.activeChatId || remoteStore?.activeChatId || null;
  return {
    activeChatId,
    chats: deduplicateEmptyChats([...merged.values()], activeChatId),
  };
}

function deletedMessageIdsPayload() {
  return Object.fromEntries(
    [...state.chatDeletedMessageIds.entries()]
      .map(([chatId, messageIds]) => [chatId, [...messageIds]])
      .filter(([chatId, messageIds]) => chatId && messageIds.length),
  );
}

function withoutDeletedMessages(store, deletedMessageIds) {
  const chats = (store?.chats || []).map((chat) => {
    const deleted = new Set(deletedMessageIds[chat?.id] || []);
    return deleted.size
      ? { ...chat, messages: (chat.messages || []).filter((message) => !deleted.has(message?.id)) }
      : chat;
  });
  return { ...store, chats };
}

function preserveEditorFields(storedChats) {
  if (!unsubmitted.size) return storedChats;
  const active = activeChat();
  if (active && Object.hasOwn(unsubmitted.get(active.id) || {}, "studioSettings")) captureEditorSettings();
  const liveChats = new Map(state.chats.map(chat => [chat.id, chat]));
  return storedChats.map(stored => {
    const before = unsubmitted.get(stored.id);
    const live = before && liveChats.get(stored.id);
    if (!live) return stored;
    const merged = { ...stored };
    for (const key of Object.keys(before)) {
      // Only carry an actual edit across the refresh. Some controls send input
      // before a value changes or when the user returns to the original value.
      if (storageSignature(live[key]) !== storageSignature(before[key])) merged[key] = live[key];
      before[key] = storageSnapshot(stored[key], key);
    }
    return merged;
  });
}

function applyChatStoreSnapshot(stored, { preserveActive = true, serverChats = stored.chats } = {}) {
  rememberSummaries(state.chatSummaries, stored);
  const previousActiveId = preserveActive ? state.activeChatId : null;
  const storedChats = Array.isArray(stored?.chats) ? stored.chats : [];
  const existing = new Map(state.chats.map(chat => [chat.id, chat]));
  // Preparations can still hold the chat across an awaited provider response.
  state.chats = deduplicateEmptyChats(
    preserveEditorFields(storedChats).map(chat => Object.assign(existing.get(chat.id) || {}, normalizeChat(chat))),
    previousActiveId || stored?.activeChatId,
  );
  acknowledgedChats.clear();
  acknowledgedSignatures.clear();
  acknowledgeChats(serverChats, serverChats.map(normalizeChat), submittedChats());
  state.chatRevision = Number(stored?.revision || state.chatRevision);
  state.chatPageOffset = Number(stored?.nextOffset ?? storedChats.length);
  state.chatPageCursor = stored?.nextCursor || null;
  state.chatTotal = Number(stored?.total ?? state.chats.length);
  state.chatHasMore = Boolean(stored?.hasMore) && state.chats.length < state.chatTotal;
  state.chatStoreLoaded = true;
  state.chatPersistenceBlocked = false;
  state.activeChatId = state.chats.some((chat) => chat.id === previousActiveId)
    ? previousActiveId
    : state.chats.some((chat) => chat.id === stored?.activeChatId)
      ? stored.activeChatId
      : state.chats[0]?.id || null;
  const chat = activeChat();
  if (chat) {
    restoreChatState(chat);
    refreshWorkflowControls();
    refreshSecondaryInstructionsControl();
    refreshStudioStatus();
  }
  renderChatHistory();
  renderConsultHistory();
  renderChatList();
  resumeConsultJobs();
  resumeSyncedGeneration();
}

async function writeChatStore(snapshot, revision, deletedChatIds = [], deletedMessageIds = {}) {
  const body = await backgroundData('encode', {
    ...snapshot,
    partial: true, revision, deletedChatIds, deletedMessageIds,
  });
  return api.fetchApi("/promptstudio/prompt-studio/chats", {
    method: "PUT",
    timeoutMs: HISTORY_SAVE_TIMEOUT_MS,
    headers: { "Content-Type": "application/json" },
    body,
  });
}

async function persistChats({ force = false } = {}) {
  if (state.chatPersistenceBlocked || !state.chatStoreLoaded) return;
  if (!force && savedMutationVersion === state.chatMutationVersion) return;
  if (Date.now() - lastMaintenance > 60000) {
    lastMaintenance = Date.now();
    if (pruneExpiredConsultMessages()) renderConsultHistory();
  }
  const checkpoint = draftMutation;
  state.chatSaveInFlight = true;
  let finishWrite;
  storeWriteFinished = new Promise(resolve => { finishWrite = resolve; });
  try {
    let snapshot, response, data, deletedChatIds, deletedMessageIds, saveMutationVersion;
    for (let attempt = 0; attempt < 4; attempt++) {
      saveMutationVersion = state.chatMutationVersion;
      deletedChatIds = [...state.chatDeletedIds];
      deletedMessageIds = deletedMessageIdsPayload();
      snapshot = storageSnapshot({ activeChatId: state.activeChatId, chats: changedRecords(submittedChats(), acknowledgedSignatures) });
      response = await writeChatStore(snapshot, state.chatRevision, deletedChatIds, deletedMessageIds);
      data = await response.json().catch(() => ({}));
      if (response.status !== 409 || attempt === 3) break;
      const mutation = state.chatMutationVersion;
      const pageVersion = messagePageVersion;
      const editedChats = changedRecords(submittedChats(), acknowledgedSignatures);
      const latestResponse = await api.fetchApi(chatPageUrl({
        limit: Math.min(CHAT_PAGE_MAX, Math.max(CHAT_PAGE_SIZE, state.chatPageOffset)),
        includeActive: true,
        editedChats,
      }), { timeoutMs: HISTORY_SAVE_TIMEOUT_MS });
      const latest = await latestResponse.json().catch(() => ({}));
      requireHistoryIndex(latest, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats);
      if (!latestResponse.ok) throw new Error(latest.error || `Chat synchronization failed (${latestResponse.status}).`);
      validateStoreResponse(latest, 'chats');
      if (mutation !== state.chatMutationVersion || pageVersion !== messagePageVersion) continue;
      const filteredLatest = withoutDeletedMessages({
        ...latest,
        chats: latest.chats.filter(chat => !state.chatDeletedIds.has(chat.id)),
      }, deletedMessageIdsPayload());
      const merged = mergeChatStores(filteredLatest, {
        activeChatId: state.activeChatId,
        chats: editedChats,
      }, acknowledgedChats);
      applyChatStoreSnapshot({ ...latest, ...merged }, { serverChats: latest.chats });
    }
    if (!response.ok) throw new Error(data.error || `Chat save failed (${response.status}).`);
    validateStoreResponse(data);
    void submissionJournal.acknowledge(snapshot.chats, deletedChatIds).catch(error => console.warn('Submission checkpoint cleanup failed.', error));
    const changed = snapshot.chats;
    for (const chat of changed) {
      acknowledgedChats.set(chat.id, chat);
      acknowledgedSignatures.set(chat.id, storageSignature(chat));
    }
    const retained = new Set(state.chats.map(chat => chat.id));
    for (const id of acknowledgedChats.keys()) if (!retained.has(id)) {
      acknowledgedChats.delete(id);
      acknowledgedSignatures.delete(id);
    }
    savedMutationVersion = saveMutationVersion;
    state.chatSaveError = null;
    dismissedSaveError = null;
    draftContainer()?.querySelector('[data-chat-save-failure]')?.remove();
    state.chatRevision = Number(data.revision || state.chatRevision);
    if (state.chatMutationVersion === saveMutationVersion) {
      deletedChatIds.forEach((chatId) => state.chatDeletedIds.delete(chatId));
      for (const [chatId, messageIds] of Object.entries(deletedMessageIds)) {
        const pending = state.chatDeletedMessageIds.get(chatId);
        messageIds.forEach((messageId) => pending?.delete(messageId));
        if (!pending?.size) state.chatDeletedMessageIds.delete(chatId);
      }
    }
    state.chatSyncChannel?.postMessage({ type: "chat-store-updated", revision: state.chatRevision });
    await draftOutbox.acknowledge(draftTabKey('image'), checkpoint).catch(() => {});
    clearDraftStorageFailure(draftContainer());
  } catch (error) {
    await writeDraft();
    throw error;
  } finally {
    state.chatSaveInFlight = false;
    finishWrite();
    if (announcedRevision > state.chatRevision) void refreshChatsFromServer();
  }
}

function saveChats() {
  // Initialization must not replace an existing browser draft with an empty one.
  if (!state.chatStoreLoaded && !state.chats.length) return;
  const previousChatIds = new Set(state.chats.map((chat) => chat.id));
  state.chats = deduplicateEmptyChats(state.chats, state.activeChatId);
  const retainedChatIds = new Set(state.chats.map((chat) => chat.id));
  previousChatIds.forEach((chatId) => {
    if (!retainedChatIds.has(chatId)) state.chatDeletedIds.add(chatId);
  });
  for (const id of unsubmitted.keys()) if (!retainedChatIds.has(id)) unsubmitted.delete(id);
  state.chatMutationVersion += 1;
  if (state.chatPersistenceBlocked || !state.chatStoreLoaded) return;
  if (!saveQueued) {
    saveQueued = true;
    state.chatSaveChain = state.chatSaveChain.catch(() => {}).then(() => backgroundTask(async () => {
      saveQueued = false;
      await persistChats();
    })).catch(error => showChatFailure(error));
  }
  return state.chatSaveChain;
}

async function refreshChatsFromServer({ force = false } = {}) {
  if (!state.chatStoreLoaded || state.chatPersistenceBlocked || state.chatSyncInFlight || state.chatPageLoading || draftReviewInFlight) return;
  if (state.chatSaveInFlight || saveQueued) return;
  // A failed save stays dirty until another submission succeeds.
  if (state.chatMutationVersion !== savedMutationVersion) return;
  const syncMutationVersion = state.chatMutationVersion;
  const pageVersion = messagePageVersion;
  const requestedRevision = announcedRevision;
  state.chatSyncInFlight = true;
  try {
    const response = await api.fetchApi(chatPageUrl({
      limit: Math.min(CHAT_PAGE_MAX, Math.max(CHAT_PAGE_SIZE, state.chatPageOffset)),
      revision: state.chatRevision,
      includeActive: true,
    }));
    if (response.status === 204) return;
    const stored = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(stored.error || `Chat synchronization failed (${response.status}).`);
    requireHistoryIndex(stored, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats);
    validateStoreResponse(stored, 'chats');
    if (Number(stored.revision || 0) <= state.chatRevision) return;
    // A generation or other local action may have changed chat state while this request was in flight.
    // Keep that state authoritative; its pending save will merge against the newer server revision.
    if (state.chatMutationVersion !== syncMutationVersion || messagePageVersion !== pageVersion || draftReviewInFlight) return;
    if (state.chatSaveInFlight) return;
    applyChatStoreSnapshot(stored, { preserveActive: true });
  } catch (error) {
    if (force) setStatus(error.message || "Chat history could not be synchronized.", "warning");
  } finally {
    state.chatSyncInFlight = false;
    if (announcedRevision > requestedRevision && announcedRevision > state.chatRevision) void refreshChatsFromServer();
  }
}

function setupChatSync() {
  if (!state.chatSyncTimer) {
    const onRevision = (revision) => {
      if (!Number.isSafeInteger(revision) || revision <= state.chatRevision) return;
      announcedRevision = Math.max(announcedRevision, revision);
      void refreshChatsFromServer();
    };
    api.addEventListener("promptstudio-chat-revision", event => onRevision(event.detail?.revision));
    api.addEventListener("reconnected", () => refreshChatsFromServer());
    // Also reconcile missed events after sleep, a socket outage or an older server.
    state.chatSyncTimer = window.setInterval(() => {
      if (!state.panel?.ownerDocument.hidden) void refreshChatsFromServer();
    }, 30000);
    window.addEventListener("focus", () => refreshChatsFromServer());
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshChatsFromServer();
    });
    if (typeof BroadcastChannel === "function") {
      const channel = new BroadcastChannel(CHAT_SYNC_CHANNEL);
      channel.addEventListener("message", event => {
        if (event.data?.type === "chat-store-updated") onRevision(event.data.revision);
      });
      state.chatSyncChannel = channel;
    }
  }
}

async function loadOlderChats() {
  if (
    !state.chatStoreLoaded
    || state.chatPersistenceBlocked
    || state.chatPageLoading
    || state.chatSyncInFlight
    || !state.chatHasMore
    || !state.chatPageCursor
  ) return;
  state.chatPageLoading = true;
  renderChatList();
  try {
    const response = await api.fetchApi(chatPageUrl({ cursor: state.chatPageCursor }));
    const stored = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(stored.error || `Older chats could not be loaded (${response.status}).`);
    requireHistoryIndex(stored, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats);
    validateStoreResponse(stored, 'chats');
    const existingIds = new Set(state.chats.map((chat) => chat.id));
    rememberSummaries(state.chatSummaries, stored, true);
    for (const chat of Array.isArray(stored.chats) ? stored.chats.map(normalizeChat) : []) {
      if (!existingIds.has(chat.id) && !state.chatDeletedIds.has(chat.id)) {
        state.chats.push(chat);
        acknowledgeChats([chat]);
        existingIds.add(chat.id);
      }
    }
    state.chatPageOffset += Number(stored.nextOffset || 0);
    state.chatPageCursor = stored.nextCursor || null;
    state.chatTotal = Number(stored.total ?? state.chatTotal);
    state.chatHasMore = Boolean(stored.hasMore) && state.chats.length < state.chatTotal;
    resumeSyncedGeneration();
  } catch (error) {
    setStatus(error.message || "Older chats could not be loaded.", "warning");
  } finally {
    state.chatPageLoading = false;
    renderChatList();
  }
}

async function loadChats() {
  let recoveredSubmission = false;
  // Preserve sessions written while initial history loading was unavailable.
  const pendingChats = !state.chatStoreLoaded ? state.chats.filter(chat => (
    chat.initialized || chat.mainPrompt || chat.finalPrompt || chat.messages?.length || chat.consultMessages?.length
  )) : [];
  const pendingActiveId = state.activeChatId;
  const pendingComposer = state.panel?.querySelector('#promptstudio-revision')?.value || '';
  try {
    let response = await api.fetchApi(chatPageUrl({ includeActive: true }));
    let stored = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(stored.error || `Chat load failed (${response.status}).`);
    if (await prepareHistoryIndex(stored, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats)) {
      response = await api.fetchApi(chatPageUrl({ includeActive: true }));
      stored = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(stored.error || `Chat load failed (${response.status}).`);
    }
    requireHistoryIndex(stored, draftContainer(), '/promptstudio/prompt-studio/chats', loadChats);
    validateStoreResponse(stored, 'chats');
    const storedChats = Array.isArray(stored.chats) ? stored.chats : [];
    rememberSummaries(state.chatSummaries, stored);
    const normalizedChats = storedChats.map(normalizeChat);
    state.chatRevision = Number(stored.revision || 0);
    state.chatDeletedIds.clear();
    state.chats = deduplicateEmptyChats(normalizedChats, stored.activeChatId);
    acknowledgedChats.clear();
    acknowledgedSignatures.clear();
    acknowledgeChats(storedChats, state.chats);
    const retainedIds = new Set(state.chats.map((chat) => chat.id));
    normalizedChats.forEach((chat) => {
      if (!retainedIds.has(chat.id)) state.chatDeletedIds.add(chat.id);
    });
    state.chatPageOffset = Number(stored.nextOffset ?? storedChats.length);
    state.chatPageCursor = stored.nextCursor || null;
    state.chatTotal = Number(stored.total ?? state.chats.length);
    state.chatHasMore = Boolean(stored.hasMore) && state.chats.length < state.chatTotal;
    state.chatStoreLoaded = true;
    state.chatPersistenceBlocked = false;
    savedMutationVersion = state.chatMutationVersion;
    state.activeChatId = state.chats.some((chat) => chat.id === stored.activeChatId)
      ? stored.activeChatId
      : state.chats[0]?.id || null;
    try {
      const draft = await draftOutbox.get(draftTabKey('image'));
      if (draft) {
        draftMutation = Math.max(draftMutation, Number(draft.mutation) || 0);
        if (Number(draft.revision) === state.chatRevision && Array.isArray(draft.chats)) {
          const deleted = new Set(draft.deletedChatIds || []);
          const affected = new Set(draft.chats.map(chat => chat.id));
          // A recovery copy can belong to a collapsed chat outside the current page.
          const missing = [...new Set([...affected, draft.activeChatId])].filter(id => id && !state.chats.some(chat => chat.id === id));
          if (missing.length) {
            const current = await readDraftReviewStore(missing);
            if (current.revision !== state.chatRevision) throw new Error("History changed during draft recovery. Reload to review your saved draft.");
            for (const chat of current.chats.filter(chat => missing.includes(chat.id))) {
              acknowledgeChats([chat]);
              state.chats.push(chat);
            }
          }
          const merged = mergeChatStores({chats:state.chats.filter(chat => affected.has(chat.id))}, draft);
          const combined = [...state.chats.filter(chat => !affected.has(chat.id)), ...merged.chats];
          state.chats = withoutDeletedMessages({chats:combined}, draft.deletedMessageIds || {}).chats.filter(chat=>!deleted.has(chat.id));
          for (const id of deleted) state.chatDeletedIds.add(id);
          for (const [id,ids] of Object.entries(draft.deletedMessageIds || {})) state.chatDeletedMessageIds.set(id,new Set(ids));
          if (state.chats.some(chat=>chat.id===draft.activeChatId)) state.activeChatId=draft.activeChatId;
          restoredComposerText = draft.composerText || null;
        } else if (draft.chats?.length || draft.deletedChatIds?.length || Object.keys(draft.deletedMessageIds || {}).length || draft.composerText) {
          await archiveDraft(draftOutbox, draftTabKey('image'), draft);
        }
      }
      await showRecoveredDrafts();
    } catch (error) { showDraftStorageFailure(draftContainer(),{chats:state.chats},error.message); }
    try {
      const restored = new Set();
      if (await submissionJournal.restore(state.chats, async id => {
        const response = await api.fetchApi(`/promptstudio/prompt-studio/chats?chat_id=${encodeURIComponent(id)}&message_limit=${CHAT_MESSAGE_PAGE_SIZE}`);
        if (response.status === 404) return null;
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Submission history could not be recovered.');
        validateStoreResponse(data, 'chats');
        const raw = data.chats.find(chat => chat.id === id);
        if (!raw) return null;
        const chat = normalizeChat(raw);
        acknowledgeChats([raw], [chat]);
        return chat;
      }, owner => restored.add(owner.id), async (owner, messageId) => {
        if (!owner.messageWindow?.remaining) return null;
        const params = new URLSearchParams({chat_id:owner.id, message_limit:"1", message_id:messageId});
        const response = await api.fetchApi('/promptstudio/prompt-studio/chats?' + params);
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Saved submission could not be checked.");
        return data.chats[0]?.messages.find(message => message.id === messageId);
      })) {
        state.chats = state.chats.map(chat => restored.has(chat.id) ? normalizeChat(chat) : chat);
        if (!state.chats.some(chat => chat.id === state.activeChatId)) state.activeChatId = state.chats[0]?.id || null;
        recoveredSubmission = true;
      }
    } catch (error) { showChatFailure(error); }
    for (const chat of pendingChats) {
      if (!state.chats.some(saved => saved.id === chat.id)) {
        state.chats.push(chat);
      }
    }
    if (pendingChats.some(chat => chat.id === pendingActiveId)) state.activeChatId = pendingActiveId;
    if (pendingComposer) restoredComposerText = pendingComposer;
  } catch (error) {
    // Keep any in-memory edits intact when a retry also fails.
    state.chatPageOffset = 0;
    state.chatPageCursor = null;
    state.chatTotal = 0;
    state.chatHasMore = false;
    state.chatStoreLoaded = false;
    state.chatPersistenceBlocked = true;
    showChatFailure(error, true);
  }
  if (!state.chats.length) {
    const chat = normalizeChat({ ...newChatWorkflowSelections(), studioSettings: newChatStudioSettings() });
    state.chats.push(chat);
    state.activeChatId = chat.id;
    // The empty workspace becomes durable on its first submission.
  }
  const chat = activeChat();
  if (chat) {
    restoreChatState(chat);
    renderChatHistory();
    renderChatList();
  }
  if (restoredComposerText !== null) {
    const input = state.panel?.querySelector('#promptstudio-revision');
    if (input) input.value = restoredComposerText;
    restoredComposerText = null;
  }
  if (recoveredSubmission) saveChats({ immediate: true });
  if (state.chatStoreLoaded) {
    draftContainer()?.querySelector('[data-chat-load-failure]')?.remove();
    recoverStudioSubmissions?.();
    resumeConsultJobs();
    resumeSyncedGeneration();
  }
}

  return {
    async flushChatStore() {
      submitChatFields(activeChat());
      if (!state.chatStoreLoaded || state.chatPersistenceBlocked) throw new Error("Resolve the history loading or saving error first.");
      await state.chatSaveChain;
      await persistChats({ force: true });
      if (savedMutationVersion !== state.chatMutationVersion) throw new Error("History is still changing. Wait for current work to finish.");
    },
    checkpointChatDraft: (chat, message) => {
      if (!chat || !message) return backgroundTask(() => writeDraft({ throwOnFailure: true }));
      const { id, title, createdAt, updatedAt, mainPrompt, finalPrompt, studioSettings,
        createWorkflowId, editWorkflowId, upscaleWorkflowId } = chat;
      return submissionJournal.checkpoint({ id, title, createdAt, updatedAt, mainPrompt, finalPrompt,
        studioSettings, createWorkflowId, editWorkflowId, upscaleWorkflowId, initialized: true }, message, acknowledgedChats.has(id));
    },
    applyChatStoreSnapshot,
    loadChats,
    loadChatDetail,
    loadEarlierMessages,
    loadOlderChats,
    mergeChatMessages,
    mergeChatStores,
    persistChats,
    refreshChatsFromServer,
    saveChats,
    stageChatFields,
    submitChatFields,
    setupChatSync,
    writeChatStore,
  };
}
