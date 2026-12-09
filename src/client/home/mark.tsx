/**
 * Mark 5c, as `src/client/public/icon.svg` draws it, in the chrome's own
 * colors. Its body sits 1.5px below the box's center at 24px, so it rises by
 * that much to center the wordmark on the body rather than on the box.
 */
export function Mark() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 64 64"
      className="size-6 -translate-y-[1.5px]"
    >
      <rect
        x="4"
        y="12"
        width="48"
        height="48"
        rx="12"
        className="fill-primary"
      />
      <rect
        x="34"
        y="4"
        width="26"
        height="26"
        rx="7"
        strokeWidth="4"
        className="fill-foreground stroke-card"
      />
    </svg>
  )
}
