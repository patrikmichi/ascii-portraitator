/* Person segmentation via the local helper, with browser-only matte modes. */
globalThis.PortraitMaskService = function ({ setRegistry, onAvailability }) {
  const { decode, sample } = PortraitUI;
  let serviceCheck;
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
      if (local && config.palettes) setRegistry(config.palettes);
      if (!config.person) return undefined;
      return fetchAPI;
    } catch {
      return undefined;
    }
  }

  function maskingService() {
    serviceCheck ??= findMaskingService().then(service => {
      onAvailability(Boolean(service));
      return service;
    }).finally(() => { serviceCheck = undefined; });
    return serviceCheck;
  }

  async function requestPersonMask(pixels, fetchAPI) {
    const blob = await PortraitUI.encode(PortraitUI.paintPixels(pixels));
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

  async function prepare(nextSource, file, mode, screenColor) {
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

  return { prepare, check: maskingService };
};
