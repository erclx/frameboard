import { TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'

import { MetaParts } from '@/client/board/meta-parts'
import { Button } from '@/client/components/ui/button'
import { toast } from '@/client/components/ui/toast'
import { useLive } from '@/client/live/store'
import { type Structure, structure } from '@/client/live/structure'
import type { Finding } from '@/shared/records/check'

interface FindingsListProps {
  findings: readonly Finding[]
  /** The frame's project, which each card's button turns its rule off for. Absent draws no button. */
  project?: string
  /** The board's structure writes, `structure` outside a test. */
  calls?: Pick<Structure, 'setProjectRule'>
}

/**
 * A frame's findings, each card in a writing tab ending on a button turning
 * its rule off for the project, which the server's recheck then clears.
 */
export function FindingsList({
  findings,
  project,
  calls = structure,
}: FindingsListProps) {
  const canWrite = useLive((state) => state.canWrite)
  const list = useRef<HTMLUListElement>(null)
  const [sending, setSending] = useState<string | null>(null)
  const turnOff = async (rule: string) => {
    if (!project || sending !== null) return
    setSending(rule)
    try {
      await calls.setProjectRule(project, rule, true)
      // Focus waits on the list, since the pressed card leaves with its rule.
      list.current?.focus()
      toast.add({
        title: `Turned off ${rule} in ${project}`,
        description: 'Undo turns it back on',
      })
    } catch (error) {
      toast.add({
        title: `Could not turn off ${rule}`,
        description: error instanceof Error ? error.message : String(error),
        type: 'error',
      })
    } finally {
      setSending(null)
    }
  }
  return (
    <ul ref={list} tabIndex={-1} className="flex flex-col outline-none">
      {findings.map((finding, index) => (
        <li
          // oxlint-disable-next-line react/no-array-index-key -- rule, line, and message can all repeat
          key={`${finding.rule}:${finding.location?.startOffset ?? ''}:${index}`}
          data-severity={finding.severity}
          className="grid grid-cols-[14px_1fr] gap-1.5 rounded-md p-1.5 hover:bg-accent data-[severity=error]:[--h:var(--destructive)] data-[severity=warning]:[--h:var(--note)]"
        >
          <TriangleAlert
            role="img"
            aria-label={finding.severity === 'error' ? 'Error' : 'Warning'}
            className="mt-px size-[11px] text-[var(--h)]"
            strokeWidth={2}
          />
          <div className="min-w-0">
            <p className="text-xs break-words">
              <MetaParts
                muted
                parts={[
                  <span key="rule" className="font-semibold">
                    {finding.rule}
                  </span>,
                  ...whereOf(finding),
                ]}
              />
            </p>
            <p className="mt-0.5 text-[11px] break-words text-muted-foreground">
              {finding.message}
            </p>
            {project && canWrite ? (
              <Button
                variant="secondary"
                size="xs"
                // The rule tells the cards' buttons apart.
                aria-label={`Turn off in ${project}, ${finding.rule}`}
                disabled={sending !== null}
                onClick={() => void turnOff(finding.rule)}
                className="mt-1.5 max-w-full text-[11px]"
              >
                <span className="truncate">Turn off in {project}</span>
              </Button>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  )
}

/** Where a finding sits, as one part or none. */
function whereOf(finding: Finding): string[] {
  const file = otherFile(finding)
  const line = finding.location ? `line ${finding.location.line}` : null
  const where = [file, line].filter(Boolean).join(', ')
  return where ? [where] : []
}

/**
 * The finding's path under its project, such as `assets/site.css`, when it
 * sits in a file the frame links rather than the frame's own.
 */
function otherFile(finding: Finding): string | null {
  if (finding.frame === null || finding.path === `${finding.frame}.html`) {
    return null
  }
  const project = `${finding.frame.split('/')[0]}/`
  return finding.path.startsWith(project)
    ? finding.path.slice(project.length)
    : finding.path
}
