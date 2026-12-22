import { BADGE_LABELS, type Badge } from "../lib/status";

// Colour plus text: the status is never told by colour alone.
export function StatusBadge({ badge }: { badge: Badge }) {
  return <span className={`badge badge-${badge}`}>{BADGE_LABELS[badge]}</span>;
}
