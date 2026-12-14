// Cronix mark: an open C around a rising tick. Renders in currentColor so it follows the theme.
export function BrandMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 41 37"
      role="img"
      fill="none"
      stroke="currentColor"
      strokeWidth="5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <title>Cronix</title>
      <path d="M33 8a16 16 0 1 0 0 21" />
      <path d="M13 23l7-7 5 4 10-10" />
    </svg>
  );
}
