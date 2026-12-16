/**
 * Every error code and the exit it maps to. A later row appends a code and
 * never reuses a number for another meaning.
 */
export const EXIT_CODES = {
  internal: 1,
  usage: 2,
  'invalid-name': 2,
  'project-required': 2,
  'session-required': 2,
  'board-not-found': 3,
  'project-not-found': 3,
  'page-not-found': 3,
  'frame-not-found': 3,
  'server-not-running': 3,
  'tokens-not-found': 3,
  'note-not-found': 3,
  'name-taken': 4,
  'layout-invalid': 5,
  'project-file-invalid': 5,
  'board-file-invalid': 5,
  'notes-invalid': 5,
  'lock-timeout': 6,
  // `edit` refusals, each leaving the frame file as it was.
  'invalid-edit': 7,
  'invalid-address': 7,
  'address-mismatch': 7,
  'open-quote': 7,
  'not-text-only': 7,
  'verify-failed': 7,
  'invalid-utf8': 7,
  'stale-address': 7,
  // A token edit made from a project sheet that changed since it was read.
  'stale-tokens': 7,
  'invalid-container': 7,
  // `check` finding anything, with the result in the error's details.
  'check-findings': 8,
  // No capture browser launched, with the install command in the message.
  'browser-not-found': 9,
  // A render that ran and refused what it found, writing nothing.
  'font-missing': 10,
  'fit-unbounded': 10,
  // A fit refused on a frame holding `scroll`, which fixes its height on purpose.
  'fit-scroll': 10,
  'capture-too-large': 10,
  // A hand move or resize refused, writing nothing.
  'frame-locked': 11,
  'stale-layout': 11,
  // A drop into `assets/` that left a file out, or went over the body limit.
  'asset-type-refused': 2,
  'asset-too-large': 2,
  // A note image that is not PNG, JPEG, GIF, or WebP, saving none of the upload.
  'image-type-refused': 2,
  // An undo or redo refused, writing nothing.
  'undo-overtaken': 12,
  'nothing-to-undo': 12,
  // Another live session holds the frame, named in the error's details.
  'frame-claimed': 4,
  'claims-invalid': 5,
  // The board client `serve` would answer with is not built.
  'client-not-built': 3,
  // A starter token sheet refused, since a sheet already reaches the project.
  'tokens-exist': 4,
  // A note asking for a new session where `serve` was started with no command.
  'dispatch-unavailable': 3,
  // The command a note dispatched failed to start, leaving the note as it was.
  'dispatch-failed': 13,
  // A section write naming a section its page does not hold.
  'section-not-found': 3,
  // A hand placement refused, since a positioned parent would move another element.
  'reanchors-descendant': 7,
  // A copy of several frames to the OS clipboard where the server holds no backend for it.
  'clipboard-unsupported': 3,
  // A `frames.json` that does not read as a map of references to board frames.
  'frame-map-invalid': 5,
  // A mapped frame the formatter cannot parse, so a sync lands nothing.
  'format-refused': 10,
  // oxfmt did not load, with the install command in the message.
  'formatter-not-found': 9,
  // `references sync --check` finding a folder that differs, with the drift in the error's details.
  'references-stale': 14,
  // A mapped frame loading a file from its page folder, which a reference folder cannot hold.
  'page-file-load': 10,
  // A render whose image errored or never loaded, the image twin of `font-missing`.
  'image-missing': 10,
  // A timed capture of a frame with no seekable timeline, writing nothing.
  'motion-missing': 10,
  // A filmstrip of a frame whose every animation repeats forever, so no end spaces its moments.
  'motion-unbounded': 10,
  // A phone link asked of a machine with no address on a local network, starting nothing.
  'no-network-address': 3,
  // A kit named that neither the tool ships nor the board saved, or a folder holding no kit.
  'kit-not-found': 3,
  // A kit whose `kit.json` does not read, or that lacks its token sheet.
  'kit-invalid': 5,
  // An image search result or id that is not there to save, writing nothing.
  'result-not-found': 3,
  // No image provider is ready, since no key is set or the one named has none.
  'no-provider': 3,
  // The image source refused or failed a search or a download, with its status in the details.
  'source-failed': 13,
  // An image provider refused or failed a generation, with its status in the details and never the key.
  'provider-failed': 13,
  // A hand write naming a path that is not a file in the project's assets folder.
  'asset-not-found': 3,
  // A rename refused, since a frame it would rewrite is held by another session, named in the details.
  'asset-held': 4,
  // A font under a license a project may not install, named in the details, writing nothing.
  'license-refused': 15,
  // A font named that the project has not installed.
  'font-not-found': 3,
  // A publish into a folder already holding files, with no `--clean`, writing nothing.
  'out-not-empty': 4,
  // A board root holding folders or files that are not a board, writing nothing.
  'root-populated': 16,
  // A component name no custom element may take, writing nothing.
  'invalid-component-name': 2,
  // A component named that the project has no main for.
  'component-not-found': 3,
  // A main the project already holds under that name, writing nothing.
  'component-exists': 4,
  // A main some frame or other main still holds a copy of, named in the details, writing nothing.
  'component-in-use': 4,
  // A home folder the board lacks, or one a publish names with no unarchived project in it, with the held ones in the details.
  'group-not-found': 3,
} as const

export type ErrorCode = keyof typeof EXIT_CODES

export type ErrorDetails = Record<string, unknown>

export class FrameboardError extends Error {
  readonly code: ErrorCode
  readonly details: ErrorDetails
  /** The result a failing verb still returns, printed as `data` beside the error under `--json`. */
  readonly data?: unknown

  constructor(
    code: ErrorCode,
    message: string,
    details: ErrorDetails = {},
    options?: ErrorOptions & { data?: unknown },
  ) {
    super(message, options)
    this.name = 'FrameboardError'
    this.code = code
    this.details = details
    if (options?.data !== undefined) this.data = options.data
  }

  get exitCode(): number {
    return EXIT_CODES[this.code]
  }
}
