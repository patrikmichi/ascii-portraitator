export function download(blob: Blob, name: string): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  // The browser may still be reading it when the click returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Whether this browser lets a page put a picture on the clipboard. */
export const copiesPictures = (): boolean => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write

/**
 * The blob is handed over before it is ready, because a browser takes it only while the click
 * that asked for it is fresh, and a large picture takes longer to draw.
 */
export async function copyBlob(type: 'image/png' | 'text/plain', blob: Promise<Blob>): Promise<void> {
  if (copiesPictures()) return navigator.clipboard.write([new ClipboardItem({ [type]: blob })])
  await navigator.clipboard.writeText(await (await blob).text())
}
