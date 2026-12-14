/**
 * Indian-language words in Roman letters, the way people type them in reels and chats
 * ("तुम्हारे बहुत सारे" → "tumhare bahut saare", Hinglish). Works for the Indian scripts that
 * share Unicode's layout (Devanagari, Bengali, Gurmukhi, Gujarati, Odia, Tamil, Telugu, Kannada,
 * Malayalam). Hindi-like languages drop the silent "a" (दिल → dil, धड़कन → dhadkan); South Indian
 * languages keep it (అమ్మ → amma). Pure.
 */

/** Script blocks with Devanagari's layout: a letter is at the same place in each. */
const BLOCKS = [0x0900, 0x0980, 0x0a00, 0x0a80, 0x0b00, 0x0b80, 0x0c00, 0x0c80, 0x0d00];

/** Languages whose words can be shown in Roman letters, with whether they drop the silent "a". */
export const ROMAN_LANGUAGES: Record<string, { dropA: boolean }> = {
  hindi: { dropA: true },
  marathi: { dropA: true },
  punjabi: { dropA: true },
  gujarati: { dropA: true },
  bengali: { dropA: true },
  nepali: { dropA: true },
  telugu: { dropA: false },
  tamil: { dropA: false },
  kannada: { dropA: false },
  malayalam: { dropA: false },
};

/** Consonants by their place in the block (offset from the block start). */
const CONS: Record<number, string> = {
  0x15: "k", 0x16: "kh", 0x17: "g", 0x18: "gh", 0x19: "n",
  0x1a: "ch", 0x1b: "chh", 0x1c: "j", 0x1d: "jh", 0x1e: "n",
  0x1f: "t", 0x20: "th", 0x21: "d", 0x22: "dh", 0x23: "n",
  0x24: "t", 0x25: "th", 0x26: "d", 0x27: "dh", 0x28: "n", 0x29: "n",
  0x2a: "p", 0x2b: "ph", 0x2c: "b", 0x2d: "bh", 0x2e: "m",
  0x2f: "y", 0x30: "r", 0x31: "r", 0x32: "l", 0x33: "l", 0x34: "zh", 0x35: "v",
  0x36: "sh", 0x37: "sh", 0x38: "s", 0x39: "h",
  // Devanagari letters with a dot (nukta), written as one character.
  0x58: "q", 0x59: "kh", 0x5a: "gh", 0x5b: "z", 0x5c: "d", 0x5d: "rh", 0x5e: "f", 0x5f: "y",
};
/** The same letter with a dot under it (consonant + ़). */
const NUKTA: Record<string, string> = { k: "q", kh: "kh", g: "gh", j: "z", d: "d", dh: "rh", ph: "f", y: "y" };

/** Vowels written on their own (word start or after another vowel). */
const VOWELS: Record<number, string> = {
  0x05: "a", 0x06: "aa", 0x07: "i", 0x08: "ee", 0x09: "u", 0x0a: "oo", 0x0b: "ri", 0x0c: "li",
  0x0d: "e", 0x0e: "e", 0x0f: "e", 0x10: "ai", 0x11: "o", 0x12: "o", 0x13: "o", 0x14: "au",
};
/** Vowel signs after a consonant. */
const SIGNS: Record<number, string> = {
  0x3e: "aa", 0x3f: "i", 0x40: "ee", 0x41: "u", 0x42: "oo", 0x43: "ri", 0x44: "ri",
  0x45: "e", 0x46: "e", 0x47: "e", 0x48: "ai", 0x49: "o", 0x4a: "o", 0x4b: "o", 0x4c: "au",
  0x4f: "e", 0x56: "ai", 0x57: "au",
};
const VIRAMA = 0x4d;
const NUKTA_SIGN = 0x3c;
const ANUSVARA = 0x02;
const CANDRABINDU = 0x01;
const VISARGA = 0x03;
const DIGIT0 = 0x66;

/** Common Hindi words spelt the way people type them. */
const HINDI_WORDS: Record<string, string> = {
  "में": "mein", "मैं": "main", "हैं": "hain", "है": "hai", "हूँ": "hoon", "हूं": "hoon", "नहीं": "nahi",
  "यह": "yeh", "वह": "woh", "वो": "woh", "ये": "ye", "क्यों": "kyun", "क्यूँ": "kyun", "कहाँ": "kahan",
  "कहां": "kahan", "यहाँ": "yahan", "यहां": "yahan", "वहाँ": "wahan", "वहां": "wahan", "और": "aur",
  "तू": "tu", "तो": "toh", "हाँ": "haan", "हां": "haan", "मुझे": "mujhe", "तुझे": "tujhe", "कभी": "kabhi",
  "दिल": "dil", "प्यार": "pyaar", "ज़िंदगी": "zindagi", "जिंदगी": "zindagi", "साथ": "saath",
};

type Seg = { cons: string; vowel: string; inherent: boolean; nasal: string; lastCons: string };

/** Offset of a character inside its Indian script block, or -1. */
function offsetOf(cp: number): number {
  for (const b of BLOCKS) if (cp >= b && cp < b + 0x80) return cp - b;
  return -1;
}

function romanWord(word: string, dropA: boolean): string {
  const segs: Seg[] = [];
  let cluster: string[] = []; // consonants joined by a virama, waiting for their vowel
  let lastCluster: string[] = [];
  const pushCluster = (vowel: string, inherent: boolean) => {
    segs.push({ cons: cluster.join(""), vowel, inherent, nasal: "", lastCons: cluster[cluster.length - 1] ?? "" });
    lastCluster = cluster;
    cluster = [];
  };
  let pendingCons: string | null = null; // a consonant that may still get a virama or a sign
  const flushPending = () => {
    if (pendingCons == null) return;
    cluster.push(pendingCons);
    pendingCons = null;
    pushCluster("a", true);
  };
  let out = "";
  const chars = Array.from(word);
  for (const ch of chars) {
    const cp = ch.codePointAt(0)!;
    const o = offsetOf(cp);
    if (o < 0) {
      flushPending();
      if (cluster.length) pushCluster("", false);
      out += render(segs.splice(0), dropA) + ch;
      continue;
    }
    if (CONS[o] != null && (o < 0x58 || cp < 0x0980)) {
      flushPending();
      pendingCons = CONS[o];
    } else if (o === NUKTA_SIGN) {
      if (pendingCons != null) pendingCons = NUKTA[pendingCons] ?? pendingCons;
    } else if (o === VIRAMA) {
      if (pendingCons != null) {
        cluster.push(pendingCons);
        pendingCons = null;
      }
    } else if (SIGNS[o] != null) {
      if (pendingCons != null) {
        cluster.push(pendingCons);
        pendingCons = null;
      }
      pushCluster(SIGNS[o], false);
    } else if (VOWELS[o] != null) {
      flushPending();
      if (cluster.length) pushCluster("", false);
      segs.push({ cons: "", vowel: VOWELS[o], inherent: false, nasal: "", lastCons: "" });
    } else if (o === ANUSVARA || o === CANDRABINDU || o === VISARGA) {
      flushPending();
      if (cluster.length) pushCluster("", false);
      const s = segs[segs.length - 1];
      if (s) s.nasal += o === VISARGA ? "h" : "n";
    } else if (o >= DIGIT0 && o <= DIGIT0 + 9) {
      flushPending();
      if (cluster.length) pushCluster("", false);
      out += render(segs.splice(0), dropA) + String(o - DIGIT0);
    } else if (o === 0x64 || o === 0x65) {
      // । and ॥ (full stops)
      flushPending();
      if (cluster.length) pushCluster("", false);
      out += render(segs.splice(0), dropA) + ".";
    }
  }
  flushPending();
  if (cluster.length) pushCluster("", false);
  void lastCluster;
  return out + render(segs, dropA);
}

/** Letters of one word's syllables, with the silent "a" dropped (Hindi-like languages). */
function render(segs: Seg[], dropA: boolean): string {
  if (!segs.length) return "";
  const vowel = segs.map((s) => s.vowel);
  if (dropA && segs.length > 1) {
    // Right to left: an "a" goes silent at the word's end, and between two consonants when the
    // syllable before has a vowel and the next one is sounded (कमल → kamal, धड़कन → dhadkan).
    for (let i = segs.length - 1; i >= 1; i--) {
      const s = segs[i];
      if (!s.inherent || s.nasal) continue;
      const last = i === segs.length - 1;
      if (last) {
        vowel[i] = "";
        continue;
      }
      const next = segs[i + 1];
      const nextSounded = !!vowel[i + 1] && next.cons !== "";
      const single = s.cons.length > 0 && !/[^aeiou]{2,}/.test(s.cons.replace(/(chh|kh|gh|ch|jh|th|dh|ph|bh|sh|zh|rh)/g, "X"));
      const prevVowel = !!vowel[i - 1];
      if (nextSounded && single && prevVowel && i >= 1) vowel[i] = "";
    }
  }
  let w = "";
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    let v = vowel[i];
    const end = i === segs.length - 1;
    // Long vowels read lighter after the first syllable and at a word's end, the way people
    // type them: "saare" but "tumhare", "kahani", "teri", "tu".
    if ((end && !s.nasal) || (i > 0 && !end)) v = v === "aa" ? "a" : v === "ee" ? "i" : v === "oo" ? "u" : v;
    let nasal = s.nasal;
    if (nasal === "n") {
      const nx = segs[i + 1]?.cons ?? "";
      if (/^(p|b|m)/.test(nx)) nasal = "m";
    }
    // फ inside a word is typed "f" ("khilaf", "saaf"); at the start "ph" ("phir").
    w += (i > 0 ? s.cons.replace(/^ph/, "f") : s.cons) + v + nasal;
  }
  return w;
}

/** True when the text has letters of an Indian script. */
export function hasIndianLetters(text: string): boolean {
  for (const ch of text) if (offsetOf(ch.codePointAt(0)!) >= 0) return true;
  return false;
}

/** The text in Roman letters (Hinglish style). Words already in Roman letters stay as they are. */
export function toRoman(text: string, language = "hindi"): string {
  const dropA = ROMAN_LANGUAGES[language]?.dropA ?? true;
  return text
    .split(/(\s+)/)
    .map((part) => {
      if (!part.trim() || !hasIndianLetters(part)) return part;
      const m = part.match(/^([^\p{L}\p{M}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/u)!;
      const [, pre, core, post] = m;
      const known = language === "hindi" ? HINDI_WORDS[core] : undefined;
      return pre + (known ?? romanWord(core, dropA)) + post.replace(/[।॥]/g, ".");
    })
    .join("");
}
