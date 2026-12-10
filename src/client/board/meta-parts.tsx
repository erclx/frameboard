import { Fragment, type ReactNode } from 'react'

/**
 * The gap between two values in one label. It holds a comma nobody sees, so a
 * screen reader pauses there, kept inline rather than clipped out of the flow
 * so the label still wraps and truncates as one line of text.
 */
export function MetaGap() {
  return (
    <>
      <span className="ml-1 font-normal text-transparent">,</span>{' '}
    </>
  )
}

interface MetaPartsProps {
  parts: readonly ReactNode[]
  /** Draws every part after the first muted, as a count after its label. */
  muted?: boolean
}

/** A label's values side by side with one gap between, drawing no mark to join them. */
export function MetaParts({ parts, muted = false }: MetaPartsProps) {
  return parts.map((part, index) => (
    // oxlint-disable-next-line react/no-array-index-key -- the parts are fixed in order for one render
    <Fragment key={index}>
      {index > 0 ? <MetaGap /> : null}
      <span
        className={
          muted && index > 0 ? 'font-normal text-muted-foreground' : undefined
        }
      >
        {part}
      </span>
    </Fragment>
  ))
}
