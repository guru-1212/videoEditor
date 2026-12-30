/** Voices for the tap-through tests: a throat's buzz through a mouth that says vowels. The noise remover takes a plain tone for noise, and these for talking. */
export const RATE = 48000;

/** `seconds` of sound with a voice (pitch `hz`; `mouth` 1 = a man's, 1.16 = a woman's) in the given turns [from, to]. RMS about 0.12 while it talks. */
export function voice(seconds, hz, mouth, turns) {
  const out = new Float32Array(Math.round(RATE * seconds));
  const say = [[730, 1090, 2440], [270, 2290, 3010], [300, 870, 2240], [530, 1840, 2480], [570, 840, 2410]];
  const y = [[0, 0], [0, 0], [0, 0]];
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const v = t * 3.3;
    const k = Math.floor(v);
    const mix = Math.min(1, (v - k) * 3);
    ph += (hz * (1 + 0.1 * Math.sin(t * 2.1) + 0.04 * Math.sin(t * 9))) / RATE;
    const x = (ph % 1 < 0.4 ? Math.sin((Math.PI * (ph % 1)) / 0.4) ** 2 : 0) - 0.2;
    let sum = 0;
    for (let f = 0; f < 3; f++) {
      const r = Math.exp((-Math.PI * (60 + 30 * f)) / RATE);
      const now = (1 - r) * x * 4 + 2 * r * Math.cos((2 * Math.PI * mouth * (say[k % 5][f] * mix + say[(k + 4) % 5][f] * (1 - mix))) / RATE) * y[f][0] - r * r * y[f][1];
      y[f] = [now, y[f][0]];
      sum += now / (1 + f * 0.6);
    }
    out[i] = turns.some(([a, b]) => t > a && t < b) ? sum * Math.max(0, Math.sin(Math.PI * (v - k))) ** 0.6 : 0;
  }
  const loud = Math.sqrt(out.reduce((s, v) => s + v * v, 0) / out.filter(Boolean).length);
  return out.map((v) => (v * 0.12) / loud);
}
