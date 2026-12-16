const REPOSITORY_URL = 'https://github.com/erclx/frameboard'

/** The pages the Help menu opens in the browser. */
export const LINKS = {
  repository: REPOSITORY_URL,
  docs: `${REPOSITORY_URL}/blob/main/docs/index.md`,
  bug: `${REPOSITORY_URL}/issues/new?template=bug.yml`,
  feature: `${REPOSITORY_URL}/issues/new?template=feature.yml`,
} as const

/** A release's page, where its notes and its downloads sit. */
export function releaseUrl(version: string): string {
  return `${REPOSITORY_URL}/releases/tag/v${version}`
}
