# MOSS Two Stage

In Image Studio, open **Settings → General → Run setup** and choose **MOSS Two Stage**. Select the workflow under Create, enter a scene and choose the final resolution. Both passes run automatically and save one final image. Video Studio can use that image as a reference.

## Sampling and models

| Additional Inputs | Default steps | CFG | What happens |
| --- | ---: | ---: | --- |
| Stage 1 steps | 6 | 4 | Compose at roughly two thirds of the final pixel area. |
| Stage 2 steps | 12 | 2.5 | Sample the resized latent with the four-step LoRA at strength 0.5. |

Both stages use ER SDE, a shared noise seed, the same content LoRAs and skip-layer guidance on layer 22. Each step control resamples its own sigma schedule. The four-step adapter name describes its training. It does not impose a step count. The decoder feeds a final resize to the exact dimensions from the picker.

Setup verifies the [MOSS Image SFT BF16 model and Qwen3.5 9B encoder](https://huggingface.co/Comfy-Org/MOSS-Image), the Flux2 VAE shared with FIBO, the [four-step ComfyUI LoRA](https://huggingface.co/lvladikov/MOSS-SFT-Distill-4step-LoRA) and the [color/depth adapter](https://huggingface.co/darask0/MOSS-Image-color-depth-control). It recognizes existing files and verifies checksums. New downloads put the speed adapter under MOSS with an underscore prefix to keep it out of the content picker, and the control adapter under MOSS-Required.

The bundled graph starts with empty prompts and no maps. Setup preserves a customized graph with the same name and installs a separate suffixed copy if needed.

## Posing a character

In **Scene editor**, use **Scene → Add character → Add pose**. Apply the pose, move or resize its box, then review **Control maps → Pose guide**. You can also extract poses from photos in **References**. Each detected person gets an editable box. Scene photos alone do not control identity. **More** saves reusable scenes in this browser.

The optional [MOSS pose LoRA](https://huggingface.co/thedeoxen/MOSS-Image-pose-control-lora) is available in Setup. It uses one combined pose image for both stages. Leave characters unposed or set pose strength to zero to bypass it.

## Layout and maps

Open **Scene editor → Scene**. The editor is inset within the visible Studio window, including on ultrawide displays, with a resizable segment list, a canvas that fits the output aspect ratio and a properties panel. Collapse panels with **Segments / Properties**, or explicitly maximize the editor. Narrow screens use switchable side sheets. Description fields grow with their contents and offer **Expand editor**.

Use **Select** to select/move boxes and **Draw** to create an object by dragging. Empty clicks do not create boxes. Right-click an overlap for a foreground-first picker, or Alt+click to cycle through boxes at that point. A chosen covered box remains selected when dragging; picking does not change stacking order. The segment list also selects covered boxes. Resize from any corner or edge, or enter normalized percentages. Objects, characters and exact text remain separate element types. Appearance palette swatches remain distinct from categorical map colors. The list displays foreground first: drag rows or use **Bring forward / Send backward** to order them. Submission still serializes background to foreground. The native MOSS compiler owns prompt syntax and coordinate conversion; Studio does not reproduce its serializer.

Delete/Backspace deletes the selected segment when the canvas or segment list has focus; Ctrl+D duplicates, arrows nudge and Shift+arrows move farther. Text fields retain normal editing shortcuts. Ctrl+Z / Ctrl+Shift+Z undo/redo editor changes outside inputs. A complete drag is one undo step; selection and view changes are not edits. Escape during a drag cancels the gesture. Pan (or Space+drag), zoom and **Fit canvas** change the view without changing generation coordinates. **More** contains reset and JSON import/export.

**Apply changes** saves per chat and workflow, including text still being edited. **Cancel** discards the draft. After Escape, a refresh or an unexpected close, reopen the same chat and workflow in that tab to recover the draft if the applied scene and references still match. Scene-capable workflows in a chat share characters, poses and sources. Color and depth slots stay with their workflow. Changing layout/map connections requires review and Apply again. Controls and maps are captured before asynchronous queue preparation, and exact history replay retains the submitted graph.

In **Control maps**, select a map and open **Recent generations**. Depth uses the result as a photo for extraction. Color uses it directly, so choose an image prepared as a region map. Pose guide extracts editable characters and adds them to the scene.

The **Control maps** tab provides independent color/depth upload and drop targets, a large preview and map-specific settings. A flat color-region map can also be generated from the ordered layout boxes. New generated maps retain a layout signature so subsequent box/order changes show a regeneration warning, including after reopening. Existing maps without this metadata remain usable. Uploaded maps can be previewed behind the boxes with adjustable opacity. Both maps use one alignment setting and should have matching framing/aspect ratios. Depth uses near-white convention, with inversion available. For photo extraction, the preview shows the source photo, not extracted depth. Color values identify regions; they do not specify final object colors. The generated color map uses its own region IDs, not appearance palettes.

Leave both maps empty to skip map guidance. Either active map enables the control adapter for both passes. The bundled graph applies guidance at strength 1 from 0 to 0.5.

## Verification

The Setup and MOSS tests check pinned assets, graph wiring, both step controls, map alignment and snapshot isolation. Browser tests cover the layout editor and saved settings. Run `node tests/live_moss_workflows.mjs` against ComfyUI to check private graph conversion without queuing a render. Set `STUDIO_TEST_MOSS_INSTALLED=1` to check the installed workflow instead.
