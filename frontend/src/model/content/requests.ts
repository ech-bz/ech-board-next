import type { PostPart } from './postPart'

export function requestsArt(parts: readonly PostPart[]): boolean {
  return parts.some((part) => {
    if ('Plain' in part) return part.Plain.split(/[ \t\n\r\f\v]+/).includes('@art')
    if ('Bold' in part) return requestsArt(part.Bold)
    if ('Italic' in part) return requestsArt(part.Italic)
    if ('Underline' in part) return requestsArt(part.Underline)
    if ('Overline' in part) return requestsArt(part.Overline)
    if ('Spoiler' in part) return requestsArt(part.Spoiler)
    if ('Strike' in part) return requestsArt(part.Strike)
    if ('Sup' in part) return requestsArt(part.Sup)
    if ('Sub' in part) return requestsArt(part.Sub)
    if ('Fold' in part) return requestsArt(part.Fold.children)
    return false
  })
}

export function requestsAi(parts: readonly PostPart[]): boolean {
  return parts.some((part) => {
    if ('Plain' in part) return part.Plain.split(/[ \t\n\r\f\v]+/).includes('@ai')
    if ('Bold' in part) return requestsAi(part.Bold)
    if ('Italic' in part) return requestsAi(part.Italic)
    if ('Underline' in part) return requestsAi(part.Underline)
    if ('Overline' in part) return requestsAi(part.Overline)
    if ('Spoiler' in part) return requestsAi(part.Spoiler)
    if ('Strike' in part) return requestsAi(part.Strike)
    if ('Sup' in part) return requestsAi(part.Sup)
    if ('Sub' in part) return requestsAi(part.Sub)
    if ('Fold' in part) return requestsAi(part.Fold.children)
    return false
  })
}

export function requestsPostcount(parts: readonly PostPart[]): boolean {
  return parts.some((part) => {
    if ('Plain' in part) return part.Plain.split(/[ \t\n\r\f\v]+/).includes('/postcount')
    if ('Bold' in part) return requestsPostcount(part.Bold)
    if ('Italic' in part) return requestsPostcount(part.Italic)
    if ('Underline' in part) return requestsPostcount(part.Underline)
    if ('Overline' in part) return requestsPostcount(part.Overline)
    if ('Spoiler' in part) return requestsPostcount(part.Spoiler)
    if ('Strike' in part) return requestsPostcount(part.Strike)
    if ('Sup' in part) return requestsPostcount(part.Sup)
    if ('Sub' in part) return requestsPostcount(part.Sub)
    if ('Fold' in part) return requestsPostcount(part.Fold.children)
    return false
  })
}
