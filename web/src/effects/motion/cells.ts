/** Declarations the motion passes share. */
export const cells = `
vec2 cellSize() { return u_size / vec2(u_grid); }
ivec2 cellAt(vec2 position) { return clamp(ivec2(floor(position / cellSize())), ivec2(0), u_grid - 1); }
/** The middle of the position's cell, as shares of the picture's width and height. */
vec2 cellPlace(vec2 position) { return (vec2(cellAt(position)) + 0.5) / vec2(u_grid); }
`
