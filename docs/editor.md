# Editor

## Start

[Build the program](development.md#build) and run it.

```sh
portraitator
```

The editor opens in your browser and runs until you press Ctrl+C. Use `--no-browser` to print the link only, and `--port` to choose the port. Saved looks and models live in the browser under the editor's address, so a different port does not show them.

Photos stay on your device. Only a fal.ai cutout model sends a photo away, and the editor asks before it does.

## Make a picture

1. **Open a photo** by dropping it anywhere, pasting it, or choosing a file. The editor starts with a sample.
2. **Choose a look** on the left. Search and categories narrow the list; the star keeps favorites. **Shuffle** varies the current look, and **Save look** keeps your own.
3. **Change settings** on the right. Everything shows at once, and Undo takes back one step at a time.
   - **Style** — one of 40 styles with its settings, the background, and how the two blend
   - **Layers** — up to four styles over each other, each on the whole picture, the person, or the background, and up to four texts, plain or drawn in the picture's style
   - **Colors** — palettes, the photo's colors, and a color filter
   - **Effects** — bloom, grain, CRT screen, and others, with their strength and where they apply
   - **Photo** — exposure, contrast, face detail, and other adjustments before the style
   - **Cutout** — the person cut out automatically, the model, edges, and a brush for corrections
   - **Crop** — aspect ratio, rotation, straightening, and framing around the face or the person
4. **Compare** the result with the photo from the toolbar.

## Set an effect on the picture

Bloom, Vignette, Zoom blur, Tilt blur, Lens distortion, Kaleidoscope and Light leak are also set on the picture itself, while **Effects** is open. Drag the dot to move the effect, the grip on a ring to size Bloom, Vignette or Zoom blur, the lines of Tilt blur, and the end of the Kaleidoscope line to turn it. The handles take a finger and the arrow keys, further with Shift. Escape in the middle of a drag puts the value back. Bloom covers the whole picture as made, where its position does not show, so moving it for the first time also makes its radius smaller. The handles are never part of a picture you export, and leave the picture while you crop, brush or compare.

With several such effects on, the handles belong to the one you worked on last; **Show guides** under an effect moves them there, and **Hide guides** takes them away. The panel has the same place as a small pad with the photo and two numbers, which **Flow** has too.

## Merge finished pictures

In **Flow**, each branch ends in an output. Drag one output onto another, or choose **Merge with** in its menu, to draw one over the other. The **Merge** node sets the order, blend mode and opacity, takes effects, and takes a **Mask** that says where the top input shows: the person, the background, light or dark areas, a gradient, or a shape painted by pointer or by arrows and Space. A merge's mask and opacity apply to everything in its top input, its texts too. A merged picture can be merged again, up to four merges.

Studio shows the merged picture and lets you choose which side its settings belong to. **All outputs** in the export dialog writes each picture that nothing else takes in; the Export button of a node writes that node's picture. Projects, saved looks and the work kept in the browser hold merges. A share link leaves out painted shapes. Versions of the program from before merges refuse such a project or recipe. They do not list such a saved look, and leave it in place.

## Export and keep your work

**Export** writes PNG, JPG, WebP, SVG, text, or a grid of six styles. Pictures are 2K, 4K, or the size of the photo, up to 8192 pixels on the longest edge. SVG and text exist for the styles made of characters.

The grid always shows the same six styles. To choose them, or to write one file for each style, use [`portraitator grid --styles` or `render --style all`](cli.md#compare-styles-and-export-text).

A project file (`.portraitator`) keeps the photo, cutout, crop, and settings. Projects of version 0.4.0 open too. Share such a file with the same care as the photo, because it contains a copy of it.

**Share** makes a link that holds the look and its texts, but never the photo.
