/* Local cutout brushes and a reusable crop. */
globalThis.PortraitMaskEditor = function (panel) {
  const get = id => panel.querySelector("#" + id);
  const original = get("mask-original");
  const preview = get("mask-preview");
  const undo = get("mask-undo");
  const lock = get("crop-lock");
  const tools = [...panel.querySelectorAll("[data-tool]")];
  const brushSize = get("brush-size");
  const zoom = get("crop-zoom");
  const horizontal = get("crop-x");
  const vertical = get("crop-y");
  const layer = document.createElement("canvas");
  const cutout = document.createElement("canvas");
  const mask = layer.getContext("2d", { willReadFrequently: true });
  const composite = cutout.getContext("2d", { willReadFrequently: true });
  const view = preview.getContext("2d");
  const history = [];
  let tool = "erase";
  let baseCrop;
  let crop;
  let stroke;
  let background = "#f4f4f5";
  let pending = false;
  let unmasked = false;
  let useMask = false;
  let aspect = "original";

  function compose() {
    composite.clearRect(0, 0, cutout.width, cutout.height);
    composite.globalCompositeOperation = "source-over";
    composite.drawImage(original, 0, 0);
    composite.globalCompositeOperation = "destination-in";
    composite.drawImage(layer, 0, 0);
    composite.globalCompositeOperation = "source-over";
  }

  function pixels() {
    if (!useMask) return original.getContext("2d").getImageData(0, 0, original.width, original.height);
    compose();
    return composite.getImageData(0, 0, cutout.width, cutout.height);
  }

  function draw() {
    pending = false;
    if (!baseCrop || panel.hidden) return;
    if (useMask) compose();
    const source = useMask ? cutout : original;
    const framing = tool === "frame";
    const frame = framing ? selection().crop : null;
    const scale = frame ? 520 / Math.max(frame.width, frame.height) : 1;
    const sourceWidth = frame ? Math.max(1, Math.round(frame.width * scale)) : source.width;
    const sourceHeight = frame ? Math.max(1, Math.round(frame.height * scale)) : source.height;
    if (preview.width !== sourceWidth) preview.width = sourceWidth;
    if (preview.height !== sourceHeight) preview.height = sourceHeight;

    view.clearRect(0, 0, preview.width, preview.height);
    view.fillStyle = background;
    view.fillRect(0, 0, preview.width, preview.height);
    if (!framing) {
      view.drawImage(source, 0, 0);
      return;
    }
    view.imageSmoothingQuality = "high";
    view.drawImage(source, -frame.x * scale, -frame.y * scale, source.width * scale, source.height * scale);
    if (!useMask) return;
    for (const y of [.18, .72]) {
      view.beginPath();
      view.setLineDash([6, 6]);
      view.lineWidth = 3;
      view.strokeStyle = "#18181b";
      view.moveTo(0, y * preview.height);
      view.lineTo(preview.width, y * preview.height);
      view.stroke();
      view.lineWidth = 1;
      view.strokeStyle = "#fff";
      view.stroke();
    }
    view.setLineDash([]);
  }

  function paintSoon() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(draw);
  }

  function fit() {
    try {
      const current = pixels();
      if (useMask) baseCrop = PortraitRenderer.fitCrop(current);
      else {
        const frame = PortraitRenderer.framing(current, aspect, undefined, true);
        const size = Math.max(frame.width, frame.height);
        baseCrop = { x: frame.x + (frame.width - size) / 2, y: frame.y + (frame.height - size) / 2, size };
      }
    } catch {
      const size = Math.max(layer.width, layer.height);
      baseCrop = { x: (layer.width - size) / 2, y: (layer.height - size) / 2, size };
    }
    crop = { ...baseCrop };
    zoom.value = 100;
    horizontal.value = vertical.value = 0;
  }

  function setTool(next) {
    tool = next;
    preview.dataset.tool = tool;
    get("mask-caption").textContent = unmasked ? "Unmasked preview" : tool === "frame" ? "Framing" : "Cutout";
    preview.setAttribute("aria-label", tool === "frame" ? "Crop preview" : "Editable cutout");
    for (const button of tools) button.setAttribute("aria-pressed", String(button.dataset.tool === tool));
    get("brush-controls").hidden = tool === "frame" || !useMask;
    get("crop-controls").hidden = tool !== "frame";
    paintSoon();
  }

  function remember() {
    history.push(mask.getImageData(0, 0, layer.width, layer.height));
    if (history.length > 12) history.shift();
    undo.disabled = false;
  }

  function updateCrop() {
    const size = baseCrop.size * 100 / Number(zoom.value);
    crop = {
      x: baseCrop.x + (baseCrop.size - size) / 2 + baseCrop.size * Number(horizontal.value) / 200,
      y: baseCrop.y + (baseCrop.size - size) / 2 + baseCrop.size * Number(vertical.value) / 200,
      size,
    };
    lock.checked = true;
    paintSoon();
  }

  function projectState() {
    const frame = lock.checked ? {
      base: { ...baseCrop }, x: Number(horizontal.value), y: Number(vertical.value), zoom: Number(zoom.value),
    } : null;
    return { mask: layer.toDataURL("image/png"), frame };
  }

  function restoreFrame(frame) {
    if (!frame) return;
    baseCrop = { ...frame.base };
    horizontal.value = frame.x;
    vertical.value = frame.y;
    zoom.value = frame.zoom;
    updateCrop();
    setTool("frame");
  }

  function point(event) {
    const box = preview.getBoundingClientRect();
    return {
      x: (event.clientX - box.left) * preview.width / box.width,
      y: (event.clientY - box.top) * preview.height / box.height,
    };
  }

  function stamp(x, y, radius) {
    const softness = mask.createRadialGradient(x, y, radius * .55, x, y, radius);
    softness.addColorStop(0, "#fff");
    softness.addColorStop(1, "#ffffff00");
    mask.globalCompositeOperation = tool === "erase" ? "destination-out" : "source-over";
    mask.fillStyle = softness;
    mask.fillRect(x - radius, y - radius, 2 * radius, 2 * radius);
  }

  preview.addEventListener("pointerdown", event => {
    if (!useMask || !event.isPrimary || event.button !== 0 || tool === "frame") return;
    event.preventDefault();
    remember();
    const radius = Number(brushSize.value) * Math.max(layer.width, layer.height) / 1280;
    stroke = { ...point(event), radius, pointerId: event.pointerId };
    preview.setPointerCapture(event.pointerId);
    stamp(stroke.x, stroke.y, radius);
    paintSoon();
  });

  preview.addEventListener("pointermove", event => {
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    const next = point(event);
    const dx = next.x - stroke.x;
    const dy = next.y - stroke.y;
    const steps = Math.ceil(Math.hypot(dx, dy) / Math.max(1, stroke.radius * .32));
    for (let i = 1; i <= steps; i++) stamp(stroke.x + dx * i / steps, stroke.y + dy * i / steps, stroke.radius);
    Object.assign(stroke, next);
    paintSoon();
  });

  function endStroke(event) {
    if (!stroke || stroke.pointerId !== event.pointerId) return;
    stroke = null;
    if (!lock.checked) fit();
    paintSoon();
    panel.dispatchEvent(new Event("maskchange"));
  }

  preview.addEventListener("pointerup", endStroke);
  preview.addEventListener("pointercancel", endStroke);
  preview.addEventListener("lostpointercapture", endStroke);
  for (const button of tools) button.addEventListener("click", () => setTool(button.dataset.tool));
  for (const input of [zoom, horizontal, vertical]) input.addEventListener("input", () => {
    updateCrop();
    panel.dispatchEvent(new Event("cropchange"));
  });
  lock.addEventListener("change", () => {
    if (!lock.checked) fit();
    paintSoon();
    panel.dispatchEvent(new Event("cropchange"));
  });
  get("crop-fit").addEventListener("click", () => {
    lock.checked = false;
    fit();
    paintSoon();
    panel.dispatchEvent(new Event("cropchange"));
  });
  undo.addEventListener("click", () => {
    if (!history.length || stroke) return;
    mask.putImageData(history.pop(), 0, 0);
    undo.disabled = history.length === 0;
    if (!lock.checked) fit();
    paintSoon();
    panel.dispatchEvent(new Event("maskchange"));
  });

  function load(source, opacity, newPhoto) {
    if (newPhoto) {
      for (const canvas of [layer, cutout, original]) {
        canvas.width = source.width;
        canvas.height = source.height;
      }
      original.getContext("2d").putImageData(source, 0, 0);
      stroke = null;
      history.length = 0;
      undo.disabled = true;
      lock.checked = false;
      setTool("erase");
    } else {
      remember();
    }
    mask.putImageData(opacity, 0, 0);
    if (!lock.checked) fit();
    paintSoon();
  }

  function setBackground(color) {
    background = color;
    if (!panel.hidden) paintSoon();
  }

  function selection() {
    const cutoutPixels = pixels();
    const chosen = lock.checked ? crop : useMask ? baseCrop : undefined;
    return { pixels: cutoutPixels, crop: PortraitRenderer.framing(cutoutPixels, aspect, chosen, !useMask) };
  }

  function configure({ masked, ratio, frame = false }) {
    useMask = masked;
    aspect = ratio;
    if (!lock.checked && baseCrop) fit();
    for (const button of tools) button.hidden = !useMask && button.dataset.tool !== "frame";
    undo.hidden = !useMask;
    if (frame || !useMask) setTool("frame");
    else setTool(tool === "frame" ? "erase" : tool);
    get("crop-fit").textContent = useMask ? "Fit to cutout" : "Reset crop";
  }

  function hasRemoval() {
    return mask.getImageData(0, 0, layer.width, layer.height).data.some((value, i) => i % 4 === 3 && value < 224);
  }

  function setUnmasked(value) {
    unmasked = value;
    get("mask-caption").textContent = value ? "Unmasked preview" : tool === "frame" ? "Framing" : "Cutout";
  }

  return { load, setTool, setBackground, selection, hasRemoval, setUnmasked, projectState, restoreFrame, configure };
};
