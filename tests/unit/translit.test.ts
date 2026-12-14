import { describe, expect, it } from "vitest";
import { hasIndianLetters, toRoman } from "@/lib/engine/translit";

describe("Hindi in Roman letters (Hinglish)", () => {
  it.each([
    ["तुम्हारे बहुत सारे दुश्मन हैं", "tumhare bahut saare dushman hain"],
    ["दिल", "dil"],
    ["कमल", "kamal"],
    ["धड़कन", "dhadkan"],
    ["समझना", "samajhna"],
    ["तेरी मेरी कहानी", "teri meri kahani"],
    ["पुलिस", "pulis"],
    ["ज़िंदगी", "zindagi"],
    ["चॉकलेट", "choklet"],
    ["लोगों की पहली पसंद है", "logon ki pahli pasand hai"],
    ["तुम ही हो", "tum hi ho"],
    ["फिर खिलाफ़", "phir khilaf"],
    ["आज फिर तुमपे प्यार आया है", "aaj phir tumpe pyaar aaya hai"],
  ])("%s → %s", (hi, roman) => {
    expect(toRoman(hi, "hindi")).toBe(roman);
  });

  it("keeps punctuation, English words and numbers", () => {
    expect(toRoman("Box office का नया हीरो।", "hindi")).toBe("Box office ka naya heero.");
    expect(toRoman("साल २०२६", "hindi")).toBe("saal 2026");
  });

  it("keeps the 'a' in Telugu words", () => {
    expect(toRoman("అమ్మ", "telugu")).toBe("amma");
    expect(toRoman("నేను", "telugu")).toBe("nenu");
  });

  it("knows which text has Indian letters", () => {
    expect(hasIndianLetters("hello")).toBe(false);
    expect(hasIndianLetters("दिल")).toBe(true);
    expect(hasIndianLetters("నేను")).toBe(true);
  });
});
