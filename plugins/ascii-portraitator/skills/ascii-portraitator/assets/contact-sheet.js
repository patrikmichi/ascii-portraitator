/* Six style renders from one palette, mask, and crop. */
globalThis.PortraitContactSheet = function (panel, styleSelect, renderTile, downloadPNG) {
  const initial = ["dense", "dither", "voxel", "pixel", "half-block", "full-block"];
  const width = 4096;
  const height = 2833;
  const tileSize = 1280;
  const inputs = panel.querySelector("#grid-styles");
  const generate = panel.querySelector("#grid-preview");
  const save = panel.querySelector("#grid-download");
  const canvas = panel.querySelector("#grid-image");
  const status = panel.querySelector("#grid-status");
  const labels = new Map(Array.from(styleSelect.options, option => [option.value, option.textContent]));
  const styleOrder = new Set(["ascii", ...initial, ...labels.keys()]);
  let ready = false;
  let exportName;

  for (const style of styleOrder) {
    const label = document.createElement("label");
    label.className = "check-label";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.value = style;
    checkbox.checked = initial.includes(style);
    label.append(checkbox, labels.get(style));
    inputs.append(label);
  }

  function styles() {
    return Array.from(inputs.querySelectorAll("input:checked"), input => input.value);
  }

  function invalidate() {
    exportName = undefined;
    save.disabled = true;
    canvas.hidden = true;
    const count = styles().length;
    generate.disabled = !ready || count !== 6;
    status.textContent = count === 6 ? "" : `${count} selected. Choose six styles.`;
  }

  function setReady(value) {
    ready = value;
    invalidate();
  }

  function setStyles(selected) {
    for (const checkbox of inputs.querySelectorAll("input")) checkbox.checked = selected.includes(checkbox.value);
    invalidate();
  }

  inputs.addEventListener("change", invalidate);
  generate.addEventListener("click", async () => {
    generate.disabled = true;
    save.disabled = true;
    status.textContent = "Rendering the grid…";
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const selections = styles();
    try {
      if (!ready || selections.length !== 6) return;
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      context.fillStyle = "#F7F1FB";
      context.fillRect(0, 0, width, height);
      context.font = "46px ui-monospace, Menlo, Consolas, monospace";
      context.textBaseline = "top";
      context.fillStyle = "#2C0842";
      const tiles = document.createElement("canvas");
      exportName = renderTile(selections, tiles, tileSize, (style, index) => {
        const x = 43 + index % 3 * 1365;
        const y = 38 + Math.floor(index / 3) * 1417;
        context.drawImage(tiles, x, y);
        context.fillText(labels.get(style), x, y + tileSize + 21);
      });
      canvas.hidden = false;
      save.disabled = false;
      status.textContent = `${width} × ${height} PNG ready.`;
    } catch (error) {
      canvas.hidden = true;
      status.textContent = error.message || "Could not render the grid.";
    } finally {
      generate.disabled = !ready || styles().length !== 6;
    }
  });
  save.addEventListener("click", () => downloadPNG(canvas, exportName, status));
  invalidate();

  return { styles, setStyles, setReady, invalidate };
};
