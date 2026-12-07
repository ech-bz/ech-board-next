import type { MediaInfo } from '../entities/media'
import type { Post } from '../entities/post'
import type { PostRole } from '../rules/roles'
import { partsToPlainText, type RefContext } from './posts'

export interface PostTextLocale {
  anonymous: string
  deleted: string
  hidden: string
  banned: string
  you: string
  secret: string
  months: readonly string[]
  role: (role: NonNullable<PostRole>) => string
  postcount: (posts: string, threads: string) => string
  expand: (lines: number) => string
  collapse: string
  poll: {
    title: string
    choice: (index: number) => string
    percent: (share: number) => string
    count: (count: bigint) => string
    minimumRequired: (posts: number) => string
    totalVotes: (votes: bigint) => string
    vote: string
    voted: string
  }
}

export interface PostTextSpan {
  value: string
  start: number
}

const MIME_LABELS: Record<string, string> = { 'audio/mpeg': 'MP3' }

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes}B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)}KB`
  return `${(bytes / 1048576).toFixed(1)}MB`
}

function formatDuration(ms: number) {
  const total = Math.round(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function mediaText(media: MediaInfo) {
  const document = media.mime === 'application/pdf'
  const audio = media.mime.startsWith('audio/')
  const duration = media.durationMs === null ? '' : formatDuration(media.durationMs)
  const mime = MIME_LABELS[media.mime] ?? media.mime.slice(media.mime.indexOf('/') + 1).toUpperCase()
  return {
    pdf: document ? 'PDF' : '',
    duration: (audio || media.mime.startsWith('video/')) ? duration : '',
    art: media.art ? 'AI' : '',
    format: mime + (audio || document ? '' : ` ${media.width}x${media.height}`),
    size: formatSize(media.size) + (duration ? ` ${duration}` : ''),
  }
}

function postTime(createdAt: number, months: readonly string[]) {
  if (!createdAt) return ''
  const date = new Date(createdAt)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(date.getDate())} ${months[date.getMonth()]} ${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function postText(post: Post, locale: PostTextLocale, expanded: boolean, context?: RefContext) {
  let plain = ''
  const add = (value: string, separator = ' '): PostTextSpan => {
    if (context && value && plain) plain += separator
    const start = plain.length
    if (context) plain += value
    return { value, start }
  }
  const shown = !post.locallyHidden
  const role = add(shown && post.role ? locale.role(post.role) : '')
  const name = add(shown ? post.name ?? locale.anonymous : '')
  const trip = add(shown && post.tripText ? `${post.tripSecured ? '!!' : '!'}${post.tripText}` : '')
  const time = add(shown ? postTime(post.createdAt, locale.months) : '')
  const number = add(`№${post.number}`)
  const status = add(shown
    ? post.hidden ? locale.deleted : post.relNum?.toString() ?? ''
    : post.hideRuleName ? `${locale.hidden} (${post.hideRuleName})` : locale.hidden)
  const media = shown ? post.media.map((item) => {
    const labels = mediaText(item)
    const available = !item.banned && !item.missing
    return {
      pdf: add(available ? labels.pdf : '', '\n'),
      duration: add(available ? labels.duration : ''),
      art: add(available ? labels.art : ''),
      unban: add(post.canUnbanMedia && item.banned ? '↺' : ''),
      format: add(available ? labels.format : ''),
      size: add(available ? labels.size : ''),
    }
  }) : []
  const body = add(context && shown ? post.parts ? partsToPlainText(post.parts, true, context) : post.plain : '', '\n')
  const aiLabel = add(shown && post.aiText ? 'AI:' : '', '\n')
  const ai = add(context && shown && post.aiText ? partsToPlainText(post.aiParts, true, context) : '')
  const lines = shown ? post.lineCount : 0
  const expand = add(lines > 15 ? (expanded ? locale.collapse : locale.expand(lines)) : '', '\n')
  const poll = shown && !post.hidden ? post.poll : null
  const pollText = poll ? {
    title: add(post.pollTitle ?? locale.poll.title, '\n'),
    choices: post.pollChoices.map((choice, index) => ({
      label: add(choice.text ?? locale.poll.choice(index + 1), '\n'),
      percent: add(locale.poll.percent(choice.share)),
      count: add(locale.poll.count(choice.count)),
    })),
    minimum: add(poll.minPosts > 0 ? locale.poll.minimumRequired(poll.minPosts) : '', '\n'),
    total: add(locale.poll.totalVotes(post.pollTotalVotes), '\n'),
    vote: add(post.voteStatus !== 'voted' ? locale.poll.vote : '', '\n'),
    voted: add(post.voteStatus === 'voted' && !post.myVote.length ? locale.poll.voted : '', '\n'),
  } : null
  const counts = add(shown && post.postcount !== null ? locale.postcount(post.postcount.toString(), post.threadcount?.toString() ?? '') : '', '\n')
  const banned = add(shown && post.bannedScopes.length ? locale.banned : '', '\n')
  const reactions = shown ? post.reactions.map((reaction) => add(String(reaction.count))) : []
  const refs = shown ? post.refs.map((ref) => add(`>>${ref.number}`)) : []
  return { plain, role, name, trip, time, number, status, media, body, aiLabel, ai, expand, poll: pollText, counts, banned, reactions, refs }
}

export type PostText = ReturnType<typeof postText>
export type PostMediaText = PostText['media'][number]
