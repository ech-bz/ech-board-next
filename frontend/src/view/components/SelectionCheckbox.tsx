const checkboxClass = 'size-4 flex-none cursor-pointer appearance-none rounded-adj-sm border border-separator bg-panel2 checked:border-accent checked:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export interface SelectionCheckboxProps {
  checked: boolean
  label: string
  onToggle: (shift: boolean) => void
}

export function SelectionCheckbox(props: SelectionCheckboxProps) {
  return (
    <input
      type="checkbox"
      class={checkboxClass}
      aria-label={props.label}
      checked={props.checked}
      onClick={(event) => {
        event.stopPropagation()
        props.onToggle(event.shiftKey)
        event.currentTarget.checked = props.checked
      }}
    />
  )
}
