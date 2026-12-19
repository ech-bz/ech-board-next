export interface Selection {
  ids: string[]
  lastId: string | null
}

export function toggleSelection(ordered: readonly string[], state: Selection, id: string, shift: boolean): Selection | undefined {
  const end = ordered.indexOf(id)
  if (end < 0) return

  const selected = new Set(state.ids)
  const previous = state.lastId
  let start = previous ? ordered.indexOf(previous) : -1
  if (shift && previous && start < 0) {
    let distance = Infinity
    ordered.forEach((candidate, index) => {
      if (selected.has(candidate) && Math.abs(index - end) < distance) {
        distance = Math.abs(index - end)
        start = index
      }
    })
  }
  if (shift && previous && start >= 0) {
    for (let index = Math.min(start, end); index <= Math.max(start, end); index++) selected.add(ordered[index])
  } else if (selected.has(id)) selected.delete(id)
  else selected.add(id)
  return { ids: [...selected], lastId: id }
}
