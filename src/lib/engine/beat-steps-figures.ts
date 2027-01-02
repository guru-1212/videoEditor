/**
 * The figures that hit the ball in a "Beat Steps" reel (step "toy"): their names, what of them can have another
 * colour, and ready colours. Their shapes are in client/steps-3d/toys, loaded only when a reel uses them.
 * A reel says which figure it is, which sport, and the user's own colours for each figure, so they are still
 * there when the user comes back to it. What this version doesn't know becomes the first figure. Pure.
 */
import type { BeatStepsLook, StepsToys } from "./types";

/** Something of a figure the user can give another colour. */
export interface Slot {
  name: string;
  /** "#rrggbb"; "mixed" = every figure another one of `mixed`; "like shirt" = as another slot, `dark` times as bright. */
  value: string;
  mixed?: readonly string[];
  dark?: number;
}
export type Slots = Readonly<Record<string, Slot>>;
/** What the user chose, slot by slot; missing = the slot's own value. `variant`: which hat. */
export type Choice = Readonly<Record<string, string | undefined>>;

export interface FigureInfo {
  id: string;
  name: string;
  /** Its name where there is little room. */
  short?: string;
  slots: Slots;
  /** For example two kinds of hat; `choice.variant` may name one of them, otherwise they are mixed. */
  variants?: readonly string[];
  /** A slot that can't be seen on figures of this variant. */
  without?: Readonly<Record<string, string>>;
  /** Light that it throws on the wall behind it: the colour of this slot, how high above its feet, how strong. */
  halo?: { slot: string; y: number; power: number };
  /** The box of head, body and stand, if it is larger than usual (metres of the figure): to each side, and up. */
  room?: { side: number; high: number };
  /** These figures take turns in one reel, each in its own colours. */
  kinds?: readonly string[];
  /** Ready colours that go together. */
  sets: readonly { name: string; wear: Choice }[];
}

/** The colours every figure has. The colour in which the blade GLOWS is that of its step. */
export const SHARED_SLOTS: Slots = {
  bat: { name: "Bat", value: "#dfb988", mixed: ["#dfb988", "#c9975f", "#efd3a8", "#a8714a"] },
  stand: { name: "Stand", value: "#9a6540", mixed: ["#9a6540", "#b98352", "#7a4c33"] },
};

/** In the order of the list the user sees. */
export const FIGURES: readonly FigureInfo[] = [
  {
    id: "wooden",
    name: "Wooden toy",
    short: "Wood toy",
    slots: {
      shirt: { name: "Shirt", value: "mixed", mixed: ["#447f9c", "#b0596a", "#8a7fb8", "#cf9a48", "#6f9468"] },
      trousers: { name: "Trousers and pads", value: "#ece2cd", mixed: ["#ece2cd", "#dfe4e6", "#e6d3b4"] },
      hat: { name: "Cap or helmet", value: "like shirt", dark: 0.42, mixed: ["#447f9c", "#b0596a", "#8a7fb8", "#cf9a48", "#6f9468"] },
      shoes: { name: "Shoes", value: "like shirt", dark: 0.3, mixed: ["#447f9c", "#b0596a", "#8a7fb8", "#cf9a48", "#6f9468"] },
      skin: { name: "Wood", value: "mixed", mixed: ["#e8b67e", "#d39a66", "#b47a50", "#f0c592"] },
    },
    variants: ["cap", "helmet"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Ocean", wear: { shirt: "#3f7fa6", trousers: "#ece2cd", hat: "#274f6e", shoes: "#274f6e", skin: "#e8b67e" } },
      { name: "Berry", wear: { shirt: "#b0506a", trousers: "#efe3d6", hat: "#6c2a42", shoes: "#4a2030", skin: "#f0c592" } },
      { name: "Forest", wear: { shirt: "#5f8f63", trousers: "#e6d9b8", hat: "#34553a", shoes: "#3a4a30", skin: "#d39a66" } },
      { name: "Sunny", wear: { shirt: "#dca23e", trousers: "#f0e6cf", hat: "#8c5a1e", shoes: "#6a4420", skin: "#e8b67e" } },
      { name: "Violet", wear: { shirt: "#8a78c0", trousers: "#e4e2ea", hat: "#4a3f78", shoes: "#39315c", skin: "#d39a66" } },
      { name: "Night", wear: { shirt: "#3c4460", trousers: "#c9ced8", hat: "#232940", shoes: "#1f2336", skin: "#b47a50", bat: "#c9975f" } },
      { name: "Coral", wear: { shirt: "#dd7a5e", trousers: "#dfe8e6", hat: "#2f6f78", shoes: "#2f6f78", skin: "#f0c592" } },
    ],
  },
  {
    id: "doll",
    name: "Doll",
    slots: {
      shirt: { name: "Sweater", value: "mixed", mixed: ["#4d7695", "#a15560", "#638566", "#c0955a", "#7d73a3"] },
      trim: { name: "Stripes", value: "#f0e4cb", mixed: ["#f0e4cb", "#e0b354", "#c8dbe6"] },
      trousers: { name: "Shirt, trousers and pads", value: "#e9e1d2", mixed: ["#e9e1d2", "#dde2e2", "#e2d2b4"] },
      hat: { name: "Cap or helmet", value: "like shirt", dark: 0.5, mixed: ["#26486a", "#6c2735", "#2e4f3d", "#7d5620", "#453c69"] },
      shoes: { name: "Shoes", value: "#f1ece2", mixed: ["#f1ece2", "#3b4256", "#8a4a3c"] },
      skin: { name: "Skin", value: "mixed", mixed: ["#d9a27a", "#8f5c3d", "#ecc09c", "#bb8058", "#74492f"] },
    },
    variants: ["cap", "helmet"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Ocean", wear: { shirt: "#4d7ea3", trim: "#f0e4cb", hat: "#26486a" } },
      { name: "Berry", wear: { shirt: "#a8506a", trim: "#f3dfe0", hat: "#6c2735" } },
      { name: "Forest", wear: { shirt: "#5f8a63", trim: "#efe0a8", hat: "#2e4f3d" } },
      { name: "Sunny", wear: { shirt: "#d0a04e", trim: "#fff1cf", hat: "#7d5620", trousers: "#efe6d2" } },
      { name: "Violet", wear: { shirt: "#8375b0", trim: "#e6e0f2", hat: "#453c69" } },
      { name: "Snow", wear: { shirt: "#e9e6de", trim: "#5b86b0", hat: "#3d5f86", trousers: "#f0ece2" } },
      { name: "Coral", wear: { shirt: "#d0785e", trim: "#f5e6cf", hat: "#2f5f68", trousers: "#dfe6e4" } },
    ],
  },
  {
    id: "bee",
    name: "Bee",
    halo: { slot: "light", y: 0.72, power: 0.05 },
    room: { side: 0.54, high: 1.7 },
    slots: {
      fur: { name: "Fur", value: "#e0a034", mixed: ["#e0a034", "#eab95a", "#d98a3c"] },
      stripes: { name: "Stripes, arms and legs", value: "#4a3024", mixed: ["#4a3024", "#5b3a3a", "#3c3644"] },
      light: { name: "Light in the belly", value: "#ff9a24", mixed: ["#ff9a24", "#ffc23c", "#ff7c3a"] },
      hat: { name: "Cap", value: "mixed", mixed: ["#54739a", "#a5596a", "#64906f", "#8273a6", "#4b8890"] },
      gloves: { name: "Gloves and pads", value: "#f1e7d3", mixed: ["#f1e7d3", "#dfe6e8", "#f0d3a6"] },
      shoes: { name: "Shoes", value: "like hat", dark: 0.8, mixed: ["#4a6a9c", "#a94c5c", "#568a66"] },
    },
    variants: ["cap", "bare"],
    without: { hat: "bare" },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Honey", wear: { fur: "#e0a034", stripes: "#4a3024", light: "#ff9a24", hat: "#a5596a" } },
      { name: "Blue cap", wear: { fur: "#eab95a", stripes: "#3c3644", light: "#ffc23c", hat: "#4f78a6" } },
      { name: "Rose", wear: { fur: "#e59a8a", stripes: "#5b3240", light: "#ff7f9a", hat: "#8a4a68", gloves: "#f6e2dc" } },
      { name: "Mint", wear: { fur: "#9cc9a2", stripes: "#2f4a42", light: "#6fe0a8", hat: "#3f7a6a", gloves: "#e8f0e2" } },
      { name: "Night bee", wear: { fur: "#8a86c0", stripes: "#2c2c48", light: "#8fb8ff", hat: "#40487a", gloves: "#dfe3f0" } },
      { name: "Lemon", wear: { fur: "#f0d060", stripes: "#5a4a20", light: "#fff07a", hat: "#5f9080" } },
      { name: "Amber", wear: { fur: "#d98a3c", stripes: "#3e2418", light: "#ff7c3a", hat: "#8a4a2e" } },
    ],
  },
  {
    id: "robot",
    name: "Robot",
    slots: {
      body: { name: "Body", value: "mixed", mixed: ["#5f93a8", "#c98a5a", "#86a574", "#a0769c", "#c9ad5c"] },
      metal: { name: "Metal", value: "#c3c6cc", mixed: ["#c3c6cc", "#cfae7e", "#9aa2b0"] },
      light: { name: "Eyes and lamps", value: "#6fe6e0", mixed: ["#6fe6e0", "#ffc861", "#ff9fb2"] },
      shoes: { name: "Hands and feet", value: "#e4dccb", mixed: ["#e4dccb", "#5a6072", "#d9b26a"] },
    },
    variants: ["antenna", "cap"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Teal", wear: { body: "#4f93a0", metal: "#c3c6cc", light: "#6fe6e0" } },
      { name: "Copper", wear: { body: "#c98a5a", metal: "#cfae7e", light: "#ffc861", shoes: "#5a4a3c" } },
      { name: "Green", wear: { body: "#7fa56c", metal: "#c8ccc2", light: "#d8f27a" } },
      { name: "Rose", wear: { body: "#b8708a", metal: "#d8c6c8", light: "#ff9fb2" } },
      { name: "Night", wear: { body: "#4a5270", metal: "#9aa2b0", light: "#7fb4ff", shoes: "#2f354a" } },
      { name: "White", wear: { body: "#dfe2e6", metal: "#aeb6c2", light: "#62c8ff", shoes: "#5a6072" } },
      { name: "Sunny", wear: { body: "#d2b04e", metal: "#c9c4b4", light: "#ff9a4a" } },
    ],
  },
  {
    id: "astronaut",
    name: "Astronaut",
    slots: {
      suit: { name: "Suit", value: "#e6e3dc", mixed: ["#e6e3dc", "#dfe5ea", "#ecd9bf"] },
      trim: { name: "Stripes, gloves and boots", value: "mixed", mixed: ["#c9774f", "#5788a6", "#c9a24f", "#9a76a8", "#6c9a80"] },
      pack: { name: "Backpack and chest box", value: "like trim", dark: 0.8, mixed: ["#8f5639", "#3f6279", "#8f7338"] },
      skin: { name: "Skin", value: "mixed", mixed: ["#d9a27a", "#8f5c3d", "#ecc09c", "#bb8058", "#74492f"] },
    },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Mars", wear: { suit: "#e9dccb", trim: "#c9694a" } },
      { name: "Sky", wear: { suit: "#e6e9ee", trim: "#4f8ab4" } },
      { name: "Gold", wear: { suit: "#eee6d4", trim: "#c99f3c" } },
      { name: "Violet", wear: { suit: "#e4e0ea", trim: "#8a6ab0" } },
      { name: "Mint", wear: { suit: "#e2ebe4", trim: "#56987c" } },
      { name: "Night", wear: { suit: "#5a6484", trim: "#c8cede", pack: "#39415c" } },
      { name: "Rose", wear: { suit: "#f0dfe0", trim: "#c0657e" } },
    ],
  },
  {
    id: "panda",
    name: "Panda",
    slots: {
      fur: { name: "Light fur", value: "#ece5d8", mixed: ["#ece5d8", "#e6dccb", "#dfe3e6"] },
      dark: { name: "Dark fur", value: "#3a3742", mixed: ["#3a3742", "#4a3a36", "#39434f"] },
      shirt: { name: "Vest", value: "mixed", mixed: ["#b0606a", "#5b86a0", "#c79c58", "#739672", "#8b7aac"] },
      hat: { name: "Cap", value: "like shirt", dark: 0.72, mixed: ["#7d363d", "#33596d", "#8c662d", "#46654a", "#5b4b78"] },
      gloves: { name: "Gloves, pads and trim", value: "#f2e9d6", mixed: ["#f2e9d6", "#dfe6e8", "#f0d3a6"] },
      shoes: { name: "Shoes", value: "like shirt", dark: 0.6, mixed: ["#7d363d", "#33596d", "#8c662d"] },
    },
    variants: ["ears", "cap"],
    without: { hat: "ears" },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Red", wear: { shirt: "#b8525c", dark: "#3a3742" } },
      { name: "Blue", wear: { shirt: "#4f84a8", dark: "#39434f" } },
      { name: "Sunny", wear: { shirt: "#d0a04a", dark: "#4a3a36" } },
      { name: "Green", wear: { shirt: "#6a9468", dark: "#36423a" } },
      { name: "Violet", wear: { shirt: "#8a74b0", dark: "#3a3450" } },
      { name: "Red fur", wear: { fur: "#e8b088", dark: "#6a3424", shirt: "#5b86a0", gloves: "#f4e4d0" } },
      { name: "Mint", wear: { shirt: "#7fb8a4", dark: "#3c4a4a" } },
    ],
  },
  {
    id: "cat",
    name: "Cat",
    slots: {
      fur: { name: "Fur", value: "mixed", mixed: ["#d09a62", "#9a97a0", "#e0c69c", "#8a6a56", "#b9a58e"] },
      pale: { name: "Light fur and paws", value: "#f2e7d6", mixed: ["#f2e7d6", "#e9e4e0", "#efd8b8"] },
      shirt: { name: "Shirt stripes and cap", value: "mixed", mixed: ["#4f749c", "#a85662", "#4f8a82", "#7f6fa8", "#b98548"] },
      trousers: { name: "Shorts", value: "like shirt", dark: 0.58, mixed: ["#33496a", "#6a3a42", "#33585a"] },
      scarf: { name: "Scarf", value: "#d9655a", mixed: ["#d9655a", "#e0b04e", "#6fb0b8"] },
    },
    variants: ["ears", "sailor cap"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Ginger", wear: { fur: "#d09a62", shirt: "#4f749c", scarf: "#d9655a" } },
      { name: "Grey", wear: { fur: "#9a97a0", shirt: "#a85662", scarf: "#e0b04e" } },
      { name: "Cream", wear: { fur: "#e6cfa8", shirt: "#4f8a82", scarf: "#d9655a" } },
      { name: "Brown", wear: { fur: "#8a6a56", shirt: "#b98548", scarf: "#6fb0b8" } },
      { name: "Black", wear: { fur: "#4a4650", pale: "#e9e4e0", shirt: "#7f6fa8", scarf: "#e0b04e" } },
      { name: "Snow", wear: { fur: "#e8e6e2", pale: "#f6f2ea", shirt: "#5a86b0", scarf: "#5a86b0" } },
      { name: "Rose", wear: { fur: "#c9b0a0", shirt: "#b8647e", scarf: "#f0c0a8" } },
    ],
  },
  {
    id: "teddy",
    name: "Teddy",
    slots: {
      plush: { name: "Plush", value: "mixed", mixed: ["#b68a5f", "#8c6650", "#cfab7c", "#a7785a", "#c4936a"] },
      light: { name: "Muzzle, ears and paws", value: "#ead7b6", mixed: ["#ead7b6", "#e2c7a0", "#efe6d6"] },
      denim: { name: "Dungarees", value: "mixed", mixed: ["#55759c", "#7a8c5e", "#9c5f5c", "#5b8a8c", "#8a7099"] },
      hat: { name: "Hat", value: "like denim", mixed: ["#a85662", "#c79c58", "#4f8a82"] },
      buttons: { name: "Buttons", value: "#e2b65c", mixed: ["#e2b65c", "#d8dbe2", "#d98a6a"] },
    },
    variants: ["ears", "winter hat"],
    without: { hat: "ears" },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Classic", wear: { plush: "#b68a5f", denim: "#55759c" } },
      { name: "Honey", wear: { plush: "#d8ac6a", denim: "#9c5f5c", buttons: "#f0dca8" } },
      { name: "Cocoa", wear: { plush: "#7c5844", light: "#dcc09c", denim: "#5b8a8c" } },
      { name: "Cream", wear: { plush: "#dccaa8", light: "#f4ead8", denim: "#8a7099" } },
      { name: "Grey", wear: { plush: "#9a9690", light: "#e4e0d8", denim: "#5f7f9c", buttons: "#d8dbe2" } },
      { name: "Forest", wear: { plush: "#a7785a", denim: "#6f8a58" } },
      { name: "Rose", wear: { plush: "#d0a090", light: "#f4e0d4", denim: "#a05c74" } },
    ],
  },
  {
    id: "dino",
    name: "Dinosaur",
    slots: {
      skin: { name: "Skin", value: "mixed", mixed: ["#7da678", "#6b9fae", "#c08a72", "#9487b4", "#b9a25c"] },
      belly: { name: "Belly", value: "#efe0b9", mixed: ["#efe0b9", "#e6e6d6", "#f0cfae"] },
      spikes: { name: "Spikes", value: "#d98a52", mixed: ["#d98a52", "#d9b04f", "#b8657a", "#5c8fae"] },
      scarf: { name: "Scarf", value: "mixed", mixed: ["#b0565e", "#d0a050", "#5f86a8", "#a0647f", "#5f9080"] },
    },
    variants: ["spikes", "horns"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Leaf", wear: { skin: "#7da678", spikes: "#d98a52", scarf: "#b0565e" } },
      { name: "Ocean", wear: { skin: "#5f98b0", spikes: "#e0b85a", scarf: "#d0745a" } },
      { name: "Clay", wear: { skin: "#c08a72", spikes: "#5c8fae", scarf: "#4f7f9a" } },
      { name: "Violet", wear: { skin: "#9487b4", spikes: "#e0a0b0", scarf: "#d0a050" } },
      { name: "Lemon", wear: { skin: "#c9b458", spikes: "#7a9a50", scarf: "#5f86a8" } },
      { name: "Mint", wear: { skin: "#8cc4ae", spikes: "#b8657a", scarf: "#a0647f" } },
      { name: "Night", wear: { skin: "#5a6484", belly: "#c9cede", spikes: "#8fb0e0", scarf: "#c9a24f" } },
    ],
  },
  {
    id: "ninja",
    name: "Ninja",
    slots: {
      suit: { name: "Suit", value: "mixed", mixed: ["#56658f", "#7b5f8c", "#8a5560", "#527a78", "#6d6a74"] },
      band: { name: "Headband and belt", value: "mixed", mixed: ["#c9605a", "#d9a554", "#6fb0a6", "#d98a6a", "#8fa6cf"] },
      wraps: { name: "Wraps", value: "#ded3be", mixed: ["#ded3be", "#c8ccd4", "#d6bd94"] },
      shoes: { name: "Shoes", value: "like suit", dark: 0.5, mixed: ["#2f3a56", "#4a3a54", "#503239"] },
      skin: { name: "Skin", value: "mixed", mixed: ["#e3ac84", "#a06a48", "#efc6a2", "#c48a62", "#7d5036"] },
    },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Blue", wear: { suit: "#56658f", band: "#c9605a" } },
      { name: "Violet", wear: { suit: "#7b5f8c", band: "#d9a554" } },
      { name: "Wine", wear: { suit: "#8a5060", band: "#8fa6cf" } },
      { name: "Jade", wear: { suit: "#4f7f78", band: "#e0b060" } },
      { name: "Shadow", wear: { suit: "#4a4a56", band: "#c9605a", wraps: "#b8bcc6" } },
      { name: "White", wear: { suit: "#d8d8dc", band: "#4f74a0", wraps: "#f0ece2", shoes: "#5a6072" } },
      { name: "Sunset", wear: { suit: "#b8704a", band: "#4a5a80" } },
    ],
  },
  {
    id: "king",
    name: "King",
    slots: {
      robe: { name: "Cloak", value: "mixed", mixed: ["#a04a58", "#56679c", "#7a5a92", "#4c8072", "#b5794a"] },
      tunic: { name: "Shirt and trousers", value: "#e2d3b4", mixed: ["#e2d3b4", "#c9d2dc", "#dbbd8f"] },
      gold: { name: "Crown and buckles", value: "#e3b252", mixed: ["#e3b252", "#d2d5dc", "#d99a72"] },
      hair: { name: "Hair and beard", value: "mixed", mixed: ["#efe9df", "#7a5238", "#c98d50", "#4a3630"] },
      shoes: { name: "Boots and gloves", value: "like robe", dark: 0.62, mixed: ["#632e37", "#354061", "#4c385b"] },
      skin: { name: "Skin", value: "mixed", mixed: ["#e0ab84", "#ecc09c", "#99643f", "#c48a62", "#74492f"] },
    },
    variants: ["beard", "young"],
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Red", wear: { robe: "#a04050", gold: "#e3b252", hair: "#efe9df" } },
      { name: "Blue", wear: { robe: "#4a609c", gold: "#e3b252", hair: "#7a5238" } },
      { name: "Violet", wear: { robe: "#7a5498", gold: "#d2d5dc", hair: "#efe9df" } },
      { name: "Emerald", wear: { robe: "#3f8068", gold: "#e3b252", hair: "#4a3630" } },
      { name: "Copper", wear: { robe: "#b5794a", gold: "#d99a72", hair: "#c98d50", tunic: "#c9d2dc" } },
      { name: "Ice", wear: { robe: "#8fb0cc", gold: "#d2d5dc", hair: "#efe9df", tunic: "#e6ebf0" } },
      { name: "Night", wear: { robe: "#3a3f60", gold: "#e3b252", hair: "#4a3630", tunic: "#a8aec4" } },
    ],
  },
  {
    id: "ghost",
    name: "Ghost",
    halo: { slot: "sheet", y: 0.6, power: 0.035 },
    slots: {
      sheet: { name: "Sheet", value: "mixed", mixed: ["#b9c5da", "#a9c6bd", "#c6b4d2", "#d3c2a2", "#a5bcd8"] },
      cheeks: { name: "Cheeks and bow", value: "#e08a94", mixed: ["#e08a94", "#e0a860", "#9a8fd0", "#6fb0b0"] },
      hat: { name: "Cap", value: "mixed", mixed: ["#5b7ba0", "#a5596a", "#64906f", "#8273a6", "#b98a4c"] },
      shoes: { name: "Shoes", value: "like hat", mixed: ["#5b7ba0", "#a5596a", "#64906f"] },
    },
    variants: ["curl", "cap"],
    without: { hat: "curl" },
    sets: [
      { name: "Mixed", wear: {} },
      { name: "Blue", wear: { sheet: "#a5bcd8", cheeks: "#e08a94", hat: "#4f74a0" } },
      { name: "Mint", wear: { sheet: "#a9c6bd", cheeks: "#e0a860", hat: "#4f8a70" } },
      { name: "Violet", wear: { sheet: "#c6b4d2", cheeks: "#e08a94", hat: "#7a64a0" } },
      { name: "Cream", wear: { sheet: "#d3c2a2", cheeks: "#d98a6a", hat: "#9a6a48" } },
      { name: "Rose", wear: { sheet: "#dcb4bc", cheeks: "#c06a84", hat: "#9a4f68" } },
      { name: "Snow", wear: { sheet: "#dfe4ea", cheeks: "#e08a94", hat: "#5b7ba0" } },
      { name: "Spooky", wear: { sheet: "#8f9ab8", cheeks: "#9a8fd0", hat: "#4a4f70" } },
    ],
  },
];

/** Some of them in one reel. (Not all: each has to be built.) */
export const MIXED_FIGURES: FigureInfo = { id: "mixed", name: "Mixed", slots: {}, kinds: ["wooden", "bee", "robot", "panda"], room: FIGURES.find((f) => f.id === "bee")!.room, sets: [{ name: "Mixed", wear: {} }] };

const byId = new Map([...FIGURES, MIXED_FIGURES].map((f) => [f.id, f]));
/** One that isn't known here (from a newer version) becomes the first one. */
export const figureOf = (id: string | null | undefined): FigureInfo => byId.get(id ?? "") ?? FIGURES[0];

export const newToys = (figure = FIGURES[0].id): StepsToys => ({ figure, sport: "cricket", wear: {} });

const COLOR = /^#[0-9a-f]{6}$/i;
/** The user's colours for a figure, without what it doesn't have or what isn't a colour. */
export function wearOf(toys: StepsToys | null | undefined, figure = figureOf(toys?.figure)): Choice {
  const out: Record<string, string> = {};
  const all: Slots = { ...SHARED_SLOTS, ...figure.slots };
  for (const [k, v] of Object.entries(toys?.wear?.[figure.id] ?? {})) {
    if (typeof v !== "string") continue;
    if (k === "variant" ? figure.variants?.includes(v) : all[k] && (v === "mixed" || COLOR.test(v) || (v.startsWith("like ") && !!all[v.slice(5)] && v.slice(5) !== k))) out[k] = v;
  }
  return out;
}

/** What can be coloured on this figure as it is now: what its hat doesn't show is left out. */
export const slotsOf = (figure: FigureInfo, wear: Choice): [string, Slot][] => Object.entries({ ...figure.slots, ...SHARED_SLOTS }).filter(([k]) => !wear.variant || figure.without?.[k] !== wear.variant);

/** Is this one of the looks in which only the ball's own way from step to step is there? The figures need the whole wall. */
export const roomForToys = (look: Pick<BeatStepsLook, "style" | "pair" | "floor" | "hidden" | "place" | "almost">) => look.style === "3d" && !look.pair?.on && !look.floor?.on && !look.hidden?.on && !look.place?.on && !look.almost;
const plain = new WeakMap<BeatStepsLook, BeatStepsLook>();
/** The look as it is drawn: where the figures have no room there are wooden steps instead. */
export function drawnLook(look: BeatStepsLook): BeatStepsLook {
  if (look.step !== "toy" || roomForToys(look)) return look;
  let p = plain.get(look);
  if (!p) plain.set(look, (p = { ...look, step: "wood" }));
  return p;
}
/** The figure of a reel in which figures hit the ball, and the kinds that take turns, with their colours. Null = other steps. */
export const toysOf = (look: BeatStepsLook): { figure: FigureInfo; kinds: { figure: string; wear: Choice }[] } | null => {
  if (look.step !== "toy" || !roomForToys(look)) return null;
  const figure = figureOf(look.toys?.figure);
  const wear = wearOf(look.toys, figure);
  return { figure, kinds: figure.kinds?.map((id) => ({ figure: id, wear: { ...wearOf(look.toys, figureOf(id)), ...wear } })) ?? [{ figure: figure.id, wear }] };
};
