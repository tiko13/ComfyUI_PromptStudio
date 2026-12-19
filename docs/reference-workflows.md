# Image Studio reference workflow nodes

Image Studio can discover reference/edit capabilities from connected nodes without recognizing the image model. Video Studio keeps its MiniMax contract. Existing undeclared Qwen workflows retain their legacy adapter.

## Small building blocks

| Node | Responsibility |
| --- | --- |
| `KCPP_ChatImageInput` (Image Source) | The image being edited; existing Studio source/history behavior. |
| `KCPP_ChatImageReference` | One named IMAGE/MASK input. `required` rejects missing images. `reference_mode=grounded_edit` opts a single donor into assisted editing; `workflow` uses the workflow's own prompt path. |
| `PS_ReferenceCollection` | Declares minimum/maximum references and comma-separated roles. Studio supplies the ordered image records. Maximum is configurable from 0 to 64, independently of Qwen. |
| `PS_ReferenceItem` | Reads one one-based collection item as IMAGE/MASK. Wire one for each advertised slot, or consume PS_REFERENCES in your own node. Missing optional items return None. |
| `PS_ReferencePrompt` | Declares prompt mode, reference numbering/tokens, source token and model instructions. Passes its STRING input through unchanged on the ComfyUI canvas. |
| `PS_StructureInput` | Prepares one optional pose/depth/edge/sketch guide at the wired dimensions; outputs IMAGE and strength. No model application is built in. |
| `PS_ApplyQwenStructure` | Applies an active guide with Qwen's union ControlNet. With no guide it passes MODEL through without loading a patch. Other models use their own application nodes. |
| `PS_EditMask` | Composites the generated edit over the source using Studio's paint mask. Without a mask it passes the generated image through. |

## Connecting a custom model

The reusable pattern is **Reference Collection -> Reference Item(s) -> your model's existing IMAGE/MASK inputs**. Collection carries ordered `PS_REFERENCES` records, not an image tensor. Item is the adapter to ordinary ComfyUI sockets, so the encoder can be native ComfyUI or supplied by another extension. For example, the bundled Qwen encoder is ComfyUI's `TextEncodeQwenImage21`, not a Prompt Studio encoder. Hover the Studio node title, each input/setting, or each output for its purpose and connection guidance.

1. Connect the existing Studio Prompt Slot/Amplify output to Reference Prompt Settings, then its prompt output to your model's encoder.
2. Set Reference Collection's maximum to the model's supported count (for example 2 or 16), its minimum, and roles such as `subject,style,texture`. Connect it to Reference Prompt Settings and to Reference Item nodes numbered 1 through the maximum.
3. Connect each item's image/mask to the corresponding model inputs. Your model node must accept None for unfilled optional slots; set minimum=maximum for nodes that require all slots, or use a custom PS_REFERENCES consumer to handle variable lists.
4. For editing, wire Studio Image Source to the model's source input. Set `source_token` and `reference_token` to its conventions; `{index}` is replaced using `first_reference_index`. Example: source `[canvas]`, references `[ref-{index}]`, first index 0.
5. Choose `edit_instruction` for a source-aware instruction prepared from the user's request and references. Choose `full_prompt` to keep the normal prompt pipeline and append reference guidance. Model instructions describe the encoder's wording conventions. These settings affect Studio preparation, not standalone canvas execution.
6. Optionally wire Structure Input to your model's guide application node, and connect its width/height to the Studio prompt dimensions. Add Edit Mask between decoded images and the image output, with the original Image Source on its source input.

Only connected capability nodes reaching the workflow's image output are active. Use one of each declaration per workflow, and keep capability settings as literal node widgets rather than Additional Inputs. Named reference nodes remain suitable for models with distinct inputs such as identity, style, or material; collections handle interchangeable ordered references.

The structure extractor is shared, but guide conditioning is model-specific. A prepared guide can be used without installing Qwen ControlNet. Extraction from photos still needs the corresponding optional extractor. One structure guide is supported; structure-only images do not occupy semantic model slots or reference numbering, but count toward the References panel capacity. Edit masks preserve pixels outside the painted region; they do not imply native model inpainting support.

## Connecting a scene

In Create and Edit, **Scene editor** shows **Active** in green when the selected workflow will use an applied reference, layout, pose, mask or control map. Hover for 0.3 seconds to see the list. A canvas background or an unapplied draft alone leaves the indicator and tooltip off.

Right-click **Scene editor** to pause all its inputs for this chat across Create and Edit. **Disabled** appears in red. Hover to review the paused inputs, then right-click again to restore them. The toggle preserves individual settings and survives a reload. Already queued jobs and exact history replays keep their captured inputs. Workflows that require a reference still require one.

Start with one **Scene Input** (`PS_SceneInput`). Its `PS_SCENE` output can feed either branch below or both. Leave the JSON widget editable for Studio to fill it, paste a scene exported from **More**, or connect a string from your graph. A connected string takes precedence over Studio. Only branches connected to a result are detected.

| Branch | Connect to | Output |
| --- | --- | --- |
| **Scene Layout** (`PS_SceneLayout`) | A layout compiler or custom parser | Elements as an array, one-based character numbers and a JSON string of boxes |
| **Scene Pose** (`PS_ScenePose`) | A compatible guide application node | Combined OpenPose image, strength, enabled flag and OpenPose JSON |

For pose, wire the output width and height from Prompt Slot. An empty or disabled pose returns an empty image socket (`None`) and zero strength. Choose a consumer that passes through when inactive or use the enabled flag to switch paths. A model needs compatible conditioning to respond to the guide.

For layout, element coordinates in the scene document are fractions of the canvas measured from the top left. Scene Layout converts them to `[top, left, bottom, right]` on a 0–1000 scale. Connect elements and character numbers to the corresponding MOSS layout inputs for a custom graph. [Two Stage](moss-workflows.md) retains its native bounding-box editor and feeds pose through **Apply MOSS Pose** (`PS_ApplyMOSSPose`). With no pose the original model and conditioning pass through unchanged.

An existing unnamed **Structure Input** with pose enabled can receive the combined guide directly from Studio. Qwen uses this path. Transfer an editable guide with **Move pose to scene** or choose **Extract pose into scene** on a photo. Each person gets one editable box. For a single guide socket, choose the reference guide or the combined scene guide. For a masked edit, use the reference workflow and its reviewed mask. Choose reviewed background preservation when supported or explicitly allow whole-image guidance.

### RealPose and personal pose presets

Choose **Add pose** or **Edit pose** on a character. RealPose estimates depth from the 2D landmarks. Adjust the whole body or individual segments, head, expression and hands. For direct editing choose **Joints**. Dragging a ring rotates connected joints. Shift snaps the angle. Press **Apply pose**, then **Apply changes** to save the scene. The chat keeps editable controls. Generation and layout exports use the projected OpenPose joints. Older scenes and reference guides open directly from their 2D landmarks.

**Presets** previews any combination of body, expression and hands. **Apply to person** changes one person in one undo step. Expand **Save a reusable preset** to name and save checked parts. **Complete editable pose** includes the selected person's calibration, hidden points and controls. It fits the destination canvas. To change a preset, apply it, adjust the person, reopen the panel, select the target under **Manage personal presets** and choose **Update**. The name field also supports **Rename** and **Duplicate**. Select a saved source and click the trash twice to delete. **Export** downloads JSON. Use **Open preset file** to preview or import a file, then save it to keep it in the library.

Library edits take effect independently of scene Apply or Cancel. Personal presets belong to this Studio installation and are accessible to clients with Studio access. Files contain landmarks that may be personal. Store exports privately. No reference photo or other person is included. Whole-scene browser presets remain separate.

### Scene assist

In Create or Edit, open **Recent generations** from Scene, References or Control maps. Choose a saved image from the current chat or select another recent chat. The picker shows up to 12 distinct results from recent messages, newest first. Scene previews it as a background. References offers the same pose, photo and map tools as an upload. In Control maps, select a map first. Depth defaults to **Extract from photo**, color uses the image directly and the pose guide extracts editable characters. Undo reverses the import. The source links to the original file, so keep that file available. It uses no model reference slot and leaves the current prompt, workflow and edit source alone.

Under **Control maps → Pose guide**, drag **Minimum pose size** to preview which detected characters to include. Studio compares the diagonal of each person's visible joint bounds with the largest in the same photo. The default is 55%. Lower it to bring back smaller figures without running detection again. At 0% all nonempty detections are eligible, subject to the scene limits. Each drag is one Undo step.

**Apply changes** keeps the threshold and hidden detections with this chat's scene. Only visible poses go to generation. Manual poses, transferred edits and characters with attached props stay visible. A deleted character stays deleted. For older imports, **Recover prior detections** looks for a recent ComfyUI result with the same source and matching skeletons. If none matches, extract the photo once to enable adjustment.

If you press Escape, refresh or lose the editor, reopen **Scene editor** in the same browser tab. Studio recovers your unapplied draft when the chat, workflow, Edit source and applied settings still match. Undo once immediately after recovery to return to the applied state. **Cancel** discards the draft. Only **Apply changes** updates the chat. Recovery depends on browser session storage. Use a scene preset for longer-term reuse.

Open **Scene → Scene assist** to build or change a layout with the selected Studio language model. Try “Move the selected character to the left and add a yellow suitcase on the right.” The selection helps resolve “this”. On a posed character, ask to move a wrist or ankle. The limb solver keeps bone lengths fixed and attached items follow. A new character can optionally start with a standing pose.

Under **References**, choose **Build from photo** on a source to add subjects, objects and legible text to the existing scene. Enable **Extract editable poses** to use the installed pose extractor. Each detected person gets a box, editable joints and a description. On a single-guide workflow this moves the photo's active guide into the scene. For an existing segment, place the box over its subject and use **Properties → Linked source → Describe from photo**. Both photo actions send the entire selected photo to the configured vision model. Text edits send numbered element summaries without photos.

Check **Preview** against **Show original**, especially box placement, limb direction and lettering. **Use changes** adds one undoable batch to the draft. **Apply changes** saves the draft. Review affected masks again before editing. The result uses the existing scene format and works with the same graph connections. A pose-only consumer receives pose guidance. Layout descriptions need a layout consumer.

### Attachments and masks

In Scene, select an object or text box, set **Attach to** and choose a body joint or the box center. Drag it to adjust its offset. The stored offset uses fractions of the output canvas. Duplicate a group to keep its internal links. Deleting the character, detaching its pose or hiding the selected joint releases the corresponding joint attachments in place. **Joints → Move limb** in RealPose keeps the hip or shoulder fixed while solving for the knee or elbow. Use Alt to change the bend.

Connect **Scene Mask** (`PS_SceneMask`) to Scene Input and the same output dimensions as Scene Pose. It returns a standard MASK and an active flag. White selects boxes, estimated bodies or estimated bodies with their attached object rectangles. Leave the ID blank to combine all regions. To isolate one, copy **ComfyUI element ID** from Properties. A missing ID or disabled scene produces a black mask. Body estimates remain usable when pose guidance strength is zero.

On compatible Edit graphs, **Control maps → Edit background mask** reuses the pose estimator and brush. Review every person and paint any props and shadows before applying. Review again after a pose or attached prop changes. A reviewed mask stays with the edit workflow and source and is omitted from scene presets and exports.

## Compatibility and setup

### FIBO 2 presets

Setup includes `[PS] - FIBO2 Dev Create`, `Dev Edit` and `Turbo Edit`. All use native `TextEncodeFibo2`, `CLIPLoader` with type `fibo2`, and `VAELoader`. The existing Studio Model Loader, optional LoRA Loader, Prompt Slot, Reference Collection/Item/Prompt, Sampler and save nodes supply the Studio contract. No FIBO-specific Studio node, runtime prompt injection or third-party node pack is required.

Dev Create declares four optional reference items, numbered `<image_1>` through `<image_4>`, and full-prompt preparation. Dev/Turbo Edit reserve `<image_1>` for Image Source and declare three optional donors starting at `<image_2>`, with edit-instruction preparation. Missing optional items return None and are filtered by the native encoder. Preserve consecutive ordering. The native sixteen-socket ceiling is not the supported reference count advertised by these presets.

Connect the VAE to the encoder and sample its latent output. Create connects Prompt Slot width/height; Edit leaves native width/height at zero for source-aspect output near 1 MP. Changing those dimensions may crop/reframe the source. Edit Mask is a post-decode composite against the original source, not FIBO mask conditioning. Forced lossless PNG avoids an additional lossy save. Structure Input/Qwen ControlNet and RGBA decoding are not included.

Dev defaults to 50 Euler/simple steps, CFG 5; Edit Turbo uses four Euler/simple steps, CFG 1. Both use denoise 1 and the native model's sampling shift. Empty negatives are intentional; Turbo's CFG 1 gives negative prompting no guidance effect. Sampler settings remain explicit and editable. Separate `Fibo2Dev` and `Fibo2EditTurbo` download folders keep default model menus separate; Setup preserves already-installed model names and their folders. The optional user LoRA family is `Fibo2` and requires compatible weights.

Setup pins the BF16 Dev/Turbo checkpoints and Flux2 VAE by revision, size and SHA-256, and shares the existing Qwen3-VL 4B BF16/FP8 requirement with Krea2. Model terms use the existing opt-in acceptance flow. Adding catalog entries does not download weights automatically. Video consumes shared Studio services and images, while its workflow adapter remains specific to H3; FIBO templates are only offered as Image workflows.

Sources: [Comfy-Org weights](https://huggingface.co/Comfy-Org/Fibo-2.0), [Dev model card](https://huggingface.co/briaai/Fibo-2.0-dev), [Turbo model card](https://huggingface.co/briaai/Fibo-2.0-edit-turbo), [native encoder](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_fibo2.py).

The Flux2 VAE requirement also recognizes the official Diffusers serialization from [Comfy-Org/flux2-dev](https://huggingface.co/Comfy-Org/flux2-dev). Both releases use `flux2-vae.safetensors` but have different sizes and hashes. Setup selects the matching published variant and verifies its own checksum before reuse; it does not replace an existing file to normalize serialization.

### Existing workflows

The bundled Qwen workflows retain 10 Create entries and 9 Edit entries, their prompt conventions and model/sampler settings. RGBA output paths retain their previous mask availability.

Setup installs these explicit workflows. When an installed workflow is exactly equivalent to an older bundle after migration, Setup backs it up as `.json.pre-reference-nodes.bak` and upgrades it in place. Customized or ambiguous graphs are preserved; Setup installs a numbered copy instead. `reference_workflow_migration.upgrade_reference_workflow` is an idempotent, conservative migration helper for compatible serialized Qwen graphs.

Saved references and Main/Final prompts survive workflow switches. Unsupported controls hide without discarding stored values. Changing capacity/roles/prompt conventions invalidates prepared reference instructions; history retains the submitted graph for exact replay. Node declarations cannot make a model support more images than its encoder actually accepts.

## Qwen edit resolution and intermediate quality

The bundled Edit, RGBA Edit and Background Removal graphs set native `TextEncodeQwenImage21.resolution` to `0`: references keep their own dimensions, rounded to multiples of 32. Its latent output remains connected to the sampler so reference and output dimensions agree. The source controls edit dimensions independently of the Create resolution selector. This replaces the fixed 1056 setting that reduced approximately 4 MP sources to approximately 1.1 MP.

Their `Save_as_webp_cond` nodes set `format=png`, `mode=lossless`, and `force=true`. This is part of the serialized workflow, including direct ComfyUI canvas execution; Studio's existing forced-node contract respects it. No generation-time JavaScript resolution or format rewrite is required. Lossless saving prevents file-compression damage, not model reconstruction drift. Use the existing explicit edit mask where unchanged pixels must be retained; pose guides do not create preservation masks.

`tests/migrate_qwen_edit_quality.py` previews the corresponding installed-file and cached-profile migration; `--apply` backs up and updates them through ComfyUI APIs with conflict checks. It checks both studios, keeps sampler/model/source/mask wiring, and leaves generation history and exact replay snapshots unchanged. Higher-resolution edits require more memory and time.

Use different seeds between generation and editing, and between successive edits. At identical dimensions, reusing a generated image's seed can cause grain and halos through Qwen 2.1's noise replay behavior, as explained by the model contributor in [Diffusers issue 14824](https://github.com/huggingface/diffusers/issues/14824). Seed choices remain explicit; this migration does not silently alter a fixed seed.

## Reviewed pose background preservation

The six Qwen Edit/RGBA Edit bundles connect Image Source to Structure Input's source, its inpaint_image/inpaint_mask outputs to Apply Qwen Structure, and that same mask to Edit Mask. The source and mask reach native `ZImageFunControlnet` as `inpaint_image` and `mask`, following the [model card's combined pose and inpainting guidance](https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union). Describe the complete intended result, including the retained scene. The final composite keeps unpainted pixels exact at source resolution; the bundled save nodes force PNG.

Preserve background defaults on for pose edits. References > Edit background mask opens a source-resolution brush editor; paint the old body and all space needed by its new pose. White regenerates and black preserves. Review hair, clothes and shadows, especially after changing the pose. Apply stores a lossless PNG, source identity and SHA-256 digest. Source changes, incompatible dimensions and empty masks fail explicitly. Manual canvas users can connect an ordinary MASK to Structure Input's edit_mask instead. Preservation off returns empty inpaint outputs and bypasses the composite while retaining the saved mask. It allows scene changes, not guaranteed transparent removal. Background Removal and Create bundles remain outside this feature.

The shared reference controller detects the actual native node wiring; JavaScript only edits settings and mask records. Video consumes that controller, while its H3 graphs do not advertise Qwen inpainting. `tests/migrate_pose_inpaint.py --apply` backs up and upgrades installed files and both studios' cached profiles through supported APIs. History replay graphs stay unchanged. Customized conflicting inpaint connections require manual review.

When opening the mask editor without a matching saved mask, Studio detects the original source pose through the existing queued extractor, obtains target joints from the edited pose or reference photo, and queues `PS_EstimatePoseMask`. The node unions body-aware original/target masks, uses the exact guide framing/placement implementation and adds soft edges. A donor's original skeleton is never substituted for the source. Multiple people require explicit Whole guide scope; otherwise manual review/painting avoids guessing a recipient. Source and target detections are cached only within the editor session for padding adjustments. Mask padding affects the next Estimate from poses operation; re-estimating can be undone. Existing masks reopen unchanged and require an explicit re-estimate. The circle cursor shows brush size in display pixels in Paint and Erase modes. Apply still saves a reviewed mask; estimation does not silently start diffusion.
