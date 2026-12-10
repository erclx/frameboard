import { MetaParts } from '@/client/board/meta-parts'
import type { Claim } from '@/shared/records/claims'

import { elapsed, initialOf } from './label'
import { useNow } from './use-now'

/**
 * The claim on a frame's label, ticking each second, giving way after the name
 * and before the findings count while keeping the initial whole.
 */
export function ClaimTag({ claim }: { claim: Claim }) {
  const now = useNow()
  const tag = `${initialOf(claim.tag)}${claim.tag.slice(1)}`
  return (
    <span
      data-claim-tag
      // The text holds its contrast while the tint and the initial breathe.
      className="inline-flex min-w-0 items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,var(--claim)_18%,transparent)] py-0.5 pr-2 pl-[3px] font-medium text-[color-mix(in_srgb,var(--claim)_70%,var(--foreground))] motion-safe:animate-claim-tag"
    >
      <span
        aria-hidden
        className="grid size-4 shrink-0 place-items-center rounded-full bg-claim text-[9px] font-bold text-card motion-safe:animate-claim-dot"
      >
        {initialOf(claim.agent)}
      </span>
      <span className="truncate">
        <MetaParts
          parts={[
            tag,
            <span
              key="elapsed"
              data-claim-elapsed
              className="font-normal text-[color-mix(in_srgb,var(--muted-foreground)_60%,var(--foreground))]"
            >
              Editing {elapsed(claim.claimedAt, now)}
            </span>,
          ]}
        />
      </span>
    </span>
  )
}
