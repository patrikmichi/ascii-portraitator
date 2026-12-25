/**
 * The value that would be at `k` if the values were sorted ascending, without sorting all of
 * them. Reorders the values.
 */
export function nth(values: Float64Array, k: number): number {
  let low = 0
  let high = values.length - 1
  // Some orders make every pivot a poor one. Past this much work, what is left is sorted.
  let work = 8 * values.length
  while (low < high) {
    work -= high - low + 1
    if (work < 0) {
      values.subarray(low, high + 1).sort()
      break
    }
    const pivot = values[(low + high) >> 1]!
    let i = low
    let j = high
    while (i <= j) {
      while (values[i]! < pivot) i++
      while (values[j]! > pivot) j--
      if (i <= j) {
        const held = values[i]!
        values[i++] = values[j]!
        values[j--] = held
      }
    }
    if (k <= j) high = j
    else if (k >= i) low = i
    else break
  }
  return values[k]!
}
