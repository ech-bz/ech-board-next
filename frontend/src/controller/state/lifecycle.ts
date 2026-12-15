import { createRoot, getOwner, onCleanup, runWithOwner, type Owner } from 'solid-js'

export function createEntityLifecycle() {
  const owner = getOwner()
  const scopes = new Map<string, { owner: Owner | null; dispose: () => void; entities: Map<string, () => void> }>()
  const releaseScope = (root: string) => {
    const scope = scopes.get(root)
    if (!scope) return
    for (const dispose of scope.entities.values()) dispose()
    scope.entities.clear()
    scope.dispose()
    scopes.delete(root)
  }
  onCleanup(() => { for (const root of scopes.keys()) releaseScope(root) })
  const scopeOwner = (root: string) => {
    let scope = scopes.get(root)
    if (!scope) {
      scope = runWithOwner(owner, () => createRoot((dispose) => ({ owner: getOwner(), dispose, entities: new Map<string, () => void>() })))!
      scopes.set(root, scope)
    }
    return scope
  }
  const attach = <T>(root: string, create: () => T, entityId?: string): T => {
    const scope = scopeOwner(root)
    if (!entityId) return runWithOwner(scope.owner, create)!
    return runWithOwner(scope.owner, () => createRoot((dispose) => {
      scope.entities.set(entityId, dispose)
      return create()
    }))!
  }
  const releaseEntity = (root: string, id: string) => {
    const entities = scopes.get(root)?.entities
    entities?.get(id)?.()
    entities?.delete(id)
  }
  return { attach, releaseEntity, releaseScope }
}

export type EntityLifecycle = ReturnType<typeof createEntityLifecycle>
