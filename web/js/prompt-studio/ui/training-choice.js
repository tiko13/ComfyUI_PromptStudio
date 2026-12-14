const route = "/promptstudio/lora-studio/training";
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const grantedTickets = new Set();
const pendingChecks = new WeakMap();

async function request(fetchApi, action = "", data = null) {
  const response = await fetchApi(route + (action ? "/" + action : ""), {
    cache: "no-store", signal: AbortSignal.timeout(15000),
    ...(data ? {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify(data)} : {}),
  });
  if (!action && response.status === 404) {
    const bridge = await fetchApi("/promptstudio/lora-studio/capabilities", {cache: "no-store"});
    if (bridge.status === 404) return {job: null};
    throw new Error("Restart ComfyUI when training is idle to enable the LoRA Studio generation choices.");
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Could not verify the LoRA training state.");
  return result;
}

// A suspended tab can outlive its lease while it prepares a workflow.
// Check again immediately before giving that workflow to ComfyUI.
export async function verifyTrainingAdmission(fetchApi) {
  for (const ticket of grantedTickets) {
    const state = await request(fetchApi, "pulse", {ticket});
    if (!state.ready) throw new Error("The trainer is using the GPU. Click Generate again.");
  }
}

function trainingDialog(panel, training) {
  const document = panel.ownerDocument;
  if (!document.querySelector("link[data-training-choice]")) {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = new URL("./training-choice.css", import.meta.url).href;
    stylesheet.dataset.trainingChoice = "";
    document.head.append(stylesheet);
  }
  const dialog = document.createElement("dialog");
  dialog.className = "ps-training-choice";
  dialog.setAttribute("aria-label", "LoRA Studio is training");
  const heading = document.createElement("h2");
  heading.textContent = "LoRA Studio is training";
  const message = document.createElement("p");
  message.setAttribute("role", "status");
  message.textContent = "Training and generation use the same GPU. Pause at the next checkpoint to generate now. Training will resume automatically afterward.";
  const buttons = document.createElement("div");
  dialog.append(heading, message, buttons);
  let select;
  const choice = new Promise(resolve => { select = resolve; });
  let cancelled = false;
  function button(label, callback) {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = label;
    element.addEventListener("click", callback);
    buttons.append(element);
    return element;
  }
  const pause = button("Pause training and generate", () => select("pause"));
  pause.disabled = !training.can_pause;
  if (pause.disabled) pause.title = "This run cannot pause in its current state.";
  const queue = button("Queue generation after training completes", () => select("queue"));
  function cancel() { cancelled = true; select(null); }
  const close = button("Cancel", cancel);
  close.autofocus = true;
  dialog.addEventListener("cancel", event => { event.preventDefault(); cancel(); });
  panel.append(dialog);
  dialog.showModal();
  return {
    choice,
    cancelled: () => cancelled,
    waiting(mode) {
      pause.hidden = queue.hidden = true;
      heading.textContent = mode === "pause" ? "Waiting for a saved checkpoint" : "Generation queued";
      message.textContent = (mode === "pause"
        ? "Generation will start when the trainer releases the GPU."
        : "Generation will start when this training run completes.") + " Keep this tab open.";
      close.textContent = "Cancel generation";
      close.focus();
    },
    close() { dialog.close(); dialog.remove(); },
  };
}

async function checkTraining(fetchApi, trigger) {
  if (!trigger) return request(fetchApi);
  pendingChecks.set(trigger, (pendingChecks.get(trigger) || 0) + 1);
  trigger.setAttribute("aria-busy", "true");
  try {
    return await request(fetchApi);
  } finally {
    const remaining = pendingChecks.get(trigger) - 1;
    if (remaining) pendingChecks.set(trigger, remaining);
    else {
      pendingChecks.delete(trigger);
      trigger.removeAttribute("aria-busy");
    }
  }
}

export async function coordinateGeneration(fetchApi, panel, generate, report, {
  ask = trainingDialog, wait = delay, fingerprint = null, trigger = null,
} = {}) {
  let dialog, ticket, heartbeat, submitting = false;
  try {
    const training = await checkTraining(fetchApi, trigger);
    if (!training.job) {
      submitting = true;
      return await generate();
    }
    if (panel.querySelector("dialog.ps-training-choice[open]")) return false;
    const submittedInputs = fingerprint?.();
    dialog = ask(panel, training);
    const mode = await dialog.choice;
    if (!mode) return false;
    dialog.waiting(mode);
    ticket = crypto.randomUUID().replaceAll("-", "");
    let status = await request(fetchApi, "begin", {mode, job: training.job, ticket});
    while (!status.ready && !dialog.cancelled()) {
      await wait(1200);
      if (!dialog.cancelled()) status = await request(fetchApi, "pulse", {ticket});
    }
    if (dialog.cancelled()) return false;
    if (fingerprint && submittedInputs !== fingerprint()) {
      report("Generation inputs changed while waiting. Review them and click Generate again.", "warning");
      return false;
    }
    dialog.close();
    dialog = null;
    grantedTickets.add(ticket);
    // Prompt preparation can include a long LLM request before ComfyUI
    // accepts the workflow. Keep the trainer parked throughout submission.
    heartbeat = setInterval(() => request(fetchApi, "pulse", {ticket}).catch(error => report(error.message, "warning")), 15000);
    submitting = true;
    return await generate();
  } catch (error) {
    if (submitting) throw error;
    report(error.message || String(error), "error");
    return false;
  } finally {
    clearInterval(heartbeat);
    grantedTickets.delete(ticket);
    dialog?.close();
    if (ticket) {
      try { await request(fetchApi, "finish", {ticket}); }
      catch { report("LoRA Studio disconnected. It will check the GPU before resuming training.", "warning"); }
    }
  }
}
