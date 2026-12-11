/**
 * What changed in each app release, with steps to test it. Shown on the "What's new" page.
 * Newest first. `help` is an id from src/lib/editor/help.ts: "Show me" opens a reel and points at it.
 */
export interface ReleaseItem {
  id: string;
  title: string;
  what: string;
  test: string[];
  help?: string;
}

export interface Release {
  version: string;
  title: string;
  items: ReleaseItem[];
}

export const RELEASES: Release[] = [
  {
    version: "1.0.15",
    title: "A page to see what's new",
    items: [
      {
        id: "15-whats-new",
        title: "What's new page",
        what: "This page. It lists every update with steps to test it. Mark each one ✓ works or ✗ problem; your marks stay on this phone.",
        test: [
          "Tap the version chip (v1.0.15) at the top of the app: this page opens.",
          "Mark an item ✓, close the app and open it again: the mark is still there.",
          "Tap “Show me” on any item: a reel opens and the feature glows.",
        ],
      },
    ],
  },
  {
    version: "1.0.14",
    title: "Ask search, use photos 2–3 times, build-up shake, your name",
    items: [
      {
        id: "14-ask",
        title: "Ask Reel Studio (search any feature)",
        what: "A 🔍 button in the editor's top bar. Type what you want in your own words (Hinglish works too: “naam likho”, “photo hilao”). “Show me” takes you there, the second button does it for you. Works offline.",
        test: [
          "Open a reel, tap 🔍 at the top.",
          "Type “shake whole photo” → tap “Turn on Shake”: the photo under the white line shakes.",
          "Type “naam likho” → “Show me”: the name box glows.",
          "Type “watermrk” (a spelling mistake): it still finds Your name / watermark.",
        ],
        help: "ask",
      },
      {
        id: "14-uses",
        title: "Use a photo 1×, 2×, 3× or ★",
        what: "Under each photo in Media there is a 1× button: tap to cycle 1× → 2× → 3× → ★ (star = used 3 times and placed on the strongest beats). “Use all 2×” sets every photo at once. Repeats show a different part of the photo.",
        test: [
          "Media & style › Media: tap 1× under a photo until it shows 3×.",
          "Regenerate: that photo appears 3 times, each time a different part of it.",
          "Set one photo to ★: it lands on the drop.",
          "Try “Use all 2×”.",
        ],
        help: "use-times",
      },
      {
        id: "14-uses-sheet",
        title: "“How many times?” after picking photos",
        what: "Right after you pick photos, a small sheet asks how many times to use each one. You can turn it off with “Don't ask after picking”.",
        test: [
          "Add 2 photos: the sheet opens with both.",
          "Set one to 3×, tap Done: the 1× button under it shows 3×.",
          "Tick “Don't ask after picking”, add another photo: no sheet.",
        ],
        help: "add-media",
      },
      {
        id: "14-buildups",
        title: "Shake + zoom on drum rolls (triiii) and build-ups",
        what: "The app finds drum rolls and rising parts before a drop. They show as orange striped parts of the Beats row. The photo shakes and zooms more and more, then punches on the drop.",
        test: [
          "Use a song with a drum roll before the drop.",
          "Look for an orange striped part on the Beats row.",
          "Tap it: a Build-up block appears on the Beat FX row with a punch at its end.",
          "Play it: the shake grows until the drop.",
          "Style › “On build-ups” lets you pick Auto / Shake+zoom / Shake / Zoom / Off.",
        ],
        help: "buildups",
      },
      {
        id: "14-fill",
        title: "Fill missing beats with effects",
        what: "One tap puts an effect on every beat that has none. “Match the music” picks punches and flashes for loud beats and soft pulses for quiet ones; or choose one effect for all.",
        test: [
          "Media & style › Effects › Fill missing beats › Match the music › tap “Fill missing beats”.",
          "The Beat FX row fills up; the message says how many were added.",
          "Undo removes them all at once.",
        ],
        help: "fill-beats",
      },
      {
        id: "14-fx-tab",
        title: "Separate Effects tab in Edit",
        what: "Tap a photo › Edit now has its own Effects tab (Shake, Glow, RGB split, Motion blur, Pixelate…).",
        test: ["Tap a photo on the timeline › Edit › Effects.", "Turn on Shake: it shakes from start to end of that photo."],
        help: "clip-shake",
      },
      {
        id: "14-watermark",
        title: "Your name on the reel (watermark + end card)",
        what: "Type your name once: it shows small in a corner and as an end card in the last 1.5 seconds. Saved in Settings for new reels.",
        test: [
          "Edit (nothing selected) › Your name: type it.",
          "Play the end of the reel: the end card shows your name.",
          "Export: the name is in the saved video.",
          "Make a new reel: the name is already filled in.",
        ],
        help: "watermark",
      },
    ],
  },
  {
    version: "1.0.13",
    title: "Timeline at thumb reach, beats per shot, crops for repeats",
    items: [
      {
        id: "13-rows",
        title: "Time and Beats rows at the bottom, rows you can move",
        what: "The time ruler and Beats row sit at the bottom near your thumb. Drag ⋮⋮ to move a row; ⋯ › Make row small / bigger.",
        test: ["Open the timeline: Beats and time rows are at the bottom.", "Drag a row's ⋮⋮ grip up: the row moves.", "⋯ › Make row small: the row gets thinner."],
        help: "rows",
      },
      {
        id: "13-panel",
        title: "Resize the editing area",
        what: "Drag the bar above the panel up for more room, down for a bigger preview. Tap it to fold.",
        test: ["Drag the bar up and down.", "Tap the bar: the panel folds."],
        help: "panel-size",
      },
      {
        id: "13-center",
        title: "Tap a clip: the white line jumps to it",
        what: "Tapping a clip puts the white line in its middle so the preview shows that clip.",
        test: ["Tap a clip far from the white line: the line moves to it and the preview changes."],
      },
      {
        id: "13-beat-count",
        title: "Beat count and “add N more photos”",
        what: "The card in Media counts the song's beats and tells you how many photos or videos to add.",
        test: ["Add a song and 3 photos: the card says how many more to add."],
        help: "beat-count",
      },
      {
        id: "13-cut-every",
        title: "New shot on: Auto / every beat / every 2 / every 4",
        what: "Choose how often the photo changes, then re-cut.",
        test: ["Style › Beats and shots › New shot on › every beat › “Re-cut the reel with this setting”: a new photo on every beat."],
        help: "cut-speed",
      },
      {
        id: "13-crops",
        title: "Repeated photos show a different part",
        what: "When a photo is used again it shows a close-up or another side, not the same frame.",
        test: ["Use few photos with Every beat: repeats show different parts."],
        help: "crop",
      },
    ],
  },
  {
    version: "1.0.12",
    title: "Select several clips, copy from a neighbour",
    items: [
      {
        id: "12-select",
        title: "Select several clips (long-press)",
        what: "Long-press a clip, then tap others. Green ticks show what is selected; a bar says “N selected”. Edit changes all of them.",
        test: ["Long-press a clip, tap two more: 3 green ticks.", "Edit › Motion › pick one: all 3 change."],
        help: "select-many",
      },
      {
        id: "12-copy",
        title: "Copy from the left / right clip",
        what: "Copies motion, look and effects from the clip next to it.",
        test: ["Tap a clip › Edit › “From left clip”: it now moves like the one before it."],
        help: "copy-left",
      },
      {
        id: "12-playing",
        title: "Timeline keeps its place; line stays centred while playing",
        what: "The timeline no longer jumps back after an edit, and follows the white line while playing.",
        test: ["Scroll the timeline to the end, edit a clip: it stays there.", "Play: the timeline scrolls with the line."],
      },
    ],
  },
];

/** Older updates, before release notes were kept. */
export const EARLIER: string[] = [
  "Reel templates: copy a reference reel's cuts exactly",
  "Download a reel from a link and take the sound out of videos",
  "Template previews play by themselves, with an Auto-play switch",
  "Make a template from a reference reel (paste a link or pick a video)",
  "App version shown in the header",
];

export const LATEST_VERSION = RELEASES[0].version;

/** Every item id, for counting what's been tested. */
export const allItems = () => RELEASES.flatMap((r) => r.items);

/** sessionStorage: a help id (or "ask") the editor points at once it opens. Set by "Show me" on What's new. */
export const TRY_KEY = "rs-try";
