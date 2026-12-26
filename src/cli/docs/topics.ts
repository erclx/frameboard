import type { DocsPayload } from './text'

/** One part of the docs `frameboard docs <name>` prints on its own. */
interface Topic {
  /** The key the part sits under in the whole document. */
  name: string
  about: string
  /** The part, at the path it holds in the whole document. */
  part: (docs: DocsPayload) => Partial<DocsPayload> | ContentPart
}

interface ContentPart {
  contentFormat: Partial<DocsPayload['contentFormat']>
}

/**
 * Every topic in the order the list prints. The content format splits by
 * block, since whole it runs past what an agent's shell shows of one command.
 */
export const TOPICS = [
  {
    name: 'verbs',
    about:
      'Every verb with its arguments and flags. Too long to read whole, so take one verb from frameboard <verb> --help.',
    part: ({ verbs }) => ({ verbs }),
  },
  {
    name: 'exitCodes',
    about: 'Every error code and the exit it maps to.',
    part: ({ exitCodes }) => ({ exitCodes }),
  },
  {
    name: 'records',
    about:
      'The name of every record, and under --json its schema. Too long under --json to read whole.',
    part: ({ records }) => ({ records }),
  },
  {
    name: 'checks',
    about: 'Every check rule with its level and the key that turns it on.',
    part: ({ checks }) => ({ checks }),
  },
  {
    name: 'folders',
    about: 'What a board, a project, a page, and a frame are on disk.',
    part: ({ contentFormat: { folders } }) => ({ contentFormat: { folders } }),
  },
  {
    name: 'names',
    about: 'What a name may hold, and which page names are reserved.',
    part: ({ contentFormat: { names } }) => ({ contentFormat: { names } }),
  },
  {
    name: 'frameSizes',
    about: 'Every size name with its width and height, and the default.',
    part: ({ contentFormat: { frameSizes, defaultFrameSize } }) => ({
      contentFormat: { frameSizes, defaultFrameSize },
    }),
  },
  {
    name: 'layout',
    about:
      "A frame's place and size, hugging, scroll, extra widths, devices, and sections.",
    part: ({ contentFormat: { layout } }) => ({ contentFormat: { layout } }),
  },
  {
    name: 'present',
    about: 'Slide transitions, speaker notes, and steps.',
    part: ({ contentFormat: { present } }) => ({ contentFormat: { present } }),
  },
  {
    name: 'controls',
    about: 'Drawn sliders and number inputs that tune an element.',
    part: ({ contentFormat: { controls } }) => ({
      contentFormat: { controls },
    }),
  },
  {
    name: 'kits',
    about: "A kit's files, and how a frame draws with one.",
    part: ({ contentFormat: { kits } }) => ({ contentFormat: { kits } }),
  },
  {
    name: 'components',
    about: 'A component, its copies, and what each copy may change.',
    part: ({ contentFormat: { components } }) => ({
      contentFormat: { components },
    }),
  },
  {
    name: 'images',
    about: 'Finding or generating an image, and the license saved beside it.',
    part: ({ contentFormat: { images } }) => ({ contentFormat: { images } }),
  },
  {
    name: 'models',
    about: 'Showing, staging, finding, and generating a 3D model.',
    part: ({ contentFormat: { models } }) => ({ contentFormat: { models } }),
  },
  {
    name: 'assets',
    about: 'Where the files a frame links may sit.',
    part: ({ contentFormat: { assets } }) => ({ contentFormat: { assets } }),
  },
  {
    name: 'look',
    about: 'Token sheets, fonts, themes, and hidden or locked elements.',
    part: ({ contentFormat: { look } }) => ({ contentFormat: { look } }),
  },
] as const satisfies readonly Topic[]

export type TopicName = (typeof TOPICS)[number]['name']
