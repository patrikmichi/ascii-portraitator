/* Icons from Lucide. See LUCIDE-LICENSE.txt. */
/* Shared browser components. Classic scripts also work in the standalone file editor. */
globalThis.PortraitUI = (() => {
  const icons = {
    hash: '<line x1="4" x2="20" y1="9" y2="9"/><line x1="4" x2="20" y1="15" y2="15"/><line x1="10" x2="8" y1="3" y2="21"/><line x1="16" x2="14" y1="3" y2="21"/>',
    "chevron-down": '<path d="m6 9 6 6 6-6"/>',
    "chevron-right": '<path d="m9 18 6-6-6-6"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
    "image-plus": '<path d="M16 5h6M19 2v6"/><path d="M21 11.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7.5"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/><circle cx="9" cy="9" r="2"/>',
    crop: '<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>',
    square: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
    "grid-2x2": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M3 12h18M12 3v18"/>',
    save: '<path d="M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M17 21v-7H7v7M7 3v5h8"/>',
    play: '<path d="M5 5a2 2 0 0 1 3.1-1.6l12 7a2 2 0 0 1 0 3.2l-12 7A2 2 0 0 1 5 19z"/>',
    images: '<path d="M18 22H6a4 4 0 0 1-4-4V6"/><rect width="16" height="16" x="6" y="2" rx="2"/><circle cx="11" cy="7" r="1"/><path d="m22 13-1.3-1.3a2.4 2.4 0 0 0-3.4 0L11 18"/>',
    image: '<rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    "circle-check": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    "circle-x": '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6m0-6 6 6"/>',
    x: '<path d="m18 6-12 12M6 6l12 12"/>',
  };

  function icon(name) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    for (const [key, value] of Object.entries({
      viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "2",
      "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", class: "icon",
    })) svg.setAttribute(key, value);
    svg.innerHTML = icons[name] || "";
    return svg;
  }

  function mountIcons(root) {
    for (const target of root.querySelectorAll("[data-icon]")) target.replaceChildren(icon(target.dataset.icon));
  }

  function toaster(container) {
    function show(kind, title, detail) {
      const toast = document.createElement("section");
      toast.className = "toast";
      toast.dataset.kind = kind;
      const message = document.createElement("div");
      message.setAttribute("role", kind === "error" ? "alert" : "status");
      toast.append(icon(kind === "error" ? "circle-x" : "circle-check"), message);
      const close = document.createElement("button");
      close.type = "button";
      close.setAttribute("aria-label", "Dismiss notification");
      close.append(icon("x"));
      toast.append(close);
      close.addEventListener("click", () => toast.remove());
      for (const duplicate of [...container.children]) {
        if (duplicate.dataset.key === kind + title + detail ||
            (kind === "success" && duplicate.dataset.kind === "success" &&
              matchMedia("(max-width: 700px)").matches)) duplicate.remove();
      }
      toast.dataset.key = kind + title + detail;
      if (container.childElementCount >= 2) container.firstElementChild.remove();
      container.append(toast);
      requestAnimationFrame(() => {
        const heading = document.createElement("strong");
        heading.textContent = title;
        message.append(heading);
        if (detail) {
          const text = document.createElement("p");
          text.textContent = detail;
          message.append(text);
        }
      });
      if (kind === "success") {
        let timer;
        const start = () => { timer = setTimeout(() => toast.remove(), 6000); };
        const pause = () => clearTimeout(timer);
        toast.addEventListener("pointerenter", pause);
        toast.addEventListener("focusin", pause);
        toast.addEventListener("pointerleave", () => { if (!toast.contains(document.activeElement)) start(); });
        toast.addEventListener("focusout", () => { if (!toast.matches(":hover")) start(); });
        start();
      }
    }
    return {
      success: (title, detail = "") => show("success", title, detail),
      error: (title, error) => show("error", title, error?.message || error || ""),
    };
  }

  async function decode(file) {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      return image;
    } catch {
      throw new Error("Choose a supported image file such as PNG, JPEG, or WebP.");
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function sample(image, width, height) {
    const canvas = makeCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true });
    context.imageSmoothingQuality = "high";
    context.drawImage(image, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
  }

  function makeCanvas(width = 1, height = 1) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }

  function paintPixels(pixels) {
    const canvas = makeCanvas(pixels.width, pixels.height);
    canvas.getContext("2d").putImageData(pixels, 0, 0);
    return canvas;
  }

  function encode(canvas) {
    return new Promise((resolve, reject) => canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error("Could not encode the PNG."));
    }, "image/png"));
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const nextPaint = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const hex = rgb => rgb && "#" + rgb.map(c => c.toString(16).padStart(2, "0")).join("");
  return { mountIcons, icon, toaster, decode, sample, makeCanvas, paintPixels, encode, download, nextPaint, hex };
})();
