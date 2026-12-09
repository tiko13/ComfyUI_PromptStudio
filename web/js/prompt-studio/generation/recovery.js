// Stored in ComfyUI's queue/history workflow metadata, never in prompt text.
export function tagSubmission(snapshot, id) {
  snapshot.workflow ||= {};
  snapshot.workflow.extra ||= {};
  snapshot.workflow.extra.promptstudio_submission = String(id);
  return snapshot;
}

function submissionId(entry) {
  return entry?.[3]?.extra_pnginfo?.workflow?.extra?.promptstudio_submission;
}

async function readRecoveryData(api, path) {
  const response = await api.fetchApi(path, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`Generation recovery failed (${response.status}).`);
  return response.json();
}

// All lost submissions from the same reload share the in-flight queue and
// history reads. A later retry takes fresh snapshots.
const recoveryReads = new WeakMap();
function sharedRead(api, path) {
  if (!recoveryReads.has(api)) recoveryReads.set(api, new Map());
  const reads = recoveryReads.get(api);
  if (!reads.has(path)) reads.set(path, readRecoveryData(api, path).finally(() => reads.delete(path)));
  return reads.get(path);
}

export async function findSubmittedPrompt(api, id) {
  // Read queue before history so a job finishing between reads is still found.
  const queue = await sharedRead(api, "/queue");
  if (!Array.isArray(queue?.queue_running) || !Array.isArray(queue?.queue_pending)) {
    throw new Error("ComfyUI queue is unavailable.");
  }
  const queued = [...queue.queue_running, ...queue.queue_pending]
    .find(entry => submissionId(entry) === id);
  if (queued) return String(queued[1]);
  const history = await sharedRead(api, "/history?max_items=200");
  if (!history || typeof history !== "object" || Array.isArray(history)) {
    throw new Error("ComfyUI history is unavailable.");
  }
  const completed = Object.entries(history).find(([, item]) => submissionId(item?.prompt) === id);
  return completed?.[0] || "";
}

export const interruptedSubmissionMessage = "Reload interrupted generation tracking before a prompt ID was saved. No matching job was found in the ComfyUI queue or recent history. Check ComfyUI before generating again; nothing was resubmitted.";

export async function findSavedImageOutputs(api, messages) {
  const lookups = [];
  for (const message of messages) {
    if (message.choiceStages?.length) continue;
    const prefixes = new Set();
    for (const id of message.resultNodeIds || []) {
      const node = message.generationSnapshot?.output?.[id];
      if (node?.class_type === "Save_as_webp_cond" && node.inputs?.save === "yes"
          && typeof node.inputs.filename_prefix === "string") prefixes.add(node.inputs.filename_prefix);
    }
    for (const prefix of prefixes) lookups.push({ id: message.operationId, createdAt: message.createdAt, prefix });
  }
  const found = {};
  for (let start = 0; start < lookups.length; start += 100) {
    const response = await api.fetchApi("/promptstudio/prompt-studio/recover-image-outputs", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(lookups.slice(start, start + 100)),
    });
    if (!response.ok) throw new Error(`Saved image lookup failed (${response.status}).`);
    const result = await response.json();
    for (const [id, images] of Object.entries(result.images || {})) found[id] = [...(found[id] || []), ...images];
  }
  return found;
}

// Network failures are not execution failures. Keep following accepted work.
export async function readPromptHistory(api, id) {
  try {
    const response = await api.fetchApi(`/history/${encodeURIComponent(id)}`, { cache: "no-store", signal: AbortSignal.timeout(15000) });
    if (!response.ok) return null;
    return (await response.json())?.[id] || null;
  } catch (_) { return null; }
}
