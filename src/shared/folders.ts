/**
 * The key a project's group files under on home, trimmed and lowercased, so
 * two spellings differing in case or surrounding space are one folder. Home
 * and `publish --group` both read a folder through it.
 */
export function folderKey(group: string): string {
  return group.trim().toLowerCase()
}
