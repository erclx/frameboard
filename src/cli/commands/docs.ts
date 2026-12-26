import { Argument, type Command } from 'commander'
import { z } from 'zod'

import { RULES } from '@/server/checks/run'
import { EXIT_CODES } from '@/shared/errors'
import { RECORDS } from '@/shared/records/index'
import { version } from '@/shared/version'

import { contentFormat } from '../docs/content-format'
import { type DocsPayload, renderTopic, renderTopicList } from '../docs/text'
import { TOPICS } from '../docs/topics'
import {
  act,
  addVerb,
  type CommonOptions,
  type ProgramContext,
} from '../program'

export interface VerbDoc {
  name: string
  description: string
  arguments: { name: string; required: boolean; description: string }[]
  options: {
    flags: string
    description: string
    required: boolean
    default?: unknown
    choices?: readonly string[]
  }[]
}

export function registerDocs(program: Command, context: ProgramContext): void {
  act<CommonOptions>(
    addVerb(
      program,
      'docs',
      'List the topics of the docs, print one topic, or print every topic under --json',
    ).addArgument(
      new Argument('[topic]', 'the one part to print').choices(
        TOPICS.map(({ name }) => name),
      ),
    ),
    context,
    async ([name]) => {
      const data: DocsPayload = {
        version,
        verbs: describeVerbs(program),
        exitCodes: EXIT_CODES,
        records: Object.fromEntries(
          Object.entries(RECORDS).map(([name, schema]) => [
            name,
            z.toJSONSchema(schema, { io: 'input' }),
          ]),
        ),
        contentFormat: contentFormat(),
        checks: { rules: RULES },
      }
      const topic = TOPICS.find((each) => each.name === name)
      return topic
        ? { data: topic.part(data), human: renderTopic(topic.name, data) }
        : { data, human: renderTopicList(version) }
    },
  )
}

/** Every runnable verb under `program`, read off the commander tree the CLI parses with. */
export function describeVerbs(program: Command, prefix = ''): VerbDoc[] {
  return program.commands.flatMap((command) => {
    const name = `${prefix}${command.name()}`
    const verbs = describeVerbs(command, `${name} `)
    // A group with flags runs on its own, as notes does, unlike a plain group.
    if (command.commands.length > 0 && command.options.length === 0) {
      return verbs
    }
    return [
      {
        name,
        description: command.description(),
        arguments: command.registeredArguments.map((argument) => ({
          name: argument.name(),
          required: argument.required,
          description: argument.description,
        })),
        options: command.options.map((option) => ({
          flags: option.flags,
          description: option.description,
          required: option.mandatory,
          ...(option.defaultValue === undefined
            ? {}
            : { default: option.defaultValue as unknown }),
          ...(option.argChoices ? { choices: option.argChoices } : {}),
        })),
      },
      ...verbs,
    ]
  })
}
