/**
 * A review row as its own author may receive it: the author's GET (`/api/reviews/[id]`) and the
 * edit page, whose React island serializes every column it is given into the page. Drops the
 * columns only an admin should see. `sent_back_by` is the admin's user id (migration 0044).
 */
const ADMIN_ONLY_COLUMNS = ['sent_back_by'] as const;

export function withoutAdminColumns<T extends Record<string, unknown>>(review: T): T {
  const copy: Record<string, unknown> = { ...review };
  for (const column of ADMIN_ONLY_COLUMNS) delete copy[column];
  return copy as T;
}
