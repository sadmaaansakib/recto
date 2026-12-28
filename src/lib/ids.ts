const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
export const newId = (prefix = "", n = 20) =>
  prefix + [...crypto.getRandomValues(new Uint8Array(n))].map((b) => abc[b % 36]).join("");

let last = 0;
/** Milliseconds, but never the same twice and never behind what we have already seen. */
export const nextRev = () => (last = Math.max(Date.now(), last + 1));
export const sawRev = (rev: number) => {
  if (rev > last && rev < Date.now() + 120_000) last = rev;
};
