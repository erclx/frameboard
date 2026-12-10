/** A component of a project, by its tag, with where its copies stand. */
export interface ComponentEntry {
  name: string
  /** The main file, relative to the project, as `assets/components/<name>.html`. */
  path: string
  /** Refs of the frames whose own file holds its tag, in page then frame order. */
  frames: string[]
  /** The other mains whose file holds its tag, by tag. */
  components: string[]
  /** True for a tag copies hold with no main at `path`, each copy drawing its text alone. */
  orphaned: boolean
}

/** What `component list` answers. */
export interface ComponentListResult {
  project: string
  /** By tag. */
  components: ComponentEntry[]
}

/** What `component add` answers, the element swapped for a copy of the main it wrote. */
export interface ComponentAddResult {
  /** The frame the element was lifted from. */
  ref: string
  name: string
  path: string
  /** The frame's hash after the swap. */
  hash: string
  /** The copy's index in the frame, the index the element held. */
  index: number
  /** Selectors that styled the element from outside it, which no main can carry, in sheet order. */
  dropped: string[]
}

/** What `component remove` answers, naming the copies `--force` left drawn as plain text. */
export interface ComponentRemoveResult {
  project: string
  name: string
  path: string
  frames: string[]
  components: string[]
}

/** A variant property a main's sheets switch on, with each value a copy may take. */
export interface VariantProperty {
  /** The attribute a copy sets, such as `variant`. */
  name: string
  /** In the order the main's sheets first name them. */
  values: string[]
}

/** One component as the board's Components section lists it. */
export interface BoardComponent extends ComponentEntry {
  /** By name. */
  variants: VariantProperty[]
  /** The default slot as `''` first where the main has one, then each named slot in document order. */
  slots: string[]
}

/** What `GET /api/components` answers. */
export interface BoardComponentList {
  project: string
  /** By tag, an orphaned tag carrying no variants and no slots. */
  components: BoardComponent[]
}

/** One slot of a copy, with the element whose text fills it. */
export interface CopySlot {
  /** `''` for the default slot. */
  name: string
  /** The element whose own text fills the slot, the copy itself for the default slot, or null where nothing holds plain text for it. */
  index: number | null
  text: string
}

/** One part a copy's main exposes, with what the copy's own rule sets on it. */
export interface CopyPart {
  name: string
  /** The declarations of the copy's `#<id>::part(<name>)` rules, by property, empty where it has none. */
  style: Record<string, string>
}

/** What `GET /api/components/copy` answers about one copy in a frame. */
export interface CopyFacts {
  ref: string
  hash: string
  index: number
  name: string
  /** False for a tag whose main is gone, whose copies draw their text alone. */
  main: boolean
  /** The main's variant properties, empty where it is gone. */
  variants: VariantProperty[]
  /** Each variant property's value on the copy, by name, absent where it sets none. */
  values: Record<string, string>
  /** In the main's slot order, empty where it is gone. */
  slots: CopySlot[]
  /** In the main's document order, empty where it is gone or exposes none. */
  parts: CopyPart[]
}

/** One element of a main's body as the main view edits it. */
export interface MainElement {
  /** Its index in the main file, in document order, as the edit route takes it. */
  index: number
  tag: string
  /** Its `data-name`, else its tag. */
  name: string
  /** Its own text where it holds text alone, else null. */
  text: string | null
  /** Its inline declarations, by property, as written. */
  style: Record<string, string>
  /** Its `part` attribute as written, naming it to a frame's `::part()` rules, else null. */
  part: string | null
}

/** What `GET /api/components/main` answers about one main. */
export interface MainFacts {
  project: string
  name: string
  path: string
  /** The main file's hash, which an edit names. */
  hash: string
  variants: VariantProperty[]
  slots: string[]
  /** The body's elements in document order. */
  elements: MainElement[]
}

/** What `POST /api/components/edit` answers, the main written. */
export interface MainEditResult {
  project: string
  name: string
  index: number
  hash: string
}
