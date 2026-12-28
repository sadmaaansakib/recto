/**
 * Everything in Recto is a record in a space, and spaces are the only thing
 * that syncs. A record is replaced as a whole and the highest `rev` wins, which
 * suits ink: strokes are added and removed far more often than they are edited.
 *
 *   u_…  one person's library (courses, notebook list, questions)
 *   n_…  the pages and ink of one notebook, or the attempts at one question
 *   g_…  one study circle (challenges, sealed solutions, comments)
 */
export type Rec<D = any> = {
  id: string;
  kind: string;
  parent: string;
  rev: number;
  del?: 1;
  data: D;
};

export type Role = "owner" | "edit" | "view";
export type Peer = { userId: string; name: string };

export type ClientMsg =
  | { t: "hello"; since: number }
  | { t: "push"; recs: Rec[] }
  | { t: "cursor"; page: string; x: number; y: number };

export type ServerMsg =
  | { t: "ready"; role: Role }
  | { t: "delta"; recs: Rec[]; seq: number }
  | { t: "ack"; revs: [id: string, rev: number][]; rejected: Rec[]; refused: string[]; seq: number }
  | { t: "peers"; peers: Peer[] }
  | { t: "cursor"; userId: string; name: string; page: string; x: number; y: number };

export type Circle = {
  id: string;
  name: string;
  invite: string;
  ownerId: string;
  members: { userId: string; name: string }[];
};
export type Share = {
  notebookId: string;
  circleId: string;
  title: string;
  role: "edit" | "view";
  ownerId: string;
  ownerName: string;
};
export type Me = {
  user: { id: string; name: string };
  circles: Circle[];
  shares: Share[];
  /** `ready` once someone has set Google up for this copy of Recto; `admin` may do that. */
  drive?: { ready: boolean; on: boolean; admin: boolean };
};

export const MAX_RECORD_BYTES = 4_000_000;
export const MAX_FILE_BYTES = 30_000_000;

/** A clock that is far ahead would win every future edit, so cap it. */
export const clampRev = (rev: number, now: number) => Math.min(rev, now + 60_000);

/** Equal revs lose, so replaying a push after a dropped connection is harmless. */
export const wins = (incoming: number, stored: number | undefined) =>
  stored === undefined || incoming > stored;

export const submissionId = (challengeId: string, userId: string) => `sub:${challengeId}:${userId}`;

/**
 * Solutions stay sealed until you hand in your own (or choose to peek, which
 * your circle can see). The record still arrives, so you know who has finished.
 */
export function sealFor(rec: Rec, userId: string, hasHandedIn: (challengeId: string) => boolean): Rec {
  if (rec.kind !== "sub" && rec.kind !== "comment") return rec;
  if (rec.del || rec.data.author === userId || hasHandedIn(rec.parent)) return rec;
  const { author, name, at } = rec.data;
  return { ...rec, data: { author, name, at, sealed: true } };
}

/** Rules for writing into a circle. Returns false when the write must be refused. */
export function mayWriteToCircle(
  rec: Rec,
  existing: Rec | undefined,
  user: { id: string; isOwner: boolean },
  hasHandedIn: (challengeId: string) => boolean,
): boolean {
  if (existing && existing.kind !== rec.kind) return false;
  if (rec.del) return !!existing && existing.kind !== "sub" && (existing.data.author === user.id || user.isOwner);
  if (rec.data?.author !== user.id) return false;
  if (existing && existing.data.author !== user.id) return false;
  switch (rec.kind) {
    case "challenge":
      return true;
    case "sub":
      // Handing in is final; otherwise you could look first and answer after.
      return !existing && rec.id === submissionId(rec.parent, user.id);
    case "comment":
      return hasHandedIn(rec.parent);
    default:
      return false;
  }
}
