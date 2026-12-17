import { generatedImage, generatedText, type Post } from '../entities/post'

export interface PostHideRuleInput {
  title: string
  name: string
  tripcode: string
  ai: boolean
  art: boolean
  text: string
}

export interface PostHideRule extends Omit<PostHideRuleInput, 'text'> {
  id: number
  pattern: RegExp | null
}

export type PostHideRuleError = 'title' | 'conditions' | 'pattern'

export function preparePostHideRule(id: number, input: PostHideRuleInput): { rule: PostHideRule } | { error: PostHideRuleError } {
  const { ai, art } = input
  const title = input.title.trim()
  const name = input.name.trim()
  const tripcode = input.tripcode.trim()
  const text = input.text
  if (!title) return { error: 'title' }
  if (!name && !tripcode && !ai && !art && !text) return { error: 'conditions' }
  let pattern: RegExp | null = null
  if (text) {
    const literal = /^\/(.*)\/([a-z]*)$/s.exec(text)
    try { pattern = literal ? new RegExp(literal[1], literal[2]) : new RegExp(text) }
    catch { return { error: 'pattern' } }
  }
  return { rule: { id, title, name, tripcode, ai, art, pattern } }
}

export function postHideRuleInput(rule: PostHideRule): PostHideRuleInput {
  const { title, name, tripcode, ai, art, pattern } = rule
  return { title, name, tripcode, ai, art, text: pattern ? `/${pattern.source}/${pattern.flags}` : '' }
}

export function matchingPostHideRule(post: Post, rules: readonly PostHideRule[]): string | null {
  for (const rule of rules) {
    if ((rule.ai && !generatedText(post.generation)) || (rule.art && !generatedImage(post.generation))) continue
    if (rule.name && post.name?.trim() !== rule.name) continue
    if (rule.tripcode) {
      const tripcode = post.tripText
      if (!tripcode || (rule.tripcode !== tripcode && rule.tripcode !== `${post.tripSecured ? '!!' : '!'}${tripcode}`)) continue
    }
    if (rule.pattern && ((post.textHash && !post.hasText) || post.plain.search(rule.pattern) === -1)) continue
    return rule.title
  }
  return null
}
