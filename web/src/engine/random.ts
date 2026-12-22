/** The same function as `hash` in the shaders, so cells and pixels can share a seed. */
export function hash(seed: number, x: number, y: number): number {
  const step = (v: number) => (Math.imul(v, 1664525) + 1013904223) >>> 0
  let a = step(x)
  let b = step(y)
  let c = step(seed)
  const mix = () => {
    a = (a + Math.imul(b, c)) >>> 0
    b = (b + Math.imul(c, a)) >>> 0
    c = (c + Math.imul(a, b)) >>> 0
  }
  mix()
  a = (a ^ (a >>> 16)) >>> 0
  b = (b ^ (b >>> 16)) >>> 0
  c = (c ^ (c >>> 16)) >>> 0
  mix()
  return (a >>> 8) / 16777216
}
