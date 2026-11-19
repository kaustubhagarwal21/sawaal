/**
 * What a screen shows for the moment before its content arrives: an empty
 * sheet with a few faint lines, the same size and place as the real thing,
 * so nothing jumps when the content appears.
 */
export function SheetSkeleton({ lines = 5 }: { lines?: number }) {
  return (
    <div className="sheet px-4 py-5 sm:px-6" aria-busy="true" aria-label="Loading">
      <div className="mb-4 h-7 w-2/3 rounded-[2px] bg-rule-faint" />
      <div className="space-y-3">
        {Array.from({ length: lines }, (_, index) => (
          <div key={index} className="h-4 rounded-[2px] bg-rule-faint" style={{ width: `${92 - ((index * 13) % 35)}%` }} />
        ))}
      </div>
    </div>
  );
}
