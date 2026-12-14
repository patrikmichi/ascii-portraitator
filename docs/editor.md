# Browser editor

## Start the editor

Install Python 3.12 or 3.13, then run [Launch ASCII Portraitator.command](<../Launch ASCII Portraitator.command>) on macOS or [Launch ASCII Portraitator.cmd](<../Launch ASCII Portraitator.cmd>) on Windows. The launcher installs the masking dependencies on the first run, starts a local helper, and opens the editor. Keep the launcher running while using automatic background removal. The model downloads on the first person mask. Photos stay on your device.

For manual setup on macOS, Windows, or Linux, run these commands from the [bundled skill directory](../plugins/ascii-portraitator/skills/ascii-portraitator/). If your Windows installation uses the Python launcher, substitute `py -3` for `python`.

```sh
python -m pip install -r requirements-masking.txt
python scripts/serve.py
```

Open [the local editor](http://127.0.0.1:8765/). You can also open `assets/renderer.html` directly from the skill folder. In standalone mode, choose **Photo colors**, enter a custom palette, or import `palettes.yaml`. The local helper enables automatic person detection.

## Render and export

1. **Source** accepts a photo or a drag and drop. The default keeps the whole scene. Turn on **Remove background** to detect the person, then refine the mask with **Erase**, **Restore**, and **Undo**. Mask settings also accept an aligned mask file.
2. **Aspect ratio** offers **Original**, **1:1**, **4:5**, **3:2**, **16:9**, and **9:16**. Use **Adjust crop** to zoom or reposition the frame. A locked crop applies to every style.
3. **Styles** supports a single preview or a comparison grid. Select the styles you want, then use **Preview grid** for one contact sheet or **Generate individually** for one downloadable PNG per style. Leave density on the style default or set it to 24–320 columns.
4. **Color** offers preset and custom palettes, **Photo colors** for the scene's original colors, and **Detected palette** to use a smaller set of colors sampled from the frame. [Styles and palette options](styles-and-palettes.md)
5. **Export PNG** or **Export grid** uses the resolution in the top bar. **2K** and **4K** set the longest edge to 2000 and 4096 pixels, respectively. **Original** uses the source's longest edge. Set both aspect ratio and export resolution to **Original** to match the photo's dimensions in a single PNG.

Use **Project → Save project** to keep the working photo, mask, crop, and settings in a `.portraitator` file. **Open saved project** restores those edits. Share the file with the same care as the source photo because it contains a working copy.

## Use a stable local URL with Caddy

With the Python helper running on port 8765, run this from the repository root. [Install Caddy](https://caddyserver.com/docs/install)

```sh
caddy run --config Caddyfile --adapter caddyfile
```

Open [ascii-portraitator.localhost:8787](http://ascii-portraitator.localhost:8787/). The [shipped Caddy configuration](../Caddyfile) listens only on loopback.
