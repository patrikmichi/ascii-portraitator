/* Browser renderer for text and pixel portraits. Takes ImageData and writes to a canvas. */
globalThis.PortraitRenderer = (() => {
  const styles = {
    ascii: 168, dense: 228, dither: 160, voxel: 78, pixel: 70, "half-block": 112, "full-block": 92,
    braille: 78, halftone: 100, crosshatch: 68, "hex-mosaic": 76, "poster-ink": 188, scanlines: 98,
  };
  let paletteRegistry;
  function configure(registry) {
    if (!registry?.presets || !Object.hasOwn(registry.presets, registry.default)) {
      throw new Error("The palette file needs presets and a default preset name.");
    }
    for (const preset of Object.values(registry.presets)) {
      if (typeof preset.background !== "string" || typeof preset.ink !== "string") {
        throw new Error("Each palette needs a background and an ink color.");
      }
    }
    paletteRegistry = registry;
    return registry;
  }

  const bayer = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
  const ramp = " .,:;-+=*%#@";
  const pixelStamps = [[0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 8, 12, 0, 0], [0, 0, 0, 0, 8, 12, 12, 0], [0, 0, 12, 0, 8, 12, 0, 0], [0, 0, 12, 0, 0, 28, 12, 0], [0, 0, 0, 127, 0, 0, 0, 0], [0, 8, 8, 126, 8, 0, 0, 0], [0, 0, 62, 0, 62, 0, 0, 0], [0, 8, 42, 28, 42, 8, 0, 0], [6, 9, 14, 54, 72, 48, 0, 0], [40, 126, 52, 20, 63, 10, 0, 0], [24, 102, 123, 69, 121, 3, 14, 0]];
  const clamp = value => Math.max(0, Math.min(1, value));
  const luma = ([r, g, b]) => (.2126 * r + .7152 * g + .0722 * b) / 255;
  const blend = (low, high, amount) => low.map((channel, i) => Math.round(channel + (high[i] - channel) * clamp(amount)));
  const css = rgb => `rgb(${rgb.join(",")})`;

  function color(input, context) {
    const value = input.trim().toLowerCase();
    const aliases = paletteRegistry?.aliases ?? {};
    let resolved = Object.hasOwn(aliases, value) ? aliases[value] : value;
    if (/^(?:[\da-f]{3}|[\da-f]{6})$/i.test(resolved)) resolved = "#" + resolved;
    if (!/^(#[\da-f]{3}|#[\da-f]{6}|[a-z]+)$/i.test(resolved) || !CSS.supports("color", resolved)) {
      throw new Error(`Use an opaque hex or color name. Unknown color: ${input}`);
    }
    context.fillStyle = "transparent";
    context.fillStyle = resolved;
    const hex = context.fillStyle.match(/^#([\da-f]{6})$/i);
    if (!hex) throw new Error(`Use an opaque hex or color name. Unknown color: ${input}`);
    return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
  }

  function edgeMask({ data, width, height }, key, tolerance) {
    const edges = Array.from({ length: width }, (_, x) => x);
    for (let y = 1; y < height - 1; y++) edges.push(y * width, (y + 1) * width - 1);
    for (let x = 0; x < width; x++) edges.push((height - 1) * width + x);
    const stride = Math.max(1, Math.floor(edges.length / 420));
    const picks = edges.filter((_, i) => i % stride === 0);
    const target = key || [0, 1, 2].map(channel => {
      const values = picks.map(index => data[index * 4 + channel]).sort((a, b) => a - b);
      return values[values.length >> 1];
    });
    const colorDistance = i => Math.hypot(data[i * 4] - target[0],
      data[i * 4 + 1] - target[1], data[i * 4 + 2] - target[2]);
    if (picks.filter(i => colorDistance(i) <= .62 * tolerance).length < .55 * picks.length) {
      throw new Error("This background is not a flat screen. Upload a transparent cutout or a separate mask.");
    }
    // Lighting on a studio backdrop changes brightness more than hue.
    const distance = key ? colorDistance : i => {
      const offset = i * 4;
      const r = data[offset] - target[0];
      const g = data[offset + 1] - target[1];
      const b = data[offset + 2] - target[2];
      const brightness = (r + g + b) / 3;
      return Math.sqrt(r * r + g * g + b * b - 2 * brightness * brightness);
    };
    const clearThreshold = (key ? .57 : .67) * tolerance;
    const visited = new Uint8Array(width * height);
    const queue = [];
    function add(i) {
      if (!visited[i] && distance(i) <= tolerance) {
        queue.push(i);
        visited[i] = 1;
      }
    }
    edges.forEach(add);
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      data[i * 4 + 3] *= clamp((distance(i) - clearThreshold) / (tolerance - clearThreshold));
      if (i % width) add(i - 1);
      if (i % width !== width - 1) add(i + 1);
      if (i >= width) add(i - width);
      if (i + width < visited.length) add(i + width);
    }
    if (!data.some((value, i) => i % 4 === 3 && value >= 105)) {
      throw new Error("The screen key removed the whole image. Try a lower tolerance or upload a mask.");
    }
  }

  function createCanvas(width, height) {
    const element = document.createElement("canvas");
    element.width = width;
    element.height = height;
    return element;
  }

  function makeCutout(pixels, matte = "auto", keyValue, tolerance = 55) {
    const { width, height } = pixels;
    const data = new Uint8ClampedArray(pixels.data);
    const key = keyValue ? color(keyValue, createCanvas(1, 1).getContext("2d")) : null;
    const hasAlpha = data.some((value, i) => i % 4 === 3 && value < 235);
    if (matte === "key" || (matte === "auto" && !hasAlpha)) edgeMask({ data, width, height }, key, tolerance);
    return new ImageData(data, width, height);
  }

  function fitCrop({ data, width, height }, padding = .045) {
    let left = width, top = height, right = 0, bottom = 0;
    for (let i = 0; i < width * height; i++) {
      if (data[i * 4 + 3] < 24) continue;
      const x = i % width, y = Math.floor(i / width);
      left = Math.min(left, x); top = Math.min(top, y);
      right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    }
    if (right <= left || bottom <= top) throw new Error("Foreground mask is empty.");
    const span = Math.max(right - left, bottom - top);
    const size = span + 2 * Math.round(span * padding / (1 - 2 * padding));
    return { x: (left + right - size) / 2, y: (top + bottom - size) / 2, size };
  }

  function frameImage(pixels, crop) {
    const { width, height } = pixels;
    const source = createCanvas(width, height);
    source.getContext("2d").putImageData(pixels, 0, 0);
    const length = Math.max(1, Math.round(crop.size));
    const square = createCanvas(length, length);
    const scale = length / crop.size;
    const context = square.getContext("2d");
    context.imageSmoothingQuality = "high";
    context.drawImage(source, -crop.x * scale, -crop.y * scale, width * scale, height * scale);
    return square;
  }

  function antialiasBlockColors(frame, samples, columns, rows) {
    const amount = clamp(Math.min(frame.width / columns, frame.height / rows) - 1);
    if (!amount) return;

    // Sample at twice the cell density, then average neighboring tones before decimation.
    const width = columns * 2;
    const height = rows * 2;
    const context = createCanvas(width, height).getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    context.drawImage(frame, 0, 0, width, height);
    const pixels = context.getImageData(0, 0, width, height).data;
    const weights = [1, 4, 18, 18, 4, 1];
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < columns; col++) {
        const i = (row * columns + col) * 4;
        if (samples[i + 3] < 16) continue;
        let r = 0, g = 0, b = 0, opacity = 0;
        for (let dy = 0; dy < weights.length; dy++) {
          const y = Math.max(0, Math.min(height - 1, row * 2 + dy - 2));
          for (let dx = 0; dx < weights.length; dx++) {
            const x = Math.max(0, Math.min(width - 1, col * 2 + dx - 2));
            const offset = (y * width + x) * 4;
            const weight = weights[dy] * weights[dx] * pixels[offset + 3];
            opacity += weight;
            r += pixels[offset] * weight;
            g += pixels[offset + 1] * weight;
            b += pixels[offset + 2] * weight;
          }
        }
        // Blend colors by their alpha while keeping the original cell coverage.
        if (opacity) {
          samples[i] += (r / opacity - samples[i]) * amount;
          samples[i + 1] += (g / opacity - samples[i + 1]) * amount;
          samples[i + 2] += (b / opacity - samples[i + 2]) * amount;
        }
      }
    }
  }

  function resolvePalette(options = {}) {
    const presets = paletteRegistry?.presets;
    const preset = options.preset ?? paletteRegistry?.default;
    if (preset !== undefined && (!presets || !Object.hasOwn(presets, preset))) {
      throw new Error("Pick a known palette.");
    }
    const selected = presets?.[preset];
    const backgroundValue = options.background || selected?.background;
    const inkValue = options.ink || selected?.ink;
    if (!backgroundValue || !inkValue) {
      throw new Error("Enter a background and ink color or load a palette preset.");
    }
    const swatch = createCanvas(1, 1).getContext("2d");
    const accentValue = options.accent || (options.background || options.ink ? null : selected?.accent);
    return {
      background: color(backgroundValue, swatch),
      ink: color(inkValue, swatch),
      accent: accentValue ? color(accentValue, swatch) : null,
    };
  }

  function render(pixels, canvas, options = {}) {
    const style = options.style ?? "dither";
    const size = options.size ?? 2000;
    const columns = options.columns ?? Math.min(styles[style], size);
    const matte = options.matte ?? "auto";
    const padding = options.padding ?? .045;
    const tolerance = options.tolerance ?? 55;
    if (!Object.hasOwn(styles, style)) throw new Error("Pick a known style.");
    if (!Number.isInteger(size) || size < 200 || size > 5000 ||
        !Number.isInteger(columns) || columns < 24 || columns > 320 || columns > size ||
        !Number.isFinite(tolerance) || tolerance < 1 || tolerance > 150 ||
        !Number.isFinite(padding) || padding < 0 || padding > .30 ||
        !["auto", "alpha", "key", "keep"].includes(matte)) throw new Error("Check the size, grid, padding, and matte settings.");
    const { background, ink, accent } = resolvePalette(options);
    const cutout = makeCutout(pixels, matte, options.key, tolerance);
    const crop = options.crop ?? fitCrop(cutout, padding);
    if (![crop.x, crop.y, crop.size].every(Number.isFinite) || crop.size < 1 ||
        crop.size > 4 * Math.max(pixels.width, pixels.height)) throw new Error("The crop is out of range.");
    const frame = frameImage(cutout, crop);
    const textStyle = style === "ascii" || style === "dense";
    const blockStyle = style === "half-block" || style === "full-block";
    const hexagonal = style === "hex-mosaic";
    const braille = style === "braille";
    const sampleColumns = hexagonal || braille ? columns * 2 : columns;
    const rows = textStyle ? Math.round(columns * 2 / 3)
      : style === "half-block" ? 2 * Math.round(columns / 2)
      : braille ? 4 * Math.round(columns / 2)
      : hexagonal ? Math.round(columns * 2 / Math.sqrt(3))
      : style === "scanlines" ? Math.round(columns * .86) : columns;
    const sample = createCanvas(sampleColumns, rows).getContext("2d", { willReadFrequently: true });
    sample.imageSmoothingQuality = "high";
    sample.drawImage(frame, 0, 0, sampleColumns, rows);
    const data = sample.getImageData(0, 0, sampleColumns, rows).data;
    if (blockStyle || ["halftone", "crosshatch", "hex-mosaic", "poster-ink", "scanlines"].includes(style)) {
      antialiasBlockColors(frame, data, sampleColumns, rows);
    }
    const levels = [];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] >= 180) levels.push(luma([data[i], data[i + 1], data[i + 2]]));
    }
    if (!levels.length) throw new Error("The rendered grid has no visible subject.");
    levels.sort((a, b) => a - b);
    const lower = Math.min(.30, levels[Math.floor((levels.length - 1) * .028)]);
    const upper = Math.max(lower + .23, .50, levels[Math.floor((levels.length - 1) * .965)]);
    const lightInk = luma(ink) > luma(background);
    const paint = strength => css(!accent ? blend(background, ink, strength)
      : strength <= .63 ? blend(background, accent, strength / .63) : blend(accent, ink, (strength - .63) / .37));
    canvas.width = canvas.height = size;
    const out = canvas.getContext("2d", { alpha: false });
    out.fillStyle = css(background);
    out.fillRect(0, 0, size, size);
    const w = size / sampleColumns, h = size / rows;
    out.font = `700 ${textStyle ? w / .602 : w * .72}px Menlo, Consolas, monospace`;
    out.textAlign = "center";
    out.textBaseline = "alphabetic";
    function polygon(points, fill) {
      out.fillStyle = fill;
      out.beginPath();
      points.forEach(([x, y], i) => i ? out.lineTo(x, y) : out.moveTo(x, y));
      out.closePath();
      out.fill();
    }
    function dot(x, y, radius, fill) {
      out.fillStyle = fill;
      out.beginPath();
      out.arc(x, y, radius, 0, 2 * Math.PI);
      out.fill();
    }
    function cell(x, y, fill) {
      out.fillStyle = fill;
      out.fillRect(Math.round(x), Math.round(y), Math.round(x + w) - Math.round(x), Math.round(y + h) - Math.round(y));
    }

    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < sampleColumns; col++) {
        const i = (row * sampleColumns + col) * 4;
        const alpha = data[i + 3];
        if (alpha < 16 || (hexagonal && col % 2 !== row % 2)) continue;
        const coverage = (alpha / 255) ** .75;
        const value = clamp((luma([data[i], data[i + 1], data[i + 2]]) - lower) / (upper - lower));
        const noise = (bayer[row % 4][col % 4] + .5) / 16;
        const strength = clamp((.155 + .845 * (lightInk ? value : 1 - value) ** .88)
          * coverage + .025 * (noise - .5) * coverage);
        const x = col * w, y = row * h;
        if (textStyle) {
          const glyph = ramp[Math.min(11, Math.floor(strength * 11 + noise))];
          out.fillStyle = paint((.66 + .34 * strength) * coverage);
          out.fillText(glyph, x + w / 2, y + h * .79);
        } else if (blockStyle) {
          cell(x, y, paint(strength));
        } else if (style === "dither") {
          cell(x, y, paint(Math.min(3, Math.floor(strength * 3 + noise)) / 3));
        } else if (braille) {
          if (strength > noise) dot(x + w / 2, y + h / 2, .32 * Math.min(w, h), paint(.65 + .35 * strength));
        } else if (style === "halftone") {
          dot(x + w / 2, y + h / 2, .48 * w * Math.sqrt(strength), paint((.68 + .32 * strength) * coverage));
        } else if (style === "crosshatch") {
          cell(x, y, paint(.37 * strength));
          out.beginPath();
          out.moveTo(x + w*.09, y + h*.91);
          out.lineTo(x + w*.91, y + h*.09);
          if (strength > .36) {
            out.moveTo(x + w*.10, y + h*.50);
            out.lineTo(x + w*.50, y + h*.10);
            out.moveTo(x + w*.50, y + h*.90);
            out.lineTo(x + w*.90, y + h*.50);
          }
          if (strength > .65) {
            out.moveTo(x + w*.12, y + h*.12);
            out.lineTo(x + w*.88, y + h*.88);
          }
          out.lineWidth = Math.max(1, w * (.055 + .11 * strength));
          out.strokeStyle = paint((.40 + .60 * strength) * coverage);
          out.stroke();
        } else if (hexagonal) {
          const cx = x + w / 2, cy = y + h / 2;
          const dx = .95 * w, dy = .63 * h;
          polygon([[cx, cy - dy], [cx + dx, cy - dy / 2], [cx + dx, cy + dy / 2],
            [cx, cy + dy], [cx - dx, cy + dy / 2], [cx - dx, cy - dy / 2]], paint(strength));
        } else if (style === "poster-ink") {
          cell(x, y, paint(Math.round(strength * 5) / 5));
        } else if (style === "scanlines") {
          const thickness = h * (.10 + .70 * strength);
          out.fillStyle = paint((.52 + .48 * strength) * coverage);
          out.fillRect(x, y + (h - thickness) / 2, w, thickness);
        } else if (style === "voxel") {
          polygon([[x + w*.69, y + w*.26], [x + w*.92, y + w*.055], [x + w*.92, y + w*.74],
            [x + w*.69, y + w*.945]], paint(strength - .15 * coverage));
          polygon([[x, y + w*.26], [x + w*.23, y + w*.055], [x + w*.92, y + w*.055],
            [x + w*.69, y + w*.26]], paint(strength + .18 * coverage));
          out.fillStyle = paint(strength);
          out.fillRect(x, y + w*.26, w*.69, w*.685);
        } else {
          out.fillStyle = paint(.09 * coverage + .65 * Math.round(strength * 5) / 5);
          out.fillRect(Math.round(x), Math.round(y), Math.round(x + w) - Math.round(x), Math.round(y + h) - Math.round(y));
          out.fillStyle = paint(.47 * coverage + .53 * strength);
          const stamp = pixelStamps[Math.min(11, 1 + Math.floor(strength * 9) + Number(noise > 13 / 16))];
          const unit = w / 9;
          stamp.forEach((bits, dy) => {
            for (let dx = 0; dx < 7; dx++) {
              if (bits & (1 << dx)) {
                const px = Math.round(x + (dx + 1) * unit), py = Math.round(y + dy * unit);
                out.fillRect(px, py, Math.round(x + (dx + 2) * unit) - px, Math.round(y + (dy + 1) * unit) - py);
              }
            }
          });
        }
      }
    }
    return canvas;
  }

  return { styles: Object.freeze(styles), configure, fitCrop, makeCutout, resolvePalette, render };
})();
