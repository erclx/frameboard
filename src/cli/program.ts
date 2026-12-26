import { Command, Help, InvalidArgumentError } from 'commander'

import { resolveBoard } from '@/server/board/root'
import { version } from '@/shared/version'

import { resolveClientDir } from './client-dir'
import { registerCapture } from './commands/capture'
import { registerCheck } from './commands/check'
import { registerComponent } from './commands/component'
import { registerDocs } from './commands/docs'
import { registerEdit } from './commands/edit'
import { registerEditing } from './commands/editing'
import { registerFont } from './commands/font'
import { registerFrame } from './commands/frame'
import { registerImage } from './commands/image'
import { registerInbox } from './commands/inbox'
import { registerInspect } from './commands/inspect'
import { registerKit } from './commands/kit'
import { registerList } from './commands/list'
import { registerModel } from './commands/model'
import { registerNotes } from './commands/notes'
import { registerOpen } from './commands/open'
import { registerPage } from './commands/page'
import { registerPreview } from './commands/preview'
import { registerProject } from './commands/project'
import { registerPublish } from './commands/publish'
import { registerReferences } from './commands/references'
import { registerRemove } from './commands/remove'
import { registerSection } from './commands/section'
import { registerSelection } from './commands/selection'
import { registerServe } from './commands/serve'
import { registerServers } from './commands/servers'
import { registerShow } from './commands/show'
import { resolveFacesDir } from './faces-dir'

export interface CliIo {
  stdout: (text: string) => void
  stderr: (text: string) => void
  cwd: string
  /** Opens the board in the operator's browser. */
  openUrl: (url: string) => void
  /** Aborting stops a running `serve`, closing its server and removing its address file. */
  signal?: AbortSignal
  /** The network for a verb reaching outside the machine, the global `fetch` when absent. */
  fetch?: typeof fetch
  /** The environment the machine-wide servers folder resolves from, `process.env` when absent. */
  env?: NodeJS.ProcessEnv
}

/** The flags every verb takes, and `--project` where a project applies. */
export interface CommonOptions {
  json?: boolean
  root?: string
  project?: string
}

/** What a verb hands back: the result `--json` prints, and the line printed without it. */
export interface VerbResult {
  data: unknown
  human: string
}

export interface ProgramContext {
  io: CliIo
  /** Commander's own error text goes nowhere under `--json`, which prints one envelope instead. */
  json: boolean
  clientDir?: string
  facesDir?: string
}

export function parsePort(value: string): number {
  // Number() reads '' as 0 and accepts '1e3' or '0x10', so require plain digits.
  const port = /^\d+$/.test(value) ? Number(value) : Number.NaN
  if (!(port >= 0 && port <= 65535)) {
    throw new InvalidArgumentError('Expected a port between 0 and 65535.')
  }
  return port
}

/** An integer flag parser, refusing anything below `min`. */
export function parseInteger(min: number): (value: string) => number {
  return (value) => {
    const number = /^-?\d+$/.test(value) ? Number(value) : Number.NaN
    if (!Number.isSafeInteger(number) || number < min) {
      throw new InvalidArgumentError(
        min === Number.MIN_SAFE_INTEGER
          ? 'Expected an integer.'
          : `Expected an integer of at least ${min}.`,
      )
    }
    return number
  }
}

/** Adds a verb with `--json` and `--root`, and `--project` when it acts inside a project. */
export function addVerb(
  parent: Command,
  name: string,
  description: string,
  { project = false }: { project?: boolean } = {},
): Command {
  const command = parent
    .command(name)
    .description(description)
    .option('--json', 'print one JSON document on stdout')
    .option(
      '--root <path>',
      'the board folder itself, holding board.json, found from the working folder when absent',
    )
  if (project) {
    command.option(
      '--project <name>',
      "the project, defaulting to the board's only one",
    )
  }
  return command
}

/**
 * Runs a verb and prints its result: one `{ ok, data }` envelope under
 * `--json`, else its human line. A failure throws to `runCli`.
 */
export function act<O extends Pick<CommonOptions, 'json'>>(
  command: Command,
  { io }: ProgramContext,
  run: (args: string[], options: O, command: Command) => Promise<VerbResult>,
): Command {
  return command.action(async (...received: unknown[]) => {
    const self = received.at(-1) as Command
    const options = self.opts<O>()
    const { data, human } = await run(self.args, options, self)
    io.stdout(
      options.json ? `${JSON.stringify({ ok: true, data })}\n` : `${human}\n`,
    )
  })
}

export function boardOf(options: CommonOptions, io: CliIo): Promise<string> {
  return resolveBoard({ root: options.root, cwd: io.cwd })
}

export function createProgram(context: ProgramContext): Command {
  const { io, json } = context
  // Set ahead of the subcommands, which copy these settings when created.
  const program = new Command('frameboard')
    .version(version)
    .description(
      'A local design board that coding agents draw on as plain HTML files',
    )
    .exitOverride()
    // Lets a group with flags, as notes has, keep them from its verbs.
    .enablePositionalOptions()
    .configureOutput({
      writeOut: io.stdout,
      writeErr: (text) => (json ? undefined : io.stderr(text)),
    })
    // Commander leaves a required flag looking like any other in its help.
    .configureHelp({
      optionDescription(option) {
        const description = Help.prototype.optionDescription.call(this, option)
        return option.mandatory ? `${description} (required)` : description
      },
    })

  // Getters, so only the verbs that read a folder pay to resolve it.
  let facesDir: string | undefined
  let clientDir: string | undefined
  const faced = {
    ...context,
    get clientDir(): string {
      return (clientDir ??= resolveClientDir(
        import.meta.url,
        context.clientDir,
      ))
    },
    get facesDir(): string {
      return (facesDir ??= context.facesDir ?? resolveFacesDir())
    },
  }
  registerServe(program, faced)
  registerShow(program, context)
  registerOpen(program, context)
  registerPublish(program, faced)
  registerServers(program, context)
  registerPreview(program, context)
  registerSelection(program, context)
  registerList(program, context)
  registerProject(program, context)
  registerKit(program, context)
  registerComponent(program, faced)
  registerImage(program, context)
  registerModel(program, context)
  registerFont(program, context)
  registerPage(program, context)
  registerSection(program, context)
  registerFrame(program, faced)
  registerEdit(program, context)
  registerRemove(program, context)
  registerCheck(program, context)
  registerNotes(program, context)
  registerInbox(program, context)
  registerEditing(program, context)
  registerCapture(program, faced)
  registerInspect(program, faced)
  registerReferences(program, faced)
  registerDocs(program, context)

  return program
}
