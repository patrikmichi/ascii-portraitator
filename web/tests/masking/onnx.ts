/** One-node ONNX models, written here so that no binary files are needed. */

const bytes = (values: number[]) => new Uint8Array(values)

function varint(value: number): number[] {
  const result: number[] = []
  do {
    result.push((value % 128) + (value >= 128 ? 128 : 0))
    value = Math.floor(value / 128)
  } while (value)
  return result
}

/** A protobuf message from fields of numbers, strings and messages. */
function message(...fields: [number, number | string | number[]][]): number[] {
  return fields.flatMap(([field, value]) => {
    if (typeof value === 'number') return [...varint(field * 8), ...varint(value)]
    const content = typeof value === 'string' ? [...new TextEncoder().encode(value)] : value
    return [...varint(field * 8 + 2), ...varint(content.length), ...content]
  })
}

const floatTensor = (name: string, shape: number[]) =>
  message(
    [1, name],
    [2, message([1, message([1, 1], [2, message(...shape.map((size): [number, number[]] => [1, message([1, size])]))])])],
  )

function model(node: number[], size: number, channels: number) {
  const graph = message([1, node], [2, 'fixture'], [11, floatTensor('image', [1, 3, size, size])], [
    12,
    floatTensor('mask', [1, channels, size, size]),
  ])
  return bytes(message([1, 8], [8, message([2, 13])], [7, graph]))
}

const attribute = (name: string, type: number, field: number, value: number) =>
  message([1, name], [field, value], [20, type])

/** The mask is the brightness of the photo. */
export const brightnessModel = (size: number) =>
  model(
    message([1, 'image'], [2, 'mask'], [4, 'ReduceMean'], [5, attribute('axes', 7, 8, 1)], [5, attribute('keepdims', 2, 3, 1)]),
    size,
    1,
  )

/** Returns the image, which is not a mask. */
export const identityModel = (size: number) => model(message([1, 'image'], [2, 'mask'], [4, 'Identity']), size, 3)
