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
    version: "1.0.78",
    title: "Toy cricketers hit the ball",
    items: [
      {
        id: "78-toys",
        title: "Little cricketers that hit the ball",
        what: "A new ready look: figures stand on the wall and hit a real cricket ball with their bat, each hit on its beat. Pick one of 12 (wooden toy, doll, bee, robot, astronaut, panda, cat, teddy, dinosaur, ninja, king or ghost) or “Mixed”. Choose ready colours, or change the clothes, shoes, skin, bat, stand and light yourself.",
        test: ["Home › Beat Steps: add a song and go to Look.", "Tap “Toy cricketers”, the first ready look. The first time can take a few seconds.", "Under “Who hits the ball” tap some figures, then the ready colours, then “More colours”.", "Tap “Hear it” and check that the bat meets the ball on the beat, then export."],
        help: "steps-toys",
      },
      {
        id: "78-beats",
        title: "The ball follows the beat, not every small sound",
        what: "New Beat Steps reels now land on the main beats only. “Auto” is now called “Notes” and adds every note you clearly hear. If a song’s beat is hard to find, the app says so and offers the notes with one tap. A way you chose yourself, and reels you already made, stay as they are.",
        test: ["Add a song to a new Beat Steps reel: under “The ball lands on”, “Beats” is chosen.", "Tap “Notes” to hear the difference. If a slow song is hit twice as often as the music, tap “Half”."],
        help: "beat-steps",
      },
    ],
  },
  {
    version: "1.0.77",
    title: "Your name in 3D on the wall",
    items: [
      {
        id: "77-name",
        title: "Your name in 3D",
        what: "Type your name or your Instagram name and choose one of 19 kinds of letters: a trident emblem in blue or gold, lava stone, ice, a gold legend, a castle, show lights, diamonds, neon and more. It hangs on the wall when the reel starts, large at the end, or both. The ball and the steps never cover it, and the next reel remembers it. Your flat name in the corner and the end card step aside while it shows.",
        test: ["Home › Beat Steps: add a song and go to Look.", "Under “Your name in 3D on the wall” type your name and tap a kind of letters. The first one can take a few seconds to appear.", "Open “All 19 kinds of letters”, and choose the size and when it shows.", "Tap “Start” and “End” beside the video, then export."],
        help: "steps-name",
      },
      {
        id: "77-objects",
        title: "Real 3D objects on the wall",
        what: "Headphones, a microphone, a note, a boombox, a record, a camera, a heart, a star and more hang between the steps, with real light and shadow. Tick the ones you like.",
        test: ["In Look open Scene, and under “Pictures on the wall” tap “3D objects”.", "Tap the ones you want to see."],
        help: "steps-wall",
      },
    ],
  },
  {
    version: "1.0.76",
    title: "Up & down with Heavy is fast",
    items: [
      {
        id: "76-fast",
        title: "Up & down with Heavy no longer makes you wait",
        what: "Moving the white line in a long reel took seconds; now it takes a moment. In Up & down reels you made with Heavy in the last version, the ball can take another way, on the same beats.",
        test: ["In a Beat Steps reel choose “Up & down” and “Heavy”, and move the white line."],
        help: "steps-heavy",
      },
    ],
  },
  {
    version: "1.0.75",
    title: "You choose which beats the ball strikes",
    items: [
      {
        id: "75-heavy",
        title: "Heavy: steps only on the strong sounds, rolling in between",
        what: "You see every sound of your song as a bar. Drag the white line (dB): a sound that reaches it gets a step, and below it the ball rolls on the rail until the next strong one. Drag the two dots to choose the pitch (Hz): deep for the kick drum, middle for voices and guitar, high for hi-hats. The ball still strikes exactly on the sound.",
        test: ["Home › Beat Steps: add a song and tap “Heavy” under “The ball lands on”.", "Drag the white line up: there are fewer steps and more rolling. Drag it down: there are more steps.", "Tap Deep, Middle and High, or drag the two dots, and listen with “Hear it”.", "For a reel you made before: open Style and tap “Heavy” there. The app listens to an older song once more, which can take a moment."],
        help: "steps-heavy",
      },
    ],
  },
  {
    version: "1.0.74",
    title: "The steps are already there, and a size for the video",
    items: [
      {
        id: "74-there",
        title: "All steps stand there from the start",
        what: "Steps and rails no longer come out of the wall while the ball falls. The whole way is there before the ball comes, and each step still lights up on its beat. Going up and down, the ball no longer flies through a rail. Reels you made before stay as they were, until you change their steps, their way or their size.",
        test: ["Home › Beat Steps: add a song and go to Look.", "Press play and watch the bottom of the picture: every step is there already when it comes into view."],
        help: "steps-zoom",
      },
      {
        id: "74-zoom",
        title: "Minus and plus: how large everything is",
        what: "Minus shows more of the way with a smaller ball and smaller steps, down to 50 %. Plus goes closer, up to 120 %. The saved video has exactly that size. The heart, name or picture at the end stays large enough to read.",
        test: ["In a Beat Steps reel tap − or + beside the video (in the guided setup: under “Hear it”).", "Tap the number in the middle to go back to 100 %.", "Export the reel: it looks the same as on the screen."],
        help: "steps-zoom",
      },
    ],
  },
  {
    version: "1.0.73",
    title: "Every step, everywhere",
    items: [
      {
        id: "73-up",
        title: "Up & down with any step",
        what: "The ball can now go up and down with all 17 choices of steps, not only the small tiles: curved plates, light tubes, calm tubes, drums, piano keys, guitars, the whole band, neon, crystals and the rest. Changing the step keeps the ball going up and down, still on every beat.",
        test: ["Home › Beat Steps: add a song and go to Look.", "Tap “Up & down”, then open Steps and tap “Curved plates”, “Light tubes” or “Drums”: the ball still goes up and down.", "For any other look: open Steps and tap “Up & down” at the top. It stays when you choose another ready look."],
        help: "steps-up",
      },
      {
        id: "73-list",
        title: "All steps in one list",
        what: "Steps shows every step of every template: small tiles, curved plates, light tubes and calm tubes too. Two balls now fall on real tubes and real curved plates. “Flat glow” shows all balls, steps and walls as well: the ones marked 3D switch to “Real 3D” when you tap them.",
        test: ["In Look open Steps: “Small tiles”, “Curved plates”, “Light tubes” and “Calm tubes” are at the top.", "Under “Keep people watching” choose two balls, then change the steps to “Light tubes”."],
        help: "steps-up",
      },
    ],
  },
  {
    version: "1.0.72",
    title: "The ball goes up too, a cricket ball, and curved plates",
    items: [
      {
        id: "72-up",
        title: "Up & down: the ball strikes tiles above it",
        what: "The ball no longer only falls. It strikes a tile below, flies up against one above, and goes off the side of others, every strike on its beat. Many strikes are from below, in slow and in fast songs. Tiles are dark until they are hit, then they stay lit. In quiet parts the ball rolls down curved rails.",
        test: ["Home › Beat Steps: add a song and go to Look.", "Tap “Up & down”, then “Hear it”: watch the ball go up and strike on the beat.", "Tap “Up & down, cool” for soft blue, lilac and mint."],
        help: "steps-up",
      },
      {
        id: "72-cricket",
        title: "A real cricket ball",
        what: "Red leather with a raised white seam and its stitches. It spins along the seam as it flies. It can go with every look.",
        test: ["In Look open Ball and tap “Cricket ball”.", "The colours of its leather, light and seam can be changed below."],
        help: "steps-up",
      },
      {
        id: "72-plates",
        title: "New theme: Curved plates",
        what: "Long curved plates on bent black arms in front of a dark wall. Each one is almost black until its beat, then it takes its colour and keeps it. The ball gives a cool light and long soft shadows.",
        test: ["In Look tap “Curved plates”.", "For other colours: Steps › Colours of the steps."],
        help: "steps-up",
      },
      {
        id: "72-wall",
        title: "A wall in one plain colour",
        what: "“Smooth, one colour” has no pattern and no pictures. Choose any colour for it. Your own photos aren’t lost: hang them up again under Scene.",
        test: ["In Look open Wall, tap “Smooth, one colour”, and choose a colour."],
        help: "steps-up",
      },
    ],
  },
  {
    version: "1.0.71",
    title: "Light tubes, softer looks, and saving by itself",
    items: [
      {
        id: "71-tubes",
        title: "New theme: Light tubes",
        what: "The ball goes to and fro between two rows of long tubes that stand out of a dark wall. Each tube is dark until its beat; then it lights up and stays on. In quiet parts the ball rolls down a rail, and the pins behind it light up one by one. “Calm tubes” is the same in softer colours.",
        test: ["Home › Beat Steps: add a song and go to Look. Light tubes is chosen already.", "Tap “Hear it” and watch the tubes light up on the beats.", "Tap “Calm tubes” next to it."],
        help: "beat-steps",
      },
      {
        id: "71-wall",
        title: "Pictures on the wall",
        what: "Stickers hang behind the ball: cute pets, love, music or space. Your own photos can hang between them, or only yours. They hang where the steps hide them least.",
        test: ["In Look open Scene, and under “Pictures on the wall” tap a set.", "Tap “Add your own photos” and choose some.", "Tap “My photos” to see only yours, and the × to take one off."],
        help: "steps-wall",
      },
      {
        id: "71-soft",
        title: "Everything starts softer and cooler",
        what: "All older looks now start with less glow, a smaller ball and calmer colours. Reels you made before stay as they are, and the sliders still go as bright as before.",
        test: ["In Look tap a few ready looks, such as Chrome, Sweet hearts and Bubble pop.", "For more light: Ball › Ball glow, Steps › How strongly they light up, Hits › How strong."],
        help: "beat-steps",
      },
      {
        id: "71-save",
        title: "Saved by itself, with a name that says what it is",
        what: "When an export is finished, the video goes to your gallery without a tap. Its name is the theme, the date and the time, such as Light-tubes_2027-01-01_18-30. This works for every template. Your own name is used when you write one.",
        test: ["Export any reel and wait: “Saved to your gallery” appears, with the video’s name.", "Open Gallery › Reel Studio and look at the video’s name.", "Write a name under Export › File name and export again."],
        help: "export",
      },
    ],
  },
  {
    version: "1.0.70",
    title: "Beat Steps: two balls, and your own place",
    items: [
      {
        id: "70-pair",
        title: "Two balls, one love story",
        what: "Two photos fall separately, each on its own side, and the beats go to and fro between them. On the song’s big moment they meet. Then they dance together, and at the end the steps are a heart around both, with your names under it. Made to be sent to someone.",
        test: ["Home › Beat Steps: add a song, and in Look tap “Two balls”.", "Choose the left and the right photo, a colour for each, and write the names.", "Tap “Big moment” and “End”, then Make and export."],
        help: "steps-ideas",
      },
      {
        id: "70-place",
        title: "The ball bounces in your own place",
        what: "Take a photo of your room, desk or café and tap where the ball may land: a cup, a shelf, a table. It lands there exactly on the beats, and every hit lights up the real thing. In silent parts it flies high out of the picture and is back on the next beat.",
        test: ["In Look tap “My own place” and choose a photo.", "Tap 2 to 5 things in it; tap a number to take it away.", "Tap “Hear it”: it goes 1, 2, 3 on the beats."],
        help: "steps-ideas",
      },
    ],
  },
  {
    version: "1.0.69",
    title: "Beat Steps: keep people watching",
    items: [
      {
        id: "69-hidden",
        title: "A hidden picture",
        what: "Every landing of the ball shows one small piece of your photo on the wall, so people stay to see what it is. The part you choose, such as the face, stays dark until the end. Then the steps become a frame round the whole picture, with your words under it.",
        test: ["Home › Beat Steps: add a song, and in Look tap “Hidden picture”.", "Choose a photo, then tap the face in the small photo.", "Write something under it, like “It’s Bruno!”, and tap “End”.", "Make and export: the photo is in the video too."],
        help: "steps-ideas",
      },
      {
        id: "69-tower",
        title: "An endless tower",
        what: "Every reel is one floor. At the end the ball falls through a hole in the ground, and your next Beat Steps reel starts where it comes through the ceiling. The number goes up by itself, and every floor can have another look. You can call it FLOOR, LEVEL, DAY…",
        test: ["In Look tap “Endless tower”, then Make.", "Start another Beat Steps reel: it is Floor 2, with another look.", "Watch the end of the first and the start of the second: the hole is at the same place."],
        help: "steps-ideas",
      },
      {
        id: "69-almost",
        title: "The ball almost falls",
        what: "Just before the song’s big moment the ball rolls to the edge of a step, everything goes dark, and it is saved exactly on the beat. No beat is left out: every sound before it is still a hop or a shake.",
        test: ["In Look tap “Almost falls”, then “Big moment”.", "Tap “Hear it”: it lands on the loud beat."],
        help: "steps-ideas",
      },
    ],
  },
  {
    version: "1.0.68",
    title: "One button for the newest version",
    items: [
      {
        id: "68-download-latest",
        title: "Download the latest version in one tap",
        what: "There is a download button next to the version number at the top. It opens Chrome and downloads the newest app. The link is always the same, so you never have to copy a new one. It is also here on What’s new and in Settings.",
        test: ["Tap the download button next to the version number.", "Chrome opens and ReelStudio.apk downloads.", "Open the file and tap Update: your reels stay."],
      },
    ],
  },
  {
    version: "1.0.67",
    title: "Backlight: out of the dark, on the beat",
    items: [
      {
        id: "67-backlight",
        title: "New template: Backlight",
        what: "Add a photo or a video, and a song. Everything turns black, and a soft warm light behind you comes up on every beat, brightest exactly on it. A normal phone recording is enough: your room disappears. In quiet parts the picture gets darker, and in the song’s big moment the light opens up.",
        test: ["Home › Backlight (photo or video): add a photo or video and a song.", "In Light you see your own picture; tap “Hear it”.", "Tap a few looks, then Make.", "In another reel: Effects › Backlight."],
        help: "backlight",
      },
      {
        id: "67-edges",
        title: "Cleaner edges round you",
        what: "The line where you are cut out from the room now follows your hair and shoulders, without steps or a strip of the old wall. For Backlight and Beat Glow. A wide video in a tall Backlight reel shows your head and both shoulders, and where the video ends it fades into the black.",
        test: ["Make a Backlight reel from a video filmed sideways: nothing of you is cut at the sides.", "Open a Beat Glow reel, stop on a beat and look at the hair."],
        help: "backlight",
      },
      {
        id: "67-backlight-own",
        title: "Make the light yours",
        what: "11 ready looks, such as Golden stage, Alone in the fog, Silhouette, Candle and Moonlight. Change the warmth or any colour, the size, how hard the beat hits, how well you are seen, the bright edge on hair and shoulders, smoke, your shadow in the light, dust, and where the light is. Save your own mix as a look.",
        test: ["In Light, move “Warmth” and “How much it grows”.", "Tap “Save as my look”: it comes first in the list.", "Holding a microphone or guitar? Turn up “Show the room and what you hold”."],
        help: "backlight",
      },
    ],
  },
  {
    version: "1.0.66",
    title: "Beat Glow for gym videos",
    items: [
      {
        id: "66-beat-glow",
        title: "A light behind you on every beat",
        what: "Your video goes dark like a film, and a light behind you hits on every beat: one for the kick, one for the clap. It gets dark for one beat before the song’s big moment, then everything shines. 8 ready looks: Neon ring, Red power, LED studio, On stage, Purple outline, Hexagon gym, Fire smoke, and Black and white.",
        test: ["Home › Beat Glow (gym): add a video of yourself and a song, pick a look, then Make.", "Or in any reel: Effects › Beat Glow, tap a look.", "Play it: the light sits behind you and hits on the beat.", "Tap “Beat Glow” on the timeline to change lights, colours and darkness."],
        help: "beat-glow",
      },
    ],
  },
  {
    version: "1.0.65",
    title: "Water drops: a photo that moves with the song",
    items: [
      {
        id: "65-water",
        title: "New template: Water drops",
        what: "Add one photo or more, and a song. The photo stays still: no cuts, slides or zooms. On every beat a clear drop falls on it, and its rings bend the photo a little, like real water. One big, slow wave comes at the song’s best moment. Without music nothing falls, and the photo only floats by a hair.",
        test: ["Home › Water drops (photo), and add a photo.", "Add a song and choose the length.", "Watch the preview in Water, then tap Make reel."],
        help: "water-drops",
      },
      {
        id: "65-control",
        title: "Make the water yours",
        what: "Drops fall on every beat; you can also add a tiny one for each fast note, or keep only the strong beats. Set how strong and how big the drops are, and how much the photo floats (Off keeps it perfectly still). Tap the photo where drops should fall, to keep a face clear. With more photos, each next one opens softly inside a ring on a strong beat.",
        test: ["In Water, move “Drop strength”.", "Tap the small photo in two places: the drops take turns there.", "After making the reel, tap “Water drops” on the timeline to change it again."],
        help: "water-drops",
      },
    ],
  },
  {
    version: "1.0.64",
    title: "Beat Steps in real 3D",
    items: [
      {
        id: "64-3d",
        title: "A real 3D world for the ball",
        what: "New Beat Steps reels are now in real 3D: light that falls on the wall, long shadows, metal that mirrors its room, and steps that stand on arms. There are 16 ready looks, such as On stage, Neon night, Sweet hearts, Cosy home and Winter night. The old look is still there as “Flat glow”, and reels you made before keep it until you change it.",
        test: ["Home › Beat Steps, add a song and go to Look.", "Tap a few of the ready looks: the preview changes at once.", "Tap “Surprise me” for a new mix.", "Compare “Real 3D” and “Flat glow” at the top."],
        help: "beat-steps",
      },
      {
        id: "64-choices",
        title: "Many more balls, steps, walls and cameras",
        what: "Balls of chrome, gold, rainbow, soap bubble and pearl. Steps of chrome, rainbow metal and wood, and instruments: drums, guitars, piano keys, a xylophone, or the whole band. Walls with a stage curtain, a neon grid, hearts, bricks or wood, with windows and lamps. A ladder rail or a glowing pipe for quiet parts. The camera can be tilted, straight, swinging or close, and snow, petals, gold dust, confetti, rain or bubbles can fly through the air.",
        test: ["In Look, open Ball, Steps, Hits, Wall and Scene.", "Steps › Whole band and Hits › Music notes, then play it.", "Scene › Swinging and Snow."],
        help: "beat-steps",
      },
    ],
  },
  {
    version: "1.0.63",
    title: "Beat Steps: every note is hit, and a new way down",
    items: [
      {
        id: "63-every-note",
        title: "The ball lands on every note",
        what: "The app listens much more closely: drums, piano, guitar and singing, soft notes, and runs of about ten notes a second. Reels you made before listen to their song again when you open them. In the Song step you choose what the ball lands on: Auto, All, Beats, Half or Strong.",
        test: ["Open a Beat Steps reel, or make one with a fast song.", "Play a fast part: the ball hits a step on each note.", "Too many hits? Choose “Beats” in the Song step."],
        help: "beat-steps",
      },
      {
        id: "63-way-down",
        title: "Right and down, left and down",
        what: "The steps lean, and the ball shoots from one side to the other. Fast notes become a staircase. In parts without music it rolls down a rail that winds from side to side. The steps stand on pins in front of the wall, with long shadows, and stay lit after they are hit.",
        test: ["Play a Beat Steps reel.", "In Look › Steps, try “Side to side” and “Stairs”.", "Use a song with a quiet part: the ball rolls down the rail there."],
        help: "beat-steps",
      },
      {
        id: "63-headings",
        title: "Tapping a heading no longer changes a setting",
        what: "Tapping the words above a row of choices, such as Resolution, Format or Start, used to press the first button under them without asking. Now only the buttons do something.",
        test: ["Open Export and tap the word “Resolution”: your choice stays."],
      },
    ],
  },
  {
    version: "1.0.62",
    title: "Crop any sound, and AI Talk stays matched after every cut",
    items: [
      {
        id: "62-crop-sound",
        title: "Crop for sounds",
        what: "Tap a song, voice or recording on the timeline, then Crop. You see the whole sound: drag its yellow ends, or play it and tap “Start here” and “End here”. AI Talk has the same Crop in its first step.",
        test: ["Tap a sound on the timeline › Crop.", "Drag a yellow end, then tap Play: only that part is heard.", "Tap “Use all”: the whole sound is back."],
        help: "crop-sound",
      },
      {
        id: "62-talk-follows",
        title: "AI Talk: everything is cut together",
        what: "Trim, crop, split or delete a part of the recording or of the picture, and the same moment goes from the sound, the picture, the ball and the words. No silent holes, and AI 1 and AI 2 light up at the right time. Making the reel again keeps your cuts.",
        test: ["In an AI Talk reel, trim the start of the sound.", "Play it: the talk starts at once, and the right AI lights up.", "Trim the picture: the sound gets shorter too."],
        help: "ai-talk-sound",
      },
      {
        id: "62-talk-new-sound",
        title: "AI Talk: use a recording you cut in another app",
        what: "Add it in Music and say it is the new recording. The app listens to it, and takes over who talks when from your old recording. You can also add more of the talk, or quiet music under it. “Match again” is there if something still looks wrong.",
        test: ["In an AI Talk reel, open Music and add a shorter version of your recording.", "Tap “The new recording of the talk”.", "Play it: the ball and the two AIs follow the new sound."],
        help: "ai-talk-sound",
      },
      {
        id: "62-ball-on-picture",
        title: "AI Talk: the ball stays on the picture",
        what: "Move, zoom or crop the picture, or change the screen shape: the ball goes along with it.",
        test: ["In an AI Talk reel, tap the picture › Crop › Position, and zoom in."],
        help: "ai-talk",
      },
    ],
  },
  {
    version: "1.0.61",
    title: "Beat Steps: a glowing ball that lands on every beat of your song",
    items: [
      {
        id: "61-beat-steps",
        title: "New template: Beat Steps",
        what: "Add only a song. A glowing ball falls from step to step and lands on every beat. When there is no beat, it glides on a line of light. It bursts at the song’s biggest moment, and at the end all steps fly together into a heart, a star, a music note, a name or your logo.",
        test: ["Home › Beat Steps: add a song and wait for the beats.", "Drag the bright part to choose which part of the song plays.", "Look: tap the ready looks, then Hear it.", "Make reel, watch it, and export it."],
        help: "beat-steps",
      },
      {
        id: "61-beat-steps-look",
        title: "Everything about it can be changed",
        what: "6 balls (also your own photo or logo), 6 kinds of steps, 6 effects for the landings (as many as you like), 5 walls (also your own faint video) and 6 endings, with your own colours, sizes and glow. “Surprise me” mixes a new look.",
        test: ["In the Look step, open Ball, Steps, Hits, Wall and End, and try the choices.", "After making the reel, tap “Beat steps” on the timeline and change a colour.", "Move a beat on the Beats row: the ball lands there."],
        help: "beat-steps",
      },
      {
        id: "61-word-times",
        title: "Song words: better timing for pasted words",
        what: "With “Match them to the song”, each pasted word now keeps the moment it was heard, not only its line.",
        test: ["Text › Song lyrics › Paste the words › Match them to the song, then play."],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.60",
    title: "Clean voice: a much stronger noise remover and voice enhancer",
    items: [
      {
        id: "60-clean-voice",
        title: "Clean voice for every clip with talking",
        what: "Takes away traffic, a fan, typing, wind and gym music around a voice, makes the words clearer and evens out the loudness. It runs on your phone, without internet: your recording is not sent anywhere. You can go on editing meanwhile, and the export waits for it.",
        test: ["Tap a clip with talking, then Volume › Clean voice.", "Wait for the bar, then play and switch it off and on to hear the difference."],
        help: "clean-voice",
      },
      {
        id: "60-ai-talk-clean",
        title: "AI Talk and Simple use it too",
        what: "In AI Talk it is on from the start: the ball follows the voices and no longer the noise, and the two AIs are told apart better. In Simple without a song there is a switch in the Song step. The ChatGPT reels use the new remover too. Also fixed: your own picture in AI Talk is no longer lost when you add it while another picture is being made.",
        test: ["Home › AI Talk: add a recording with noise in it. Tap Listen, and switch Clean voice off and on.", "Home › Simple, no song: switch on Clean voice in the Song step."],
        help: "clean-voice",
      },
    ],
  },
  {
    version: "1.0.59",
    title: "New template: AI Talk (two AIs and a ball that sparks with their voices)",
    items: [
      {
        id: "59-ai-talk",
        title: "New template: AI Talk",
        what: "Add a recording of two AIs talking, in any language. The picture stays still and the ball between them grows and sparks with the voices. The AI who talks lights up and the other goes dim. Your title is at the top, and the lower part is free for captions. Nothing is cut.",
        test: [
          "Home › AI Talk: add your recording (sound or video).",
          "Who talks: play it and check the two colours. Tap a block to change who talks in it, or tap an AI’s button when it starts.",
          "Look: type the title and pick colours. The preview changes at once.",
          "Make reel, watch it, and export.",
        ],
        help: "ai-talk",
      },
      {
        id: "59-ai-talk-look",
        title: "Your own colours and picture",
        what: "Three colours for each video: AI 1, the ball and AI 2. Use your own picture (one with both AIs, or one per AI), and move or resize the ball. The next AI Talk reel starts with your last colours.",
        test: ["Look step: tap another colour set, then change one colour yourself.", "Tap “Use my own picture” and pick one or two photos.", "After making the reel: tap “Talking ball” on the timeline and change its size."],
        help: "ai-talk",
      },
    ],
  },
  {
    version: "1.0.58",
    title: "New template: Simple (whole video, no cuts)",
    items: [
      {
        id: "58-simple",
        title: "New template: Simple",
        what: "Your whole video with a song, effects on the big beats, and your text. Nothing is cut and nothing moves on its own. Cut by hand if you want to: making the reel again keeps your cuts and only changes the beat effects.",
        test: ["Home › Simple: add a video, a song and your words, then Make reel.", "On the timeline there is one clip, as long as your video.", "Stop the line, tap the video, Split: only your cut is there."],
        help: "simple",
      },
    ],
  },
  {
    version: "1.0.57",
    title: "An easier editor: swipe, tap, split, and a cleaner screen",
    items: [
      {
        id: "57-timeline",
        title: "Swipe the timeline, cut at the line",
        what: "The white line stays in the middle and the video moves under it. Tapping a clip no longer moves the line, so Split cuts exactly where you stopped. To move a clip, hold it until it lifts, then drag. Hold and let go to select several. Tapping an empty place closes the tools.",
        test: [
          "Swipe the timeline: the time and the picture follow.",
          "Tap the clip under the line, then Split: it is cut at the line.",
          "Hold a clip, then drag it to a new place.",
          "Tap an empty place under the clips: the tools close.",
        ],
        help: "split",
      },
      {
        id: "57-picture",
        title: "Tap things in the picture",
        what: "Tap your text or a clip in the preview to select it, then drag to move it. Messages are short and show over the video, so they never cover a button.",
        test: ["Tap the words in the preview: the text’s tools open.", "Drag the words: they move."],
        help: "text",
      },
      {
        id: "57-screen",
        title: "A cleaner editing screen",
        what: "Under the timeline you see Media, Music, Text, Effects, Style and Transitions by name. Tap a clip and its tools take their place, most used first, with related tools as tabs of one panel. The clip stays in view above every tool. Screen shape, quality, Before, safe zones and the rest are under ⋯ at the top. Filters are shown on your own clip, and effects and motion come first in their panels.",
        test: ["Tap a clip › Filter: every filter is shown on your clip.", "Tap Crop: Position, Rotate and Background are beside it.", "Tap ⋯ at the top: screen shape, quality and Before are there."],
        help: "clip-tools",
      },
      {
        id: "57-setup",
        title: "Guided setup in 4 steps",
        what: "Clips, Song, Style, Make. Everything else (cutting videos, how they play, steadying, song words, filter, beat effects, text, length) is still there under “More options” in its step, with what it is set to now.",
        test: ["Tap New, add clips, tap Next, add a song, tap Next, pick a style, tap Make reel.", "Open More options in a step, change something, tap Done: you are back in the step."],
        help: "wizard",
      },
      {
        id: "57-home",
        title: "Four tabs on the home screen",
        what: "Home, Projects, Templates and More. Post, Library, Transitions, Effects, Settings and What’s new are under More.",
        test: ["Tap More and open the Library."],
      },
    ],
  },
  {
    version: "1.0.56",
    title: "A better timeline: exact trims, tools at the bottom, and everything on many clips",
    items: [
      {
        id: "56-trim",
        title: "Trim exactly where you want",
        what: "The white edges of a clip are bigger, and while you drag one you see the picture at the edge, the clip’s length, and the other clips moving. Snap on: the cut lands on the beat nearest to your finger. Snap off: it stops exactly where you let go. Slow-motion clips start at the right picture, overlay clips no longer slide over each other, and the timeline scrolls when you drag to the edge of the screen.",
        test: [
          "Tap a clip and drag its right edge: the length shows at the top and the preview shows the last picture.",
          "Tap Snap to turn it off and trim again: it stops where you let go.",
          "Drag the left edge: the small pictures and the preview start from there.",
          "Hold a clip and drag it to the edge of the screen: the timeline scrolls.",
        ],
        help: "beat-snap",
      },
      {
        id: "56-tools",
        title: "Tools at the bottom",
        what: "Tap a clip and its tools appear at the bottom: Split, Trim, Delete, Speed, Volume, Filter, Adjust, FX, Motion, Transition, Crop, Rotate, Position, BG, Blur, Opacity, Cut-out and more. Each one opens a small panel, so you keep seeing the video. The + between two clips adds a transition, and rows with nothing on them are hidden.",
        test: ["Tap a clip and swipe the bar at the bottom.", "Tap Opacity and move the slider, then ✓.", "Tap ‹, then the + between two clips, and pick a transition."],
        help: "clip-tools",
      },
      {
        id: "56-many",
        title: "Every setting on many clips",
        what: "Select several clips and every tool and every tab in Edit works on all of them: volume, speed, length, filter, colours, effects, motion, crop, position, rotation, opacity, blur, cut-out, text style, lights and fades. “Different” shows when the clips have different values. Copy style and Paste style take one clip’s settings to others.",
        test: [
          "Long-press a clip, tap two more, then tap Volume and move the slider: all three change.",
          "Tap Done, then drag the edge of one: all of them are trimmed by the same time.",
          "Tap one clip › Copy style. Select others › Paste style.",
        ],
        help: "select-many",
      },
    ],
  },
  {
    version: "1.0.55",
    title: "ChatGPT challenge reels, and clean voices",
    items: [
      {
        id: "55-challenge",
        title: "ChatGPT challenge (Home or Templates)",
        what: "ChatGPT gives you a challenge, you do it, and people stay to see how it ends. The reel opens with your hardest moment, then the dare (voices only) and the challenge on a card. The song starts with the challenge: pieces of it on the beats, with your close-ups and a rep counter or a clock. The last reps play uncut with your own sound and the song low. Then “Passed” or “Failed” with the song back, and ChatGPT’s reaction.",
        test: [
          "Home › ChatGPT challenge. Add the dare, tap Copy the request, send it in the same ChatGPT chat and paste the answer: every field fills in.",
          "Add the video of the whole challenge first, then the close-ups, and cut them.",
          "Count: tap Start, then once for every rep. The green part is what plays uncut.",
          "Add the reaction and a song, and tap Make reel. The counter goes up with your reps and ends on the last one.",
        ],
        help: "challenge",
      },
      {
        id: "55-voice",
        title: "Clean voices (ChatGPT talks)",
        what: "The sound of your talk with ChatGPT is cleaned by itself: less background noise, a little bass, clearer words, and both voices equally loud. Works on the phone, nothing is uploaded. Loud gym music or other people talking can’t be taken out completely.",
        test: [
          "Add a talk in the Chat step and wait for “Cleaning the voices”.",
          "Play it and turn “Clean the voices” off and on to hear the difference.",
          "Export: the reel has the cleaned voices.",
        ],
        help: "challenge",
      },
    ],
  },
  {
    version: "1.0.54",
    title: "Ask ChatGPT workout reels, and a Cut step before the timeline",
    items: [
      {
        id: "54-ask",
        title: "Ask ChatGPT workout (Home or Templates)",
        what: "A template for a daily series. Add the video where you ask ChatGPT for a workout, paste its answer, and add one clip per exercise. The reel opens with a second of your hardest lift and the day, then your talk with voices only and without silent gaps, then the workout as a list. The song starts with the workout: each exercise plays in one piece with its name on it and changes on a strong beat. The next reel takes over your song, filter and effects, and counts the day up.",
        test: [
          "Home › Ask ChatGPT workout. Add the talk: “In the reel” shows how long it plays without its gaps.",
          "Paste ChatGPT’s answer and check the names and sets.",
          "Add one clip per exercise, cut them, pick a song and tap Make reel.",
          "Play it: no song during the talk, and the song starts with the first exercise.",
          "Start another one: the day is one higher and the song is already there.",
        ],
        help: "ask-chatgpt",
      },
      {
        id: "54-cut",
        title: "Cut step (guided setup, after Media)",
        what: "Your videos open one after the other. Drag the yellow ends to pick the part that plays, and drag, pinch or zoom the picture to place yourself in the frame. Only that part goes to the timeline, in every style. The video itself is never changed.",
        test: [
          "New reel › add videos › Next: the Cut step opens. Pick a part and zoom in on yourself.",
          "Generate: every clip shows only the part you picked, framed as you placed it.",
          "Open the guided setup again and change the cut: the new part is used.",
        ],
        help: "cut-step",
      },
    ],
  },
  {
    version: "1.0.53",
    title: "Faster exports of 4K videos, and a report of where the time went",
    items: [
      {
        id: "53-ready-copies",
        title: "Ready copies of 4K videos (Settings › Fast export)",
        what: "A 4K video (from a pro camera, say) gets a 1440p copy in the phone's memory, made in the background after you add it. The export reads the copy instead of the big file, which is most of the work of exporting 4K, and a 1080p reel looks just as sharp. A clip that zooms in too far, or a 1440p export, still reads the original. Copies wait while an export runs, use about 100 MB per minute of video, and can be turned off (which deletes them) in Settings. Your original videos are never changed.",
        test: [
          "Add a 4K video, then open Settings › Fast export: it says “Making a ready copy…” and then “1 ready copy”.",
          "Export a reel with that video and compare the time with an export from before the copy was ready.",
          "Play the export: the same moments as before, upright, as sharp.",
        ],
        help: "fast-export",
      },
      {
        id: "53-time-report",
        title: "Where the time went (Export)",
        what: "After an export, tap “Exported in … · where the time went” to see how long reading your videos, drawing the effects, the video encoder, the sound and writing the file each took, with a tip for the biggest one. Saving to the gallery shows how long it took too.",
        test: ["Export any reel and open “where the time went” under the finished video.", "Tap Save to gallery: the message ends with how long it took."],
        help: "fast-export",
      },
      {
        id: "53-video-end",
        title: "Clips that run to the end of a video export smoothly",
        what: "When a clip reached the last second of its video, the export read that whole second again for every remaining frame, and with 4K footage two clips ending together could stop the app. The last frames are now kept and used straight away.",
        test: ["Make a reel whose clips use the very end of a 4K video (Continue video does this) and export: it doesn't slow down or stop near the end."],
        help: "fast-export",
      },
      {
        id: "53-small-speedups",
        title: "Quicker blur and gallery save",
        what: "A strong Blur or Blur pulse layer is drawn at a quarter of the size and scaled up (it looks the same, for a fraction of the work), and saving to the gallery sends the video in bigger pieces.",
        test: ["Add Effects › Blur the start and export: the blur looks as before."],
        help: "fast-export",
      },
    ],
  },
  {
    version: "1.0.52",
    title: "AI editor: tell Claude what to change, and a Slow-mo travel template",
    items: [
      {
        id: "52-travel-slow",
        title: "Slow-mo travel template (Style › Slow motion)",
        what: "For trips and walks: normal speed until the drop, then dreamy slow motion with a soft flash, golden or teal-and-orange colours, cinema bars, gentle camera drift, the place name on the drop (“Ramoji Film City” to start with; type your own in the Text step) and a freeze to end on.",
        test: [
          "Guided setup with a song that has a drop and your walking videos; in Style pick Slow motion › Slow-mo travel; Generate.",
          "Normal speed at first, slow motion from the drop with one soft white flash, the place name in wide letters on the drop, “a day to remember” at the end over a freeze.",
          "In the Text step, change the place to any other name: the reel shows your words.",
        ],
        help: "slow-templates",
      },
      {
        id: "52-ai-editor",
        title: "AI editor (the robot button at the top)",
        what: "Type what you want, like “make it cinematic” or “start with my best rep”, and Claude edits the reel with the editor's own tools: it looks at your videos and the reel, deletes, trims, picks footage, adds speed edits, effects, filters, transitions and text, then watches the result and fixes it. A whole request is one Undo. Follow-ups like “a bit slower” work. It needs your own Claude API key (console.anthropic.com › API keys), kept on this phone only, and internet; everything else still works offline.",
        test: [
          "Open a reel, tap the robot button, paste your Claude API key and Save.",
          "Tap “Make it cinematic”: the steps appear one by one and the preview changes; Claude ends with what it changed.",
          "Tap “Undo AI edit”: the reel is back as it was.",
          "Ask a follow-up, for example “add a hook text at the start”.",
        ],
        help: "ai-editor",
      },
    ],
  },
  {
    version: "1.0.51",
    title: "Edit like a real editor: delete a part and the video moves up, the song stays",
    items: [
      {
        id: "51-close-up",
        title: "Delete or trim a part: the next clips move up, the song and beat effects stay",
        what: "On the main row, deleting or trimming a clip closes the gap again: the clips after it move up onto the beats. The song and the beat effects (and lights) now stay exactly where they are, on the song's beats, instead of moving with the clips. With Continue video, the end of the reel fills up with the rest of your video, up to the song's end. (This replaces 1.0.50's black gap and its “Close gaps on main row” switch; “Delete, leave a gap” is still in the clip's ⋯ menu.)",
        test: [
          "Continue video with a long video (for example a 40 s deadlift video) and a 30 s song. Generate: the video plays from its start with nothing skipped, until the song ends.",
          "Select the clips from 10 s to 20 s and Delete: the video from 20 s moves up to 10 s, and the end of the reel now shows the video after 30 s.",
          "The beat effects and the song haven't moved: the effects still hit on the same beats.",
        ],
        help: "delete",
      },
      {
        id: "51-song-once",
        title: "The song plays once (no repeat)",
        what: "With Continue video and a song shorter than your videos, the song isn't repeated any more: the reel ends with the song, and your video plays straight from its start with no part skipped. Delete the parts you don't want on the timeline and the rest of the video moves in.",
        test: ["Continue video with a 15 s song and a 30 s video: the reel is 15 s, one song clip on the music row, the video plays from 0 s with no jumps."],
        help: "continue-video",
      },
    ],
  },
  {
    version: "1.0.50",
    title: "Your whole video on the beats: the song repeats, trims leave a gap, and Make reel now",
    items: [
      {
        id: "50-song-repeat",
        title: "Continue video never drops part of your video",
        what: "With Order › Continue video and a song shorter than your videos, the song now plays again from its start (as often as needed) instead of small bits of the video being skipped to fit. Every video plays whole, the cuts and beat effects stay on the beats to the end, and the music row shows one clip per play of the song. The Beat FX step's preview plays the song through its repeats too, so its hits are still the reel's hits.",
        test: [
          "Guided setup with a short song (for example 15 s) and a longer video (30 s or more). In Order, pick Continue video.",
          "In Beat FX, pick Clean: the line under the preview says your song plays twice (or more) so your whole video is used. Play it: the song starts again and the effects keep hitting.",
          "Generate and play the reel: the video runs start to end with no jumps, and the music row shows the song again (“again 2”).",
        ],
        help: "continue-video",
      },
      {
        id: "50-trim-gap",
        title: "Trimming a clip leaves a black gap; the music and beats stay put",
        what: "On the main row, trimming a clip (dragging its edge, or Trim start / Trim end here) or deleting it now changes only that clip: the cut part shows black, and the other clips, the music, the beats and the beat effects stay exactly where they were. To have the next clips move up onto the beats as before, tick “Close gaps on main row” on the timeline.",
        test: [
          "Generate a reel, put the white line inside a clip and tap Trim end here: a black gap appears, and the clips after it don't move.",
          "Delete a clip: its place shows black; the beat effects and music stay where they were.",
          "Tick “Close gaps on main row” and trim again: the next clips move up onto the beats.",
        ],
        help: "trim-here",
      },
      {
        id: "50-make-now",
        title: "Make reel now, straight from Beat FX",
        what: "The Beat FX step has a Make reel now button: it makes the reel with what you picked so far (your beat effects exactly as the preview showed) and opens the timeline, skipping Style, Text and the other steps.",
        test: ["In the guided setup's Beat FX step, pick Clean and tap Make reel now: the reel is made and the timeline opens, with the same number of effects the step showed."],
        help: "beat-recipe",
      },
    ],
  },
  {
    version: "1.0.49",
    title: "Reel templates fill each shot with footage that looks like it",
    items: [
      {
        id: "49-shot-match",
        title: "Each shot of a reel template gets your matching footage",
        what: "Making a template from a reel now also looks at who is in each of its shots: a close-up, a medium or a wide shot, where the person stands and how much they move. When you Generate, each shot gets the part of your photos and videos that looks most like it, instead of the next clip in line, and its copied zoom or pan aims at you. The first time, the app looks at your clips for people (a progress bar shows on the preview); it remembers them after that. It works offline: the person finder is part of the app. Turn it off in Style › Match my clips to the reel’s shots.",
        test: [
          "Templates › Make a template from a reel, with a reel that has close-ups and wide shots. The review shows a People line, and each shot in the list says close-up, medium or wide.",
          "Pick the template for a reel with gym clips filmed close and from further away, and Generate: the progress bar shows while your clips are looked at once.",
          "Play it: close-up shots of the reference show your close footage, wide shots your wide footage. Tap a clip › Edit › Motion to see which shot it copies.",
          "Generate again: no progress bar this time (your clips are remembered).",
        ],
        help: "shot-match",
      },
      {
        id: "49-continue-pattern",
        title: "Continue video keeps a reel template’s rhythm",
        what: "With a template made from a reel and Order › Continue video, every cut now follows the reel’s pattern of shots, also where one video ends and the next begins (before, that cut went on the last beat the video reached, and the template’s rhythm drifted).",
        test: [
          "Pick a reel template, then Order › Continue video with two or three videos, and Generate.",
          "The cuts follow the template’s shot lengths all the way, also between videos.",
        ],
        help: "shot-match",
      },
    ],
  },
  {
    version: "1.0.48",
    title: "Beat FX shows exactly what the reel gets, also with Continue video",
    items: [
      {
        id: "48-beat-fx-window",
        title: "No extra beat effects after Beat FX when you use Continue video",
        what: "With “Continue video” the reel is as long as your videos, but the Beat FX preview played only the reel length (e.g. 15 s), so Generate found more big hits in the longer part of the song and added more effects than the preview showed. The preview now plays exactly the part of the song Generate will use, and says how long it is (“… s of the song (as long as your videos)”).",
        test: [
          "Add a long video, pick Continue video in Order, then pick Clean in Beat FX and note the number of effects.",
          "Generate: the FX row has the same number of effects as the preview said.",
        ],
        help: "beat-recipe",
      },
    ],
  },
  {
    version: "1.0.47",
    title: "A Slow-mo walk template, and every setup step in view",
    items: [
      {
        id: "47-slow-walk",
        title: "Slow-mo walk: the gym walk-in reel in one tap",
        what: "A new template in Style › Slow motion. Your walk plays at normal speed until the song’s drop, then goes into smooth slow motion with one Big combo hit (flash + zoom + shake) on the drop. It ends on a freeze, with cinema bars and a dark gym look (Beast mode, Gritty or Mono muscle), and a big line on the drop plus a closing line at the end (“no days off” / “built, not born”: type your own).",
        test: [
          "Film the walk at 60 or 120 fps if you can, from a low angle.",
          "In the guided setup’s Style step (or Style), pick Slow-mo walk in the Slow motion group, then Generate.",
          "Play it: normal speed, then slow motion and a big hit on the drop, cinema bars, and a freeze near the end.",
        ],
        help: "slow-templates",
      },
      {
        id: "47-steps",
        title: "The guided setup shows all its steps",
        what: "The step bar at the top wraps onto a second line instead of hiding the last steps, and on a phone the step you are on shows its name.",
        test: ["Open the guided setup: all 14 steps are visible, and the current one shows its name."],
        help: "wizard",
      },
    ],
  },
  {
    version: "1.0.46",
    title: "Beat effects your way: by loudness in dB, by instrument, or by tapping along",
    items: [
      {
        id: "46-beat-fx-step",
        title: "A new Beat FX step: your video plays with the song while you choose the hits",
        what: "In the guided setup, after Filter. The song’s beats are grouped by how loud they really are, in dB (Big hits 0 to −3 dB, Strong, Medium, Soft: 3, 4 or 5 groups, and you can move the lines between them), or by instrument (kick, snare, hi-hat). Give each group an effect or a Random mix (never the same effect twice in a row, heavier effects on louder beats), set How busy and the shortest gap, and louder beats hit harder. One-tap starts: Gym hype, Clean, Max energy, Kick & snare, Only the drop. Generate puts exactly these hits on the reel.",
        test: [
          "Open the guided setup with a song and a gym video, and go to the Beat FX step.",
          "Tap Gym hype, then Play: the effects hit on the loud beats; the badge shows each beat’s dB and group.",
          "Set a group to Random mix and tap Shuffle mix: the effects change. Drag a dB line: the beat counts change.",
          "Generate: the reel has the same effects as the preview.",
        ],
        help: "beat-recipe",
      },
      {
        id: "46-beat-by-hand",
        title: "Change one beat, tap along, a big combo on the drop, and cuts on the big hits",
        what: "Tap a bar under the preview to give just that beat its own effect (or none). Tap along while it plays to put hits exactly where you feel them. The drop can get one Big combo hit (flash + zoom + shake), and “Change clip on the big hits” cuts to the next clip on the loudest beats. Save your setup as your own recipe and use it on the next reel in one tap.",
        test: [
          "In Beat FX, tap one bar and choose Shake: that beat shakes in the preview.",
          "Play and press Tap along on a few moments: blue dots appear and those moments hit.",
          "Turn on Big combo on the drop and Save as my recipe; start another reel and tap your saved recipe.",
        ],
        help: "beat-recipe",
      },
    ],
  },
  {
    version: "1.0.45",
    title: "Gym filters with the HD look",
    items: [
      {
        id: "45-gym-filters",
        title: "Six gym filters that make workout videos look sharp and HD",
        what: "A new “Gym · HD” group at the top of every filter list: Clean HD (crisp, true colours), Pump (warm glowing skin, muscles pop), Gritty (raw, low colour, hard contrast), Beast mode (dark and intense with a red edge), Iron (cold steel blue-grey) and Mono muscle (black & white that shows every muscle line). Each one adds clarity: finer detail, so muscle definition, veins and sweat stand out, like a pro camera.",
        test: [
          "Start a reel from a gym video and go to the guided setup’s Filter step.",
          "Tap each filter under “Gym · HD” and watch your video change; hold it to compare with the original.",
          "Pick one and Generate, then export: the exported video has the same look and sharp detail.",
        ],
        help: "look",
      },
    ],
  },
  {
    version: "1.0.44",
    title: "Faster export, a Filter step, and steadying only when you ask",
    items: [
      {
        id: "44-fast-export",
        title: "Export is much quicker",
        what: "Your videos are now read by the phone’s video decoder once, from start to end, instead of jumping to every single frame. Reading the videos is about 6 times faster, and the whole export about twice as fast or more (the longer the reel, the bigger the saving). Videos filmed sideways come out upright as before. A video the phone can’t read this way is exported the old way, so nothing stops working.",
        test: [
          "Open a reel with a few videos (a long one with Continue video shows it best).",
          "Export it and note how long it takes compared with the last version.",
          "Play the exported video: the clips are the same parts as in the editor, upright, with no repeated or jumping frames.",
        ],
        help: "export",
      },
      {
        id: "44-filter-step",
        title: "New Filter step: see your own video with the filter on",
        what: "The guided setup has a Filter step after Steady. Your video plays in it; tap a filter and it changes at once, exactly as it will look in the reel. Hold the video to see it without the filter. Auto lets the style choose, Original means no filter. Generate keeps the filter you picked.",
        test: [
          "Start a new reel with the guided setup and add a video.",
          "In the Filter step, tap a few filters: the playing video changes each time. Hold it to compare.",
          "Pick one and Generate: the reel has that filter.",
        ],
        help: "look",
      },
      {
        id: "44-steady-skip",
        title: "Steadying only when you ask, with Skip",
        what: "The Steady step no longer starts checking your videos by itself (with many videos it took long). Tap “Steady my videos” to check them, or Skip to go on. A check that is running stops when you tap Skip.",
        test: [
          "In the guided setup, add a few videos and go to the Steady step: nothing starts by itself.",
          "Tap Skip: you go straight to the Filter step.",
          "Go back and tap “Steady my videos”: each video is checked and shaky ones say “will be steadied”.",
        ],
        help: "steady",
      },
    ],
  },
  {
    version: "1.0.43",
    title: "Blur the start, and long videos that play on",
    items: [
      {
        id: "43-blur-start",
        title: "Blur the first seconds of your reel in one tap",
        what: "Effects › Blur the start: pick how long (2–5 s) and how strong, and tap “Blur the first 4 s”. Every clip there is blurred, your text stays sharp, and the blur can clear slowly at the end. Drag the Blur layer’s edge on the FX row to change its length. “+ Blur” in Beat effects puts a blur anywhere.",
        test: [
          "Open a reel, then Effects › Blur the start.",
          "Pick 4 s and Medium, keep “Clear slowly at the end” on, and tap “Blur the first 4 s”.",
          "Play from the start: the first 4 seconds are blurred and clear at the end; a title on top stays sharp. Tap Remove to take it off.",
        ],
        help: "blur-start",
      },
      {
        id: "43-order-step",
        title: "New Order step: a long video plays on from start to end",
        what: "The guided setup has a new Order step after your photos and videos. When you add a video of 20 seconds or more, “Continue video” is picked for you: the video is cut on the beats and each clip starts where the one before stopped. You can pick Best moments, As I ordered them or Shuffle instead.",
        test: [
          "Start a new reel with the guided setup and add one long video (20 s or more).",
          "Tap Next: the Order step shows “Continue video” picked and Recommended.",
          "Generate, then play: each clip carries on from where the last one stopped.",
        ],
        help: "continue-video",
      },
      {
        id: "43-trim-continue",
        title: "Trim a clip and the next one plays on from the new cut",
        what: "With “Continue video”, making a clip’s end shorter on the timeline no longer skips that part of the video: the next clip starts from the new cut, and the video still plays to its end, on the beats. Trimming a clip’s start still cuts that part away.",
        test: [
          "Make a reel with “Continue video” from one long video.",
          "Drag the end of the second clip to the left (or use Trim end here).",
          "Play it: the third clip starts exactly where the second now ends, with nothing skipped.",
        ],
        help: "trim-here",
      },
    ],
  },
  {
    version: "1.0.42",
    title: "Your pasted words, timed to the singing",
    items: [
      {
        id: "42-match-words",
        title: "Paste the words, and the app places each line",
        what: "Paste the song’s words (one line per line) and tap “Match them to the song”. The app listens to the singing and puts each of your lines where it hears it, even in Hindi (pick the language and the Best model). Your words stay exactly as you pasted them. It tells you how many lines it could match. “Tap along instead” is still there.",
        test: [
          "Add a song, then Text › Song lyrics › Paste the words.",
          "Paste the lyrics, pick the song’s language (Hindi, Telugu… need Best) and tap “Match them to the song”.",
          "Play the reel: each line should come when it is sung. Use “Words early or late?” to nudge all of them.",
        ],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.41",
    title: "Saving to the gallery, and removing photos",
    items: [
      {
        id: "41-remove-media",
        title: "Remove a photo or video you added",
        what: "In the guided setup’s photos step, and in the “How many times?” box, every picture now has a ✕. It takes it out of this reel; the file stays in your library, and Undo brings it back.",
        test: [
          "Add a few photos in a new reel.",
          "Tap ✕ on one: it leaves the reel.",
        ],
        help: "add-media",
      },
      {
        id: "39-save",
        title: "Save to gallery is more reliable and says what happened",
        what: "Each saved video now has the date and time in its name, so saving many reels of one project no longer runs into the phone’s limit. If the gallery folder refuses the video, it goes to Download/Reel Studio. The result is shown clearly, with the phone’s reason when it fails.",
        test: [
          "Export a reel and tap “Save to gallery”.",
          "Read the message under the button, then open Gallery › Albums › Reel Studio.",
          "Save the same reel again: a second copy appears.",
        ],
        help: "export",
      },
    ],
  },
  {
    version: "1.0.38",
    title: "Song lyrics that work: search by name, or tap along",
    items: [
      {
        id: "38-lyrics",
        title: "Get the words without the big download",
        what: "Type the song’s name and pick it: the words arrive already timed, from the free library lrclib.net. If your song is a cut piece, tap the one line you hear and all lines move into place. For a song that isn’t in the list, paste the words and tap once as each line starts. Listening on the phone is still there.",
        test: [
          "Add a song, then Text › Song lyrics: type the song’s name and tap Search.",
          "Tap a “Timed” result, play the song and tap the line you hear.",
          "Press play on the reel: the words follow the singing. Use Earlier / Later if needed.",
          "Also try “Paste the words and tap along”.",
        ],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.37",
    title: "Closer copies of a reel, and a shot editor to fix them",
    items: [
      {
        id: "37-closer-copy",
        title: "A reel is copied more closely",
        what: "The scan now tells transitions apart (fade, wipe, push, slide, zoom, spin and their direction), sees slow motion in shots where the camera holds still, and copies the reel’s colour. With your own song each shot keeps its own camera move and transition, in the reel’s order, and the reel is made long enough for all of them. Make the template again from the reel to get this: templates saved earlier stay as they were.",
        test: [
          "Templates › Make a template from a reel › pick a reel with a few different transitions.",
          "Use it with your own song and photos: the transitions and moves come in the same order as the reel.",
          "Turn “Copy the reel’s colour” off and on: the colour of your copy changes.",
        ],
        help: "shot-editor",
      },
      {
        id: "37-shot-editor",
        title: "Play both side by side and fix any shot",
        what: "After the scan the original reel and your copy play together. Under them is every shot: tap one to change how it comes in, its camera move, slow or fast video, the words on it and where the cut falls, or add or remove a cut.",
        test: [
          "After the scan tap “Play both” and compare.",
          "Tap a shot, type words and pick Top: they appear on your copy.",
          "Change “Comes in with”, then “Add a cut here” and “Remove this cut”.",
          "Tap “Save template” and use it: your changes are in the reel.",
        ],
        help: "shot-editor",
      },
    ],
  },
  {
    version: "1.0.36",
    title: "Post to Facebook, YouTube, WhatsApp Status and Instagram",
    items: [
      {
        id: "36-post",
        title: "A new Post screen: tick the apps and pick a time",
        what: "The new “Post” tab sends one reel to the apps you tick. Choose a reel you exported (or a video from the phone), write the caption, tick Facebook, YouTube, WhatsApp Status or Instagram, and pick now or a time. “My posts” shows what is scheduled, posted or failed. Until you connect an account you get a notification at the time and press send yourself.",
        test: [
          "Export a reel, then tap “Post to social media” (or open the Post tab and pick the reel).",
          "Tick WhatsApp Status, choose a time 2 minutes away and tap Schedule. Close the app.",
          "At the time a notification comes: tap it, tap Share, and WhatsApp opens with your video.",
          "Delete the test post from “My posts”.",
        ],
        help: "post",
      },
      {
        id: "36-post-auto",
        title: "Posting by itself: connect your accounts once",
        what: "Post › Accounts connects YouTube, and your Facebook Page with its Instagram account, using free keys you make yourself (the steps are there). After that YouTube and Facebook publish at your time even with the phone off, and Instagram posts from the phone at the time (phone on, with internet). WhatsApp Status always needs your tap.",
        test: [
          "Connect one account in Post › Accounts.",
          "Schedule a short test reel to it 15 minutes ahead and check that it appears at that time.",
        ],
        help: "post",
      },
    ],
  },
  {
    version: "1.0.35",
    title: "Slow-motion templates",
    items: [
      {
        id: "35-slow-templates",
        title: "Five templates that add slow motion by themselves",
        what: "Under Style there is a new “Slow motion” group. All slow motion: every video at half speed. Velocity: fast, slow on a beat, fast again. Fast, slow beats: the speed flips beat by beat. Slow on the drop: quick shots first, slow from the drop. Slow-motion mix: a different move on each video. The speed changes are placed on the song's beats. They work on videos; photos move gently as usual.",
        test: [
          "Add a song and a few videos, choose Style › Slow motion › All slow motion and generate: every video plays in slow motion.",
          "Try “Fast, slow beats”: inside one video the speed changes on each beat.",
          "Try “Slow on the drop”: normal before the drop, slow after it.",
          "To go back to normal speed, turn off “Speed edits on videos” and regenerate.",
        ],
        help: "slow-templates",
      },
    ],
  },
  {
    version: "1.0.34",
    title: "Steady shaky videos by themselves",
    items: [
      {
        id: "34-steady",
        title: "A new Steady step: shaky videos are steadied automatically",
        what: "The guided setup has a new step after Media. Each video is checked for camera shake on your phone (it takes about as long as the video plays). Shaky videos are steadied in the preview and in the saved video: the picture is moved against the shake and zoomed in just enough to hide the edges. Steady videos are left alone, and slow moves such as a pan are kept. You can switch it off in that step.",
        test: [
          "Create a reel with a shaky handheld video: after Media comes “Steady shaky videos”, and it shows “Checking…” then the shake level and “will be steadied”.",
          "Play the reel: the shaky video wobbles much less. Compare with Edit › Clip › Steady shaky video › Off.",
          "Do the same with a video filmed on a tripod: it says “Steady · left as it is”.",
        ],
        help: "steady",
      },
      {
        id: "34-steady-clip",
        title: "Auto, On or Off for each video",
        what: "Tap a video › Edit › Clip › Steady shaky video. Auto steadies it only if it is shaky, On steadies it anyway, Off leaves it as filmed. A video made before this update can be checked there with “Check this video for shake”.",
        test: ["Tap a video › Edit › Clip › Steady shaky video › Check this video for shake, then try On and Off while you play it."],
        help: "steady",
      },
    ],
  },
  {
    version: "1.0.33",
    title: "Slow motion can make the clip longer",
    items: [
      {
        id: "33-slow-longer",
        title: "Slow motion: make the clip longer, or keep the drop in place",
        what: "A clip's length comes from the beats, so slow motion used to show only half as much of your video. Now tapping Slow motion asks what you want: “Make it longer” shows the same video slower over twice as many beats, and the later clips move along; “Longer, keep the drop” shortens the clips before the drop so it stays where it was; “Keep the length” works as before. It works on several selected clips at once.",
        test: [
          "Make a reel with videos and a song. Tap the first video › Edit › Clip › Speed edits › Slow motion › Make it longer: the clip is twice as long and the cuts are still on the beats.",
          "Undo, then select the first two video clips and do the same: both get longer together.",
          "Undo, then pick “Longer, keep the drop”: the drop happens at the same moment as before.",
        ],
        help: "speed-edits",
      },
      {
        id: "33-slow-stays",
        title: "Fixed: slow motion no longer disappears",
        what: "On a clip with a zoom or pan, the slow motion (or speed ramp) was lost when the clip was resized, when clips around it were deleted or moved, or when you picked another motion. It now stays.",
        test: ["Put Slow motion on a video clip that zooms. Drag its edge, then pick another motion: it still plays slowly."],
        help: "speed-edits",
      },
    ],
  },
  {
    version: "1.0.32",
    title: "Template from a reel: camera moves read better",
    items: [
      {
        id: "32-careful-scan",
        title: "Reels are read at normal speed, and each unsure shot says why",
        what: "A reference reel up to 75 seconds is now played at normal speed while it is measured, so the phone skips fewer frames and more camera moves (zoom, pan, turn, shake) are read. Shots are accepted from 35% sure (was 45%). In “Camera move in each shot”, a shot that is not sure now says why: “short shot” (too few frames) or “busy picture” (flashes, blur or text over it).",
        test: [
          "Templates › Make a template from a reel › pick a reel (or paste a link) › wait for the scan (it takes about as long as the reel).",
          "Open “Camera move in each shot”: more shots show a move and a percentage; grey ones say “short shot” or “busy picture”.",
        ],
      },
    ],
  },
  {
    version: "1.0.31",
    title: "Song words: only what is sung, ghost text, moving text",
    items: [
      {
        id: "31-words-as-sung",
        title: "Only the words being sung show",
        what: "The song's words now build up as they are sung: each word appears at its own moment, comes in with its own move (pop, slide, blur, bounce, zoom or fade) and nothing is shown early. The line keeps its place, so nothing jumps. Choose “One word” to show only the word being sung, or “Whole line” for the old way (the whole line with the sung word lit).",
        test: [
          "Words step (or Text › Song lyrics) › find or paste the words › turn on “Show the song's words”.",
          "Play: each word shows only when it is sung.",
          "Try “What shows while it is sung”: Words as sung / One word / Whole line, and “How each word comes in”.",
        ],
        help: "lyrics",
      },
      {
        id: "31-ghost-motion",
        title: "See-through ghost text and moving text",
        what: "A new “Ghost” look: thin outline letters with the inside see-through, the word being sung solid. A “See-through” slider makes any look transparent, and “Outline letters” works on every look. “Moves while it is on screen” adds slow movement: float, drift, sway, breathe or a slow zoom.",
        test: [
          "Song lyrics › Look › Ghost.",
          "Drag “See-through” down: the text gets transparent.",
          "Pick Moves while it is on screen › Float (or Drift, Sway, Breathe, Slow zoom): the text keeps moving while it is shown.",
        ],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.30",
    title: "After a delete, the cuts follow the music again",
    items: [
      {
        id: "30-refit-rhythm",
        title: "Delete, move or trim: cuts keep to the strong beats and the drop",
        what: "When the clips after an edit move up, each cut now picks a strong beat (a downbeat) close to where it would land, and a cut near the song's drop or a new part lands right on it, the way Generate does. Beat effects (flashes, punches) that moved with their clip stay exactly on their beat.",
        test: [
          "Make a reel with Generate, then delete a clip in the middle of the main row.",
          "Look at the yellow beat lines: every cut still sits on one, and the cuts are on the bigger beats, not the small ones.",
          "If the song has a drop after the deleted clip, a cut lands on the drop.",
          "The flashes and punches on the Effects row are still on beat lines.",
        ],
        help: "delete",
      },
    ],
  },
  {
    version: "1.0.29",
    title: "Song words no longer freeze the app",
    items: [
      {
        id: "29-no-freeze",
        title: "Finding the song's words keeps the app working",
        what: "The speech model now runs in the background, away from the screen, so the app no longer freezes at “Listening… 0%”. While it listens you see the time passing, whether it uses the graphics chip or the processor, and a tip if it is slow. Stop now ends it within about a second, and you can tap Find again straight away.",
        test: [
          "Words step › Hindi › Best › Find the words in the song.",
          "While it says Listening…: scroll and tap around: the app responds, and the clock ticks.",
          "Tap Stop: it ends within a second. Tap Find again: it starts again.",
        ],
        help: "lyrics",
      },
      {
        id: "29-gpu-switch",
        title: "“Use the graphics chip” switch",
        what: "Under Accuracy › Best (on phones with a graphics chip that can run it): on = faster; off = the processor, slower but the screen stays smooth. Turn it off if your phone still hangs or stutters while listening. The processor version is a separate one-time download (about 760 MB).",
        test: ["Words step › Best › turn off “Use the graphics chip” › Find the words: the bar says “Using the phone's processor”."],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.28",
    title: "Whole videos in order, and no more empty gaps",
    items: [
      {
        id: "28-continue",
        title: "Media order “Continue”: each video to the end",
        what: "A 4th Media order. Each video plays from start to end, cut on the beats, then the next one, in the order of your Media list (for example all the tricep video, then all the biceps video). The reel is as long as your videos. If the song is shorter, each video gets its share and shows its best moments, still in order from start to end. Videos you add together now keep the order you picked them in.",
        test: [
          "Add 2 videos (e.g. 10 s and 20 s) and a song. Style › Media order › Continue.",
          "Tap Generate: the first video's shots all come first, starting at its beginning and reaching its end, then the second video's.",
          "The reel lasts about as long as the two videos together, and the song fades out at the end.",
        ],
        help: "continue-video",
      },
      {
        id: "28-delete-refit",
        title: "Delete a clip: the rest move up on the beats",
        what: "Deleting a clip on the main row no longer leaves an empty gap. The clips after it move up, every cut lands on a beat again, and the text, stickers and effects on those clips move with them. The song ends with the last clip, with a fade (no black at the end). “Delete, leave a gap” is still in the clip's ⋯ menu.",
        test: [
          "Tap a clip in the middle of the main row › bin icon.",
          "No gap: the next clips moved up, and the cuts still sit on the yellow beat lines.",
          "Text that was on a later clip is still on that clip.",
          "Play the end: the music fades out with the last clip.",
        ],
        help: "delete",
      },
      {
        id: "28-reorder",
        title: "Drag a clip to a new place",
        what: "On the main row, drag a clip left or right and let go where it should play. The other clips make room and everything is put back on the beats.",
        test: ["Tap a clip, then drag it over two other clips and let go.", "It now plays there; there are no gaps or overlaps and the cuts are on the beats."],
        help: "reorder",
      },
      {
        id: "28-trim-here",
        title: "Trim at the white line, no selecting",
        what: "Two new buttons above the timeline: “Trim start here” cuts away the part of the clip before the white line, “Trim end here” the part after it. They work on the main-row clip under the white line, so you don't have to select it. Dragging a main clip's edge works the same way: the next clips follow on the beats.",
        test: [
          "Move the white line into the middle of a video clip (don't select anything).",
          "Tap “Trim end here” (⇤): the clip ends at the beat nearest the line and the next clips move up.",
          "Tap “Trim start here” (⇥) on another clip: its first part is gone, and it still starts where it did.",
        ],
        help: "trim-here",
      },
    ],
  },
  {
    version: "1.0.27",
    title: "Hindi song words, and a new Words step",
    items: [
      {
        id: "27-words-step",
        title: "New step: Words (you can skip it)",
        what: "The song's words are no longer found by themselves. The guided setup has a new step after Details: “Song words on your reel”. Pick the song's language and tap “Find the words in the song”, or tap Skip. The words are found only for the part of the song your reel uses, so it's quicker.",
        test: [
          "Create a reel with a song: after Details comes the Words step (10 steps now).",
          "On the Beats step, nothing starts listening for words by itself.",
          "Tap Skip: the reel is made without words.",
        ],
        help: "lyrics",
      },
      {
        id: "27-best-model",
        title: "Best accuracy for Hindi, Telugu and more",
        what: "Pick the song's language (it's remembered). For Hindi, Telugu and other languages, Best uses the large speech model: a one-time download of about 560 MB (phones with a graphics chip that can run it) or 760 MB, then it works offline. It can take a few minutes on a phone; the bar shows the time left and Stop ends it. Quick (73 MB) is fine for clear English. Auto captions (Text) can use Best too, for Hindi talking in videos.",
        test: [
          "Words step › Song language: Hindi › Accuracy: Best › Find the words in the song.",
          "Wait for the download (once, use Wi-Fi) and the listening.",
          "Check & fix: the words are in Hindi letters and mostly right.",
        ],
        help: "lyrics",
      },
      {
        id: "27-hinglish",
        title: "Hindi words in हिंदी or Hinglish",
        what: "For Indian languages, “Writing” switches the words between their own letters (हिंदी, తెలుగు…) and Roman letters (Hinglish: “tumhare bahut saare”). The app remembers your choice.",
        test: ["After finding Hindi words: Writing › Hinglish (abc): the words change to Roman letters on the preview."],
        help: "lyrics",
      },
      {
        id: "27-place-animate",
        title: "Place and animate the words on the preview",
        what: "The preview plays your photos with your song from where the singing starts. Drag the words to where they should sit. Pick a look, font and size, how each line comes in (Pop, Word by word, Slide up, Zoom, Blur in, Typewriter, Bounce, Spread, Glitch, Wave, Fade or a mix) and how the words move on the beats (Punch, Jump, Shake, Pulse or Still).",
        test: [
          "Drag the dashed box on the preview to the top: the words move there.",
          "Tap Slide up and Jump: lines slide in and jump on the beats.",
          "Generate: the reel has the words where you put them.",
        ],
        help: "lyrics",
      },
      {
        id: "27-paste",
        title: "Paste the words",
        what: "“Paste the words”: copy the song's lyrics (e.g. from Google), paste them one line per line and tap “Use these words”. They are used exactly as pasted; if the app listened first, each line is timed to the singing it heard.",
        test: ["Words step (or Text › Song lyrics) › Paste the words › paste a few lines › Use these words."],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.26",
    title: "Song lyrics on your reel",
    items: [
      {
        id: "26-lyrics-find",
        title: "The song's words are found by themselves",
        what: "After you add a song, the app listens to the part used in the reel and writes down the sung words with their times. It uses a free speech model, downloaded once (about 75 MB), then works offline; the song never leaves the phone. English works best; singing over loud music, rap, Hindi and Telugu make more mistakes, so check the words.",
        test: [
          "Create a reel with a song that has clear singing.",
          "On the Beats step, wait for “Finding the song's words…” to finish.",
          "Older songs: Text › Song lyrics › Find again.",
        ],
        help: "lyrics",
      },
      {
        id: "26-lyrics-looks",
        title: "Animated lyrics that move with the beat",
        what: "Turn on “Show the song's words on the reel” in the Text step (or Text › Song lyrics). Pick one of 8 looks (Karaoke, Word by word, Neon, Bounce, Cinematic, Handwritten, Impact, Boxed) and a font. The word being sung lights up, each line comes in with its own move, the text punches on the beats (harder on loud ones), and the line on the drop comes in big.",
        test: [
          "Text step › Song lyrics › turn it on › tap Neon: the preview shows your photos with the words.",
          "Play the reel: words appear when they are sung and jump on the beats.",
          "Try Karaoke and Impact to compare.",
        ],
        help: "lyrics",
      },
      {
        id: "26-lyrics-fix",
        title: "Check & fix the words",
        what: "Text › Song lyrics › Check & fix shows every line with its time. Tap a line to fix a word; empty a line or tap ✕ to remove it. The reel updates by itself.",
        test: ["Check & fix › change a word in the first line › tap outside: the reel shows the new word."],
        help: "lyrics",
      },
    ],
  },
  {
    version: "1.0.25",
    title: "Beats by instrument and loudness",
    items: [
      {
        id: "25-beat-colours",
        title: "Coloured beats: which instrument, how loud",
        what: "The app now listens for which instrument hits on each beat and how loud it is. On the Beats row the dot shows the instrument (blue = kick / bass, pink = snare / clap, white = hi-hat) and the line's colour shows the loudness (red = loud, yellow = medium, green = soft). Songs added before: analyse the song again (Music › Beat analysis, or the button in Effects).",
        test: ["Create a reel with a song (or analyse an older song again).", "Timeline › Beats row: lines are red, yellow or green, with blue, pink or white dots on top."],
        help: "beat-sounds",
      },
      {
        id: "25-beat-groups",
        title: "Effects and transitions on one instrument's beats",
        what: "Effects › “Effects by instrument & loudness”: pick Kick, Snare, Hi-hat, Loud, Medium or Soft, pick an effect (Flash, Zoom, Shake…) and add it on all those beats at once. The list under it puts a transition on every cut that lands on those beats. Beats that already have an effect keep it.",
        test: [
          "Effects › Effects by instrument & loudness › tap Snare › Flash › “Add Flash on N snare beats”.",
          "Play: a flash on every snare hit.",
          "Tap Loud › in the list pick Zoom in: the cuts on loud beats get a zoom-in transition.",
        ],
        help: "beat-sounds",
      },
    ],
  },
  {
    version: "1.0.24",
    title: "Select the whole row, bigger time row",
    items: [
      {
        id: "24-select-row",
        title: "Select whole row from the ⋯ menu",
        what: "Tap one clip on the timeline, tap ⋯ and choose “Select whole row”: every photo and video on that row gets selected. Then open Edit and pick a motion, look or transition once: it goes on all of them. The row's name menu (Main, Music…) has “Select whole row” too.",
        test: [
          "Timeline › tap a photo on Main › tap ⋯ › “Select whole row: all N on Main”.",
          "The bar shows “N selected”. Open Edit › Motion (all selected) › pick Zoom in.",
          "Play: every photo now zooms in.",
        ],
        help: "select-row",
      },
      {
        id: "24-time-row",
        title: "Taller time row for dragging the playhead",
        what: "The Time row at the bottom of the timeline is taller on phones, with bigger numbers and a bigger handle, so it's easy to put your finger on it and drag the purple line exactly where you want.",
        test: ["Timeline › put your finger on the Time row (“drag here”) and drag: the purple line follows your finger."],
        help: "time-row",
      },
      {
        id: "24-menu-fit",
        title: "The clip ⋯ menu stays on screen",
        what: "On phones the bottom items of the clip menu (Delete…) could fall off the screen. The menu now moves up to fit, and scrolls if it's very long.",
        test: ["Timeline › tap a clip › ⋯: all items, down to “Delete & extend previous”, are visible."],
      },
    ],
  },
  {
    version: "1.0.23",
    title: "See each style with your own photos and song",
    items: [
      {
        id: "23-my-style-preview",
        title: "Pick a style shows your reel, with your song",
        what: "In the guided setup's “Pick a style” step, the little preview now uses your own photos and videos, cut on your song's real beats, and your song plays along. Tap another style to see and hear your reel in that style. The 🔊 button on the preview turns the song off or on. If you skipped the song it uses a steady beat; with no photos yet it shows the sample pictures.",
        test: [
          "Create a reel › add photos (step 1) › add a song (step 2) › go on to “Pick a style”.",
          "The preview shows your photos changing on the beat, and your song plays.",
          "Tap a few styles: the preview restarts in each style. Tap 🔊 to mute it; going to the next step stops the song.",
        ],
      },
    ],
  },
  {
    version: "1.0.22",
    title: "Listen to your song, take songs from Instagram links",
    items: [
      {
        id: "22-song-listen",
        title: "Listen to the song right after adding it",
        what: "In the guided setup (step 2, Music) and in Music, a player appears under the song so you can check it's the right one before going on.",
        test: ["Create a reel › step 2 › add a song.", "Tap ▶ under the song name: it plays. Pause and drag to skip around."],
        help: "song-listen",
      },
      {
        id: "22-song-link",
        title: "Song from an Instagram link",
        what: "Paste an Instagram reel link (YouTube works too) where you add the song and tap “Get song”. The app downloads the reel, keeps only the music and uses it as the song for your reel. Works in the Android app.",
        test: [
          "In Instagram, tap Share › Copy link on a reel.",
          "Create a reel › step 2 › paste the link in “Take the song from an Instagram link” › Get song.",
          "When it finishes the song shows with a player; Next goes on to the beat detection as usual.",
        ],
        help: "song-link",
      },
      {
        id: "22-song-save",
        title: "Save the song to your phone",
        what: "“Save song to phone” under the player saves the song in Music › Reel Studio. Music is not shown in the photo gallery: open it with your Music or Files app.",
        test: ["Under the song tap “Save song to phone”.", "Open the Files app › Music › Reel Studio: the song is there and plays."],
        help: "song-listen",
      },
    ],
  },
  {
    version: "1.0.21",
    title: "Pick a style fits the phone",
    items: [
      {
        id: "21-style-step",
        title: "Pick a style (guided setup) fixed on phones",
        what: "Picking a style with a long description used to squeeze the list until only the colour dots showed. Now on phones a small preview with the style's name and description sits on top, and the full list stays readable below. On bigger screens the description wraps under the preview.",
        test: [
          "Create a reel › go to step 5 “Pick a style”.",
          "Tap “One take (uncut)” or “Before → After” (long descriptions): the list below keeps its full width and all names stay readable.",
          "The small preview on top plays the picked style.",
        ],
      },
    ],
  },
  {
    version: "1.0.19",
    title: "Share from the gallery",
    items: [
      {
        id: "19-share-gallery",
        title: "Share photos and videos straight from the gallery",
        what: "Select photos and videos in your gallery (or Google Photos, Files, WhatsApp…), tap Share and pick Reel Studio. The app opens and asks: make a new reel with them, or add them to one of your projects. Up to 60 at a time. Other kinds of files are left out.",
        test: [
          "Open the gallery, select 3 photos and 1 video, tap Share › Reel Studio (“Make a reel”).",
          "A window shows them: tap “Make a new reel”. The editor opens with them in Media; the guided setup asks for a song next.",
          "Share 2 more photos and pick an existing reel under “Or add to a project”: they're added and it asks how often to use them.",
          "Share a PDF or other file: it says only photos and videos can be added.",
        ],
        help: "share-gallery",
      },
    ],
  },
  {
    version: "1.0.18",
    title: "Person cut-out, captions, follow, green screen, stickers",
    items: [
      {
        id: "18-smooth-slow",
        title: "Smooth slow motion",
        what: "When a video is slowed down, the app now blends the two nearest frames so slow motion looks smooth instead of jumpy. It is on by itself for speed edits; you can turn it off. It shows in the saved video (the live preview stays light so the phone stays fast).",
        test: [
          "Tap a video clip › Edit › Clip › Speed edits › tap “Slow motion”.",
          "Check that “Smooth slow motion” is on.",
          "Save the video and watch the slow part: it moves smoothly, no stutter.",
        ],
        help: "smooth-slow",
      },
      {
        id: "18-cutout",
        title: "Person cut-out",
        what: "The app finds the person in a photo or video. Then you can blur, darken, make black & white, colour or remove the background, and add a glow around the person. The first time, it downloads a small free file (about 0.5 MB + 10 MB of tools) and keeps it, so it needs internet only once.",
        test: [
          "Tap a photo with a person › Edit › Clip › Person cut-out.",
          "Tap “Blur”: the background goes soft, the person stays sharp. Try Dark, Black & white, Colour and Remove.",
          "Move “Strength”: the effect gets stronger or weaker.",
          "Turn on “Glow around the person” and change its colour.",
          "Hold “Before” to see the photo without it.",
        ],
        help: "cutout",
      },
      {
        id: "18-text-behind",
        title: "Text behind the person",
        what: "Big text that sits behind the person, so they stand in front of the words (like magazine covers).",
        test: [
          "Move the white line over a photo with a person.",
          "Text › tap “Behind the person”: big text appears behind the head.",
          "Tap the text › Edit: change the words. “Behind the person” can be turned on or off for any text.",
        ],
        help: "text-behind",
      },
      {
        id: "18-follow",
        title: "Follow (motion tracking)",
        what: "Text or a sticker can move with something in the video: a face, a ball, a car. Tap the thing once and the app works out the path.",
        test: [
          "Add a text or sticker over a video clip.",
          "Tap it › Edit › Text › Follow › “Follow something”.",
          "Tap the thing in the preview. Wait for it to finish.",
          "Play: the text moves with the thing. “Stop following” puts it back.",
        ],
        help: "follow",
      },
      {
        id: "18-green-screen",
        title: "Green screen",
        what: "Remove a green or blue background from a photo or video, so the picture below shows through. You can also pick any colour.",
        test: [
          "Put a green-screen video on the Overlay row above another clip.",
          "Tap it › Edit › Clip › Green screen › “Green”: the green goes away.",
          "Move “Remove” and “Soft edge” if some green is left.",
        ],
        help: "green-screen",
      },
      {
        id: "18-stickers",
        title: "Stickers",
        what: "16 emoji stickers (fire, heart, star, 100 and more) and 6 badges: Like, Subscribe, Follow for more, New, Sale and Link in bio. They pop in and can be moved, sized and animated like text.",
        test: [
          "Move the white line, then Text › Stickers › tap “🔥”.",
          "Drag it in the preview. Tap “Subscribe”: a red badge appears.",
        ],
        help: "stickers",
      },
      {
        id: "18-captions",
        title: "Auto captions",
        what: "The app listens to the talking or singing and writes captions on the reel, a few words at a time, with the word being said lit up. Choose the language and one of 3 styles (bold with a yellow word, box with a blue word, or clean white). Works best in English; Hindi, Telugu and others work but make more mistakes. The first time it downloads a free speech file (about 40 MB, or 75 MB for “Better”) and keeps it.",
        test: [
          "Add a video with talking (or a voice recording).",
          "Text › Auto captions › Listen to “Videos”, pick the language and a style.",
          "Tap “Make captions” and wait for the bar to finish.",
          "Play: captions show at the right time and the spoken word is coloured.",
          "Tap a caption to fix a word. “Remove the … captions” takes them all away.",
        ],
        help: "captions",
      },
    ],
  },
  {
    version: "1.0.17",
    title: "Cinematic light, smarter auto-edit, slow motion",
    items: [
      {
        id: "17-lights",
        title: "Light & atmosphere effects",
        what: "20 lights drawn on the phone: window sunlight, golden sunlight, warm/cool/purple light, spotlight, blue rim light, orange backlight, red cinematic, RGB split light, dark cinematic, high contrast, silhouette, green/blue/red neon, neon border, light pulse, light leak and lens flare. Plus smoke, fog, haze, dust and floating particles. They go on a new yellow “Light” row.",
        test: [
          "Effects › Light & atmosphere › tap “Blue neon”: a yellow layer appears on the Light row over the photo at the white line.",
          "Tap “Red neon”: the same layer switches (no second layer).",
          "Tap “Smoke”: smoke is added to that light.",
          "Play: the light fades in and out with the photo.",
        ],
        help: "lights",
      },
      {
        id: "17-look-presets",
        title: "The 4 looks from the reference reel",
        what: "Window sunlight (warm sun with the window's shadows), Dark rim light (dark, with a bright edge light), Golden smoke (orange backlight glowing through smoke) and Text ending (black screen with white “Comment Light” at the end). Each is an ordinary light layer you can change.",
        test: [
          "Effects › Light & atmosphere › Looks from the reference reel › tap each of the first three on different photos.",
          "Tap “Text ending”: the last 2 seconds turn black with “Comment Light”. Tap the text to change the words.",
        ],
        help: "look-presets",
      },
      {
        id: "17-light-edit",
        title: "Change every part of a light",
        what: "Tap a yellow layer: light type, strength, opacity, colours, where the light comes from (or drag it on the preview), direction, size, shadows, animation speed, blend mode, smoke/fog amount, speed, direction, size and colour, fade in/out, start and length. “On” turns it off without deleting it. “Aim at the photo's subject” moves it onto the subject.",
        test: [
          "Tap a light layer › Edit: move “Strength”, change the colour: the preview updates.",
          "With the layer selected, drag on the preview: the light moves.",
          "Turn “On” off: the light disappears but stays on the timeline (“Off ·”). Undo works.",
          "Close the app and open the project again: your changes are still there.",
        ],
        help: "light-edit",
      },
      {
        id: "17-compare",
        title: "Hold to compare",
        what: "Press and hold “Before” above the preview to see the reel without looks, lights and effects. Let go to see them again.",
        test: ["Add a light, then press and hold “Before”: the plain photo shows with “Before: no looks, lights or effects”.", "Let go: the light is back."],
        help: "hold-compare",
      },
      {
        id: "17-feel",
        title: "Feel: Subtle, Balanced, Dynamic, Cinematic, High energy",
        what: "One choice that tunes auto-edit. Subtle: gentle zooms and pans. Balanced: mixed. Dynamic: punchy moves and squeezes. Cinematic: slow camera moves, moody light, fade to black. High energy: hard hits, neon and pulses. “As styled” keeps edits exactly as before.",
        test: [
          "Style › Feel › Cinematic › Regenerate: slower moves, soft lights on calm parts, a dramatic light on the drop, fade to black at the end.",
          "Feel › High energy › Regenerate: faster, more hits, pulses and neon.",
          "Generate 2–3 times with New seed: the edits differ.",
        ],
        help: "feel",
      },
      {
        id: "17-auto-lights",
        title: "Auto-edit adds light from the music",
        what: "With Dynamic, Cinematic or High energy (or the “Light effects from the music” switch on): light grows through build-ups and is strongest on the drop, the drop gets a dramatic light (neon, RGB, rim), calm parts get soft natural light, medium parts (most verses) get a mood light, loud parts get beat pulses. One colour family per reel; never the same light twice in a row; lights you placed are kept.",
        test: [
          "Feel › Dynamic › Regenerate: yellow layers appear on the Light row around build-ups and the drop.",
          "Add your own light, Regenerate: yours stays.",
          "Turn the switch off › Regenerate: no auto lights.",
        ],
        help: "auto-lights",
      },
      {
        id: "17-squeeze",
        title: "Squeeze and Stretch moves",
        what: "Squeeze squashes the picture on every beat and springs back; Stretch slowly stretches it taller. Dynamic and High energy use Squeeze sometimes.",
        test: ["Select a photo › Effects › Motion › Squeeze: it squashes on the beats, no black edges."],
        help: "squeeze",
      },
      {
        id: "17-speed",
        title: "Slow motion, speed ramps and freeze for videos",
        what: "Tap a video › Edit › Clip › Speed edits: Slow motion, Fast → slow-mo → fast, Speed up, Slow-mo on the hit, Freeze on the hit, Speed pulse. Built on the clip's beats. With Dynamic, Cinematic or High energy, auto-edit adds them too (slow-mo or freeze on the drop, speed-up through build-ups).",
        test: [
          "Tap a video clip › Edit › Clip › Speed edits › “Fast → slow-mo → fast”: play it, it slows on the beat.",
          "Try “Freeze on the hit”: it stops for a moment, then plays on.",
          "“Normal speed” removes it.",
        ],
        help: "speed-edits",
      },
      {
        id: "17-bass",
        title: "Bass hits",
        what: "The music analysis now finds bass hits (kicks, 808s) separately from other beats. They show as blue dots on the Beats row, and auto-edit puts a zoom punch or shake on them. Songs added before this update: re-analyse the music to find them.",
        test: ["Add a song with a strong kick: blue dots on the Beats row.", "Regenerate: punches/shakes land on the blue-dot beats."],
        help: "bass",
      },
      {
        id: "17-neon-text",
        title: "Neon glowing text",
        what: "Text has a “Neon glow” switch with its own colour.",
        test: ["Tap a text › Edit › Neon glow on › pick a colour: the letters glow."],
        help: "neon-text",
      },
    ],
  },
  {
    version: "1.0.16",
    title: "Copy a reel's camera moves",
    items: [
      {
        id: "16-moves-find",
        title: "Templates find the camera move in every shot",
        what: "When you make a template from a reel, the app now measures how the picture moves inside each shot: zoom in or out, quick punch, pan, tilt, turn and shake, with how sure it is. All on the phone, nothing is uploaded.",
        test: [
          "Templates › Make a template from a reel › pick a reel with clear camera moves.",
          "The review shows a “Camera” row, e.g. “5 of 6 shots read clearly: 2 zoom in, 1 pan right…”.",
          "Open “Camera move in each shot”: check the moves match what you see in the reel.",
        ],
        help: "copied-move",
      },
      {
        id: "16-moves-copy",
        title: "Your photos move like the reel",
        what: "A reel made from that template copies each shot's move onto your photo, with the same easing, aimed at the photo's subject and zoomed just enough that no empty edge shows. Shaky shots add the Shake effect. Unclear or still shots get a similar move instead.",
        test: [
          "Use the template (with any song and your photos) and play the reel: zooms, pans and turns follow the reel's shots in order.",
          "With the reel's own song, the same move lands at the same moment.",
          "Check the edges while it moves: no black corners.",
        ],
        help: "copied-move",
      },
      {
        id: "16-moves-edit",
        title: "See and change the copied move",
        what: "Tap a photo › Edit › Motion: a card says which shot of the reel it copies, the move, and how sure it was. Intensity makes it stronger or softer. Picked another motion? “Use the reference's move” brings it back. Style has a switch to turn copying off.",
        test: [
          "Tap a photo › Edit › Motion: the card shows “Shot N of the reel: …”.",
          "Drag Intensity to 50%: the move gets softer.",
          "Pick “Zoom in”, then “Use the reference's move”: the copied move is back.",
          "Style › turn off “Copy the reel's camera moves” › Regenerate: ordinary moves.",
        ],
        help: "copied-move",
      },
    ],
  },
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
          "Media: tap 1× under a photo until it shows 3×.",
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
          "Effects › Fill missing beats › Match the music › tap “Fill missing beats”.",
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
