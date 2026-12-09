// Build the meter from the executable prompt, after overrides and choice pruning.
const fixedSteps = { KCPP_QwenImage21TurboSampler: 6, KCPP_QwenImage21OfficialTurboSampler: 8 };
const linked = value => Array.isArray(value) && value.length === 2 && Number.isInteger(value[1]);

function integer(graph, value) {
  if (linked(value)) value = graph[value[0]]?.inputs?.value;
  return Number.isInteger(value) ? value : null;
}

function sigmaSteps(graph, link, seen = new Set()) {
  if (!linked(link) || seen.has(link[0])) return null;
  seen.add(link[0]);
  const node = graph[link[0]];
  const inputs = node?.inputs || {};
  if (node?.class_type === "CustomSigmas") return integer(graph, inputs.interpolate_to_steps);
  if (node?.class_type === "ManualSigmas" && typeof inputs.sigmas === "string") {
    const levels = inputs.sigmas.trim().split(/[\s,]+/);
    return levels.length > 1 && levels.every(v => Number.isFinite(Number(v))) ? levels.length - 1 : null;
  }
  if (node?.class_type === "SplitSigmas") {
    const total = sigmaSteps(graph, inputs.sigmas, seen);
    const split = integer(graph, inputs.step);
    if (total == null || split == null) return null;
    return link[1] === 0 ? Math.min(split, total) : Math.max(0, total - split);
  }
  if (inputs.steps !== undefined) return integer(graph, inputs.steps);
  if (["FlipSigmas", "SetFirstSigma"].includes(node?.class_type)) return sigmaSteps(graph, inputs.sigmas, seen);
  return null;
}

export function planSamplerStep(graph, resultIds) {
  if (!graph) return null;
  const samplers = new Map(), visited = new Set();
  function visit(id) {
    if (visited.has(id) || !graph[id]) return;
    visited.add(id);
    const { class_type: type, inputs = {} } = graph[id];
    // On reload the stored snapshot may still contain previously completed gates.
    if (type === "PS_IntermediateChoice" && !roots.has(id)) return;
    if (Object.hasOwn(fixedSteps, type) || type === "SamplerCustom" || type === "SamplerCustomAdvanced"
        || (/sampler/i.test(type) && inputs.latent_image !== undefined && inputs.steps !== undefined)) {
      let total = fixedSteps[type] ?? integer(graph, inputs.steps) ?? sigmaSteps(graph, inputs.sigmas);
      if (type === "KSamplerAdvanced" && total != null) {
        total = Math.max(0, Math.min(total, integer(graph, inputs.end_at_step) ?? total) - (integer(graph, inputs.start_at_step) ?? 0));
      }
      if (total !== 0) samplers.set(id, { total, value: 0, done: false });
    }
    for (const input of Object.values(inputs)) if (linked(input)) visit(String(input[0]));
  }
  const roots = new Set((resultIds?.length ? resultIds : Object.keys(graph)).map(String));
  roots.forEach(visit);
  return samplers.size > 1 ? { samplers, active: null } : null;
}

export function recordSamplerEvent(step, event) {
  if (!step || !event) return;
  const {type, detail} = event;
  const entry = id => step.samplers.get(String(id));
  function finish(id) {
    const sampler = entry(id);
    if (sampler) sampler.done = true;
  }
  function advance(id, value, max) {
    const sampler = entry(id);
    if (!sampler || sampler.done || !Number.isFinite(value) || !(max > 0)) return;
    // ComfyUI initially announces running nodes with a placeholder 0/1.
    if (value === 0 && max === 1) return;
    sampler.total = max;
    sampler.value = Math.max(sampler.value, Math.min(value, max));
  }
  if (type === "executing") {
    const id = typeof detail === "object" ? detail?.node : detail;
    if (step.active != null && id !== step.active) finish(step.active);
    step.active = id;
  } else if (type === "progress") {
    advance(detail?.node ?? step.active, detail?.value, detail?.max);
  } else if (type === "progress_state") {
    for (const [id, node] of Object.entries(detail?.nodes || {})) {
      if (node.state === "running") advance(id, node.value, node.max);
      if (node.state === "finished") {
        if (node.max > 1) advance(id, node.value, node.max);
        finish(id);
      }
    }
  } else if (type === "execution_cached") {
    for (const id of detail?.nodes || []) step.samplers.delete(String(id));
  } else if (type === "execution_success") {
    step.samplers.forEach(sampler => { sampler.done = true; });
  }
}

export function samplerStepTotal(step) {
  if (!step || step.samplers.size < 2) return null;
  let value = 0, max = 0;
  for (const sampler of step.samplers.values()) {
    if (sampler.total == null) return {value: 0, max: 0};
    max += sampler.total;
    value += sampler.done ? sampler.total : sampler.value;
  }
  return {value, max};
}

export function updateSamplerBar(track, total) {
  let bar = track.previousElementSibling;
  if (!bar?.classList.contains("promptstudio-step-progress")) bar = null;
  if (!total) { bar?.remove(); return; }
  if (!bar) {
    bar = track.ownerDocument.createElement("progress");
    bar.className = "promptstudio-step-progress";
    bar.setAttribute("aria-label", "Overall sampling progress for this step");
    track.before(bar);
  }
  if (total.max) {
    bar.max = total.max;
    bar.value = total.value;
  } else bar.removeAttribute("value");
}
