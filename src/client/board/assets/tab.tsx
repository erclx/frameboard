import { type ComponentProps, useRef } from 'react'

import { ComponentsSection } from '@/client/board/components/list'
import { Button } from '@/client/components/ui/button'

import { ActionTooltip } from '../chrome/action-tooltip'
import { FilesView } from './files'
import { openSourcing, type SourcingView } from './open-dialog'
import { SourcingDialog } from './sourcing-dialog'

const BUTTON = 'min-w-0 flex-1 bg-card text-xs dark:bg-card'

type AssetsTabProps = ComponentProps<typeof FilesView> &
  Pick<ComponentProps<typeof SourcingDialog>, 'find' | 'generate'> & {
    /** Reads the project's components, the API in the app. */
    loadComponents?: ComponentProps<typeof ComponentsSection>['load']
  }

/**
 * The left panel's Assets tab, the project's components and then its files,
 * under the buttons opening Find and Generate.
 */
export function AssetsTab({
  find,
  generate,
  loadComponents,
  ...files
}: AssetsTabProps) {
  const buttons = useRef<Partial<Record<SourcingView, HTMLElement | null>>>({})
  const button = (view: SourcingView, label: string, tip: string) => (
    <ActionTooltip label={tip} side="bottom">
      <Button
        ref={(element) => {
          buttons.current[view] = element
        }}
        variant="outline"
        size="sm"
        aria-haspopup="dialog"
        className={BUTTON}
        onClick={() => openSourcing(files.project, view)}
      >
        {label}
      </Button>
    </ActionTooltip>
  )
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 gap-1.5 px-2 pt-1 pb-1">
        {button('find', 'Find…', 'Search free images and models')}
        {button('generate', 'Generate…', 'Make an image or a model')}
      </div>
      <div className="max-h-[45%] shrink-0 overflow-y-auto">
        <ComponentsSection project={files.project} load={loadComponents} />
      </div>
      <div className="min-h-0 flex-1">
        <FilesView {...files} />
      </div>
      <SourcingDialog
        project={files.project}
        find={find}
        generate={generate}
        buttonOf={(view) => buttons.current[view] ?? null}
      />
    </div>
  )
}
