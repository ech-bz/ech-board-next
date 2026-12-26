import { useLocation } from '@solidjs/router'
import { cva } from 'class-variance-authority'
import { createMemo, createSignal, For, Show, useContext, type JSX } from 'solid-js'
import type { PostText, PostTextSpan } from '../../model/content/postText'
import { reactionUrl } from '../../model/content/reactions'
import type { Post } from '../../model/entities/post'
import { forumKey, referenceKey } from '../../model/selectors/forum'
import type { ThreadSearchMatch } from '../../model/selectors/queries'
import { resourceKey } from '../../model/state/resources'
import santaHat from '../appearances/santa-hat.png'
import { useForumController, useForumModel, useForumQueries } from '../bindings/forum'
import { useComposerBridge } from '../composerBridge'
import { observePostGrowth } from '../effects/postGrowth'
import { useErrors } from '../errors'
import { useI18n } from '../i18n'
import { MediaStripMeasurements } from '../interactions/mediaStrip'
import { createPostSwipe } from '../interactions/postSwipe'
import { useNav } from '../nav'
import { usePostSelection } from '../postSelection/PostSelectionProvider'
import { ROLE_STYLE } from '../roleStyles'
import { useRoutes } from '../route'
import { useGallery } from './Gallery/useGallery'
import { useIsMobile } from './Gallery/useIsMobile'
import { IncrementalList } from './IncrementalList'
import { PostContent, renderHighlightedText } from './PostContent'
import { PostMedia } from './PostMedia'
import { PostMenu } from './PostMenu'
import { PostPoll } from './PostPoll'
import { PostStatus } from './PostStatus'
import { PostRefLink } from './preview/PostRefLink'
import { ReactionPicker } from './ReactionPicker'
import { RetryImage } from './RetryImage'
import { SelectionCheckbox, type SelectionCheckboxProps } from './SelectionCheckbox'

export interface PostViewCtx {
  relayUrl: string
  forumId: string
  boardId: string
}

const nameSegments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null

export const postVariants = cva('relative px-2.5 py-2 w-fit max-w-post rounded-adj-lg text-fg border-0 mb-1.5', {
  variants: {
    threadRow: { true: 'isolate', false: 'will-change-transform' },
    variant: {
      default: '[--post-bg:var(--color-panel1)]',
      op: 'w-auto [--post-bg:var(--color-panel1)]',
      mine: '[--post-bg:var(--color-mine)]',
      repliedMine: '[--post-bg:var(--color-replied-mine)]',
    },
    selected: {
      true: 'outline outline-accent -outline-offset-[1.5px] outline-[1.5px]',
    },
    deleted: {
      true: 'isolate after:pointer-events-none after:absolute after:inset-0 after:z-[1] after:rounded-[inherit] after:bg-bg/50',
    },
    tooltip: {
      true: 'bg-[var(--post-bg)] outline outline-glass2 -outline-offset-[1px] outline-[1px]',
      false: 'bg-[var(--post-bg)]/95',
    },
  },
  defaultVariants: { variant: 'default', tooltip: false },
})

const postTextVariants = cva('post-text whitespace-pre-wrap break-words', {
  variants: {
    state: {
      collapsed: 'collapsed',
      expanded: 'expanded',
    },
  },
  defaultVariants: { state: 'expanded' },
})

const aiBlockVariants = cva('relative isolate mt-2 w-fit max-w-full whitespace-pre-wrap wrap-anywhere rounded-adj-sm bg-panel2 border-accent px-2 py-1.5')

const reactionVariants = cva('inline-flex cursor-pointer items-center justify-center rounded-full border-0 px-2 py-0.5 gap-1 text-sm text-fg text-bold leading-none hover:bg-hover', {
  variants: {
    active: {
      true: 'bg-reaction',
      false: 'bg-chip',
    },
  },
  defaultVariants: { active: false },
})

interface PostBodyProps {
  post: Post
  ctx: PostViewCtx
  threadClosed: boolean
  threadBroom: boolean
  pinned?: boolean
  topic?: string
  slug?: string
  threadNum?: number
  boardPage?: boolean
  numberLabel?: string
  numberSuffix?: JSX.Element
  previewOrdinal?: number | null
  active?: boolean
  tooltip?: boolean
  onEdit?: (id: string) => void
  menu?: boolean
  expansion?: { expanded: boolean; toggle: () => void }
  searchText?: PostText
  searchMatches?: readonly ThreadSearchMatch[]
  activeMatch?: ThreadSearchMatch
  selection?: SelectionCheckboxProps
}

export function PostBody(props: PostBodyProps) {
  return <Show when={props.post.locallyVisible}><PostCard {...props} /></Show>
}

function PostCard(props: PostBodyProps) {
  const measuring = !!useContext(MediaStripMeasurements)
  const { threadPath } = useRoutes()
  const location = useLocation()
  const linkState = (href: string) => {
    const target = href.split(/[?#]/, 1)[0].replace(/\/+$/, '').toLowerCase()
    const current = decodeURI(location.pathname).replace(/\/+$/, '').toLowerCase()
    return { active: current === target || current.startsWith(`${target}/`), exact: current === target }
  }
  const store = useForumController()
  const model = useForumModel()
  const read = useForumQueries()
  const scope = () => model.scopes[forumKey(props.ctx.forumId)]
  const board = () => scope()?.entities.boards[props.ctx.boardId]
  const nav = useNav()
  const postVariant = () => props.post.op ? 'op' : props.post.mine ? 'mine' : props.post.repliedMine ? 'repliedMine' : 'default'
  const { postTextLocale } = useI18n()
  const { reportError } = useErrors()
  const { openMedia: openGalleryMedia } = useGallery(() => props.ctx.forumId)
  const openAudioThread = () => {
    const forumId = props.ctx.forumId
    const post = props.post
    if (model.page.forumId !== forumId || model.page.threadId !== post.threadId) {
      nav.navigate({ page: 'thread', forumId, slug: post.board, threadNum: post.threadNumber, postNum: post.number })
    }
  }
  const selection = usePostSelection()
  const composer = useComposerBridge()
  const mobile = useIsMobile()
  const reactBusy = () => props.post.reactionPending || (model.operations.reacting[resourceKey(props.ctx.forumId, props.post.id)] ?? false)
  const [localExpanded, setLocalExpanded] = createSignal(false)
  const manuallyExpanded = () => props.expansion?.expanded ?? localExpanded()
  const context = createMemo(() => read.postRefContext(props.ctx.forumId, props.post, postTextLocale()))
  const text = createMemo(() => props.searchText ?? read.textOfPost(props.post, postTextLocale(), manuallyExpanded()))
  const nameInitial = createMemo(() => {
    if (!model.preferences.showNewYear) return
    const name = text().name.value
    const match = /\p{L}\p{M}*/u.exec(name) ?? /\S\p{M}*/u.exec(name)
    if (!match) return
    const segment = nameSegments?.segment(name).containing(match.index)
    const start = segment?.index ?? match.index
    return { start, end: start + (segment?.segment.length ?? match[0].length) }
  })
  const ordinal = () => props.previewOrdinal === undefined ? props.post.relNum : props.previewOrdinal
  const renderText = (span: PostTextSpan | undefined, from = 0, to?: number) => {
    if (!span) return ''
    const value = from || to !== undefined ? span.value.slice(from, to) : span.value
    return props.searchMatches ? renderHighlightedText(value, span.start + from, props.searchMatches, () => props.activeMatch) : value
  }
  const searchExpandsPost = () => {
    const match = props.activeMatch
    if (!match) return false
    const { body, aiLabel, ai } = text()
    return [body, aiLabel, ai].some(({ value, start }) => value && match.end > start && match.start < start + value.length)
  }
  const toggleExpanded = () => {
    if (props.expansion) props.expansion.toggle()
    else setLocalExpanded(!localExpanded())
  }
  let postEl: HTMLElement | undefined
  const selectable = () => !!props.selection || !!selection?.canSelect()
  const selected = () => props.selection?.checked ?? !!selection?.selected().has(props.post.id)
  const toggleSelection = (shift: boolean) => {
    if (props.selection) props.selection.onToggle(shift)
    else selection?.toggle(props.post.id, shift)
  }
  if (!props.expansion) observePostGrowth(() => props.post, () => postEl, () => !!props.tooltip)
  const insertNo = () => {
    const quote = composer.takeQuote()
    composer.insert(quote ? `>>${props.post.number}\n${quote}` : `>>${props.post.number}`)
  }
  const swipe = createPostSwipe(() => postEl, () => mobile() && !props.tooltip && !props.boardPage, insertNo)
  const link = (number: number) =>
    props.slug !== undefined && props.threadNum !== undefined
      ? threadPath(props.ctx.forumId, props.slug, props.threadNum, number)
      : undefined
  const gotoPost = (e: MouseEvent, number: number) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
    if (props.slug === undefined || props.threadNum === undefined) return
    e.preventDefault()
    nav.navigate({ page: 'thread', forumId: props.ctx.forumId, slug: props.slug, threadNum: props.threadNum, postNum: number })
  }
  const hasBody = () => props.post.poll !== null || props.post.media.length > 0 || (props.post.parts !== null ? props.post.parts.length > 0 : props.post.plain.length > 0)
  const besideText = () => !props.tooltip && props.post.media.length === 1 && props.post.media[0].meta?.kind.type !== 'audio' && (props.post.hasText || !!props.post.aiText)

  const react = async (hex: string) => {
    const rec = props.post
    if (reactBusy()) return
    try {
      await store.reactToPost(rec, props.ctx, hex)
    } catch (e) {
      reportError(e)
    }
  }
  return (
    <article
      id={`post-${props.post.number}`}
      data-post=""
      data-post-variant={postVariant()}
      ref={postEl}
      onTouchStart={swipe.onTouchStart}
      onTouchEnd={swipe.onTouchEnd}
      onTouchCancel={swipe.onTouchCancel}
      class={postVariants({
        variant: postVariant(),
        selected: selected(),
        deleted: props.post.hidden,
        threadRow: !!props.expansion,
        tooltip: !!props.tooltip,
      })}
      style={{ 'border-width': 'var(--post-border-width, 0px)', 'border-color': 'var(--post-border, var(--color-glass2))' }}
    >
      <div class={'flex items-center gap-1.5 text-sm leading-none text-secondary [&_*]:leading-none'} classList={{ 'mb-1.5': !props.post.locallyHidden && hasBody() }}>
        <Show when={selectable()}>
          <SelectionCheckbox
            checked={selected()}
            label={props.selection?.label ?? `#${props.post.number}`}
            onToggle={toggleSelection}
          />
        </Show>
        <div class={'flex min-w-0 flex-1 flex-wrap items-center gap-1.5'}>
          <Show when={!props.post.locallyHidden}>
            <Show when={props.topic}>
              {(topic) => <h2 class="min-w-0 text-xl font-bold text-fg [overflow-wrap:anywhere]">{topic()}</h2>}
            </Show>
            <Show when={props.post.role}>
              {(role) => (
                <span class={'whitespace-nowrap'} style={{ color: ROLE_STYLE[role()!].color, 'font-weight': ROLE_STYLE[role()!].bold ? 700 : 400 }}>
                  {renderText(text().role)}
                </span>
              )}
            </Show>
            <span data-post-name="">
              <Show when={nameInitial()} fallback={renderText(text().name)}>
                {(initial) => (
                  <>
                    {renderText(text().name, 0, initial().start)}
                    <span class="relative">
                      {renderText(text().name, initial().start, initial().end)}
                      <img src={santaHat} alt="" draggable={false} class="pointer-events-none absolute bottom-[calc(0.8em_-_3px)] left-[calc(50%_-_1px)] z-control w-[1.2em] max-w-none origin-bottom -translate-x-1/2 scale-x-[-1] -rotate-20 select-none" />
                    </span>
                    {renderText(text().name, initial().end)}
                  </>
                )}
              </Show>
              <Show when={text().trip.value}>
                <span class={'whitespace-nowrap text-success'}>{renderText(text().trip)}</span>
              </Show>
            </span>
            <Show when={props.post.flagUrl}>{(url) => <img class={'h-3.5 w-auto flex-none rounded-xs'} src={url()} alt="" />}</Show>
            <span data-post-time="" class={'whitespace-nowrap'}>{renderText(text().time)}</span>
          </Show>
          <Show when={link(props.post.number)} fallback={<span class={'whitespace-nowrap text-postnum'}>{props.numberLabel ?? renderText(text().number)}</span>}>
            {(href) => (
              <Show
                when={props.boardPage}
                fallback={
                  <span class={'whitespace-nowrap text-postnum'}>
                    <a class={'post-num bg-transparent p-0 cursor-pointer whitespace-nowrap text-postnum [font:inherit]'} href={href()} ref={(element) => { element.setAttribute("noscroll", "true"); element.setAttribute("link", "") }} classList={{ active: linkState(href()).active, inactive: !linkState(href()).active }} aria-current={linkState(href()).exact ? "page" : undefined} onClick={(e) => gotoPost(e, props.post.number)}>
                      {renderText(text().number, 0, 1)}
                    </a>
                    <button type="button" class={'post-num bg-transparent p-0 cursor-pointer whitespace-nowrap text-postnum [font:inherit]'} onClick={insertNo}>
                      {renderText(text().number, 1)}
                    </button>
                  </span>
                }
              >
                <a class={'post-num bg-transparent p-0 cursor-pointer whitespace-nowrap text-postnum [font:inherit]'} href={href()} ref={(element) => { element.setAttribute("noscroll", "true"); element.setAttribute("link", "") }} classList={{ active: linkState(href()).active, inactive: !linkState(href()).active }} aria-current={linkState(href()).exact ? "page" : undefined} onClick={(e) => gotoPost(e, props.post.number)}>
                  {props.numberLabel ?? renderText(text().number)}
                </a>
              </Show>
            )}
          </Show>
          {props.numberSuffix}
          <Show when={!props.post.locallyHidden} fallback={<span class={'min-w-0 break-words font-normal text-secondary'}>{renderText(text().status)}</span>}>
            <Show when={!props.post.hidden && ordinal() !== null}>
              <span data-post-ordinal="" class={'text-quote'}>{props.previewOrdinal ?? renderText(text().status)}</span>
            </Show>
            <PostStatus
              deleted={props.post.hidden && renderText(text().status)}
              broom={props.post.op && props.threadBroom}
              closed={props.post.op && props.threadClosed}
              pinned={props.pinned}
            />
          </Show>
        </div>
        <Show when={props.active !== false && props.menu !== false}>
          <PostMenu
            post={props.post}
            forumId={props.ctx.forumId}
            threadObject={props.post.op ? scope()?.entities.threads[props.post.threadId] : undefined}
            onEdit={props.onEdit}
          />
        </Show>
      </div>
      <Show when={!props.post.locallyHidden}>
        <div classList={{ 'min-[900px]:flex min-[900px]:items-start min-[900px]:gap-3': besideText() }}>
          <Show when={props.post.media.length > 0}>
            <PostMedia
              post={props.post}
              forumId={props.ctx.forumId}
              text={text().media}
              renderText={renderText}
              onOpen={openGalleryMedia}
              onAudioStart={openAudioThread}
              besideText={besideText()}
            />
          </Show>
          <div class="min-w-0">
            <div class={postTextVariants({ state: text().expand.value && !manuallyExpanded() && !searchExpandsPost() ? 'collapsed' : 'expanded' })}>
              <Show when={props.post.parts} fallback={
                <span>{renderText({ value: props.post.plain, start: text().body.start })}</span>
              }>
                {(parts) => (
                  <PostContent
                    parts={parts()}
                    author={props.post.author}
                    threadId={props.post.threadId}
                    relayUrl={props.ctx.relayUrl}
                    forumId={props.ctx.forumId}
                    slug={props.post.board}
                    threadNum={props.threadNum}
                    refContext={context()}
                    offset={text().body.start}
                    searchMatches={props.searchMatches}
                    activeMatch={props.activeMatch}
                  />
                )}
              </Show>
              <Show when={text().aiLabel.value}>
                <div class={aiBlockVariants()}>
                  <span class={'text-quote font-semibold'}>{renderText(text().aiLabel)}{' '}</span>
                  <PostContent
                    parts={props.post.aiParts}
                    author={props.post.author}
                    threadId={props.post.threadId}
                    relayUrl={props.ctx.relayUrl}
                    forumId={props.ctx.forumId}
                    slug={props.post.board}
                    threadNum={props.threadNum}
                    refContext={context()}
                    offset={text().ai.start}
                    searchMatches={props.searchMatches}
                    activeMatch={props.activeMatch}
                  />
                </div>
              </Show>
            </div>
            <Show when={text().expand.value && !searchExpandsPost()}>
              <div class={'mt-2 text-center'}>
                <button type="button" class={'inline-flex cursor-pointer items-center justify-center rounded-adj-full border-0 bg-chip px-2.5 py-1.5 text-sm text-fg'} onClick={toggleExpanded}>
                  {renderText(text().expand)}
                </button>
              </div>
            </Show>
          </div>
        </div>
        <Show when={text().poll}>
          {(poll) => <PostPoll post={props.post} forumId={props.ctx.forumId} text={poll()} renderText={renderText} />}
        </Show>
        <Show when={text().counts.value}>
          <div data-post-counts="" class={'mt-5 text-secondary italic'}>{renderText(text().counts)}</div>
        </Show>
        <Show when={text().banned.value}>
          <div class={'mt-5 text-warn italic'}>{renderText(text().banned)}</div>
        </Show>
        <Show when={props.post.reactions.length > 0}>
          <div data-post-reactions="" class={'mt-2 flex flex-wrap items-center gap-1.5'}>
            <For each={props.post.reactions}>
              {(item, index) => (
                <button
                  type="button"
                  disabled={reactBusy()}
                  onClick={() => void react(item.hex)}
                  class={reactionVariants({ active: item.hex === props.post.myReaction })}
                >
                  <Show when={!measuring} fallback={<span class="size-reaction" />}>
                    <RetryImage
                      src={(relay) => reactionUrl(relay, item.hex, props.ctx.boardId)}
                      relay={model.relays[props.ctx.relayUrl]?.endpoint}
                      alt=""
                      class="size-reaction"
                    />
                  </Show>
                  {renderText(text().reactions[index()])}
                </button>
              )}
            </For>
          </div>
        </Show>
        <Show when={props.active !== false && !measuring && board()}>
          {(info) => (
            <ReactionPicker
              glyph={props.post.reactionGlyph}
              relayUrl={props.ctx.relayUrl}
              boardId={props.ctx.boardId}
              reactions={info().reactions}
              busy={reactBusy()}
              onPick={(hex) => void react(hex)}
            />
          )}
        </Show>
        <Show when={props.post.refs.length > 0}>
          <div data-post-refs="" class={'mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-secondary'}>
            <IncrementalList each={props.post.refs} revision={props.post.refsRevision} key={(ref) => referenceKey(ref.forumId ?? props.ctx.forumId, ref.postId)}>
              {(ref, index) => (
                <Show when={ref().board && ref().threadNumber !== undefined ? threadPath(ref().forumId ?? props.ctx.forumId, ref().board!, ref().threadNumber!, ref().number) : link(ref().number)} fallback={<span class={'cursor-pointer text-accent'}>{renderText(text().refs[index()])}</span>}>
                  {(href) => (
                    <PostRefLink
                      class={'cursor-pointer text-accent'}
                      href={href()}
                      label={renderText(text().refs[index()])}
                      target={{ board: ref().board, number: ref().number, forumId: ref().forumId ?? props.ctx.forumId }}
                      onClick={(e) => {
                        if (ref().board && ref().threadNumber !== undefined) {
                          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return
                          e.preventDefault()
                          nav.navigate({ page: 'thread', forumId: ref().forumId ?? props.ctx.forumId, slug: ref().board!, threadNum: ref().threadNumber!, postNum: ref().number })
                        } else gotoPost(e, ref().number)
                      }}
                    />
                  )}
                </Show>
              )}
            </IncrementalList>
          </div>
        </Show>
      </Show>
    </article>
  )
}

export function Post(props: {
  id: string
  ctx: PostViewCtx
  threadClosed: boolean
  threadBroom: boolean
  active: boolean
  slug?: string
  threadNum?: number
  onEdit?: (id: string) => void
  expansion: NonNullable<PostBodyProps['expansion']>
  searchText?: PostText
  searchMatches?: readonly ThreadSearchMatch[]
  activeMatch?: ThreadSearchMatch
}) {
  const read = useForumQueries()
  return (
    <Show when={read.get(props.id, props.ctx.forumId)}>
      {(rec) => (
        <PostBody
          post={rec()}
          ctx={props.ctx}
          threadClosed={props.threadClosed}
          threadBroom={props.threadBroom}
          active={props.active}
          slug={props.slug}
          threadNum={props.threadNum}
          onEdit={props.onEdit}
          expansion={props.expansion}
          searchText={props.searchText}
          searchMatches={props.searchMatches}
          activeMatch={props.activeMatch}
        />
      )}
    </Show>
  )
}
