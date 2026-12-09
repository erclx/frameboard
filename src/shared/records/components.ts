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
