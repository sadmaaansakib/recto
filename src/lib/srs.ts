/** How a redo went, from the student's own check against their earlier working. */
export type Grade = "stuck" | "shaky" | "solid" | "easy";
export type Schedule = { due: string; interval: number; ease: number; reps: number; last?: Grade };

export const day = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (iso: string, n: number) => {
  const [y, m, d] = iso.split("-").map(Number);
  return day(new Date(y, m - 1, d + n));
};
export const daysBetween = (a: string, b: string) => {
  const t = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((t(b) - t(a)) / 86_400_000);
};

/**
 * Spaced repetition that knows when the exam is. Gaps grow as a problem gets
 * easier, but never past the exam: the last redo always lands before it.
 */
export function review(prev: Schedule | undefined, grade: Grade, today: string, exam?: string): Schedule {
  let { interval, ease, reps } = prev ?? { interval: 0, ease: 2.3, reps: 0 };
  if (grade === "stuck") {
    interval = 1;
    ease = Math.max(1.3, ease - 0.25);
    reps = 0;
  } else {
    const first = { shaky: 1, solid: 3, easy: 6 }[grade];
    const factor = { shaky: 1.2, solid: ease, easy: ease * 1.4 }[grade];
    interval = reps === 0 ? first : Math.max(interval + 1, Math.round(interval * factor));
    ease = Math.max(1.3, ease + { shaky: -0.12, solid: 0, easy: 0.1 }[grade]);
    reps++;
  }
  if (exam) {
    const left = daysBetween(today, exam);
    if (left > 1) interval = Math.min(interval, Math.max(1, Math.min(left - 1, Math.ceil(left * 0.6))));
  }
  interval = Math.min(interval, 180);
  return { due: addDays(today, interval), interval, ease: Math.round(ease * 100) / 100, reps, last: grade };
}

export const inDays = (n: number) =>
  n === 0 ? "today" : n === 1 ? "tomorrow" : n === -1 ? "yesterday" : n < 0 ? `${-n} days ago` : `in ${n} days`;
