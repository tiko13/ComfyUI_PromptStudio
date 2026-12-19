export function normalizeImageReference(value) {
  if (!value || typeof value !== "object") return null;
  const filename = String(value.filename || "").trim();
  if (!filename) return null;
  const width = Number(value.width);
  const height = Number(value.height);
  const normalized = {
    filename,
    subfolder: String(value.subfolder || ""),
    type: ["input", "output", "temp", "promptstudio"].includes(value.type) ? value.type : "output",
  };
  if (value.intermediate === true) normalized.intermediate = true;
  if (value.type === "temp" && typeof value.previewThumbnail === "string" && value.previewThumbnail.length <= 16384
      && /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(value.previewThumbnail)) {
    normalized.previewThumbnail = value.previewThumbnail;
  }
  if (Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0) {
    normalized.width = width;
    normalized.height = height;
  }
  return normalized;
}

// Keep the newest-first order shared with the "latest image" prompt context.
export function* completedImages(chat) {
  const messages = Array.isArray(chat?.messages) ? chat.messages : [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.generationState !== "complete" || !Array.isArray(message.images)) continue;
    for (let j = message.images.length - 1; j >= 0; j--) {
      const image = normalizeImageReference(message.images[j]);
      if (image) yield {message, image};
    }
  }
}
