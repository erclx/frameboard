import { LOCK_SUFFIX, TEMP_SUFFIX } from '@/server/board/json-record'
import {
  DEFAULT_BOARD_FOLDER,
  START_PAGE,
  START_PROJECT,
} from '@/server/board/root'
import {
  ASSETS_FOLDER,
  BOARD_FILE,
  FRAME_EXTENSION,
  LAYOUT_FILE,
  PROJECT_FILE,
} from '@/server/board/scan'
import { MODEL_LOADS } from '@/server/checks/links'
import { VIEWER_SCRIPT } from '@/server/edit/insert'
import { FONT_RECORD } from '@/server/fonts/installed'
import { shippedViewerPath } from '@/server/models/viewer'
import { NOTES_FOLDER } from '@/server/notes/images'
import { NOTES_FILE } from '@/server/notes/store'
import {
  DEFAULT_WEIGHTS,
  FONTSOURCE_SOURCE,
} from '@/server/sourcing/fontsource'
import { PROVIDERS } from '@/server/sourcing/generate'
import { COMFYUI_URL_ENV } from '@/server/sourcing/generate-model'
import {
  CREDITED_LICENSES,
  DEFAULT_LICENSES,
  PAGE_SIZE,
} from '@/server/sourcing/openverse'
import {
  DEFAULT_MODEL_SIZE,
  POLYHAVEN_SOURCE,
  RESULT_LIMIT,
} from '@/server/sourcing/polyhaven'
import { DOWNLOAD_LIMIT } from '@/server/sourcing/save'
import { FOREIGN_MODELS } from '@/shared/asset-kinds'
import { BINDS_ATTRIBUTE, UNIT_ATTRIBUTE } from '@/shared/bindings'
import { ADDRESS_FILE, RUN_FOLDER, TOKEN_FILE } from '@/shared/board-files'
import { COMPONENTS_FOLDER } from '@/shared/components'
import {
  LOCKED_ATTRIBUTE,
  SHOWN_DISPLAY_ATTRIBUTE,
  UNRENDERED_TAGS,
} from '@/shared/element-marks'
import { FACES } from '@/shared/faces'
import {
  FONT_CATEGORIES,
  FONT_LICENSE_TEXT,
  FONT_LICENSES,
  FONT_SHEET,
  FONTS_FOLDER,
} from '@/shared/fonts'
import {
  BEZELS,
  BUTTON_DEPTH,
  POSE_SIZES,
  sideInset,
  STATUS_BAR,
  TABLET_BUTTON_DEPTH,
} from '@/shared/frame-device'
import {
  DEFAULT_FRAME_SIZE,
  FRAME_GAP,
  FRAME_SIZE_NAMES,
  FRAME_SIZES,
  frameSizeOf,
} from '@/shared/frame-sizes'
import {
  KIT_ASSETS,
  KIT_FILE,
  KIT_NOTE,
  KIT_PAGE,
  KIT_SHEET,
  KITS_FOLDER,
  NO_KIT_WORD,
  PROJECT_KITS,
  SHIPPED_KITS,
} from '@/shared/kits'
import { VIEWER_FILE, VIEWER_TAG } from '@/shared/model-viewer'
import {
  NAME_MAX_LENGTH,
  NAME_PATTERN,
  RESERVED_PAGE_NAMES,
} from '@/shared/names'
import {
  DEFAULT_TRANSITION_MS,
  DIRECTED,
  DIRECTIONS,
  STEP_ATTRIBUTES,
  STEP_DELAY_MS,
  STEP_DURATION_MS,
  STEP_EFFECTS,
  STEP_MS,
  STEP_STARTS,
  TRANSITION_FILE_EXTENSION,
  TRANSITION_MS,
  TRANSITIONS,
  TRANSITIONS_FOLDER,
} from '@/shared/present-transition'
import { SPEAKER_NOTES_MAX } from '@/shared/records/board'
import { LICENSE_FILE_SUFFIX, MODEL_SIZES } from '@/shared/records/sourcing'
import { LOOK_MARKER } from '@/shared/theme'

/** The content format `docs` prints, built from the constants the verbs run on. */
export function contentFormat() {
  return {
    folders: [
      `A board folder holds ${BOARD_FILE}. Without --root, a verb walks up from the working folder to the first folder holding ${BOARD_FILE} or ${DEFAULT_BOARD_FOLDER}/${BOARD_FILE}, stopping after the first folder holding .git.`,
      `A project is any folder in the board whose name does not open with a dot. Its ${PROJECT_FILE} lists page names in display order, and pages it does not list follow by name.`,
      `A page is any folder in a project except ${ASSETS_FOLDER}/ and dot-named ones. Its ${LAYOUT_FILE} holds each frame's box, stacking order, and flags.`,
      `A frame is any *${FRAME_EXTENSION} file directly in a page, named by its stem.`,
      `A page's notes sit in its ${NOTES_FILE}, never in a frame. A note pins to a frame or to one element by index and the frame file's hash, and reads at the frame once the file changes. Read them with notes, answer with notes reply, and close them with notes done. A note's images sit in its page's ${NOTES_FOLDER}/ folder, and its images field lists them relative to the page.`,
      `serve reuses a board the walk finds, and otherwise creates ${DEFAULT_BOARD_FOLDER}/ in the working folder with project ${START_PROJECT} and empty page ${START_PAGE}, and records its address in ${RUN_FOLDER}/${ADDRESS_FILE}.`,
      `Dot-named folders, *${LOCK_SUFFIX} files, and *${TEMP_SUFFIX} files belong to Frameboard and are never content.`,
    ],
    names: {
      pattern: NAME_PATTERN.source,
      maxLength: NAME_MAX_LENGTH,
      reservedPageNames: [...RESERVED_PAGE_NAMES],
      collision:
        'Two names collide when they match case-insensitively. A verb choosing a name itself takes the first free -2, -3, and onward.',
    },
    frameSizes: Object.fromEntries(
      FRAME_SIZE_NAMES.map((name) => [name, frameSizeOf(name)]),
    ),
    defaultFrameSize: DEFAULT_FRAME_SIZE,
    layout: [
      'x and y are integers, width and height integers of at least 1, and order an integer of at least 0, where a higher order draws on top.',
      'hidden, locked, hugWidth, hugHeight, and scroll read as false when absent, and an axis whose hug flag is false holds the size its entry states.',
      `scroll marks a frame that holds a fixed screen height and scrolls past it, such as a page with a sticky section. It fixes both axes, so either hug flag beside it reads as false, frame fit refuses it, and serve never measures it. frame add --scroll sets it, taking the height given or else the preset height of the width (${FRAME_SIZES.desktop.height} px at ${FRAME_SIZES.desktop.width}). frame resize --scroll sets it on a placed frame, dropping a hugging height to that preset height unless a height is given and keeping a fixed height as it stands, so resize a frame fixed past a screen with --height too. frame resize --no-scroll clears it, keeping the box.`,
      `widths lists the extra widths one frame file also shows at, as { width, height } objects, each drawn ${FRAME_GAP} px past the last, or past its device's body, in a row beside the frame at its y, so a responsive page is one file rather than a copy per width. Each width follows the frame's own height mode: it hugs its content at that width while hugHeight is on, and otherwise holds its height, the preset height of its width when first set and on frame resize --scroll. A value of any other shape reads as none. frame add --widths 834,390 and frame resize --widths set it, refusing a repeated width, the frame's own width, or a frame hugging its width, and frame resize --no-widths clears it. capture writes <frame>@<width>.<theme>.png beside <frame>.<theme>.png, check reports a browser finding at a linked width with that width and prints it as <path>@<width>, and a frames.json value of <project>/<page>/<frame>@<width> syncs that width's images.`,
      `showDevice true has the board draw the frame inside the device its width names: a phone from 320 to 479 px wide, a tablet from 480 to 1023, and a laptop from 1024 up, with none under 320. The phone's body stands ${BEZELS.phone.border} px past the box on every side, with side buttons ${BUTTON_DEPTH} px past that, and the tablet's ${BEZELS.tablet.border}, with a power button and two volume buttons ${TABLET_BUTTON_DEPTH} px past that, and the laptop's lid ${BEZELS.laptop.border} px past its top and sides, with a chin and a wider base below. A resize redraws the body with no write, and list reports the device the width names as device, absent when off or under 320. It never changes the frame file, its size, or its box. frame add, frame duplicate, and a paste place a frame beside another with its own body, a laptop's base included, ${FRAME_GAP} px past the other's body. A frame given --x keeps that x, a frame landing in a reserved box keeps that box, which left room for a device only where its name gave one, and a placed frame stays where it stands when its device turns on. Each linked width draws inside the device its own width names, bare under 320 and whenever the frame's device is off, and capture --composite draws the body of every frame and linked width showing one. Any other value of showDevice reads as off and is kept on write. A device string from before showDevice reads as on, and the entry's next write replaces it with showDevice. frame add --device on and frame device <frame-ref> <on|off> set it, taking phone and tablet as on and none as off.`,
      `While a phone shows, the board draws a status bar over the top ${STATUS_BAR.height} px of the frame's box, in the page's own fill and text color, and the page starts under it: a frame ${FRAME_SIZES.phone.width} by ${FRAME_SIZES.phone.height} shows a page ${FRAME_SIZES.phone.width} by ${FRAME_SIZES.phone.height - STATUS_BAR.height}. The box in layout.json keeps the screen's size, and the frame file gains no padding. A hugging height measures the page and stores it plus the bar, frame fit does the same, and capture, check, inspect, and present each read the page under the bar. An export draws the bar only with its device included, and lays the page out at the whole box without it. A linked width that names a phone starts its page under a bar the same way, and a hugging one stores its page plus the bar. With the device off, or on any other device, the page is the whole box.`,
      "showOverflow true has the board paint each element past the frame's edge as a still picture at its place, the first twenty in document order, and absent clips. A shadow or text past the element's own box is cut, and a frame that scrolls or shows its device clips either way. It changes what the board draws in Edit alone: capture, export, and present still cut at the box, and check still reports clipped. list --json gives it while true, any other value reads as clipped and is kept on write, and the developer sets it with the inspector's Clip content switch.",
      `island wide has a phone draw its wide island, the one a call or a timer shows, and absent draws the compact one. It is kept while the device is off and reads as compact on any other device. Any other value reads as compact and is kept on write. frame device <frame-ref> --island wide sets it, --island compact clears it, and both refuse a frame whose width names no phone or that names the foldable.`,
      `turn left or right turns a phone, a tablet, or a foldable a quarter, with the island on the left side for left and the right for right, and absent stands it upright. A phone's or a tablet's first turn keeps the box's upright width and height in upright, and the upright width still picks the device, so a turned phone reads as a phone however wide its box. A fixed or scroll box swaps its sides, and a hugging one takes the reference height of its upright width, ${FRAME_SIZES.phone.height} px for a phone, and hugs its height at that width. A turned phone draws no status bar and insets its page ${STATUS_BAR.height} px from each short side instead, with both strips in the page's own fill so the island stands over no content, and its buttons stand on its long edges: an ${FRAME_SIZES.phone.height} by ${FRAME_SIZES.phone.width} turned box shows a page ${FRAME_SIZES.phone.height - 2 * STATUS_BAR.height} by ${FRAME_SIZES.phone.width}, and a hugging one hugs at that page width. list reports turn while the frame is turned, shown or not, and never upright. Turning upright restores the kept size, even after a hand resize of the turned box. A turned foldable keeps no upright, since its pose gives its screen: its box is that screen with the sides swapped, ${POSE_SIZES.closed.height} by ${POSE_SIZES.closed.width} closed and ${POSE_SIZES.open.height} by ${POSE_SIZES.open.width} half or open, its island sits where the quarter turn puts it, its fold runs across the screen, and its page insets ${sideInset('foldable', 'left')} px from each side edge in the page's own fill as a turned phone's does, so a turned closed box shows a page ${POSE_SIZES.closed.height - 2 * sideInset('foldable', 'left')} by ${POSE_SIZES.closed.width}. A fold keeps the turn and takes the new pose's swapped screen, upright restores the pose's screen, and --no-foldable stands it upright at that screen. frame device <frame-ref> --turn <upright|left|right> sets it, writing the layout entry alone, and a quarter turn refuses a laptop, a frame showing no device, and a frame holding extra widths, each with usage. A turned frame refuses new extra widths, and naming a turned phone or tablet the foldable stands it upright first. A phone's or a tablet's turn with no readable upright, or a value no reader knows, reads as upright.`,
      `foldable true has the frame name the foldable device over the one its width picks, and pose folds it: closed is the cover screen at ${POSE_SIZES.closed.width} by ${POSE_SIZES.closed.height}, and half and open are the inner screen at ${POSE_SIZES.open.width} by ${POSE_SIZES.open.height}, half shading the fold. Naming a foldable or setting a pose sets the box's width and height to that screen and turns both hug flags off, and writes the layout entry alone, never the frame file, so one file shows every pose and its content reflows as on the device. The body stands ${BEZELS.foldable.border} px past the box on every side. A newly named foldable starts in the pose nearest its width, closed up to 678 px wide and open past it. list reports device as foldable while it shows, and pose on every frame naming one, shown or not. With showDevice off the box keeps its pose's size and no body draws. A foldable draws no linked width and refuses a new one, and widths its entry held from before stay in the file undrawn, draw again once --no-foldable un-names it, and clear on frame resize --no-widths. Any other value of foldable reads as width-picked, a pose no reader knows reads as closed, and both are kept on write. An older Frameboard rewriting the entry may drop both keys, leaving a width-picked frame at the pose's size. frame device <frame-ref> --foldable names it and shows it, --pose <closed|half|open> folds it, and --no-foldable hands the pick back to the width at the size it stands.`,
      `An axis that hugs takes its size from the frame's content: a running serve measures it after each write to the frame file and when frame add places a file already written, its width at most ${FRAME_SIZES.desktop.width} px, and writes width and height alone, never a flag. Content sized off the viewport keeps the box it has.`,
      'frame add with no size hugs both axes, --size or --width fixes the width and hugs the height, and --height fixes the height alone, its box standing in until serve measures. With no --size, --width, or --height, no reserved box, and no entry left in layout.json by a missing file, frame add takes a name ending in -<px>, such as overview-390, as --width 390 with showDevice on, where <px> is the width of a size in frameSizes, and any other ending hugs both axes. editing --new with no size flag reads the name the same way, and frame add into that reserved box keeps its width and device. frame resize and a hand resize fix each axis they set, and frame fit sets the height and turns hugHeight on.',
      'Frames sort by order, then name, and a write that changes order renumbers the page from 0.',
      `A frame file with no entry is unplaced: it reads at desktop size, y 0, ${FRAME_GAP} px past the right edge of every frame placed before it in name order. frame add places it ${FRAME_GAP} px past the placed frames alone, so the first unplaced file keeps that box and any later one moves left.`,
      'An entry with no frame file beside it is ignored on read and kept on write.',
      `A ${LAYOUT_FILE} that does not parse is reported by list and refused by every verb writing that page, never overwritten.`,
      `Moving or resizing a frame writes ${LAYOUT_FILE} alone and never the frame file.`,
      "sections, when present, maps a section name to its x, y, width, height, and order. A frame belongs to the topmost section holding its center, left and top edges inside, and is never listed in it, so list --json names each section's frames and an agent moving a frame out of the box takes it out of the section. A section entry may hold tone, one of picked, current, or muted, which the board writes ahead of the name on the strip above the section's top edge, filling it to match: picked for a design round's pick, current for the one under work, and muted for one set aside, which also dims the frames it holds. Absent leaves the strip plain, holding the name alone, and any other value reads as none and is kept on write. A tone never changes which frames a section holds. section add <page-ref> writes one at --x, --y, --width, and --height, or with --around <frames...> wraps those frames as the board's Wrap in section does, taking --name and --tone. section rename, section delete, and section tone <page-ref> <section> <picked|current|muted|none> change one, none removing the key, and each writes only layout.json. The developer also draws, wraps, renames, and deletes sections by hand on the board.",
    ],
    present: [
      `A page's slide transition sits on the present key of its ${LAYOUT_FILE} as { transition: { name, direction, ms } }, and a frame's entry may hold its own transition, which wins as that slide arrives. name is one of ${TRANSITIONS.join(', ')}, or one of the project's own. direction is one of ${DIRECTIONS.join(', ')}, taken by ${DIRECTED.join(' and ')} alone and defaulting to left. ms runs ${TRANSITION_MS.min} to ${TRANSITION_MS.max}, a frame's taking its page's when absent and the page's defaulting to ${DEFAULT_TRANSITION_MS}. Any other value reads as none and is kept on write. The board draws a transition itself and never writes it into a frame file.`,
      `A project adds its own transition as a stylesheet at ${ASSETS_FOLDER}/${TRANSITIONS_FOLDER}/<name>${TRANSITION_FILE_EXTENSION}, set by <name> as a built-in is. The name is lowercase kebab case and never a built-in name, none, or page. The file holds @keyframes enter, which the arriving slide plays, optionally @keyframes leave, which the leaving slide plays or else holds still, and nothing else: no other rule or at-rule, and no url(), quoted string, or backslash escape in a value. The board plays those two keyframes over the transition's ms and never loads the file itself. It takes --ms and no direction, so a second file covers a second direction. A file breaking any of this is refused whole, reported by check and the write hook as transition-file, left out of list --json's transitions on its project, and a page or frame naming it cuts. Turning transition-file off silences the finding and the file stays refused.`,
      `A frame's entry may hold speakerNotes, what the presenter means to say over the slide: plain text up to ${SPEAKER_NOTES_MAX} characters with its line breaks kept and no markup read. It lives on the entry alone and never enters the frame file, so a rewrite of the file keeps it, and a duplicate or a move to another page carries it. list --json reports it on the frame, absent when it holds none, and any value other than text reads as none and is kept on write. frame speaker-notes <frame-ref> prints it, frame speaker-notes <frame-ref> <text> sets it, refusing usage past the limit rather than cutting it, and --clear or blank text removes it. The board shows it in a strip under each slide while the Slides tab's Notes button shows notes, and the presenter view's window shows it beside the slide, while the slide the audience sees never does.`,
      "page transition <page-ref> <name> sets the page's, and none clears it so slides cut. frame transition <frame-ref> <name> sets a frame's, and page clears it so the frame takes its page's. Both take --ms and --direction, refuse usage on a name that is neither built in nor the project's own with the known names in the error's details, and write only layout.json.",
      `A step is an element present mode holds back until a press reveals it, marked by attributes on that element and nothing else. ${STEP_ATTRIBUTES.step}="<n>" is a positive integer, and steps show in number order with equal numbers together and gaps closed. ${STEP_ATTRIBUTES.effect} is one of ${STEP_EFFECTS.join(', ')}, defaulting to appear. ${STEP_ATTRIBUTES.start} is one of ${STEP_STARTS.join(', ')}, defaulting to click, where with shows the step beside the one before it and after shows it once that one finishes. Set them with edit --attr. Edit, Play, capture, and an exported PNG show every step.`,
      `A step may hold its own time in whole milliseconds. ${STEP_ATTRIBUTES.duration} is how long its entrance runs, ${STEP_DURATION_MS.min} to ${STEP_DURATION_MS.max}, defaulting to ${STEP_MS}, and appear runs none of it. ${STEP_ATTRIBUTES.delay} is how long it waits first, ${STEP_DELAY_MS.min} to ${STEP_DELAY_MS.max}, defaulting to 0. A click step counts its delay from the press, a with step, or one sharing a number, from where the step before it counts its own, and an after step from the end of the step before it, that step's delay included. ${STEP_ATTRIBUTES.play}, present with any value on a video or a ${VIEWER_TAG} step, starts its clip from the start as the step appears to the audience, rests it while hidden, and starts nothing in Edit, Play, capture, or the presenter view. A value out of range or not a whole number reads as the default. Under reduced motion every step appears at once, a model's clip stays at rest, and a video still plays.`,
    ],
    controls: [
      `A control is an ordinary range or number input in a frame carrying ${BINDS_ATTRIBUTE}="<selector> <--property>" and ${UNIT_ATTRIBUTE}="<unit>". The selector names the element it tunes and may hold spaces, the last word is a custom property the target's own CSS reads through var(), and the unit follows the control's value, so a value of 130 under ${UNIT_ATTRIBUTE}="%" sets 130%. The frame holds no script for it.`,
      "In Play, moving a control sets its property inline on the target at once and writes nothing. Keep values writes each moved control's value attribute and one style attribute per target holding its properties, as one undo step. Reset, or leaving the frame or Play without keeping, puts the file's values back.",
      'An export, a thumbnail, a presented slide, and the phone link hide every control, a label holding one, and a container holding only controls and their labels. The canvas and capture show them, but for capture --section, which draws the image Copy as PNG makes.',
      `check reports binding-target at warning when a ${BINDS_ATTRIBUTE} misses its selector or property, sets a property that is not custom, or matches no element, as after a rewrite renames the target's id.`,
    ],
    kits: [
      `A kit is a folder of plain files: ${KIT_FILE} naming it, ${TOKEN_FILE} with a light and a dark block, ${KIT_SHEET} of component styles, ${KIT_NOTE} saying what to reach for, and a ${KIT_PAGE} page of sample frames. The tool ships ${SHIPPED_KITS.join(', ')}, and a board keeps the kits saved from its projects in ${KITS_FOLDER}/.`,
      `kit add copies the kit's folder into the project's ${ASSETS_FOLDER}/${PROJECT_KITS}/<kit>/ and writes no token sheet and no page, so a project holds several kits beside its own look. It refuses name-taken where the project already holds a kit by that name. kit add --replace puts the copy in place of that kit instead, dropping the old files and any edit made to them, answering replaced true, and every frame naming it keeps its kit. Where the project holds none, it adds the kit. kit remove deletes that folder and clears the kit from every frame naming it, refusing kit-not-found for a kit the project lacks. kit save refuses name-taken for a name a shipped or saved kit holds, and tokens-not-found for a project no sheet reaches.`,
      `A frame draws with a kit only where its ${LAYOUT_FILE} entry names one under kit. frame kit <frame-ref> <kit> sets it and frame kit <frame-ref> ${NO_KIT_WORD} clears it, each writing ${LAYOUT_FILE} alone, and it refuses kit-not-found for a kit the project lacks. The frame file never names the kit, so rewriting the frame keeps it. list --json answers kit on each frame naming one and kits on each project, with every kit's name, title, frameCount, and modifiers.`,
      `The server imports ${ASSETS_FOLDER}/${PROJECT_KITS}/<kit>/${TOKEN_FILE} then ${KIT_SHEET} into a frame naming that kit, after the project sheet, and check reads the same sheets. A plain frame beside it loads neither, and a frame naming a kit whose folder is gone loads none and keeps the name. Read ${ASSETS_FOLDER}/${PROJECT_KITS}/<kit>/${KIT_NOTE} and the sample frames under its ${KIT_PAGE}/ folder before drawing a frame that names it.`,
      `A project holding ${ASSETS_FOLDER}/${KIT_ASSETS}/${KIT_FILE} took its kit before a frame could name one, and every frame in it still loads ${ASSETS_FOLDER}/${KIT_ASSETS}/${KIT_SHEET} after the project sheet. An ${ASSETS_FOLDER}/${KIT_ASSETS}/ holding no ${KIT_FILE} is loaded into no frame, so a frame using it links it itself.`,
      `A ${KIT_FILE} may list modifiers, each naming a class, the class an element carries to take it under on, and a label, as in { "class": "kit-primary", "on": "kit-button", "label": "Primary" }. Both classes start with kit-. In a frame naming the kit, the inspector shows a chip per modifier on an element carrying its on class, and a chip adds or drops that one class in the file. A list that breaks this refuses kit-invalid on kit add, and reads as empty in a kit the project already holds.`,
    ],
    components: [
      `A component is a main file at ${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/<name>.html, its name a custom element's, lowercase with at least one hyphen such as fb-button, and never ${VIEWER_TAG}. Each copy draws the main's head <style> blocks and its body in its own shadow root, so the main's styles reach only its copies, a frame's styles never reach inside one, and tokens still do. A relative link in the main resolves against ${ASSETS_FOLDER}/${COMPONENTS_FOLDER}/.`,
      `A copy is the tag alone in any frame of the project, such as <fb-button>Save</fb-button>, and the frame never holds the main's markup. Write variants as :host([variant="primary"]) rules in the main and set variant on the copy, let the copy's text fill the main's <slot>, and style a named part from the frame with ::part(). The board writes a developer's override of one copy's part as #<id>::part(<part>) in the frame's <style>, giving the copy an id where it has none, so read that rule as theirs and keep both. An edit to the main redraws every copy, and a frame opened outside Frameboard draws each copy's text alone.`,
      `component add <frame-ref> --index --hash --name lifts an element and the frame's own rules reaching it into a new main, reading both themes, linking each kit sheet reaching it, and rewriting an ungated outside ancestor to :host, and swaps the element for a copy, answering as dropped each selector only an outside element reached or an outside theme or state gated. component list answers each component with the frames and components holding a copy, marking a tag those hold with no main as orphaned, and component remove refuses component-in-use while any does, unless --force. check reads each main a frame draws as the frame's own file, so a main's missing file, network load, or board route is reported on the frame at the main's path.`,
    ],
    images: [
      `image find searches Openverse under ${DEFAULT_LICENSES.join(', ')} alone, and --credited widens it to ${CREDITED_LICENSES.join(', ')}. It lists up to ${PAGE_SIZE} results numbered from 1 and writes nothing. --save <number> runs the search again and saves that result, and --save <id> saves the Openverse image with that id with no search, refusing result-not-found for an id under a license the flags do not allow. Openverse allows an address 200 anonymous requests a day, so save by id.`,
      `image generate runs on the provider --provider names, else the first whose key is set, in the order ${PROVIDERS.map((each) => `${each.name} (${each.model}, ${each.keyEnv})`).join(', ')}. A key set to an empty string reads as unset. comfyui's key is the address of a ComfyUI server the developer runs, charging nothing, and it runs the bundled FLUX.2 klein 4B workflow, or with --workflow <file> a workflow exported from ComfyUI in the API format, its {{prompt}} filled with the prompt and any {{width}}, {{height}}, and {{seed}} with typed numbers. --image <picture> generates from one PNG, JPEG, WebP, or GIF as well as the prompt, keeping its scene while the prompt says what changes. The picture is read from here, the project's folder, or its ${ASSETS_FOLDER}/, uploaded to that server, and run through a second bundled workflow on the same model files, or through --workflow <file> with its {{image}} filled with the uploaded picture's name. The size stays 1024 by 1024 unless --width and --height name one, whatever the picture's own is. --workflow and --image each run on comfyui alone. Before any request, usage refuses either beside another --provider, a workflow holding no {{prompt}}, one holding no {{image}} beside --image, one holding {{image}} without it, and an --image naming no file or no picture. Each local run draws a new seed, which the license file records with the workflow named and the picture: its ${ASSETS_FOLDER}/ path and its own license's origin and license name for a project asset, its file name alone otherwise. priceUsd is the estimate before the call, and --dry-run answers it with saved null and makes no request. Without --dry-run the call spends on that key at once, since no verb prompts. No ready provider refuses no-provider with the keys in the details, and a failed call refuses provider-failed with the provider's status and never the key.`,
      `A saved image lands in the project's ${ASSETS_FOLDER}/ under the --name stem, else the query or prompt as a lowercase dashed name, taking the first free -2, -3, and onward. Its license file lands beside it as <file>${LICENSE_FILE_SUFFIX}, the licenseFile record, saying where it came from. A download is held whole, at most ${DOWNLOAD_LIMIT / 1024 / 1024} MiB, before anything is written, so a failed one leaves no file, and the Assets tab never draws a license file as its own tile.`,
      "image doctor reports the GPU nvidia-smi names, whether a ComfyUI server answers at FRAMEBOARD_COMFYUI_URL or the default address with its version, the model files each bundled workflow loads that server lacks, each tagged for image or model to name the verb it serves, and each key as set or unset, never its value. setup lists the commands that would get the machine running both image generate and model generate locally, empty when it already can, so a missing model file leaves image generate working when every image file is present. torch comes from the CUDA index only where nvidia-smi names a GPU, and the start command reserves a tenth of that GPU's memory with --reserve-vram. It installs and spends nothing, so the developer runs each step.",
      'image free asks that ComfyUI server to unload its models and free their memory, which the model holds between runs so the next one starts warm. Run it once a batch of generations ends, and the next generate loads the model again.',
      `A frame links a saved image as ../${ASSETS_FOLDER}/<path>, never by its web address, since a frame loads nothing over the network.`,
    ],
    models: [
      `A frame shows a 3D model through one <${VIEWER_TAG} src="../${ASSETS_FOLDER}/<file>.glb" alt=""> element, sized by its own width and height as an image is. It reads .glb and .gltf alone, and a .gltf carries its buffers and images inside itself. A drop refuses ${FOREIGN_MODELS.join(', ')}, so export any of those from Blender through File, Export, glTF 2.0 as a glTF Binary (.glb).`,
      `The element draws only in a frame whose head loads the viewer, as ${VIEWER_SCRIPT}. Placing a model on the board copies ${VIEWER_FILE} into the project's ${ASSETS_FOLDER}/ once and adds that tag to a head loading no viewer, and removing the last model leaves both. The file ships with the tool at ${shippedViewerPath()}, so copy it to the project's ${ASSETS_FOLDER}/${VIEWER_FILE} before writing the element in a project that holds none. A frame loads nothing over the network, so never link the viewer from a CDN.`,
      `Every staging control is an attribute on the element, set with edit --attr. camera-orbit="<theta>deg <phi>deg <radius>" places the camera, across and then down from the top, and defaults to 0deg 75deg auto. The viewer holds the camera inside max-camera-orbit, so state both once the radius passes the model's own framing, as camera-orbit="30deg 70deg 6m" max-camera-orbit="auto auto 6m". orientation="<roll>deg <pitch>deg <yaw>deg" turns the model itself, scale="<x> <y> <z>" sizes it per axis, camera-target="<x> <y> <z>" moves it in its scene by the point the camera looks at, a lower z standing it nearer, animation-name picks one of its clips, and autoplay starts it. The board's Transform and Camera sections and its handles write these same attributes, the angle as both orbit attributes in one undo step, and a double-click on a selected model turns the camera by drag.`,
      `A load frames the camera around the scaled model, so a scale alone draws the model at its first size and a depth alone changes its view. A size or a depth set on the board therefore holds the camera where it stood, writing the distance into camera-orbit and max-camera-orbit, min-camera-orbit="auto auto 0m" where the model grows past the viewer's own minimum, and field-of-view where the framing would widen it, with max-field-of-view beside one past 30deg. A limit the file states itself stays as it is. State the same ones when sizing a model by hand, and leave them in place on an unrelated edit, since dropping one moves the camera. The board drops them once scale and depth are back at rest.`,
      `check reports missing-file at error for a ${VIEWER_TAG} whose ${MODEL_LOADS.join(', ')} names no file, as it does for the viewer script. capture waits for each model to draw inside the frame's load budget and holds its clip at the start, and --at seeks every clip to that moment, so two captures match. A model that fails to load, or is still loading when the budget ends, never refuses: the image lists it under models with state error or pending.`,
      `model find searches ${POLYHAVEN_SOURCE.name}'s CC0 models, which ask no credit, and writes nothing. ${POLYHAVEN_SOURCE.name} has no search, so it reads the whole list in one request and ranks it here: by how many distinct query words match a word of the name, the tags, or the categories, then by download count, then by id, listing up to ${RESULT_LIMIT} numbered from 1 and none for a query matching nothing. Its results and human output name ${POLYHAVEN_SOURCE.name}, as its terms ask of any surface showing its content. --save <number> runs the search again, and --save <id> saves that ${POLYHAVEN_SOURCE.name} model with no search. A saved model is one .glb packed from the glTF, its buffer, and its textures, at ${DEFAULT_MODEL_SIZE} textures unless --size names one of ${MODEL_SIZES.join(', ')}, refusing usage with the sizes it offers for one the model lacks. A larger size weighs more, about 1 MB at 1k and 40 MB at 8k for a stool. Every file is held whole before anything is written, and its license file records the authors and the model's page.`,
      `model generate <picture> makes a model from one PNG, JPEG, WebP, or GIF on the ComfyUI server ${COMFYUI_URL_ENV} names, running the bundled Pixal3D workflow at web size, 100,000 triangles and 2048 px textures, about 17 MB, or with --workflow <file> a workflow exported in the API format, its {{image}} filled with the uploaded picture's name and any {{seed}} with a typed number. The picture is read from here, the project's folder, or its ${ASSETS_FOLDER}/, and refuses usage when it names no file or no picture. A call takes about a minute and prints nothing until it returns. The license file records the server, the model, the workflow, the seed, and the picture: its ${ASSETS_FOLDER}/ path and its own license's origin and license name for a project asset, its file name alone otherwise. --dry-run answers with saved null and makes no request. An unset ${COMFYUI_URL_ENV} refuses no-provider, and a failed run refuses provider-failed naming the node. The model stays loaded between calls until image free unloads it, so run image free after a batch.`,
    ],
    assets: `A frame links files in its own page folder or in its project's ${ASSETS_FOLDER}/ folder. frame duplicate and frame move carry the ${FRAME_EXTENSION} file alone, so keep files shared between frames or pages in ${ASSETS_FOLDER}/.`,
    look: [
      `The board's ${TOKEN_FILE} holds the design tokens every project shares, and a project's own ${TOKEN_FILE} overrides it. serve --tokens <path> stands in for the board's sheet, resolved against the working folder and recorded as tokens in ${RUN_FOLDER}/${ADDRESS_FILE} while that server runs.`,
      `The server puts one <style ${LOOK_MARKER}> first in each frame's head, importing the faces, then the sheet of the project's installed fonts, then the board sheet, then the project sheet, then the sheets of the kit the frame names, so a frame's own sheets win. The file on disk never changes, and a count of a live frame's elements skips elements carrying ${LOOK_MARKER}.`,
      `Every frame can use the families ${FACES.map((face) => face.family).join(', ')} with no link of its own, and every family its project installed. A family from ${FONTSOURCE_SOURCE.name} is installed by font find --save <number-or-id>, under ${FONT_LICENSES.join(', ')} alone, and lands in ${ASSETS_FOLDER}/${FONTS_FOLDER}/<id>/ as its WOFF2 files as served, the source's ${FONT_LICENSE_TEXT}, and ${FONT_RECORD}, the licenseFile record. The server builds one sheet from those records, served at /frames/<project>/${FONT_SHEET}, so a frame names the family by its own name, as font-family: 'Playfair Display', with no link and no @font-face. A face no font find serves is added by hand: a file anywhere in ${ASSETS_FOLDER}/ and an @font-face in the frame or ${TOKEN_FILE}, which font list never names.`,
      `font find searches by family name or by one of ${FONT_CATEGORIES.join(', ')}, and --category keeps one. A variable family keeps every subset and weight, and a static one ${DEFAULT_WEIGHTS.join(' and ')} in normal and italic, or the weights --weights names. An install lands whole or not at all, refusing license-refused for another license, name-taken for a family the project holds, so font remove then font find --save updates one, and source-failed when ${FONTSOURCE_SOURCE.name} does not answer. font remove deletes the folder and names the frames still drawing text in the family, which report font-missing on their next capture. Never rename, convert, or subset an installed file, since its license reserves the font's name against a changed one.`,
      "The board sets data-theme and color-scheme to light or dark on each frame's root, with the class dark or light, so define both themes through [data-theme], .dark, prefers-color-scheme, or light-dark(), or take every color from token variables. Never paste a token sheet into a frame.",
      `A change to a token sheet reloads every frame it reaches.`,
      "A style attribute outranks every rule, and may hold a value the developer set by hand, so read it before changing a rule the element matches. While a server runs, check warns as outranked when an agent's write changed a rule in the frame's own <style> that an unchanged style attribute also sets.",
      `The developer hides and locks an element from its Layers row, and each is written on that element. A hidden one carries hidden, and where the page would still draw it, an inline display: none too, with ${SHOWN_DISPLAY_ATTRIBUTE} holding any inline display that replaced, which a show puts back. A locked one carries ${LOCKED_ATTRIBUTE} with any value, which keeps the developer's canvas presses and drags off it and what it holds and refuses no edit. Keep these on an element you rewrite. Layers lists no ${[...UNRENDERED_TAGS].join(', ')} element, and each still counts in an index.`,
    ],
  }
}
