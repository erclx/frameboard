import type { RuleDoc } from '@/server/checks/rule'

import type { VerbDoc } from '../commands/docs'
import type { contentFormat } from './content-format'
import { type TopicName, TOPICS } from './topics'

export interface DocsPayload {
  version: string
  verbs: VerbDoc[]
  exitCodes: Readonly<Record<string, number>>
  records: Readonly<Record<string, unknown>>
  contentFormat: ReturnType<typeof contentFormat>
  checks: { rules: RuleDoc[] }
}

const INDENT = '  '

/** Every topic beside its line, which `docs` prints when none is named. */
export function renderTopicList(version: string): string {
  return [
    `frameboard ${version}`,
    '',
    'Topics, each printed by frameboard docs <topic>',
    ...table(TOPICS.map(({ name, about }) => [name, about])),
    '',
    'Run frameboard docs --json for every topic in one JSON document.',
  ].join('\n')
}

/** The human form of one topic: its heading, then its lines. */
export function renderTopic(name: TopicName, docs: DocsPayload): string {
  return RENDERERS[name](docs)
}

// Keyed by every topic, so a new one fails to compile until it has its lines.
const RENDERERS: Record<TopicName, (docs: DocsPayload) => string> = {
  verbs: ({ verbs }) => section('Verbs', verbs.flatMap(verbLines)),
  exitCodes: ({ exitCodes }) =>
    section('Exit codes', table(Object.entries(exitCodes))),
  records: ({ records }) =>
    section('Records', [
      `${INDENT}${Object.keys(records).join(', ')}`,
      `${INDENT}Run frameboard docs records --json for each record's JSON schema.`,
    ]),
  checks: ({ checks }) =>
    section(
      'Check rules',
      checks.rules.map(
        (rule) =>
          `${INDENT}${rule.id}  ${rule.severity}, ${rule.tier}${rule.configKey ? `, on with checks.${rule.configKey}` : ''}. ${rule.description}`,
      ),
    ),
  folders: ({ contentFormat }) => block('Folders', contentFormat.folders),
  names: ({ contentFormat: { names } }) =>
    block('Names', [
      `Match ${names.pattern}, at most ${names.maxLength} characters. Reserved page names: ${names.reservedPageNames.join(', ')}.`,
      names.collision,
    ]),
  frameSizes: ({ contentFormat: { frameSizes, defaultFrameSize } }) => {
    const sizes = Object.entries(frameSizes).map(
      ([name, size]) => `${name} ${size.width} × ${size.height}`,
    )
    return block('Frame sizes', [
      `${sizes.join(', ')}, defaulting to ${defaultFrameSize}`,
    ])
  },
  layout: ({ contentFormat }) => block('Layout', contentFormat.layout),
  present: ({ contentFormat }) => block('Present', contentFormat.present),
  controls: ({ contentFormat }) => block('Controls', contentFormat.controls),
  kits: ({ contentFormat }) => block('Kits', contentFormat.kits),
  components: ({ contentFormat }) =>
    block('Components', contentFormat.components),
  images: ({ contentFormat }) => block('Images', contentFormat.images),
  models: ({ contentFormat }) => block('Models', contentFormat.models),
  assets: ({ contentFormat }) => block('Assets', [contentFormat.assets]),
  look: ({ contentFormat }) => block('Look', contentFormat.look),
}

function section(heading: string, lines: string[]): string {
  return [heading, ...lines].join('\n')
}

/** A section whose lines are prose, each set in under the heading. */
function block(heading: string, lines: string[]): string {
  return section(
    heading,
    lines.map((line) => `${INDENT}${line}`),
  )
}

function verbLines(verb: VerbDoc): string[] {
  const usage = verb.arguments
    .map((argument) =>
      argument.required ? `<${argument.name}>` : `[${argument.name}]`,
    )
    .join(' ')
  return [
    `frameboard ${verb.name}${usage ? ` ${usage}` : ''}  ${verb.description}`,
    ...verb.options.map((option) => {
      const extras = [
        option.choices ? `one of ${option.choices.join(', ')}` : '',
        option.default === undefined
          ? ''
          : `default ${JSON.stringify(option.default)}`,
      ].filter(Boolean)
      return `${INDENT}${option.flags}  ${option.description}${extras.length ? ` (${extras.join(', ')})` : ''}`
    }),
  ]
}

function table(rows: [string, unknown][]): string[] {
  const width = Math.max(...rows.map(([name]) => name.length))
  return rows.map(([name, value]) => `${INDENT}${name.padEnd(width)}  ${value}`)
}
