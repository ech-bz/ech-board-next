import type { PostPart } from './postPart'

function includesCommand(parts: readonly PostPart[], command: string): boolean {
  return parts.some((part) => {
    if ('Plain' in part) return part.Plain.split(/[ \t\n\r\f\v]+/).includes(command)
    if ('Bold' in part) return includesCommand(part.Bold, command)
    if ('Italic' in part) return includesCommand(part.Italic, command)
    if ('Underline' in part) return includesCommand(part.Underline, command)
    if ('Overline' in part) return includesCommand(part.Overline, command)
    if ('Spoiler' in part) return includesCommand(part.Spoiler, command)
    if ('Strike' in part) return includesCommand(part.Strike, command)
    if ('Sup' in part) return includesCommand(part.Sup, command)
    if ('Sub' in part) return includesCommand(part.Sub, command)
    if ('Fold' in part) return includesCommand(part.Fold.children, command)
    return false
  })
}

const generationCommands = [['@art', 'Art'], ['@ai', 'Ai'], ['@agi', 'Agi']] as const

export function requestedGeneration(parts: readonly PostPart[]) {
  const found = generationCommands.filter(([command]) => includesCommand(parts, command))
  if (found.length > 1) throw new Error('Use only one of @art, @ai, or @agi per post')
  return found[0]?.[1] ?? null
}

export function requestsPostcount(parts: readonly PostPart[]): boolean {
  return includesCommand(parts, '/postcount')
}
