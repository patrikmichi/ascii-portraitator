/* Palette fields, presets and a live preview of detected swatches. */
globalThis.PortraitPaletteControls = function (get, toast, changed) {
  const preset = get("preset");
  const mode = get("color-mode");
  const size = get("palette-size");
  const background = get("bg");
  const photoBackground = get("photo-bg");
  const ink = get("ink");
  const accent = get("accent");
  const swatches = get("palette-swatches");
  let registry;

  function options() {
    const usePreset = mode.value === "palette";
    return {
      preset: usePreset ? preset.value || undefined : undefined,
      background: (usePreset ? background : photoBackground).value.trim(),
      ink: usePreset ? ink.value.trim() : "",
      accent: usePreset ? accent.value.trim() : "",
      colorMode: mode.value,
      paletteSize: Number(size.value),
    };
  }

  function update() {
    const usePreset = mode.value === "palette";
    get("preset-field").hidden = get("preset-bg-field").hidden = !usePreset;
    get("photo-bg-field").hidden = usePreset;
    get("ink-field").hidden = get("accent-field").hidden = !usePreset;
    get("palette-size-field").hidden = mode.value !== "photo-palette";
    get("custom-palette-label").textContent = usePreset ? "Custom palette" : "Canvas background";
    changed();
  }

  function useRegistry(data, force = false) {
    if (registry && !force) return;
    PortraitRenderer.configure(data);
    registry = data;
    const selected = preset.value;
    preset.replaceChildren(new Option("Custom palette", ""), ...Object.entries(data.presets)
      .map(([name, entry]) => new Option(entry.label || name, name)));
    preset.value = selected && Object.hasOwn(data.presets, selected) ? selected : data.default;
    get("palette-picker").hidden = true;
    update();
  }

  async function initialize() {
    try {
      const response = await fetch("../palettes.yaml");
      if (!response.ok) throw new Error("Palette registry unavailable.");
      useRegistry(await response.json());
    } catch {
      if (!registry) {
        get("palette-picker").hidden = false;
        get("custom-palette").open = true;
      }
    }
  }

  function hasColors() {
    return mode.value !== "palette" || Boolean(preset.value || (background.value.trim() && ink.value.trim()));
  }

  function showSwatches(getSelection) {
    swatches.hidden = !getSelection || mode.value !== "photo-palette";
    if (swatches.hidden) return;
    const selection = getSelection();
    const colors = PortraitRenderer.frameSwatches(selection.pixels, selection.crop, Number(size.value));
    swatches.replaceChildren(...colors.map(rgb => {
      const element = document.createElement("span");
      element.title = PortraitUI.hex(rgb);
      element.setAttribute("aria-label", element.title);
      element.setAttribute("role", "img");
      element.style.backgroundColor = element.title;
      return element;
    }));
  }

  function restore(project) {
    preset.value = "";
    mode.value = project.colorMode ?? "palette";
    size.value = project.paletteSize ?? 6;
    if (mode.value === "palette") background.value = project.palette.background;
    else photoBackground.value = project.palette.background;
    ink.value = project.palette.ink;
    accent.value = project.palette.accent || "";
    update();
  }

  for (const field of [mode, size, background, photoBackground, ink, accent]) field.addEventListener("input", update);
  preset.addEventListener("change", () => {
    if (preset.value) background.value = ink.value = accent.value = "";
    else get("custom-palette").open = true;
    update();
  });
  get("palette-file").addEventListener("change", async event => {
    try {
      const file = event.target.files[0];
      if (!file) return;
      useRegistry(JSON.parse(await file.text()), true);
      toast.success("Palette registry loaded");
    } catch (error) {
      toast.error("Could not read the palette registry", error);
    } finally {
      event.target.value = "";
    }
  });
  return { initialize, useRegistry, options, hasColors, restore, showSwatches };
};
