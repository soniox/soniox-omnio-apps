// The Raw messages tab's groups: the messages of one output of Omnio, or of one tool call.
// The messages stay in order. Each group is a rail beside them, with a dot at its own, and
// folds to its first message.
import type { ConversationLogEntry } from "@soniox/client";

/** A group's rail beside a row: `dot`, the row is of the group; `up` and `down`, the rail goes on. */
export type Rail = { key: string; column: number; color: number; dot: boolean; up: boolean; down: boolean };

export type GroupedRow = {
  entry: ConversationLogEntry;
  rails: Rail[];
  /** The group this row is the first of: how many messages it has besides, and whether they are folded. */
  head?: { key: string; label: string; others: number; folded: boolean };
};

/** The group of a message, if it is of one. */
export function groupOf({ connection, message: logged }: ConversationLogEntry): string | null {
  const message = logged as { output_index?: number; call_id?: string };
  if (message.output_index !== undefined) return `output ${connection}/${message.output_index}`;
  if (message.call_id !== undefined) return `call ${message.call_id}`;
  return null;
}

/** The rows for the messages shown, without those folded away, and how many columns their rails take. `kept` stays in any case. */
export function groupRows(log: readonly ConversationLogEntry[], folded: ReadonlySet<string>, kept: unknown = null): { rows: GroupedRow[]; columns: number } {
  const sizes = new Map<string, number>();
  const names = new Map<string, string>();
  for (const entry of log) {
    const key = groupOf(entry);
    if (key === null) continue;
    sizes.set(key, (sizes.get(key) ?? 0) + 1);
    const { name, output_index } = entry.message as { name?: string; output_index?: number };
    if (!names.has(key) || name) names.set(key, name ?? (output_index === undefined ? "the tool call" : `output ${output_index}`));
  }
  const isGroup = (key: string | null): key is string => key !== null && sizes.get(key)! > 1;

  const seen = new Set<string>();
  const last = new Map<string, number>();
  const rows: GroupedRow[] = [];
  for (const entry of log) {
    const key = groupOf(entry);
    const row: GroupedRow = { entry, rails: [] };
    if (isGroup(key)) {
      const first = !seen.has(key);
      if (!first && folded.has(key) && entry.seq !== kept) continue;
      if (first) row.head = { key, label: names.get(key)!, others: sizes.get(key)! - 1, folded: folded.has(key) };
      seen.add(key);
      last.set(key, rows.length);
    }
    rows.push(row);
  }

  // A rail takes the first column free where it starts.
  const open: (string | null)[] = [];
  const colors = new Map<string, number>();
  let columns = 0;
  rows.forEach((row, i) => {
    const own = groupOf(row.entry);
    if (row.head) {
      const free = open.indexOf(null);
      open[free < 0 ? open.length : free] = row.head.key;
      colors.set(row.head.key, colors.size);
    }
    columns = Math.max(columns, open.length);
    open.forEach((key, column) => {
      if (key === null) return;
      const ends = last.get(key) === i;
      row.rails.push({ key, column, color: colors.get(key)!, dot: key === own, up: row.head?.key !== key, down: !ends });
      if (ends) open[column] = null;
    });
  });
  return { rows, columns };
}
