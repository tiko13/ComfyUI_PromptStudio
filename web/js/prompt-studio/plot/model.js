import { isStudioSampler, samplerSupportsField } from "../generation/sampling.js";
import {normalizeSpatialSnapshot} from "../generation/spatial-inputs.js";
import {effectiveSecondaryInstructions} from "../chat/intent-provenance.js";
import {
  LORA_LOADER_TYPE,
  MODEL_LOADER_TYPE,
} from "../core/constants.js";

export const PLOT_MAX_CELLS = 512;

// Outer loops change the most expensive workflow state least often. Seed is
// deliberately innermost because it never requires loading or patching a model.
const PLOT_EXECUTION_PRIORITY = Object.freeze({
  model: 0,
  lora: 1,
  lora_strength: 1,
  model_profile: 2,
  style_preset: 2,
  framing_preset: 2,
  style_modifier: 2,
  framing_modifier: 2,
  embellishment_level: 2,
  thinking_mode: 2,
  target_output_length: 2,
  additional_instructions: 2,
  seed: 3,
});

export const PLOT_AXIS_TYPES = Object.freeze([
  { id: "model", label: "Model", kind: "catalog" },
  { id: "lora", label: "LoRA", kind: "catalog" },
  { id: "lora_strength", label: "LoRA strength", kind: "number", min: -100, max: 100, step: 0.05 },
  { id: "seed", label: "Seed", kind: "integer", min: 0, max: Number.MAX_SAFE_INTEGER, step: 1 },
  { id: "workflow_input", label: "Workflow Input", kind: "input" },
  { id: "sampler", label: "Sampler", kind: "sampler" },
  { id: "scheduler", label: "Scheduler", kind: "scheduler" },
  { id: "steps", label: "Steps", kind: "integer", min: 1, max: 10000, step: 1 },
  { id: "cfg", label: "CFG", kind: "number", min: 0, max: 100, step: 0.1 },
  { id: "denoise", label: "Denoise strength", kind: "number", min: 0, max: 1, step: 0.01 },
  { id: "model_profile", label: "Model profile", kind: "llm_catalog", scope: "llm", controlKey: "model_profile" },
  { id: "style_preset", label: "Style", kind: "llm_catalog", scope: "llm", controlKey: "style_preset" },
  { id: "framing_preset", label: "Framing", kind: "llm_catalog", scope: "llm", controlKey: "framing_preset" },
  { id: "style_modifier", label: "Style modifier", kind: "text", scope: "llm", controlKey: "style_modifier" },
  { id: "framing_modifier", label: "Framing modifier", kind: "text", scope: "llm", controlKey: "framing_modifier" },
  { id: "embellishment_level", label: "Embellishment", kind: "llm_catalog", scope: "llm", controlKey: "embellishment_level" },
  { id: "thinking_mode", label: "Thinking", kind: "llm_catalog", scope: "llm", controlKey: "thinking_mode" },
  { id: "target_output_length", label: "Target length", kind: "integer", min: 20, max: 200, step: 5, scope: "llm", controlKey: "target_output_length" },
  { id: "additional_instructions", label: "Additional instructions", kind: "text", scope: "llm", controlKey: "additional_instructions" },
]);

export function plotAxisType(type) {
  return PLOT_AXIS_TYPES.find((entry) => entry.id === String(type || "")) || PLOT_AXIS_TYPES[0];
}

export function isLlmPlotAxisType(type) {
  return plotAxisType(type).scope === "llm";
}

function plotFieldAvailable(profile, nodeId, field) {
  const value = profile?.snapshot?.output?.[nodeId]?.inputs?.[field];
  return ["number", "string", "boolean"].includes(typeof value)
    && !profile.additionalInputs?.some(input => input.targetNodeId === nodeId
      && input.targetInputName === field && input.visibility === "Generation only");
}

function seedField(node) {
  const type = node?.class_type;
  if (type === "RandomNoise" || type === "KSamplerAdvanced") return "noise_seed";
  if (type === "KSampler" || isStudioSampler(type)) return "seed";
  return null;
}

function seedTargets(profile) {
  const targets = [];
  for (const [nodeId, node] of Object.entries(profile?.snapshot?.output || {})) {
    const field = seedField(node);
    if (!field || !plotFieldAvailable(profile, nodeId, field)) continue;
    const sampler = profile.samplingNodes?.find(item => item.id === nodeId);
    targets.push({
      key: `sampling:${nodeId}:${field}`, nodeId,
      label: sampler?.label || node._meta?.title || `${node.class_type} ${nodeId}`,
      currentValue: node.inputs[field], bindings: [{nodeId, field, classType: node.class_type}],
    });
  }
  if (targets.length > 1) {
    const bindings = targets.flatMap(target => target.bindings);
    targets.push({key: "seeds:all", nodeId: "", label: "All seed sources", bindings});
  }
  return targets;
}

export function validPlotInput(schema, value) {
  switch (schema?.type) {
    case "INT":
    case "FLOAT":
      return (schema.type === "INT" ? Number.isSafeInteger(value) : Number.isFinite(value))
        && (schema.min == null || value >= schema.min) && (schema.max == null || value <= schema.max);
    case "STRING": return typeof value === "string";
    case "BOOLEAN": return typeof value === "boolean";
    case "COMBO": return schema.options.includes(value);
    default: return false;
  }
}

export function plotAxisTargets(profile, type) {
  const requested = String(type || "");
  const axisType = plotAxisType(requested);
  if (requested === "seed") return seedTargets(profile);
  if (requested === "workflow_input") {
    return (profile?.additionalInputs || []).filter(input =>
      plotFieldAvailable(profile, input.targetNodeId, input.targetInputName)
    ).map(({id, label, schema, targetNodeId: nodeId, targetInputName: field}) => ({
      key: `input:${id}:${nodeId}:${field}`, nodeId, label, schema,
      bindings: [{nodeId, field, classType: profile.snapshot.output[nodeId].class_type}],
    }));
  }
  if (axisType.scope === "llm") {
    return [{
      key: `llm:${axisType.controlKey}`,
      nodeId: "",
      label: "LLM prompt renderer",
      controlKey: axisType.controlKey,
    }];
  }
  if (requested === "model") {
    return (profile?.modelNodes || []).map((node) => ({
      key: `model:${node.id}`,
      nodeId: String(node.id),
      label: `${node.modelType || "Model"} · node ${node.id}`,
      catalogType: String(node.modelType || ""),
    }));
  }
  if (["lora", "lora_strength"].includes(requested)) {
    return (profile?.loraNodes || []).map((node) => ({
      key: `lora:${node.id}:${requested === "lora" ? "name" : "strength"}`,
      nodeId: String(node.id),
      label: `${node.loraType || "LoRA"} · node ${node.id}`,
      catalogType: String(node.loraType || ""),
    }));
  }
  const field = requested === "sampler" ? "sampler_name" : requested;
  return (profile?.samplingNodes || []).filter(node => {
    const apiNode = profile?.snapshot?.output?.[node.id];
    return !apiNode || (samplerSupportsField(apiNode, field) && plotFieldAvailable(profile, node.id, field));
  }).map((node) => ({
    key: `sampling:${node.id}:${field}`,
    nodeId: String(node.id),
    label: node.label || `Sampler ${node.id}`,
    currentValue: node.controls?.[requested],
  }));
}

export function normalizePlotValue(value) {
  if (!value || typeof value !== "object") return null;
  const label = String(value.label ?? value.value ?? "").trim();
  if (!label) return null;
  return {
    id: String(value.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    label,
    value: value.value,
  };
}

export function normalizePlotAxis(axis, name, profile) {
  const type = plotAxisType(axis?.type).id;
  const targets = plotAxisTargets(profile, type);
  const match = targets.find((entry) => entry.key === String(axis?.targetKey || ""));
  const target = match || targets[0] || null;
  const reset = profile && axis?.targetKey && !match && ["seed", "workflow_input"].includes(type);
  return {
    id: String(axis?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`),
    name,
    type,
    label: type === "workflow_input" && target ? target.label : String(axis?.label || plotAxisType(type).label),
    ...(target?.bindings ? {bindings: target.bindings} : !profile && axis?.bindings ? {bindings: axis.bindings} : {}),
    // Chat drafts can render before the workflow catalog finishes loading.
    // Keep saved targets until a profile is available to validate them.
    targetKey: target?.key || (!profile ? String(axis?.targetKey || "") : ""),
    targetNodeId: target?.nodeId || (!profile ? String(axis?.targetNodeId || "") : ""),
    targetName: String(axis?.targetName || ""),
    values: !reset && Array.isArray(axis?.values) ? axis.values.map(normalizePlotValue).filter(Boolean) : [],
  };
}

export function normalizePlotDraft(value, profile) {
  const source = value && typeof value === "object" ? value : {};
  return {
    title: String(source.title || ""),
    action: source.action === "edit" ? "edit" : "create",
    workflowProfileId: String(profile?.id || source.workflowProfileId || ""),
    prompt: String(source.prompt || ""),
    llmEnabled: source.llmEnabled === true,
    // A handoff keeps the generation's executable inputs across saves/reloads.
    sourceSnapshot: source.workflowProfileId === (profile?.id || source.workflowProfileId)
      && source.sourceSnapshot?.output ? structuredClone(source.sourceSnapshot) : null,
    sourceMainPrompt: String(source.sourceMainPrompt || ""),
    zEnabled: source.zEnabled === true,
    axes: [
      normalizePlotAxis(source.axes?.[0] || { type: "model" }, "x", profile),
      normalizePlotAxis(source.axes?.[1] || { type: "seed" }, "y", profile),
      normalizePlotAxis(source.axes?.[2] || { type: "scheduler" }, "z", profile),
    ],
  };
}

export function pairedLoraAxis(axes, strengthAxis) {
  if (strengthAxis?.type !== "lora_strength") return null;
  return (Array.isArray(axes) ? axes : []).find((axis) => (
    axis !== strengthAxis
    && axis?.type === "lora"
    && String(axis.targetNodeId || "") === String(strengthAxis.targetNodeId || "")
  )) || null;
}

export function plotCellCount(axes) {
  return axes.reduce((total, axis) => total * Math.max(0, axis.values?.length || 0), 1);
}

export function validatePlotDraft(draft, profile) {
  const axes = draft.axes.slice(0, draft.zEnabled ? 3 : 2);
  const errors = [];
  if (!String(draft.prompt || "").trim()) errors.push("Enter a base prompt.");
  if (!draft.workflowProfileId) errors.push("Select a creation or editing workflow.");
  const targets = new Set();
  for (const axis of axes) {
    if (isLlmPlotAxisType(axis.type) && draft.llmEnabled !== true) {
      errors.push(`${axis.name.toUpperCase()} uses an LLM axis, but LLM mode is disabled.`);
    }
    if (!axis.targetKey) errors.push(`${axis.name.toUpperCase()} has no compatible workflow target.`);
    if (!axis.values.length) errors.push(`${axis.name.toUpperCase()} needs at least one value.`);
    const keys = axis.bindings?.map(({nodeId, field}) => `sampling:${nodeId}:${field}`) || [axis.targetKey];
    if (keys.some(key => key && targets.has(key))) errors.push("Two axes cannot control the same workflow field.");
    for (const key of keys) targets.add(key);
    if (axis.type === "workflow_input" && profile) {
      const target = plotAxisTargets(profile, axis.type).find(item => item.key === axis.targetKey);
      if (!target || axis.values.some(entry => !validPlotInput(target.schema, entry.value))) {
        errors.push(`Check the values for ${axis.label} against the workflow input.`);
      }
    }
    if (axis.type === "seed" && axis.values.some(entry => !Number.isSafeInteger(entry.value) || entry.value < 0)) {
      errors.push("Seeds must be non-negative safe integers.");
    }
    if (axis.type === "lora_strength" && !axis.targetName && !pairedLoraAxis(axes, axis)) {
      errors.push(`${axis.name.toUpperCase()} LoRA strength needs a LoRA name or a LoRA axis on the same workflow target.`);
    }
  }
  const total = plotCellCount(axes);
  if (total > PLOT_MAX_CELLS) errors.push(`Plots support at most ${PLOT_MAX_CELLS} cells.`);
  return { valid: errors.length === 0, errors, total, axes };
}

function coordinatesFor(axes) {
  const coordinates = [];
  const zCount = axes[2]?.values.length || 1;
  for (let z = 0; z < zCount; z += 1) {
    for (let y = 0; y < axes[1].values.length; y += 1) {
      for (let x = 0; x < axes[0].values.length; x += 1) {
        coordinates.push(axes.length === 3 ? [x, y, z] : [x, y]);
      }
    }
  }
  return coordinates;
}

export function buildPlotRun({ draft, profile, base, plotId, chatId }) {
  const validation = validatePlotDraft(draft, profile);
  if (!validation.valid) throw new Error(validation.errors.join(" "));
  const axes = structuredClone(validation.axes);
  for (const axis of axes) {
    if (axis.type !== "workflow_input") continue;
    const target = plotAxisTargets(profile, axis.type).find(item => item.key === axis.targetKey);
    axis.inputSchema = structuredClone(target.schema);
  }
  const createdAt = Date.now();
  const title = String(draft.title || "").trim()
    || `${draft.axes[0].label} × ${draft.axes[1].label}` + (draft.zEnabled ? ` × ${draft.axes[2].label}` : "");
  return {
    version: 1, revision: 0, id: plotId, chatId, title, status: "pending",
    action: draft.action, workflowProfileId: profile.id, workflowName: profile.name,
    llmEnabled: draft.llmEnabled === true,
    createdAt, updatedAt: createdAt, axes, base: structuredClone(base),
    cells: coordinatesFor(validation.axes).map((coordinate, index) => ({
      id: `${plotId}-${index + 1}`, coordinate, status: "pending", promptId: "", images: [], error: "",
      mainPrompt: "", finalPrompt: "", attempts: 0, createdAt, updatedAt: createdAt,
    })),
    artifacts: { composites: [], overview: null, manifest: null },
  };
}

export function orderPlotCellsForExecution(plot, cells = plot?.cells) {
  const axes = Array.isArray(plot?.axes) ? plot.axes : [];
  const executionAxes = axes
    .map((axis, index) => ({
      index,
      priority: PLOT_EXECUTION_PRIORITY[axis?.type] ?? 2,
    }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index);
  return [...(Array.isArray(cells) ? cells : [])].sort((left, right) => {
    for (const axis of executionAxes) {
      const difference = Number(left?.coordinate?.[axis.index] ?? 0)
        - Number(right?.coordinate?.[axis.index] ?? 0);
      if (difference) return difference;
    }
    return 0;
  });
}

function selectedAxisValue(plot, cell, axisIndex) {
  const axis = plot.axes[axisIndex];
  return axis?.values?.[cell.coordinate[axisIndex]] || null;
}

function loraStateFor(plot, nodeId) {
  return structuredClone((plot.base.loraState || []).find((entry) => String(entry.nodeId) === String(nodeId))?.selections || []);
}

export function plotControlOverridesForCell(plot, cell) {
  const overrides = {};
  for (let axisIndex = 0; axisIndex < (plot?.axes || []).length; axisIndex += 1) {
    const axis = plot.axes[axisIndex];
    const type = plotAxisType(axis?.type);
    if (type.scope !== "llm" || !type.controlKey) continue;
    const selected = selectedAxisValue(plot, cell, axisIndex);
    if (selected) overrides[type.controlKey] = selected.value;
  }
  return overrides;
}

export function plotPromptGroupKey(plot, cell) {
  return JSON.stringify(plotControlOverridesForCell(plot, cell));
}

export function snapshotForPlotCell(plot, cell) {
  const snapshot = structuredClone(plot.base.workflowSnapshot);
  const promptNode = snapshot.output?.[String(plot.base.promptNodeId || "")];
  if (promptNode && String(cell?.finalPrompt || "").trim()) {
    promptNode.inputs ||= {};
    promptNode.inputs.prompt = String(cell.finalPrompt);
    promptNode.inputs.secondary_instructions = effectiveSecondaryInstructions(cell.intentProvenance ?? plot.base.intentProvenance, promptNode.inputs.secondary_instructions);
  }
  const loraStacks = new Map();
  const axisIndexes = plot.axes
    .map((_axis, index) => index)
    .sort((left, right) => {
      const rank = (axis) => axis?.type === "lora" ? 0 : axis?.type === "lora_strength" ? 1 : 2;
      return rank(plot.axes[left]) - rank(plot.axes[right]) || left - right;
    });
  for (const axisIndex of axisIndexes) {
    const axis = plot.axes[axisIndex];
    const selected = selectedAxisValue(plot, cell, axisIndex);
    if (!selected) continue;
    if (isLlmPlotAxisType(axis.type)) continue;
    if (axis.type === "seed" || axis.type === "workflow_input") {
      const seed = axis.type === "seed";
      if (seed ? !Number.isSafeInteger(selected.value) || selected.value < 0 : !validPlotInput(axis.inputSchema, selected.value)) {
        throw new Error(`Invalid value for ${axis.label}.`);
      }
      // Older plots stored just a Studio sampler ID and always wrote "seed".
      const bindings = axis.bindings || (seed ? [{nodeId: axis.targetNodeId, field: "seed"}] : []);
      if (!bindings.length) throw new Error("Missing plot target.");
      for (const {nodeId, field, classType} of bindings) {
        const node = snapshot.output?.[nodeId];
        if (!node || (classType && node.class_type !== classType)
            || (seed && seedField(node) !== field)
            || !["number", "string", "boolean"].includes(typeof node.inputs?.[field])) {
          throw new Error(`${axis.name.toUpperCase()} target is missing, linked or incompatible with the stored workflow.`);
        }
        node.inputs[field] = selected.value;
      }
      continue;
    }
    const node = snapshot.output?.[String(axis.targetNodeId)];
    if (!node) throw new Error(`${axis.name.toUpperCase()} target node is missing from the stored workflow.`);
    if (axis.type === "model") {
      if (node.class_type !== MODEL_LOADER_TYPE) throw new Error("Model plot target is incompatible.");
      node.inputs.unet_name = String(selected.value);
    } else if (axis.type === "lora") {
      if (node.class_type !== LORA_LOADER_TYPE) throw new Error("LoRA plot target is incompatible.");
      const stack = loraStacks.get(axis.targetNodeId) || loraStateFor(plot, axis.targetNodeId);
      const entry = selected.value && typeof selected.value === "object" ? selected.value : null;
      const comparisonNames = new Set(axis.values.map((item) => String(item.value?.name || "")).filter(Boolean));
      const fixed = stack.filter((item) => !comparisonNames.has(String(item.name || "")));
      if (entry?.name) fixed.push({ name: String(entry.name), strength: Number(entry.strength ?? 1) });
      loraStacks.set(axis.targetNodeId, fixed);
      node.inputs.lora_stack_json = JSON.stringify(fixed);
    } else if (axis.type === "lora_strength") {
      if (node.class_type !== LORA_LOADER_TYPE) throw new Error("LoRA strength target is incompatible.");
      const stack = loraStacks.get(axis.targetNodeId) || loraStateFor(plot, axis.targetNodeId);
      const paired = pairedLoraAxis(plot.axes, axis);
      const pairedIndex = paired ? plot.axes.indexOf(paired) : -1;
      const pairedValue = pairedIndex >= 0 ? selectedAxisValue(plot, cell, pairedIndex)?.value : null;
      const requested = paired
        ? String(pairedValue?.name || "")
        : String(axis.targetName || "");
      if (!requested && paired) continue;
      const item = stack.find((entry) => String(entry.name || "") === requested);
      if (!item) throw new Error(`LoRA '${requested}' is not present in the plot LoRA stack.`);
      item.strength = Number(selected.value);
      loraStacks.set(axis.targetNodeId, stack);
      node.inputs.lora_stack_json = JSON.stringify(stack);
    } else {
      if (!samplerSupportsField(node, axis.type)) throw new Error("Sampling plot target is incompatible; Qwen Turbo only supports seed overrides.");
      const field = axis.type === "sampler" ? "sampler_name" : axis.type;
      if (Array.isArray(node.inputs[field])) throw new Error("Cannot replace a linked sampler input.");
      node.inputs[field] = axis.type === "steps"
        ? Math.trunc(Number(selected.value))
        : ["cfg", "denoise"].includes(axis.type) ? Number(selected.value) : String(selected.value);
    }
  }
  normalizeSpatialSnapshot(snapshot);
  return snapshot;
}

export function plotCellLabel(plot, cell) {
  return plot.axes.map((axis, index) => `${axis.label}: ${selectedAxisValue(plot, cell, index)?.label || ""}`).join(" · ");
}
