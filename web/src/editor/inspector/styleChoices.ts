import { styleGroups } from '../../effects'
import { styleById } from '../catalog'

/** Every style under the name of its group. */
export const styleChoices = styleGroups.map((group) => ({
  label: group.label,
  items: group.styles.map((id) => ({ value: id, label: styleById(id).label })),
}))
