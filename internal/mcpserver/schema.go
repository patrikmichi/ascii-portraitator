package mcpserver

import "encoding/json"

// The input schemas of the tools. Style and look names are not listed here: they
// come from the web app, through list_styles.
const optionProperties = `
"preset": {"type": ["string", "null"], "description": "Palette preset, for example white-on-purple."},
"background": {"type": ["string", "null"]},
"ink": {"type": ["string", "null"]},
"accent": {"type": ["string", "null"]},
"matte": {"type": "string", "enum": ["auto", "alpha", "key", "person", "keep"], "default": "auto"},
"mask": {"type": ["string", "null"], "description": "Optional aligned white-on-black mask within the workspace."},
"key": {"type": ["string", "null"], "description": "Source screen color when using the key matte."},
"model": {"type": ["string", "null"], "description": "Cutout model: modnet (the default), the id of a model in the model folder, or fal:<endpoint>, which sends the photo to fal.ai."},
"fal_output": {"type": ["string", "null"], "enum": ["cutout", "mask", null], "description": "What a custom fal.ai endpoint returns."},
"padding": {"type": "number", "minimum": 0, "maximum": 0.3, "default": 0.045},
"columns": {"type": ["integer", "null"], "minimum": 24, "maximum": 320, "description": "Override the number of cells per row."},
"aspect": {"type": ["string", "null"], "enum": ["original", "1:1", "4:5", "3:2", "16:9", "9:16", null]},
"color_mode": {"type": ["string", "null"], "enum": ["palette", "photo", "photo-palette", null]},
"palette_size": {"type": "integer", "minimum": 2, "maximum": 16, "description": "Number of swatches in photo-palette mode, 8 by default."},
"rotate": {"type": "integer", "enum": [0, 90, 180, 270], "description": "Turn the photo clockwise before it is cropped."},
"flip_x": {"type": "boolean", "description": "Mirror the photo left to right."},
"flip_y": {"type": "boolean", "description": "Mirror the photo top to bottom."},
"straighten": {"type": "number", "minimum": -45, "maximum": 45, "description": "Degrees to straighten the photo by, clockwise."},
"picture": {"type": ["string", "null"], "description": "PNG, JPEG or WebP within the workspace to put behind the subject."},
"images": {"type": ["object", "null"], "additionalProperties": {"type": "string"}, "description": "Pictures for the image nodes of a graph: a path within the workspace for each name."},
"preview": {"type": "boolean", "default": true, "description": "Include a small image preview in the tool result."}`

const commonProperties = `
"photo": {"type": "string", "description": "Path to a photo within the configured workspace."},
"options": {"type": ["object", "null"], "properties": {` + optionProperties + `}},
"recipe": {"type": ["string", "object", "null"], "description": "A recipe or a graph of nodes, or the id of a look from list_styles, to start from. What options and style say goes on top."}`

var portraitSchema = json.RawMessage(`{"type": "object", "required": ["photo"], "properties": {` + commonProperties + `,
"style": {"type": ["string", "null"], "description": "Style id from list_styles. Without one, the recipe's style, or dither."},
"size": {"type": "integer", "minimum": 200, "maximum": 8192, "default": 2000, "description": "Longest edge in pixels."},
"format": {"type": "string", "enum": ["png", "svg", "text"], "default": "png", "description": "svg and text exist for the styles made of characters."}}}`)

var gridSchema = json.RawMessage(`{"type": "object", "required": ["photo"], "properties": {` + commonProperties + `,
"styles": {"type": ["array", "null"], "items": {"type": "string"}, "minItems": 6, "maxItems": 6, "description": "Six distinct styles in the order of the panels."},
"format": {"type": "string", "enum": ["png"], "default": "png"}}}`)

// outputSchema describes what a drawing tool says it saved.
var outputSchema = json.RawMessage(`{"type": "object", "required": ["path", "styles", "preset"], "properties": {
"path": {"type": "string", "description": "The saved file."},
"width": {"type": "integer", "description": "Pixels across a saved PNG or SVG; left out for text."},
"height": {"type": "integer", "description": "Pixels down a saved PNG or SVG; left out for text."},
"columns": {"type": "integer", "description": "Characters in each line of a saved text file."},
"lines": {"type": "integer", "description": "Lines of a saved text file."},
"preview_width": {"type": "integer", "description": "Pixels across the preview image sent with a text file."},
"preview_height": {"type": "integer", "description": "Pixels down the preview image sent with a text file."},
"styles": {"type": "array", "items": {"type": "string"}, "description": "The drawn styles, in the order of the panels."},
"preset": {"type": "string", "description": "Palette preset; empty when the colors come from the recipe or look."}}}`)

var emptySchema = json.RawMessage(`{"type": "object", "properties": {}}`)
