/**
 * Side-line tones: a coloured accent line on the left edge of list rows,
 * cards and dialogs. The colour tells the status at a glance.
 *
 * Use with `<TableRow tone=…>`, `<Card tone=…>` or `<DialogContent tone=…>`,
 * or put `data-tone` on any element that has the `side-line` class.
 */
export type Tone =
  | "accent"
  | "gold"
  | "green"
  | "amber"
  | "red"
  | "blue"
  | "violet"
  | "cyan"
  | "pink"
  | "neutral";

const STATUS_TONES: Record<string, Tone> = {
  // students / users / groups
  active: "green",
  inactive: "neutral",
  graduated: "violet",
  dropped: "red",
  suspended: "amber",
  // contracts
  expired: "amber",
  terminated: "red",
  deleted: "red",
  archived: "violet",
  // transactions
  success: "green",
  paid: "green",
  pending: "amber",
  failed: "red",
  cancelled: "red",
  canceled: "red",
  refunded: "violet",
  // attendance
  present: "green",
  late: "amber",
  absent: "red",
  excused: "blue",
};

/** Maps a backend status string (any case) to a tone. */
export function statusTone(status?: string | null, fallback: Tone = "neutral"): Tone {
  if (!status) return fallback;
  return STATUS_TONES[String(status).toLowerCase()] ?? fallback;
}
