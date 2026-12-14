/* A portable edit snapshot. Only the working photo, mask, and settings are stored. */
globalThis.PortraitProject = (() => {
  const format = "ascii-portraitator";
  const version = 1;
  const maxBytes = 16 * 1024 * 1024;
  const pngPrefix = "data:image/png;base64,";
  const isIntegerIn = (value, min, max) => Number.isInteger(value) && value >= min && value <= max;

  function pngDimensions(url) {
    if (typeof url !== "string" || !url.startsWith(pngPrefix)) throw new Error("The project needs PNG image data.");
    const header = atob(url.slice(pngPrefix.length, pngPrefix.length + 32));
    if (header.slice(0, 8) !== "\x89PNG\r\n\x1a\n" || header.slice(12, 16) !== "IHDR") {
      throw new Error("The project contains an invalid PNG.");
    }
    const size = new DataView(Uint8Array.from(header, byte => byte.charCodeAt(0)).buffer);
    return [size.getUint32(16), size.getUint32(20)];
  }

  function validate(project) {
    if (project?.format !== format || project.version !== version) {
      throw new Error("This file is not a supported ASCII Portraitator project.");
    }
    const { photo, palette, edit, style, size, grid, columns } = project;
    if (typeof photo?.name !== "string" || !photo.name.trim() || photo.name.length > 255 ||
        ![photo.width, photo.height].every(value => isIntegerIn(value, 1, 100000))) {
      throw new Error("The project contains invalid photo details.");
    }
    const [width, height] = pngDimensions(photo.png);
    const [maskWidth, maskHeight] = pngDimensions(edit?.mask);
    if (![width, height].every(value => isIntegerIn(value, 1, 960)) ||
        width !== maskWidth || height !== maskHeight) {
      throw new Error("The saved photo and mask sizes do not match.");
    }
    if (!isIntegerIn(size, 1, 100000) || !Object.hasOwn(PortraitRenderer.styles, style) ||
        (columns != null && !isIntegerIn(columns, 24, 320)) ||
        !Array.isArray(grid) || new Set(grid).size !== grid.length ||
        !grid.every(item => Object.hasOwn(PortraitRenderer.styles, item))) {
      throw new Error("The project contains invalid export settings.");
    }
    if ((project.aspect !== undefined && !["original", "1:1", "4:5", "3:2", "16:9", "9:16"].includes(project.aspect)) ||
        (project.maskEnabled !== undefined && typeof project.maskEnabled !== "boolean") ||
        (project.colorMode !== undefined && !["palette", "photo", "photo-palette"].includes(project.colorMode)) ||
        (project.paletteSize !== undefined && ![4, 6, 8, 12, 16].includes(project.paletteSize)) ||
        (project.mode !== undefined && !["single", "grid"].includes(project.mode)) ||
        (project.resolution !== undefined && !["2000", "4096", "original", "custom"].includes(project.resolution))) {
      throw new Error("The project contains unsupported workspace settings.");
    }
    const hex = color => typeof color === "string" && /^#[\da-f]{6}$/i.test(color);
    if (!hex(palette?.background) || !hex(palette.ink) || (palette.accent !== null && !hex(palette.accent))) {
      throw new Error("The project contains an invalid palette.");
    }
    const frame = edit.frame;
    if (frame !== null && (!frame || !isIntegerIn(frame.zoom, 70, 250) ||
        !isIntegerIn(frame.x, -100, 100) || !isIntegerIn(frame.y, -100, 100) ||
        ![frame.base?.x, frame.base?.y, frame.base?.size].every(Number.isFinite) ||
        frame.base.size < 1 || frame.base.size > 2 * Math.max(width, height) ||
        Math.abs(frame.base.x) > width * 2 || Math.abs(frame.base.y) > height * 2)) {
      throw new Error("The project contains an invalid locked crop.");
    }
    return { ...project, width, height };
  }

  async function decodeImage(url, width, height) {
    const image = new Image();
    image.src = url;
    await image.decode();
    if (image.naturalWidth !== width || image.naturalHeight !== height) throw new Error("Invalid project image dimensions.");
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, width, height);
  }

  async function open(file) {
    if (file.size > maxBytes) throw new Error("The project file is too large.");
    let project;
    try {
      project = validate(JSON.parse(await file.text()));
    } catch (error) {
      if (error instanceof SyntaxError) throw new Error("The project file is not valid JSON.");
      throw error;
    }
    const { photo, edit, width, height } = project;
    const [pixels, opacity] = await Promise.all([
      decodeImage(photo.png, width, height),
      decodeImage(edit.mask, width, height),
    ]);
    return { ...project, pixels, opacity };
  }

  function save(settings) {
    const project = { format, version, ...settings };
    validate(project);
    return new Blob([JSON.stringify(project)], { type: "application/json" });
  }

  return { open, save };
})();
