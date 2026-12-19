import { createVideoAvailabilityReader, videoAvailabilityMessage } from "./prompt-studio/integrations/video-availability.js";

if (document.querySelector("#promptstudio-popout-mount")) {
const CHANNEL_NAME = "promptstudio.promptStudio.standalone.v1";
const readVideoAvailability = createVideoAvailabilityReader();
const VIDEO_REPOSITORY_URL = "https://github.com/tiko13/PromptStudio_Video";
const VIDEO_INSTALL_ENDPOINT = "/customnode/install/git_url";
const COMFY_RESTART_ENDPOINTS = ["/v2/manager/reboot", "/manager/reboot"];
const IMAGE_ICON_URL = new URL("../prompt-studio-icon.svg", import.meta.url).href;
const VIDEO_ICON_URL = "/extensions/PromptStudio_Video/prompt-studio-video-favicon.svg";
const VIDEO_STYLESHEET_URL = "/extensions/PromptStudio_Video/css/promptstudio_video_studio.css?v=6";
const requestId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const status = document.querySelector("#promptstudio-standalone-status");
let embeddedHost = document.querySelector("#promptstudio-standalone-host");
const imageMount = document.querySelector("#promptstudio-image-mount");
const videoMount = document.querySelector("#promptstudio-video-mount");
const installDialog = document.querySelector("#promptstudio-video-install-dialog");
const installTitle = document.querySelector("#promptstudio-video-install-title");
const installMessage = document.querySelector("#promptstudio-video-install-message");
const installStatus = document.querySelector("#promptstudio-video-install-status");
const installButton = document.querySelector("#promptstudio-video-install");
const restartButton = document.querySelector("#promptstudio-video-restart");
const cancelButton = document.querySelector("#promptstudio-video-install-cancel");
const windowName = window.name || `promptstudio-prompt-studio-${requestId}`;
let requestedMode = new URLSearchParams(window.location.search).get("mode") === "video" ? "video" : "image";
window.name = windowName;

let connected = false;
let connecting = false;
let channel = null;
let unifiedChannel = null;
let hostPoll = null;
let fallbackTimer = null;
let hostRetryTimer = null;
let hostRetryDelay = 30000;
let capabilityPoll = null;
let workflowHost = null;
let imageHost = null;
let videoHost = null;
let videoAttached = false;
let activeMode = "image";
let videoAvailability = "checking";
let installBusy = false;
let availabilityRequest = null;

function setStatus(message) {
  if (status && !document.querySelector('#promptstudio-startup[data-state="offline"]')) status.textContent = message;
}

function studioModeButtons() {
  return document.querySelectorAll("[data-promptstudio-studio-mode]");
}

function availabilityMessage() {
  return videoAvailabilityMessage(videoAvailability);
}

function updateModeControls() {
  const message = availabilityMessage();
  for (const button of studioModeButtons()) {
    const mode = button.dataset.promptstudioStudioMode;
    const selected = mode === activeMode;
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    button.dataset.available = mode === "image" || videoAvailability === "ready" ? "true" : "false";
    if (mode === "video") {
      button.title = message;
      button.setAttribute("aria-label", message);
      // The status/install dialog remains an available action in every state.
      button.removeAttribute("aria-disabled");
    }
  }
}

function setFavicon(href) {
  let favicon = document.querySelector('link[rel~="icon"]');
  if (!favicon) {
    favicon = document.createElement("link");
    favicon.rel = "icon";
    favicon.type = "image/svg+xml";
    document.head.append(favicon);
  }
  favicon.href = href;
}

function applyMode(mode) {
  activeMode = mode === "video" ? "video" : "image";
  imageMount.hidden = activeMode !== "image";
  videoMount.hidden = activeMode !== "video";
  const imagePanel = imageMount.querySelector("#promptstudio-prompt-studio");
  const videoPanel = videoMount.querySelector(".psvstudio-app");
  if (imagePanel) imagePanel.hidden = activeMode !== "image";
  if (videoPanel) videoPanel.hidden = activeMode !== "video";
  imageHost?.setStandaloneVisibility?.(activeMode === "image");
  videoHost?.setStandaloneVisibility?.(activeMode === "video");
  if (!workflowHost) {
    unifiedChannel?.postMessage({ type: "set-studio-mode", requestId, windowName, mode: activeMode });
  }
  document.body.dataset.studioMode = activeMode;
  document.title = activeMode === "video" ? "Prompt Studio Video" : "Prompt Studio";
  setFavicon(activeMode === "video" ? VIDEO_ICON_URL : IMAGE_ICON_URL);
  updateModeControls();
}

function showVideoDialog(message = availabilityMessage()) {
  installTitle.textContent = videoAvailability === "incompatible"
    ? "Video Studio needs an update"
    : videoAvailability === "missing" ? "Video Studio is not installed"
    : videoAvailability === "not_loaded" ? "Video Studio is installed but not loaded"
    : videoAvailability === "unavailable" ? "Video Studio is temporarily unavailable" : "Connecting Video Studio";
  installMessage.textContent = message;
  installStatus.textContent = "";
  installStatus.dataset.kind = "";
  installButton.hidden = videoAvailability !== "missing";
  const manualLink = document.querySelector("#promptstudio-video-install-manual");
  if (manualLink) {
    manualLink.textContent = videoAvailability === "missing" ? "View manual install" : "View Video Studio repository";
  }
  restartButton.hidden = true;
  if (!installDialog.open) {
    installDialog.showModal();
    scheduleCapabilityCheck();
  }
}

function ensureVideoStylesheet() {
  let stylesheet = document.querySelector('link[data-promptstudio-video-styles]');
  if (stylesheet) return Promise.resolve();
  stylesheet = document.createElement("link");
  stylesheet.rel = "stylesheet";
  stylesheet.href = VIDEO_STYLESHEET_URL;
  stylesheet.dataset.promptstudioVideoStyles = "";
  return new Promise(resolve => {
    const timer = window.setTimeout(resolve, 4000);
    const done = () => { window.clearTimeout(timer); resolve(); };
    stylesheet.addEventListener("load", done, { once: true });
    stylesheet.addEventListener("error", done, { once: true });
    document.head.append(stylesheet);
  });
}

async function attachVideoStudio() {
  if (videoAttached) return true;
  const host = workflowHost?.__promptstudioVideoStudioHost;
  if (!host?.attach) return false;
  await ensureVideoStylesheet();
  videoHost = host;
  videoAttached = Boolean(await host.attach(window, { unified: true }));
  if (videoAttached) host.setStandaloneVisibility?.(activeMode === "video");
  return videoAttached;
}

function requestRemoteVideoAttach() {
  if (!unifiedChannel || videoAttached) return;
  unifiedChannel.postMessage({ type: "attach-video", requestId, windowName });
}

function setupUnifiedChannel() {
  if (typeof BroadcastChannel !== "function" || unifiedChannel) return;
  unifiedChannel = new BroadcastChannel(CHANNEL_NAME);
  unifiedChannel.addEventListener("message", async (event) => {
    const data = event.data;
    if (data?.type !== "video-attached" || data.requestId !== requestId) return;
    if (!data.attached) return;
    await ensureVideoStylesheet();
    videoAttached = true;
    videoAvailability = "ready";
    applyMode(requestedMode);
    if (requestedMode === "video") {
      if (installDialog.open) installDialog.close();
    }
  });
  requestRemoteVideoAttach();
}

async function refreshVideoAvailability() {
  if (availabilityRequest) return availabilityRequest;
  availabilityRequest = refreshVideoAvailabilityOnce().finally(() => { availabilityRequest = null; });
  return availabilityRequest;
}

async function refreshVideoAvailabilityOnce() {
  // An attached UI is stronger evidence than any network probe.
  const hostReady = workflowHost?.__promptstudioVideoStudioHost?.setStandaloneVisibility;
  const discovery = videoAttached || hostReady ? { state: "loaded" } : await readVideoAvailability();
  const capabilities = discovery.capabilities;
  const directHost = workflowHost?.__promptstudioVideoStudioHost;
  const features = Array.isArray(capabilities?.features) ? capabilities.features : [];
  // Broadcast reconnection has no workflowHost reference. Its acknowledged
  // attachment remains usable when a click probes capabilities again.
  if (videoAttached) {
    videoAvailability = "ready";
  } else if (directHost?.attach && (features.includes("unified_studio_shell") || directHost.setStandaloneVisibility)) {
    try { videoAvailability = await attachVideoStudio() ? "ready" : "checking"; }
    catch (_) { videoAvailability = "unavailable"; }
  } else if (features.includes("unified_studio_shell")) {
    videoAvailability = "checking";
    requestRemoteVideoAttach();
  } else if (capabilities) {
    videoAvailability = "incompatible";
  } else {
    videoAvailability = discovery.state;
  }
  updateModeControls();
  if (installDialog.open && !installBusy && restartButton.hidden) showVideoDialog();
  if (requestedMode === "video" && activeMode === "image" && videoAvailability === "ready") {
    applyMode("video");
    if (installDialog.open) installDialog.close();
  }
  return videoAvailability;
}

async function selectMode(mode) {
  requestedMode = mode === "video" ? "video" : "image";
  if (mode !== "video") {
    applyMode("image");
    return;
  }
  await refreshVideoAvailability();
  if (requestedMode !== "video") return;
  if (videoAvailability !== "ready" || !await attachVideoStudio()) {
    showVideoDialog();
    return;
  }
  applyMode("video");
}

async function installVideoStudio() {
  if (installBusy) return;
  installBusy = true;
  await refreshVideoAvailability();
  if (videoAvailability !== "missing") { installBusy = false; showVideoDialog(); return; }
  installButton.disabled = true;
  cancelButton.disabled = true;
  installStatus.dataset.kind = "working";
  installStatus.textContent = "ComfyUI Manager is installing Video Studio…";
  try {
    const response = await fetch(VIDEO_INSTALL_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: VIDEO_REPOSITORY_URL,
    });
    const detail = (await response.text()).trim();
    if (!response.ok) throw new Error(detail || `ComfyUI Manager rejected the installation (${response.status}).`);
    installStatus.dataset.kind = "ready";
    installStatus.textContent = "Video Studio was installed. Restart ComfyUI to load it.";
    installButton.hidden = true;
    restartButton.hidden = false;
    cancelButton.disabled = false;
  } catch (error) {
    installStatus.dataset.kind = "error";
    installStatus.textContent = `${error.message || error} Open the manual install page if ComfyUI Manager is unavailable or blocks Git URL installs.`;
    installButton.disabled = false;
    cancelButton.disabled = false;
  } finally {
    installBusy = false;
  }
}

async function restartComfyUI() {
  if (!window.confirm("Restart ComfyUI now? Running generations and connected clients will be interrupted.")) return;
  restartButton.disabled = true;
  cancelButton.disabled = true;
  installStatus.dataset.kind = "working";
  installStatus.textContent = "Restarting ComfyUI… this page will reconnect automatically.";
  try {
    let response;
    for (const endpoint of COMFY_RESTART_ENDPOINTS) {
      response = await fetch(endpoint, { method: "POST" });
      if (response.ok || ![404, 405].includes(response.status)) break;
    }
    if (!response.ok) throw new Error(`ComfyUI Manager could not restart the server (${response.status}).`);
    window.setTimeout(() => window.location.reload(), 7000);
  } catch (error) {
    installStatus.dataset.kind = "error";
    installStatus.textContent = `${error.message || error} Restart ComfyUI manually, then refresh this page.`;
    restartButton.disabled = false;
    cancelButton.disabled = false;
  }
}

function finishConnection() {
  connected = true;
  channel?.close();
  channel = null;
  if (hostPoll) window.clearInterval(hostPoll);
  hostPoll = null;
  if (fallbackTimer) window.clearTimeout(fallbackTimer);
  fallbackTimer = null;
  window.clearTimeout(hostRetryTimer);
}

async function connectToHost(host) {
  if (connected || connecting) return connected;
  connecting = true;
  try {
    if (!host || host.closed || host.location.origin !== window.location.origin) return false;
    imageHost = host.__promptstudioPromptStudioHost;
    const attached = await imageHost?.attach?.(window);
    if (!attached) return false;
    workflowHost = host;
    finishConnection();
    await refreshVideoAvailability();
    applyMode(requestedMode === "video" && videoAvailability === "ready" ? "video" : "image");
    if (host === embeddedHost?.contentWindow) embeddedHost.dataset.attached = "";
    if (requestedMode === "video" && videoAvailability !== "ready") showVideoDialog();
    return true;
  } catch (_) {
    return false;
  } finally {
    connecting = false;
  }
}

async function connectEmbeddedHost() {
  if (!connected) await connectToHost(embeddedHost?.contentWindow);
}

function startEmbeddedHost() {
  if (connected || !embeddedHost || embeddedHost.hasAttribute("src")) return;
  setStatus("Opening your studio…");
  loadEmbeddedHost();
  hostPoll = window.setInterval(connectEmbeddedHost, 500);
}

function scheduleHostRetry(delay) {
  window.clearTimeout(hostRetryTimer);
  hostRetryTimer = window.setTimeout(() => {
    if (connected || !status?.isConnected) return;
    setStatus("Waiting for the ComfyUI workflow host. Retrying…");
    hostRetryDelay = Math.min(hostRetryDelay * 2, 300000);
    loadEmbeddedHost();
  }, delay);
}

function loadEmbeddedHost() {
  if (embeddedHost.hasAttribute("src")) {
    // A browser can coalesce a second navigation to a still-pending URL.
    // Discard the stalled browsing context, leaving the outer page intact.
    const previous = embeddedHost;
    previous.removeEventListener("load", onEmbeddedHostLoad);
    embeddedHost = previous.cloneNode(false);
    embeddedHost.addEventListener("load", onEmbeddedHostLoad);
    previous.replaceWith(embeddedHost);
  } else {
    embeddedHost.src = "/";
  }
  // A stalled navigation may never fire load. Allow extra time for assets.
  scheduleHostRetry(hostRetryDelay * 2);
}

function onEmbeddedHostLoad() {
  if (connected || !embeddedHost.hasAttribute("src")) return;
  // Even a completed document can be an error page or lack the extension.
  // Keep polling for a late bridge while waiting for the next attempt.
  scheduleHostRetry(hostRetryDelay);
  void connectEmbeddedHost();
}

globalThis.__promptstudioUnifiedStudio = {
  get mode() { return activeMode; },
  refreshVideoAvailability,
  setMode: selectMode,
};

document.addEventListener("click", (event) => {
  const modeButton = event.target.closest?.("[data-promptstudio-studio-mode]");
  if (modeButton) selectMode(modeButton.dataset.promptstudioStudioMode);
});
installButton?.addEventListener("click", installVideoStudio);
restartButton?.addEventListener("click", restartComfyUI);
cancelButton?.addEventListener("click", () => installDialog.close());
installDialog?.addEventListener("cancel", (event) => {
  if (installBusy) event.preventDefault();
});

embeddedHost?.addEventListener("load", onEmbeddedHostLoad);
if (!await connectToHost(window.opener)) {
  if (typeof BroadcastChannel === "function") {
    channel = new BroadcastChannel(CHANNEL_NAME);
    channel.addEventListener("message", (event) => {
      if (event.data?.requestId !== requestId) return;
      if (event.data.type === "connected") {
        finishConnection();
        setupUnifiedChannel();
        refreshVideoAvailability().then(() => {
          applyMode(requestedMode === "video" && videoAvailability === "ready" ? "video" : "image");
          if (requestedMode === "video" && videoAvailability !== "ready") showVideoDialog();
        });
      }
      else if (event.data.type === "failed") startEmbeddedHost();
    });
    channel.postMessage({ type: "connect", requestId, windowName });
  }
  fallbackTimer = window.setTimeout(startEmbeddedHost, 1500);
}

function scheduleCapabilityCheck() {
  window.clearTimeout(capabilityPoll);
  if (document.hidden || videoAvailability === "ready") return;
  const delay = videoAvailability === "checking" || installDialog.open ? 5000 : 60000;
  capabilityPoll = window.setTimeout(async () => {
    if (connected) await refreshVideoAvailability();
    scheduleCapabilityCheck();
  }, delay);
}
document.addEventListener("visibilitychange", scheduleCapabilityCheck);
scheduleCapabilityCheck();

window.addEventListener("pagehide", () => {
  channel?.close();
  unifiedChannel?.close();
  if (hostPoll) window.clearInterval(hostPoll);
  if (fallbackTimer) window.clearTimeout(fallbackTimer);
  window.clearTimeout(hostRetryTimer);
  window.clearTimeout(capabilityPoll);
}, { once: true });
}
