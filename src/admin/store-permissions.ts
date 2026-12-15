export const permissionsEndpoint = '/admin/store-permissions'

interface PermissionRule {
  type: string
  action: string
  priority: number
  enabled: boolean
}

export interface StorePermissions {
  types: { id: string; label: string }[]
  actions: { id: string; label: string; section: string }[]
  rules: PermissionRule[]
  version: string
}

export function permissionRows(config: StorePermissions) {
  const rules = new Map(config.rules.map(rule => [rule.type + '/' + rule.action, rule]))
  return config.actions.map(action => ({
    ...action,
    cells: config.types.map(type => {
      const original = rules.get(type.id + '/' + action.id)
      // Missing combinations are deliberately unavailable, not disabled rules.
      return {
        type: type.id,
        label: type.label + ' · ' + action.label,
        original,
        draft: original ? { ...original } : undefined,
      }
    }),
  }))
}

export type PermissionCell = ReturnType<typeof permissionRows>[number]['cells'][number]

export function hasChange({ original, draft }: PermissionCell) {
  return draft && original && (draft.enabled !== original.enabled || draft.priority !== original.priority)
}

export function changedRules(rows: ReturnType<typeof permissionRows>) {
  return rows.flatMap(row => row.cells.flatMap(cell => cell.draft && hasChange(cell) ? [cell.draft] : []))
}

export function validPriority(priority: number) {
  return Number.isInteger(priority) && priority >= 1 && priority <= 99
}

export function enabledLabels(config: StorePermissions, type: string) {
  const enabled = new Set(config.rules.filter(rule => rule.type === type && rule.enabled).map(rule => rule.action))
  return config.actions.filter(action => enabled.has(action.id)).map(action => action.label)
}
