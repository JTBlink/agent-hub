const controls = [...document.querySelectorAll("[data-preview]")];
const previews = document.querySelectorAll(".product-preview");
const controlGroup = document.querySelector(".preview-controls");

if (controlGroup && controls.length) {
  controlGroup.hidden = false;
  function selectPreview(control) {
    for (const button of controls) {
      const selected = button === control;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
    for (const preview of previews) {
      preview.hidden = preview.id !== `preview-${control.dataset.preview}`;
    }
  }
  for (const control of controls) {
    control.addEventListener("click", () => selectPreview(control));
  }
  for (const shortcut of document.querySelectorAll("[data-show-preview]")) {
    shortcut.addEventListener("click", () => {
      const control = controls.find(
        (button) => button.dataset.preview === shortcut.dataset.showPreview,
      );
      if (!control) return;
      selectPreview(control);
      control.focus({ preventScroll: true });
      document.querySelector(".workbench")?.scrollIntoView({ block: "start" });
    });
  }
}

const viewer = document.querySelector(".screenshot-viewer");
if (typeof viewer?.showModal === "function") {
  const title = viewer.querySelector("#screenshot-title");
  const image = viewer.querySelector("img");
  const original = viewer.querySelector(".screenshot-original");

  for (const trigger of document.querySelectorAll("[data-screenshot]")) {
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.addEventListener("click", (event) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      title.textContent = trigger.dataset.screenshot;
      original.href = trigger.href;
      image.alt =
        trigger.querySelector("img")?.alt ?? trigger.dataset.screenshot;
      image.src = trigger.href;
      // Modal close restores the element focused when the dialog opens.
      trigger.focus({ preventScroll: true });
      viewer.showModal();
    });
  }
}

// Branches converge behind the mark and separate again on the other side.
const strands = document.querySelector(".art g");
const motion = document.querySelector(".motion");
if (strands && motion) {
  for (let index = 0; index < 28; index++) {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    const t = index / 27;
    path.setAttribute(
      "d",
      `M0 ${190 - 85 * t} C115 ${15 + 280 * t} 155 ${285 - 60 * t} 270 130 S430 ${155 - 200 * t} 540 ${25 + 100 * t}`,
    );
    strands.append(path);
    if (index % 3 === 0) {
      const pulse = path.cloneNode();
      pulse.classList.add("pulse");
      pulse.style.animationDelay = `-${index * 1.3}s`;
      strands.append(pulse);
    }
  }
  if (
    !document.defaultView.matchMedia?.("(prefers-reduced-motion: reduce)")
      .matches
  ) {
    motion.hidden = false;
    motion.addEventListener("click", () => {
      const paused = strands.classList.toggle("paused");
      motion.classList.toggle("paused", paused);
      motion.setAttribute("aria-label", paused ? "播放动画" : "暂停动画");
    });
  }
}
