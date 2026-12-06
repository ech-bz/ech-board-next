import { useI18n } from '../i18n'
import { ChevronDownIcon } from '../icons/ChevronDownIcon'
import { ChevronUpIcon } from '../icons/ChevronUpIcon'
import { XIcon } from '../icons/XIcon'
import { Capsule } from './Capsule'
import { IconButton } from './IconButton'

export function ThreadSearch(props: {
  query: string
  index: number
  count: number
  inputRef: (element: HTMLInputElement) => void
  onChange: (value: string) => void
  onStep: (direction: 1 | -1) => void
  onClose: () => void
}) {
  const { t } = useI18n()

  return (
    <form
      role="search"
      aria-label={t('thread.search')}
      class="flex min-w-0 basis-full justify-end"
      onSubmit={(event) => {
        event.preventDefault()
        props.onStep(1)
      }}
    >
      <Capsule class="w-full max-w-[26rem] gap-0.5 pl-3 pr-1">
        <input
          ref={props.inputRef}
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          aria-label={t('thread.search')}
          placeholder={t('thread.search')}
          class="min-w-0 flex-1 appearance-none border-0 bg-transparent text-base text-fg outline-none placeholder:text-secondary [&::-webkit-search-cancel-button]:hidden"
          value={props.query}
          onInput={(event) => { if (!event.isComposing) props.onChange(event.currentTarget.value) }}
          onCompositionEnd={(event) => props.onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || event.isComposing) return
            event.preventDefault()
            props.onStep(event.shiftKey ? -1 : 1)
          }}
        />
        <span class="max-w-24 shrink-0 text-right text-xs text-secondary tabular-nums" aria-live="polite" aria-atomic="true">
          {props.count ? `${props.index + 1} / ${props.count}` : props.query.trim() ? t('thread.searchEmpty') : ''}
        </span>
        <IconButton size="md" aria-label={t('thread.searchPrevious')} disabled={!props.count} onClick={() => props.onStep(-1)}>
          <ChevronUpIcon width={18} height={18} />
        </IconButton>
        <IconButton size="md" aria-label={t('thread.searchNext')} disabled={!props.count} onClick={() => props.onStep(1)}>
          <ChevronDownIcon width={18} height={18} />
        </IconButton>
        <IconButton size="md" aria-label={t('settings.close')} onClick={props.onClose}>
          <XIcon width={18} height={18} />
        </IconButton>
      </Capsule>
    </form>
  )
}
