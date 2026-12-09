---
{"id":"studio-connection","topic":"studio-connection","studio":"shared","summary":"Short LAN address, restored tab waiting for ComfyUI, reconnection, Video availability and Image/Video switching."}
---
Open `/PromptStudio` on the ComfyUI server; use `/PromptStudio?mode=video` for Video. Capitalization is ignored. On LAN, replace localhost with the server's private IP and keep its port. Existing LAN sign-in still applies. Original extension links remain supported.
LAN sign-in expires when ComfyUI restarts or the session times out. If a frozen tab shows LAN sign-in expired, use its Sign in link, authenticate in the new tab, then return to the original tab. It reconnects automatically and keeps its drafts.
On phones and tablets, Privacy guard covers the entire screen with a solid background while disconnected, including open previews. The frozen message and any Sign in link stay visible. Reconnection restores the interface and drafts automatically.
A restored tab waits for ComfyUI. Start ComfyUI normally. The tab checks the worker and Studio services, then retries the workflow host until the interface opens. Try again checks an offline server immediately. If LAN sign-in expired during startup, sign in to continue. The waiting screen requires restored page HTML.
Use Image/Video in the standalone header. Detection retries and updates open status dialogs. Install appears only when the server confirms Video is absent, never just on a timeout or error.
If installed but not loaded, enable the companion, restart ComfyUI after installation and inspect startup errors. Connecting means its interface has not attached. Temporarily unavailable means detection failed; check the connection. Image handoff needs an open Video project.
