import { api } from "/scripts/api.js";

import {
  VIDEO_STUDIO_CHANNEL,
  VIDEO_STUDIO_PRESENCE_TIMEOUT_MS,
} from "../core/constants.js";
import { state } from "../core/state.js";
import { createVideoAvailabilityReader } from "./video-availability.js";

export function createVideoStudioBridge({ refreshVideoHandoffActions, directVideoStudioTarget }) {
  const readAvailability = createVideoAvailabilityReader({ fetch: (path, options) => api.fetchApi(path, options) });
  let retryMissingAt = 0;
  if (typeof refreshVideoHandoffActions !== "function") {
    throw new TypeError("Video Studio bridge requires a handoff-action refresher.");
  }

  function refreshVideoStudioServerPresence() {
    if (state.videoStudioCapabilityRequest) return state.videoStudioCapabilityRequest;
    state.videoStudioCapabilityRequest = readAvailability()
      .then(result => {
        retryMissingAt = result.state === "missing" ? Date.now() + 60000 : 0;
        state.videoStudioAvailability = result.state;
        if (state.videoStudioInstalled !== true) state.videoStudioInstalled = result.installed;
        const data = result.capabilities;
        // Let previously observed presences expire normally during an outage.
        if (!data) return;
        const seenAt = Date.now();
        state.videoStudioServerPresence = new Map(
          (Array.isArray(data.studio_instances) ? data.studio_instances : [])
            .filter(item => item?.instanceId)
            .map(item => [item.instanceId, { ...item, seenAt }]),
        );
      })
      .catch(() => {
        if (state.videoStudioInstalled === null) {
          state.videoStudioInstalled = globalThis.__promptstudioVideoStudioHost ? true : null;
        }
      })
      .finally(() => {
        state.videoStudioCapabilityRequest = null;
        refreshVideoHandoffActions();
      });
    return state.videoStudioCapabilityRequest;
  }

  function setupVideoStudioBridge() {
    refreshVideoStudioServerPresence();
    if (state.videoStudioPresenceTimer) window.clearInterval(state.videoStudioPresenceTimer);
    state.videoStudioChannel?.close();
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(VIDEO_STUDIO_CHANNEL) : null;
    state.videoStudioChannel = channel;
    channel?.addEventListener("message", (event) => {
      const data = event.data;
      if (data?.type === "studio-presence" && data.instanceId) {
        retryMissingAt = 0;
        state.videoStudioInstalled = true;
        state.videoStudioPresence.set(data.instanceId, { ...data, seenAt: Date.now() });
        refreshVideoHandoffActions();
        return;
      }
      if (data?.type !== "handoff-result" || !data.requestId) return;
      const pending = state.videoHandoffRequests.get(data.requestId);
      if (!pending) return;
      window.clearTimeout(pending.timeout);
      state.videoHandoffRequests.delete(data.requestId);
      if (data.ok) pending.resolve(data.result || {});
      else pending.reject(new Error(data.error || "Video Studio could not import the image."));
    });
    const probe = () => {
      const now = Date.now();
      if (now < retryMissingAt) return;
      for (const [instanceId, presence] of state.videoStudioPresence) {
        if (now - presence.seenAt >= VIDEO_STUDIO_PRESENCE_TIMEOUT_MS) state.videoStudioPresence.delete(instanceId);
      }
      const panel = state.panel;
      if (!panel || panel.hidden || panel.ownerDocument.hidden || !panel.querySelector(".promptstudio-video-handoff")) return;
      // A project in this host always wins over a broadcast or LAN destination.
      if (directVideoStudioTarget()) {
        if (!channel) refreshVideoHandoffActions();
        return;
      }
      channel?.postMessage({ type: "studio-probe" });
      refreshVideoStudioServerPresence();
    };
    probe();
    state.videoStudioPresenceTimer = window.setInterval(probe, 3000);
  }

  return { setupVideoStudioBridge };
}
