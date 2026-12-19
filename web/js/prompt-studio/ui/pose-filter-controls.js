import {filterPoseSize, poseThreshold} from "../generation/pose-filter.js";

export function poseFilterControls({draft, parent, el, preview, commit, status}) {
  const row = el("label", "", parent, "ps-spatial-field ps-pose-filter");
  const title = el("span", "Minimum pose size", row);
  const percent = el("strong", "", title);
  const slider = el("input", "", row);
  slider.type = "range"; slider.min = "0"; slider.max = "100"; slider.step = "1";
  slider.value = String(poseThreshold(draft));
  slider.dataset.focus = "minimum-pose-size";
  slider.setAttribute("aria-label", "Minimum pose size");
  const hint = el("small", "", row, "ps-spatial-muted");
  function describe(filter) {
    const candidates = filter?.candidates || [];
    const visible = candidates.filter(c => !c.hidden).length;
    percent.textContent = slider.value+"%";
    slider.setAttribute("aria-valuetext", percent.textContent+" of the largest pose in each photo");
    hint.textContent = candidates.length
      ? visible+" of "+candidates.length+" detected poses shown · 0% shows all"
      : "Relative to the largest pose in each photo";
  }
  describe(draft.poseFilter);
  // Preview without replacing the input beneath the pointer. Commit one undo
  // step on release, even if the drag crossed several size boundaries.
  let lastCount = draft.elements.length;
  slider.addEventListener("input", () => {
    try {
      const next = filterPoseSize(draft, slider.valueAsNumber);
      describe(next.poseFilter);
      if (lastCount !== next.elements.length) preview(next.elements);
      lastCount = next.elements.length;
    } catch (error) {
      percent.textContent = slider.value+"%";
      hint.textContent = error.message;
    }
  });
  slider.addEventListener("change", () => {
    try {
      const next = filterPoseSize(draft, slider.valueAsNumber);
      status.textContent = "";
      commit(next);
    } catch (error) {
      status.textContent = error.message;
      slider.value = String(poseThreshold(draft));
      describe(draft.poseFilter);
      preview(draft.elements);
    }
  });
}
