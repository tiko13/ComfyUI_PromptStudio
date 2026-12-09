import { createPollingScope } from "./polling.js";

const monitors = new WeakMap();

function startMonitor(fetchApi, view) {
  const listeners = new Set();
  const scope = createPollingScope({ view });
  const monitor = { listeners, scope, status: null };
  scope.add(async () => {
    const response = await fetchApi("/promptstudio/lora-studio/generation", {
      cache: "no-store", signal: AbortSignal.timeout(5000),
    });
    if (!response.ok && response.status !== 404) return;
    const data = response.ok ? await response.json() : {};
    const status = {
      reserved: data.reserved === true,
      active: data.active === true,
      label: data.reserved ? (data.active ? "Generating in LoRA studio" : "LoRA studio waiting for current work") : "",
    };
    if (monitor.status?.reserved !== status.reserved || monitor.status?.active !== status.active) {
      monitor.status = status;
      for (const listener of listeners) listener(status);
    }
  }, { interval: () => monitor.status?.reserved ? 2000 : 15000, hiddenInterval: 30000 });
  return monitor;
}

// Both studios use the same ComfyUI host and reservation endpoint.
export function watchExternalGeneration(onChange, fetchApi = fetch, view = globalThis) {
  let monitor = monitors.get(view);
  if (!monitor) {
    monitor = startMonitor(fetchApi, view);
    monitors.set(view, monitor);
  }
  monitor.listeners.add(onChange);
  if (monitor.status) onChange(monitor.status);
  return () => {
    if (!monitor.listeners.delete(onChange) || monitor.listeners.size) return;
    monitor.scope.dispose();
    monitors.delete(view);
  };
}
