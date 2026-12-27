/** What was asked about a photo, while that photo is still the open one. */
export const forPhoto = <T extends { image: ImageData }>(asked: T | undefined, image: ImageData | undefined): T | undefined =>
  asked?.image === image ? asked : undefined
