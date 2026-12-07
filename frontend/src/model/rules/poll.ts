export interface PollDraft {
  title: string
  choices: string[]
  multiple: boolean
  minPosts: string
}

export const MAX_POLL_CHOICES = 16

type PollDraftError = 'error.InvalidPollSize' | 'incomplete' | 'error.DuplicatePollChoice' | 'poll.invalidMinimum'

export function pollDraftError(poll: PollDraft | null): PollDraftError | null {
  if (!poll) return null
  const choices = poll.choices.map((choice) => choice.trim())
  if (choices.length < 2 || choices.length > MAX_POLL_CHOICES) return 'error.InvalidPollSize'
  if (choices.some((choice) => !choice)) return 'incomplete'
  if (new Set(choices).size !== choices.length) return 'error.DuplicatePollChoice'
  if (!/^\d+$/.test(poll.minPosts) || !Number.isSafeInteger(Number(poll.minPosts))) return 'poll.invalidMinimum'
  return null
}
