/* Coordinates the workspace components and owns the active photo and render state. */
(() => {
  const get = id => document.getElementById(id);
  const controls = get("controls");
  const download = get("download");
  const resolution = get("export-resolution");
  const panel = get("mask-editor");
  const canvas = get("portrait");
  const sourcePreview = get("source-preview");
  const photoInput = get("photo");
  const maskInput = get("mask");
  const removeBackground = get("remove-background");
  const edit = get("edit-crop");
  const matte = get("matte");
  const aspect = get("aspect");
  const style = get("style");
  const density = get("density");
  const densityAuto = get("density-auto");
  const status = get("status");
  const toast = PortraitUI.toaster(get("toasts"));
  const editor = PortraitMaskEditor(panel);
  const grid = PortraitContactSheet(get, toast, renderPreview);
  const palette = PortraitPaletteControls(get, toast, settingsChanged);
  const service = PortraitMaskService({
    setRegistry: registry => palette.useRegistry(registry),
    onAvailability: ready => { get("person-hint").hidden = ready; },
  });

  let source;
  let revision = 0;
  let preparing = false;
  let opening = false;
  let busy = false;
  let maskingError = "";
  let showEditor = false;
  let mode = "single";
  let view = "source";
  let customSize;
  let swatchTimer;

  function currentRatio() {
    return aspect.value === "original" && source ? source.width / source.height : aspect.value;
  }

  function exportSize() {
    if (resolution.value === "original") return source ? Math.max(source.width, source.height) : 2000;
    return resolution.value === "custom" ? customSize : Number(resolution.value);
  }

  function renderInput() {
    const { pixels, crop } = editor.selection();
    return {
      pixels, base: source.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "portrait",
      styles: grid.styles(),
      options: { ...palette.options(), style: style.value, crop, matte: "alpha",
        columns: densityAuto.checked ? undefined : density.valueAsNumber },
    };
  }

  function blockingMask() {
    return Boolean(removeBackground.checked && maskingError);
  }

  function updateControls() {
    const ready = Boolean(source && !preparing && !busy && !blockingMask() && palette.hasColors());
    get("render-single").disabled = get("save-project").disabled = !ready;
    grid.setReady(ready);
    download.disabled = !ready || (mode === "grid" && !grid.styles().length);
    edit.disabled = !source || preparing || busy;
    removeBackground.disabled = opening;
    panel.inert = preparing || busy;
    controls.inert = busy;
    resolution.disabled = busy;
    get("mask-recovery").hidden = !blockingMask();
    get("mask-settings").hidden = !removeBackground.checked;
    get("key-field").hidden = matte.value !== "key";
    controls.setAttribute("aria-busy", String(busy));
  }

  function show(next) {
    view = next;
    get("preview-placeholder").hidden = Boolean(source) || preparing;
    panel.hidden = !source || next !== "editor";
    sourcePreview.hidden = !source || next !== "source";
    canvas.hidden = next !== "single";
    if (next !== "combined") get("grid-image").hidden = true;
    if (next !== "individual") get("grid-separate-results").hidden = true;
    get("canvas-title").textContent = ({
      source: source ? "Original photo" : "Canvas", editor: removeBackground.checked ? "Cutout and crop" : "Adjust crop",
      single: "Preview", combined: "Style grid", individual: "Individual renders",
    })[next];
  }

  function moveToCanvas() {
    if (matchMedia("(max-width: 700px)").matches) {
      get("canvas-title").scrollIntoView({ block: "start" });
    }
  }

  function updateDensity() {
    density.disabled = densityAuto.checked;
    if (densityAuto.checked) density.value = PortraitRenderer.styles[style.value];
    get("density-value").textContent = densityAuto.checked && mode === "grid"
      ? "Per style" : `${density.value} columns`;
  }

  function settingsChanged() {
    updateControls();
    if (["single", "combined", "individual"].includes(view)) status.textContent = "Settings changed · render to update";
    try {
      const colors = PortraitRenderer.resolvePalette(palette.options());
      editor.setBackground(`rgb(${colors.background.join(",")})`);
    } catch {
      editor.setBackground("#f4f4f5");
    }
    clearTimeout(swatchTimer);
    swatchTimer = setTimeout(() => {
      try {
        palette.showSwatches(source && !blockingMask() ? () => editor.selection() : undefined);
      } catch {
        palette.showSwatches(undefined);
      }
    }, 120);
  }

  function configureEditor(frame = false) {
    editor.configure({ masked: removeBackground.checked, ratio: currentRatio(), frame });
    editor.setUnmasked(blockingMask());
  }

  function editorVisibility(open, frame = false) {
    showEditor = open;
    show(open ? "editor" : "source");
    if (open) configureEditor(frame);
    status.textContent = "";
    if (open) moveToCanvas();
  }

  function setMode(next) {
    mode = next;
    get("export-label").textContent = next === "grid" ? "Export grid" : "Export PNG";
    get("mode-single").setAttribute("aria-pressed", String(next === "single"));
    get("mode-grid").setAttribute("aria-pressed", String(next === "grid"));
    get("single-style").hidden = get("render-single").hidden = next !== "single";
    get("grid-picker").hidden = get("grid-actions").hidden = next !== "grid";
    if (!showEditor) show("source");
    status.textContent = "";
    updateDensity();
    updateControls();
  }

  function opaqueMask(pixels) {
    const opacity = new ImageData(pixels.width, pixels.height);
    for (let i = 3; i < opacity.data.length; i += 4) opacity.data[i] = 255;
    return opacity;
  }

  function setSource(next, opacity) {
    source = next;
    sourcePreview.src = PortraitUI.paintPixels(next.pixels).toDataURL("image/png");
    sourcePreview.alt = "Original photo: " + next.name;
    get("upload-caption").textContent = next.name;
    grid.clear();
    configureEditor();
    editor.load(next.pixels, opacity ?? opaqueMask(next.pixels), true);
  }

  async function loadPhoto(file) {
    if (!file) return;
    const current = ++revision;
    opening = preparing = true;
    status.textContent = "Opening photo…";
    updateControls();
    try {
      const image = await PortraitUI.decode(file);
      if (current !== revision) return;
      const { naturalWidth: width, naturalHeight: height } = image;
      const scale = Math.min(1, 960 / Math.max(width, height));
      maskingError = "";
      maskInput.value = "";
      setSource({
        name: file.name, width, height, maskReady: false,
        pixels: PortraitUI.sample(image, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))),
      });
      opening = false;
      toast.success("Photo opened", `${width} × ${height}`);
      editorVisibility(removeBackground.checked);
      if (removeBackground.checked) await applyMask();
    } catch (error) {
      if (current === revision) toast.error("Could not open photo", error);
    } finally {
      if (current === revision) {
        opening = preparing = false;
        status.textContent = "";
        settingsChanged();
      }
    }
  }

  async function applyMask(force = false) {
    if (!source || !removeBackground.checked || (source.maskReady && !force)) return;
    const current = ++revision;
    preparing = true;
    maskingError = "";
    status.textContent = "Preparing cutout…";
    updateControls();
    try {
      const result = await service.prepare(source, maskInput.files[0], matte.value, get("key").value.trim());
      if (current !== revision) return;
      editor.load(source.pixels, result.opacity, false);
      source.maskReady = !result.blocked;
      maskingError = result.blocked ? result.message : "";
      if (result.message) toast.error(result.blocked ? "Background removal needs attention" : "Automatic masking used a fallback", result.message);
      else if (matte.value !== "keep" || maskInput.files[0]) toast.success("Cutout ready");
    } catch (error) {
      if (current !== revision) return;
      if (!source.maskReady) maskingError = error.message;
      toast.error("Could not apply the mask", error);
    } finally {
      if (current === revision) {
        preparing = false;
        editor.setUnmasked(blockingMask());
        status.textContent = "";
        settingsChanged();
      }
    }
  }

  async function run(label, action, task, errorTitle) {
    if (!source || busy || preparing) return;
    busy = true;
    status.textContent = label;
    updateControls();
    await PortraitUI.nextPaint();
    try {
      status.textContent = await task();
    } catch (error) {
      status.textContent = "";
      toast.error(errorTitle, error);
    } finally {
      busy = false;
      updateControls();
      if (action?.isConnected && !action.disabled && !action.hidden) action.focus({ preventScroll: true });
    }
  }

  function renderPreview(variant) {
    const action = get(variant === "combined" ? "grid-preview" : variant === "individual" ? "grid-separate" : "render-single");
    run("Rendering…", action, async () => {
      const input = renderInput();
      const size = exportSize();
      let summary;
      if (variant === "single") {
        PortraitRenderer.render(input.pixels, canvas, { ...input.options, size: Math.min(1400, size) });
        summary = `${style.selectedOptions[0].textContent} · ${canvas.width} × ${canvas.height} preview`;
      } else {
        summary = await grid.preview(input, variant, variant === "combined" ? Math.min(1800, size) : size);
      }
      showEditor = false;
      show(variant);
      moveToCanvas();
      toast.success(variant === "single" ? "Preview ready" : variant === "combined" ? "Grid preview ready" : "Individual PNGs ready");
      return summary;
    }, "Could not render");
  }

  download.addEventListener("click", () => run("Preparing PNG…", download, async () => {
    const input = renderInput();
    const size = exportSize();
    if (size > 16384) throw new Error("The original is too large for the browser. Choose 4K or 2K.");
    if (mode === "grid") {
      await grid.exportGrid(input, size);
      return "Export ready";
    }
    const output = PortraitUI.makeCanvas();
    PortraitRenderer.render(input.pixels, output, { ...input.options, size });
    PortraitUI.download(await PortraitUI.encode(output), `${input.base}-${style.value}.png`);
    toast.success("PNG download started", `${output.width} × ${output.height}`);
    return `Export · ${output.width} × ${output.height}`;
  }, "Could not export"));

  get("save-project").addEventListener("click", () => {
    try {
      const { pixels, name, width, height } = source;
      const input = renderInput();
      const colors = PortraitRenderer.resolvePalette(input.options);
      const project = PortraitProject.save({
        photo: { name, width, height, png: PortraitUI.paintPixels(pixels).toDataURL("image/png") },
        edit: editor.projectState(),
        palette: Object.fromEntries(Object.entries(colors).map(([field, rgb]) => [field, PortraitUI.hex(rgb)])),
        grid: input.styles,
        style: style.value,
        size: exportSize(), resolution: resolution.value,
        columns: input.options.columns ?? null,
        colorMode: input.options.colorMode, paletteSize: input.options.paletteSize,
        aspect: aspect.value, maskEnabled: removeBackground.checked, mode,
      });
      PortraitUI.download(project, input.base + ".portraitator");
      toast.success("Project download started");
    } catch (error) {
      toast.error("Could not save project", error);
    }
  });

  get("open-project").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    const current = ++revision;
    opening = preparing = true;
    status.textContent = "Opening project…";
    updateControls();
    try {
      const project = await PortraitProject.open(file);
      if (current !== revision) return;
      photoInput.value = maskInput.value = "";
      maskingError = "";
      aspect.value = project.aspect ?? "1:1";
      removeBackground.checked = project.maskEnabled ?? true;
      setSource({ ...project.photo, pixels: project.pixels, maskReady: removeBackground.checked }, project.opacity);
      editor.restoreFrame(project.edit.frame);
      customSize = project.size;
      resolution.value = project.resolution ?? (["2000", "4096"].includes(String(project.size)) ? String(project.size) : "custom");
      resolution.querySelector('[value="custom"]').textContent = `${customSize} px`;
      style.value = project.style === "dense" ? "ascii" : project.style;
      const columns = project.columns ?? (project.style === "dense" ? PortraitRenderer.styles.dense : null);
      densityAuto.checked = columns === null;
      if (columns !== null) density.value = columns;
      setMode(project.mode ?? "single");
      grid.setStyles(project.grid);
      palette.restore(project);
      editorVisibility(false);
      toast.success("Project opened");
    } catch (error) {
      if (current === revision) toast.error("Could not open project", error);
    } finally {
      event.target.value = "";
      if (current === revision) {
        opening = preparing = false;
        status.textContent = "";
        settingsChanged();
      }
    }
  });

  const upload = get("upload");
  photoInput.addEventListener("change", () => {
    loadPhoto(photoInput.files[0]);
    photoInput.value = "";
  });
  upload.addEventListener("dragover", event => {
    event.preventDefault();
    upload.dataset.dragging = "true";
  });
  upload.addEventListener("dragleave", event => {
    if (!upload.contains(event.relatedTarget)) delete upload.dataset.dragging;
  });
  upload.addEventListener("drop", event => {
    event.preventDefault();
    delete upload.dataset.dragging;
    if (!busy) loadPhoto(event.dataTransfer.files[0]);
  });
  for (const id of ["single", "grid"]) get("mode-" + id).addEventListener("click", () => setMode(id));
  for (const field of [style, density, densityAuto]) field.addEventListener("input", () => {
    updateDensity();
    settingsChanged();
  });
  for (const id of ["grid-styles", "grid-all", "grid-clear"]) get(id).addEventListener(id === "grid-styles" ? "change" : "click", settingsChanged);
  aspect.addEventListener("change", () => {
    if (source) configureEditor(showEditor);
    settingsChanged();
  });
  removeBackground.addEventListener("change", () => {
    if (!removeBackground.checked) {
      ++revision;
      preparing = false;
    }
    editorVisibility(removeBackground.checked);
    configureEditor();
    settingsChanged();
    if (removeBackground.checked) applyMask();
  });
  for (const field of [maskInput, matte, get("key")]) field.addEventListener("change", () => {
    updateControls();
    applyMask(true);
  });
  get("mask-retry").addEventListener("click", () => applyMask(true));
  edit.addEventListener("click", () => editorVisibility(true, true));
  get("mask-done").addEventListener("click", () => {
    editorVisibility(false);
    edit.focus({ preventScroll: true });
  });
  panel.addEventListener("maskchange", () => {
    if (editor.hasRemoval()) {
      maskingError = "";
      source.maskReady = true;
      editor.setUnmasked(false);
    }
    settingsChanged();
  });
  panel.addEventListener("cropchange", settingsChanged);
  controls.addEventListener("submit", event => {
    event.preventDefault();
    if (!get("render-single").disabled && mode === "single") renderPreview("single");
  });

  PortraitUI.mountIcons(document);
  updateDensity();
  updateControls();
  palette.initialize();
  if (location.protocol === "file:") service.check();
})();
