/**
 * Tidies how a typed name is shown: "suresh kaistha" → "Suresh Kaistha",
 * "KOTA SRINIVASA RAO" → "Kota Srinivasa Rao". Names typed in mixed case are
 * kept exactly as written ("jefrin sharmitha Prabhu" is mixed, but a word
 * that is all lower-case still gets a capital), and short all-caps parts such
 * as initials or "(CES)" stay as they are. Stored data is never changed.
 */
const KEEP_UPPER = /^[A-Z]{1,3}\.?$/; // initials and short codes: "MD", "K.", "VK"

function capitalise(word: string): string {
  // Each part of "d'souza" / "anne-marie" gets a capital.
  return word.replace(/(^|[-'’])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** Draw placeholders and slot codes are shown exactly as written. */
const PLACEHOLDER = /^(winner|loser) of\b|^bye$|^tbd$|#\d/i;
/** Linking words stay lower case inside a mixed-case name. */
const SMALL_WORDS = new Set(["of", "and", "the", "vs", "&"]);

export function displayName(raw: string | null | undefined): string {
  const name = (raw ?? "").replace(/\s+/g, " ").trim();
  if (!name || PLACEHOLDER.test(name)) return name;
  const letters = name.replace(/[^\p{L}]/gu, "");
  const allUpper = letters.length > 3 && letters === letters.toUpperCase();
  return name
    .split(" ")
    .map((word) => {
      if (word.startsWith("(")) return word; // affiliations like (CES)
      if (allUpper) return KEEP_UPPER.test(word) && word.length <= 2 ? word : capitalise(word.toLowerCase());
      if (word === word.toLowerCase()) return SMALL_WORDS.has(word) ? word : capitalise(word);
      return word;
    })
    .join(" ");
}

/** A side of a match: "vivek kumar & KOTA SRINIVASA RAO" → "Vivek Kumar & Kota Srinivasa Rao". */
export function displaySide(raw: string | null | undefined): string {
  return (raw ?? "")
    .split(/(\s*[&/]\s*)/)
    .map((part, i) => (i % 2 === 1 ? part : displayName(part)))
    .join("")
    .trim();
}
