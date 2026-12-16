export const REPO_URL = 'https://github.com/erclx/frameboard'
export const DOCS_URL = `${REPO_URL}#readme`
export const DESKTOP_APP_DOCS_URL = `${REPO_URL}#desktop-app`
export const CHANGELOG_URL = `${REPO_URL}/blob/main/CHANGELOG.md`
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`
export const RELEASES_URL = `${REPO_URL}/releases`
export const ISSUES_URL = `${REPO_URL}/issues`

// Each release also uploads its installers under names with no version, so
// these addresses reach the newest one without a change here.
const LATEST_DOWNLOAD_URL = `${RELEASES_URL}/latest/download`
export const INSTALLERS = {
  windowsExe: `${LATEST_DOWNLOAD_URL}/Frameboard-win-x64.exe`,
  macArm64: `${LATEST_DOWNLOAD_URL}/Frameboard-mac-arm64.dmg`,
  macX64: `${LATEST_DOWNLOAD_URL}/Frameboard-mac-x64.dmg`,
  linuxAppImage: `${LATEST_DOWNLOAD_URL}/Frameboard-linux-x86_64.AppImage`,
  linuxDeb: `${LATEST_DOWNLOAD_URL}/Frameboard-linux-amd64.deb`,
} as const

const DOCS_ROOT_URL = `${REPO_URL}/blob/main/docs`
export const HOW_IT_WORKS_DOCS_URL = `${DOCS_ROOT_URL}/how-it-works.md`
export const KITS_DOCS_URL = `${HOW_IT_WORKS_DOCS_URL}#design-kits`

const BOARD_DOCS_URL = `${DOCS_ROOT_URL}/board`
export const BOARD_DOCS_INDEX_URL = `${BOARD_DOCS_URL}/index.md`
export const SLIDES_DOCS_URL = `${BOARD_DOCS_URL}/slides-and-export.md#slides`
export const DEVICES_DOCS_URL = `${BOARD_DOCS_URL}/frames.md#device`
export const PLAY_DOCS_URL = `${BOARD_DOCS_URL}/frames.md#play`
export const MEDIA_DOCS_URL = `${BOARD_DOCS_URL}/elements.md#images-video-and-audio`
export const INSPECTOR_DOCS_URL = `${BOARD_DOCS_URL}/inspector.md`

const AGENT_DOCS_URL = `${DOCS_ROOT_URL}/agents`
export const AGENT_DOCS_INDEX_URL = `${AGENT_DOCS_URL}/index.md`
export const COMMANDS_DOCS_URL = `${AGENT_DOCS_URL}/commands.md`
export const PLUGIN_DOCS_URL = `${AGENT_DOCS_URL}/plugin.md`
