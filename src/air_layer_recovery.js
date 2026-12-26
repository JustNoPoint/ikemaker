'use strict';
function installLayerRecovery(root) {
  const scope = root && root.querySelector ? root : document;
  const split =
    scope.matches && scope.matches(".air-preview-layer-split")
      ? scope
      : scope.querySelector(".air-preview-layer-split");
  if (!split) return null;

  const FLAG = "__airLayerRecoveryInstalled";
  if (split[FLAG]) return split[FLAG];

  const column = split.querySelector(".air-shell-preview-column");
  const panel =
    split.querySelector("#layerPanel") || scope.querySelector("#layerPanel");
  const launcher = (column || split).querySelector(
    "[data-preview-layers-launcher]"
  );
  if (!column || !panel || !launcher) return null;

  const reopen = split.querySelector('button[data-pane-reopen="airPreview"]');

  let recovery = split.querySelector("[data-air-layer-reopen]");
  let created = false;
  if (!recovery) {
    recovery = document.createElement("button");
    recovery.type = "button";
    recovery.textContent = "Preview layers";
    recovery.setAttribute("data-air-layer-reopen", "");
    recovery.setAttribute("aria-controls", panel.id || "layerPanel");
    recovery.hidden = true;
    if (reopen && reopen.parentNode === split) {
      split.insertBefore(recovery, reopen);
    } else {
      split.appendChild(recovery);
    }
    created = true;
  }

  const collapsed = () => column.hasAttribute("data-pane-closed");

  function sync() {
    recovery.hidden = !(collapsed() && panel.hidden);
  }

  function closeButton() {
    const first = panel.firstElementChild;
    if (first && first.tagName === "BUTTON") return first;
    return panel.querySelector("button");
  }

  function onRecoveryClick() {
    if (!launcher.isConnected) return;
    launcher.click();
    sync();
    if (!panel.hidden) {
      const close = closeButton();
      if (close) close.focus();
    }
  }

  function onPanelClick(event) {
    const target = event.target;
    const btn = target && target.closest ? target.closest("button") : null;
    if (!btn || btn !== closeButton()) return;
    if (panel.hidden && collapsed()) {
      sync();
      if (!recovery.hidden) recovery.focus();
    }
  }

  recovery.addEventListener("click", onRecoveryClick);
  panel.addEventListener("click", onPanelClick);

  const observer = new MutationObserver(sync);
  observer.observe(column, {
    attributes: true,
    attributeFilter: ["data-pane-closed"],
  });
  observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] });

  sync();

  function dispose() {
    observer.disconnect();
    recovery.removeEventListener("click", onRecoveryClick);
    panel.removeEventListener("click", onPanelClick);
    if (created) recovery.remove();
    delete split[FLAG];
  }

  split[FLAG] = dispose;
  return dispose;
}
module.exports={installLayerRecovery};
