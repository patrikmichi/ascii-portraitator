(() => {
  const get = id => document.getElementById(id);
  const controls = get("controls");
  const result = get("portrait");
  const status = get("status");
  const maskStatus = get("mask-status");
  const download = get("download");
  const panel = get("mask-editor");
  const editor = PortraitMaskEditor(panel);
  const submit = controls.querySelector("button[type=submit]");
  const presets = get("preset");
  const background = get("bg");
  const ink = get("ink");
  const photoInput = get("photo");
  const maskInput = get("mask");
  const matte = get("matte");
  const key = get("key");
  const projectInput = get("open-project");
  const projectSave = get("save-project");
  const styleInput = get("style");
  const sizeInput = get("size");
  const density = get("density");
  const autoDensity = get("density-auto");
  const grid = PortraitContactSheet(get("contact-sheet"), styleInput, renderGridTiles, downloadPNG);
  let serviceCheck;
  let filename;
  let loadedFile;
  let source;
  let revision = 0;
  let preparing = false;
  let maskingError = "";
  let cutoutRequired = false;

  function paletteOptions() {
    return {
      preset: presets.value || undefined,
      background: background.value.trim(),
      ink: ink.value.trim(),
      accent: get("accent").value.trim(),
    };
  }

  function selectedColumns() {
    return autoDensity.checked ? undefined : density.valueAsNumber;
  }

  function updateDensity() {
    const limit = sizeInput.valueAsNumber >= 200 ? Math.min(320, sizeInput.valueAsNumber) : 320;
    density.max = limit;
    density.disabled = autoDensity.checked;
    if (autoDensity.checked) density.value = Math.min(PortraitRenderer.styles[styleInput.value], limit);
    get("density-value").textContent = `${density.value} columns`;
    grid.invalidate();
  }

  for (const field of [styleInput, sizeInput, density, autoDensity]) field.addEventListener("input", updateDensity);
  updateDensity();

  function updateSubmit() {
    const hasPalette = presets.value || (background.value.trim() && ink.value.trim());
    const ready = !preparing && !cutoutRequired && source &&
      (!photoInput.files[0] || loadedFile === photoInput.files[0]) && hasPalette;
    submit.disabled = projectSave.disabled = !ready;
    grid.setReady(Boolean(ready));
  }

  function updateMaskStatus() {
    cutoutRequired = Boolean(maskingError) && !editor.hasRemoval();
    editor.setUnmasked(cutoutRequired);
    get("mask-recovery").hidden = !cutoutRequired;
    maskStatus.textContent = cutoutRequired ? maskingError : "";
    updateSubmit();
  }

  panel.addEventListener("maskchange", updateMaskStatus);
  panel.addEventListener("cropchange", grid.invalidate);

  function updatePalette() {
    updateSubmit();
    try {
      const { background } = PortraitRenderer.resolvePalette(paletteOptions());
      editor.setBackground(`rgb(${background.join(",")})`);
    } catch {
      editor.setBackground("#f4f4f5");
    }
  }

  for (const field of [background, ink, get("accent")]) field.addEventListener("input", updatePalette);
  presets.addEventListener("change", updatePalette);

  function usePaletteRegistry(registry) {
    PortraitRenderer.configure(registry);
    const options = [new Option("Custom palette", ""), ...Object.entries(registry.presets)
      .map(([name, preset]) => new Option(preset.label || name, name))];
    presets.replaceChildren(...options);
    presets.value = registry.default;
    presets.disabled = false;
    updatePalette();
  }

  get("palette-file").addEventListener("change", async event => {
    try {
      const file = event.target.files[0];
      if (!file) return;
      usePaletteRegistry(JSON.parse(await file.text()));
      status.textContent = "";
    } catch (error) {
      status.textContent = error.message || "The palette registry could not be read.";
    }
  });

  async function loadDefaultPalettes() {
    try {
      const response = await fetch("../palettes.yaml");
      if (!response.ok) throw new Error("Palette registry unavailable.");
      usePaletteRegistry(await response.json());
    } catch {
      get("palette-picker").hidden = false;
      get("custom-palette").open = true;
    }
  }

  async function decode(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function sample(image, width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  }

  async function localConnection() {
    if (location.protocol !== "file:") return undefined;
    const script = document.createElement("script");
    script.src = "../../.ascii-portraitator-local.js";
    await new Promise(resolve => {
      script.addEventListener("load", resolve, { once: true });
      script.addEventListener("error", resolve, { once: true });
      document.head.append(script);
    });
    const connection = globalThis.PortraitatorLocalService;
    delete globalThis.PortraitatorLocalService;
    script.remove();
    if (/^http:\/\/127\.0\.0\.1:[0-9]{1,5}$/.test(connection?.origin) &&
        /^[A-Za-z0-9_-]{43}$/.test(connection.key)) return connection;
    return undefined;
  }

  async function findMaskingService() {
    const local = location.protocol === "file:";
    if (!local && !["http:", "https:"].includes(location.protocol)) return undefined;
    const connection = local ? await localConnection() : undefined;
    if (local && !connection) return undefined;
    const fetchAPI = (path, options = {}) => {
      if (!connection) return fetch("../api/" + path, options);
      return fetch(connection.origin + "/api/" + path, {
        ...options,
        credentials: "omit",
        headers: { "X-Portraitator-Key": connection.key },
      });
    };
    try {
      const response = await fetchAPI("masking", { signal: AbortSignal.timeout(3500) });
      if (!response.ok) return undefined;
      const config = await response.json();
      if (local && config.palettes && presets.disabled) {
        try {
          usePaletteRegistry(config.palettes);
          get("palette-picker").hidden = true;
        } catch {
          // A custom palette still works if the shared registry cannot be read.
        }
      }
      if (!config.person) return undefined;
      const option = matte.querySelector('[value="person"]');
      option.hidden = option.disabled = false;
      matte.querySelector('[value="auto"]').textContent = "Detect the person or use transparency";
      get("person-hint").hidden = true;
      return fetchAPI;
    } catch {
      return undefined;
    }
  }

  function maskingService() {
    serviceCheck ??= findMaskingService().then(service => {
      const state = get("masking-state");
      state.textContent = service ? "Automatic masking ready" : "Automatic masking helper unavailable";
      state.classList.toggle("masking-ready", Boolean(service));
      get("person-hint").hidden = Boolean(service);
      return service;
    }).finally(() => { serviceCheck = undefined; });
    return serviceCheck;
  }

  async function requestPersonMask(pixels, fetchAPI) {
    const canvas = document.createElement("canvas");
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    canvas.getContext("2d").putImageData(pixels, 0, 0);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("Could not encode the photo sample for person detection.");
    const response = await fetchAPI("person-mask", { method: "POST", body: blob });
    if (!response.ok) throw new Error(await response.text());
    const image = await decode(await response.blob());
    const { data } = sample(image, pixels.width, pixels.height);
    const opacity = new ImageData(pixels.width, pixels.height);
    let subject = false;
    let backdrop = false;
    for (let i = 0; i < data.length; i += 4) {
      opacity.data[i + 3] = data[i];
      subject ||= data[i] > 170;
      backdrop ||= data[i] < 80;
    }
    if (!subject || !backdrop) throw new Error("Person detection didn't find a usable cutout. Edit the mask or supply an aligned mask.");
    return opacity;
  }

  async function prepareMask(nextSource, file, mode, screenColor) {
    const { pixels, width, height } = nextSource;
    const opacity = new ImageData(pixels.width, pixels.height);
    if (file) {
      const image = await decode(file);
      if (image.naturalWidth !== width || image.naturalHeight !== height) {
        throw new Error("The mask must have the same dimensions as the photo.");
      }
      const { data } = sample(image, pixels.width, pixels.height);
      for (let i = 0; i < data.length; i += 4) {
        const gray = (.299 * data[i] + .587 * data[i + 1] + .114 * data[i + 2]) / 255;
        opacity.data[i + 3] = gray * data[i + 3];
      }
      return { opacity, message: "" };
    }
    let cutout;
    let message = "";
    let blocked = false;
    const transparent = pixels.data.some((value, i) => i % 4 === 3 && value < 235);
    const fetchAPI = (mode === "person" || (mode === "auto" && !transparent)) && await maskingService();
    if (fetchAPI) {
      try {
        return { opacity: await requestPersonMask(pixels, fetchAPI), message };
      } catch (error) {
        message = error.message || "Person detection failed.";
        blocked = mode === "person";
      }
    } else if (mode === "person") {
      message = "Start the local masking server and retry automatic person masking.";
      blocked = true;
    }
    try {
      cutout = PortraitRenderer.makeCutout(pixels, mode === "person" ? "keep" : mode, screenColor);
    } catch (error) {
      cutout = pixels;
      blocked = true;
      message ||= mode === "auto"
        ? "This photo still includes its backdrop. Start the local masking server and retry, or edit the mask."
        : error.message;
    }
    for (let i = 3; i < pixels.data.length; i += 4) {
      opacity.data[i] = pixels.data[i] ? 255 * cutout.data[i] / pixels.data[i] : 255;
    }
    return { opacity, message, blocked };
  }

  async function prepareEditor() {
    const current = ++revision;
    const file = photoInput.files[0];
    const newPhoto = Boolean(file && file !== loadedFile);
    const maskFile = maskInput.files[0];
    const sourceMode = matte.value;
    const screenColor = sourceMode === "key" ? key.value.trim() : "";
    if (newPhoto) {
      get("selected-project").hidden = true;
      panel.hidden = true;
      clearPreview();
      status.textContent = "";
    }
    preparing = Boolean(file || source);
    updateSubmit();
    if (!preparing) return;

    try {
      let nextSource = source;
      if (newPhoto) {
        const image = await decode(file);
        const width = image.naturalWidth;
        const height = image.naturalHeight;
        const scale = Math.min(1, 960 / Math.max(width, height));
        nextSource = {
          name: file.name,
          width, height,
          pixels: sample(image, Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))),
        };
      }
      let nextMask;
      if (newPhoto) status.textContent = "Preparing cutout…";
      else maskStatus.textContent = "Preparing cutout…";
      try {
        nextMask = await prepareMask(nextSource, maskFile, sourceMode, screenColor);
      } catch (error) {
        if (!newPhoto) throw error;
        nextMask = await prepareMask(nextSource, null, sourceMode, screenColor);
        nextMask.message = error.message;
      }
      if (current !== revision) return;
      editor.load(nextSource.pixels, nextMask.opacity, newPhoto);
      source = nextSource;
      loadedFile = file;
      maskingError = nextMask.blocked ? nextMask.message : "";
      updateMaskStatus();
      if (!nextMask.blocked) maskStatus.textContent = nextMask.message;
      if (newPhoto) status.textContent = "";
    } catch (error) {
      (newPhoto ? status : maskStatus).textContent = error.message || "The photo or mask could not be opened.";
    } finally {
      if (current === revision) {
        preparing = false;
        updateSubmit();
      }
    }
  }

  for (const field of [photoInput, maskInput, matte]) field.addEventListener("change", prepareEditor);
  key.addEventListener("change", () => {
    if (matte.value === "key") prepareEditor();
  });
  get("mask-retry").addEventListener("click", prepareEditor);
  loadDefaultPalettes();
  maskingService();

  function clearPreview() {
    result.hidden = true;
    download.disabled = true;
    get("preview-placeholder").hidden = false;
  }

  function outputBase() {
    return source.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_") || "portrait";
  }

  function saveFile(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadPNG(canvas, name, message) {
    if (!name) return;
    canvas.toBlob(blob => {
      if (blob) saveFile(blob, name);
      else message.textContent = "Could not encode the PNG.";
    }, "image/png");
  }

  function renderGridTiles(styles, tiles, size, drawTile) {
    const { pixels, crop } = editor.selection();
    const options = { ...paletteOptions(), size, crop, matte: "alpha", columns: selectedColumns() };
    for (const [index, style] of styles.entries()) {
      PortraitRenderer.render(pixels, tiles, { ...options, style });
      drawTile(style, index);
    }
    return outputBase() + "-3x2-4k.png";
  }

  function rgbToHex(rgb) {
    return rgb && "#" + rgb.map(channel => channel.toString(16).padStart(2, "0")).join("");
  }

  projectSave.addEventListener("click", () => {
    try {
      const { pixels, name, width, height } = source;
      const canvas = document.createElement("canvas");
      canvas.width = pixels.width;
      canvas.height = pixels.height;
      canvas.getContext("2d").putImageData(pixels, 0, 0);
      const colors = PortraitRenderer.resolvePalette(paletteOptions());
      const palette = Object.fromEntries(Object.entries(colors).map(([name, rgb]) => [name, rgbToHex(rgb)]));
      const project = PortraitProject.save({
        photo: { name, width, height, png: canvas.toDataURL("image/png") },
        edit: editor.projectState(), palette,
        style: styleInput.value, size: sizeInput.valueAsNumber,
        grid: grid.styles(), columns: selectedColumns() ?? null,
      });
      saveFile(project, outputBase() + ".portraitator");
      status.textContent = "Project saved.";
    } catch (error) {
      status.textContent = error.message || "Could not save the project.";
    }
  });

  projectInput.addEventListener("change", async () => {
    const file = projectInput.files[0];
    if (!file) return;
    const current = ++revision;
    preparing = true;
    updateSubmit();
    status.textContent = "Opening project…";
    try {
      const project = await PortraitProject.open(file);
      if (current !== revision) return;
      const { name, width, height } = project.photo;
      source = { name, width, height, pixels: project.pixels };
      loadedFile = undefined;
      photoInput.value = maskInput.value = "";
      get("selected-project").textContent = "Project photo: " + name;
      get("selected-project").hidden = false;
      maskingError = "";
      presets.value = "";
      background.value = project.palette.background;
      ink.value = project.palette.ink;
      get("accent").value = project.palette.accent || "";
      get("custom-palette").open = true;
      styleInput.value = project.style;
      sizeInput.value = project.size;
      autoDensity.checked = project.columns == null;
      updateDensity();
      if (!autoDensity.checked) density.value = project.columns;
      updateDensity();
      grid.setStyles(project.grid);
      editor.load(project.pixels, project.opacity, true);
      editor.restoreFrame(project.edit.frame);
      clearPreview();
      updatePalette();
      updateMaskStatus();
      status.textContent = "Project opened. Saved mask and palette restored.";
    } catch (error) {
      if (current === revision) status.textContent = error.message || "Could not open the project.";
    } finally {
      projectInput.value = "";
      if (current === revision) {
        preparing = false;
        updateSubmit();
      }
    }
  });

  controls.addEventListener("submit", event => {
    event.preventDefault();
    if (submit.disabled) return;
    download.disabled = true;
    status.textContent = "Rendering…";
    try {
      const { pixels, crop } = editor.selection();
      const style = styleInput.value;
      const size = sizeInput.valueAsNumber;
      PortraitRenderer.render(pixels, result, { ...paletteOptions(), style, size, crop, matte: "alpha",
        columns: selectedColumns() });
      filename = outputBase() + "-" + style + ".png";
      get("preview-placeholder").hidden = true;
      result.hidden = false;
      download.disabled = false;
      status.textContent = `${size} × ${size} PNG ready.`;
    } catch (error) {
      status.textContent = error.message || "The photo could not be rendered.";
    }
  });

  download.addEventListener("click", () => downloadPNG(result, filename, status));
})();
