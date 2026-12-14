/* Style picker and grid/individual presentation. */
globalThis.PortraitContactSheet = function (get, toast, request) {
  const initial = ["ascii", "dither", "voxel", "pixel", "half-block", "full-block"];
  const picker = get("grid-styles");
  const combined = get("grid-image");
  const individual = get("grid-separate-results");
  const buttons = [get("grid-preview"), get("grid-separate")];
  const labels = new Map(Array.from(get("style").options, option => [option.value, option.textContent]));
  labels.set("dense", "ASCII (saved high density)");
  const checkboxes = new Map();
  const urls = [];
  let ready = false;
  let legacyChoice;

  for (const style of new Set([...initial, ...labels.keys()])) {
    const label = document.createElement("label");
    label.className = "check-label";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = style;
    checkbox.checked = initial.includes(style);
    checkboxes.set(style, checkbox);
    label.append(checkbox, labels.get(style));
    if (style === "dense") {
      label.hidden = true;
      legacyChoice = label;
    }
    picker.append(label);
  }

  function styles() {
    return [...checkboxes.values()].filter(input => input.checked).map(input => input.value);
  }

  function update() {
    const count = styles().length;
    get("grid-count").textContent = `${count} selected`;
    for (const button of buttons) button.disabled = !ready || !count;
    legacyChoice.hidden = !checkboxes.get("dense").checked;
  }

  function setReady(value) {
    ready = value;
    update();
  }

  function setStyles(selected) {
    for (const [style, checkbox] of checkboxes) checkbox.checked = selected.includes(style);
    update();
  }

  picker.addEventListener("change", update);
  get("grid-all").addEventListener("click", () => setStyles([...labels.keys()].filter(style => style !== "dense")));
  get("grid-clear").addEventListener("click", () => setStyles([]));
  for (const [index, button] of buttons.entries()) button.addEventListener("click", () => request(index === 0 ? "combined" : "individual"));

  function clear() {
    for (const url of urls.splice(0)) URL.revokeObjectURL(url);
    individual.replaceChildren();
    combined.width = combined.height = 1;
    combined.hidden = individual.hidden = true;
  }

  function renderSheet(input, size, target) {
    const count = input.styles.length;
    const columns = Math.min(count, 3);
    const rows = Math.ceil(count / columns);
    const ratio = input.options.crop.width / input.options.crop.height;
    const tileWidth = Math.round(1280 * Math.min(1, ratio));
    const tileHeight = Math.round(1280 * Math.min(1, 1 / ratio));
    const stepX = tileWidth + 85;
    const stepY = tileHeight + 137;
    const baseWidth = columns * stepX + 1;
    const baseHeight = rows * stepY - 1;
    const scale = size / Math.max(baseWidth, baseHeight);
    const tile = Math.max(1, Math.round(1280 * scale));
    const canvas = target ?? PortraitUI.makeCanvas();
    canvas.width = Math.max(1, Math.round(baseWidth * scale));
    canvas.height = Math.max(1, Math.round(baseHeight * scale));
    if (canvas.width * canvas.height > 67108864) throw new Error("This grid is too large for the browser. Choose 4K or 2K.");
    const context = canvas.getContext("2d");
    context.fillStyle = "#f4f4f5";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = `600 ${46 * scale}px ui-sans-serif, system-ui, sans-serif`;
    context.textBaseline = "top";
    const preview = PortraitUI.makeCanvas();
    for (const [index, style] of input.styles.entries()) {
      PortraitRenderer.render(input.pixels, preview, { ...input.options, style, size: tile });
      const x = Math.round((43 + index % columns * stepX) * scale);
      const y = Math.round((38 + Math.floor(index / columns) * stepY) * scale);
      context.drawImage(preview, x, y);
      context.fillStyle = "#18181b";
      context.fillText(labels.get(style), x, y + preview.height + 21 * scale, preview.width);
    }
    return canvas;
  }

  async function renderIndividuals(input, size) {
    const tile = PortraitUI.makeCanvas();
    const results = document.createDocumentFragment();
    for (const style of input.styles) {
      PortraitRenderer.render(input.pixels, tile, { ...input.options, style, size });
      const blob = await PortraitUI.encode(tile);
      const url = URL.createObjectURL(blob);
      urls.push(url);
      const figure = document.createElement("figure");
      figure.className = "render-tile";
      const image = new Image();
      image.src = url;
      image.alt = labels.get(style);
      const caption = document.createElement("figcaption");
      const link = document.createElement("a");
      link.href = url;
      link.download = `${input.base}-${style}.png`;
      link.setAttribute("aria-label", `Download ${labels.get(style)} PNG`);
      link.append(labels.get(style), PortraitUI.icon("download"));
      link.addEventListener("click", () => toast.success("PNG download started", labels.get(style)));
      caption.append(link);
      figure.append(image, caption);
      results.append(figure);
    }
    individual.replaceChildren(results);
    individual.hidden = false;
  }

  async function preview(input, variant, size) {
    clear();
    if (variant === "individual") {
      await renderIndividuals(input, size);
      return `${input.styles.length} individual renders`;
    }
    renderSheet(input, size, combined);
    combined.hidden = false;
    return `${input.styles.length} styles · ${combined.width} × ${combined.height}`;
  }

  async function exportGrid(input, size) {
    const canvas = renderSheet(input, size);
    PortraitUI.download(await PortraitUI.encode(canvas), `${input.base}-style-grid.png`);
    toast.success("PNG download started", `${canvas.width} × ${canvas.height}`);
  }

  update();
  return { styles, setStyles, setReady, clear, preview, exportGrid };
};
