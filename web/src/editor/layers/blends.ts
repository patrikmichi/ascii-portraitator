import { blends, type Blend } from '../../engine'

const blendName: Record<Blend, string> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  'soft-light': 'Soft light',
  'color-dodge': 'Color dodge',
  difference: 'Difference',
}

export const blendOptions = blends.map((value) => ({ value, label: blendName[value] }))
