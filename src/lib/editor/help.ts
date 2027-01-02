/**
 * "Ask Reel Studio": every feature, where it is, and what "Do it" does — plus a small offline
 * matcher (synonyms, Hinglish words, typos). No network, no AI model.
 */
import type { ClipTool, InspectorTab, LeftTab, MobilePanel } from "./store";

export type HelpAction =
  | "pickMedia"
  | "fillUses"
  | "fillBeats"
  | "allBuildUps"
  | "beatFlash"
  | "beatZoom"
  | "beatShake"
  | "beatRgb"
  | "beatStrobe"
  | "beatBlur"
  | "blurStart"
  | "beatLetterbox"
  | "clipShake"
  | "clipGlow"
  | "clipRgb"
  | "clipBlur"
  | "clipPixelate"
  | "motionKenBurns"
  | "motionZoomIn"
  | "copyLeft"
  | "copyRight"
  | "addText"
  | "regenerate"
  | "variation"
  | "compare"
  | "undo"
  | "redo"
  | "export"
  | "wizard"
  | "beatFxStep"
  | "randomTransitions"
  | "split"
  | "duplicate"
  | "delete"
  | "trimStart"
  | "trimEnd"
  | "lock"
  | "watermark"
  | "everyBeat"
  | "addBeat"
  | "preview"
  | "resetRows";

export interface HelpEntry {
  id: string;
  title: string;
  /** Where it is, as the user sees it. */
  where: string;
  /** One line: how to use it. */
  say: string;
  /** Extra words people may type (comma separated phrases are fine). */
  words: string;
  go: {
    panel?: MobilePanel;
    left?: LeftTab;
    inspector?: InspectorTab;
    /** On a phone: the clip's tool that has it (the timeline stays in view), instead of `inspector`. */
    tool?: ClipTool;
    /** Needs a photo/video clip selected (the one under the white line is picked if none). */
    clip?: boolean;
    /** Clear the selection first (project settings show when nothing is selected). */
    clear?: boolean;
    /** Another page of the app. */
    page?: string;
    /** CSS selector of what to make glow. */
    target?: string;
  };
  act?: { label: string; id: HelpAction };
}

const H = (id: string) => `[data-help="${id}"]`;

export const HELP: HelpEntry[] = [
  // Photos & videos
  { id: "add-media", title: "Add photos and videos", where: "Media", say: "Tap “Add photos & videos” and pick from your phone.", words: "upload, import, gallery, pick, choose, images, pictures, clips, files, add more", go: { left: "media", target: H("media") }, act: { label: "Pick now", id: "pickMedia" } },
  { id: "use-times", title: "Use a photo 2 or 3 times (1× 2× 3× ★)", where: "Media › 1× under each photo", say: "Tap 1× under a photo: 1× → 2× → 3× → ★. Or “Use all 2×”. Repeats show a different part of the photo.", words: "twice, two times, 2x, 3x, repeat, again, same photo, multiple times, more times, duplicate photo, count, do baar, teen baar", go: { left: "media", target: "[data-uses-all]" }, act: { label: "Fill the beats for me", id: "fillUses" } },
  { id: "star", title: "Star a photo to show it on the drop", where: "Media › tap 1× until ★", say: "Tap the 1× under a photo until it shows ★: used 3 times and on the strongest moment.", words: "favourite, favorite, best photo, hero, important, drop, highlight, main photo", go: { left: "media", target: "[data-uses]" } },
  { id: "beat-count", title: "How many photos do I need?", where: "Media › beat card", say: "The card counts the song's beats and tells you how many photos/videos to add.", words: "beats count, how many beats, how many photos, enough photos, suggestion, number of images, kitne photo", go: { left: "media", target: "[data-beat-plan]" } },
  { id: "media-order", title: "Change the order of photos", where: "Media (drag) and Style › Media order", say: "Drag photos in the Media list, then set Media order to “As ordered”.", words: "order, sequence, arrange, sort, first photo, shuffle, rearrange", go: { left: "styles", target: H("media-order") } },
  { id: "replace", title: "Replace a photo in the reel", where: "Tap the clip › More › Replace › tap ⇄ on a photo", say: "Tap the clip on the timeline, then More › Replace, then ⇄ on the photo you want instead. With several clips selected it goes in all of them.", words: "swap photo, change photo, replace image, different photo, badlo", go: { left: "media", clip: true, target: H("media") } },
  { id: "share-gallery", title: "Share photos and videos from the gallery", where: "Gallery › select › Share › Reel Studio", say: "In your gallery, select photos and videos, tap Share and pick Reel Studio (Make a reel). Then tap “Make a new reel” or pick a project to add them to.", words: "share, share to app, gallery, photos app, google photos, send to app, import, open with, camera roll, select photos", go: { page: "/" } },
  { id: "link", title: "Download a reel from a link (Instagram)", where: "Library › Download a reel from a link", say: "Open Library › “Download a reel from a link” and paste the link.", words: "instagram, insta, link, url, download reel, youtube, save from link", go: { page: "/library" } },
  { id: "copy-style", title: "Copy the style of a reel you like", where: "Templates › Make a template from a reel", say: "Open Templates › “Make a template from a reel”: same cuts and effects with your photos.", words: "template, same as, copy reel, like this reel, reference, recreate", go: { page: "/templates" } },
  // Music & beats
  { id: "music", title: "Add or change the song", where: "Music", say: "Open Music and add a song (or a video: its sound is used).", words: "song, music, audio, track, bgm, background music, gaana, gana, sound, mp3", go: { left: "music", target: H("music") } },
  { id: "beats", title: "Beats (yellow lines)", where: "Timeline › Beats row (bottom)", say: "Yellow lines are beats. Double-tap the Beats row to add one, drag to move.", words: "beat, beats, rhythm, bpm, tempo, yellow lines, taal", go: { panel: "timeline", target: "[data-beat-row]" } },
  { id: "add-beat", title: "Add a missing beat", where: "Timeline › Beats row", say: "Move the white line to the spot, then use “Do it” (or double-tap the Beats row there).", words: "missing beat, add beat, manual beat, beat not detected", go: { panel: "timeline", target: "[data-beat-row]" }, act: { label: "Add at the white line", id: "addBeat" } },
  { id: "lyrics", title: "Song lyrics on the reel", where: "Text › Song lyrics · Guided setup › Song › More options › Song words", say: "Type the song’s name and tap Search, then pick a “Timed” result. If your song is a cut piece, play it and tap the line you hear. Not in the list? Paste the words and tap along. The phone can also listen to the song (slow). Then pick a look, font, size, how lines come in and how they move on the beats, and drag the words on the preview to where they should sit. Hindi words can show in हिंदी or Hinglish. Tap “Check & fix” to correct a word.", words: "lyrics, song words, song text, words of the song, karaoke, sing along, lyric video, gaane ke bol, bol, lyrics on video, animated lyrics, captions from song, song captions, hindi lyrics, hinglish, paste lyrics, telugu lyrics", go: { left: "text", target: H("lyrics") } },
  { id: "song-listen", title: "Listen to or save the song", where: "Music (also in the guided setup, Song)", say: "Under the song name, tap ▶ to listen. “Save song to phone” puts it in Music › Reel Studio (open it with the Music or Files app).", words: "listen, play song, hear song, preview song, which song, download song, save song, save music, music to phone, song to gallery, mp3 download", go: { left: "music", target: H("music") } },
  { id: "song-link", title: "Song from an Instagram link", where: "Music › Song from an Instagram link", say: "Paste a reel link and tap “Get song”: the app downloads the reel, keeps only the music and uses it as your song. Works in the Android app.", words: "instagram song, instagram music, reel audio, reel song, link song, url song, extract music, music from link, music from reel, youtube song, audio from link", go: { left: "music", target: H("music") } },
  { id: "beat-detect", title: "Beat detection settings", where: "Music › Beat analysis", say: "Change sensitivity or type the BPM, then detect again.", words: "sensitivity, detect again, wrong beats, bpm manual, reanalyze", go: { left: "music", target: H("beat-analysis") } },
  { id: "buildups", title: "Shake on drum rolls / build-ups (triiii)", where: "Timeline › orange parts of the Beats row; Style › On build-ups", say: "Orange stretches on the Beats row are build-ups. Tap one to shake + zoom it until the drop.", words: "build up, buildup, roll, drum roll, riser, rising, tension, before drop, triii, shake until drop, long shake", go: { panel: "timeline", target: "[data-buildup]" }, act: { label: "Shake + zoom all build-ups", id: "allBuildUps" } },
  { id: "shot-match", title: "Match my clips to a reel's shots (close-ups, wide shots, movement)", where: "Templates › Make a template from a reel; then Style › Match my clips to the reel's shots", say: "A template made from a reel knows what each of its shots shows: a close-up, a medium or a wide shot, where the person is and how much they move. Generate gives each shot your footage that looks like it (the first time, it looks at your clips for people, on the phone). Tap a clip › Edit › Motion to see which shot it copies.", words: "match shots, same shots, close up, close-up, wide shot, framing, same framing, match footage, match clips, recreate reel, copy reel, same as reference, looks like the reel, person detection, pose, semantic match", go: { left: "styles", target: H("shot-match") } },
  { id: "copied-move", title: "Copy a reel's camera moves (zoom, pan, turn, shake)", where: "Templates › Make a template from a reel; then Style › Copy the reel's camera moves", say: "Make a template from a reel you like: each shot's zoom, pan, turn and shake is measured and copied onto your photos. Tap a photo › Motion to see which shot it copies.", words: "camera move, copy motion, same movement, reference motion, motion copy, zoom like reel, pan like reel, camera like reel, motion tracking, same camera, copy zoom, hilna same", go: { left: "styles", target: H("copied-move") } },
  { id: "shot-editor", title: "Fix a copied reel shot by shot (side by side)", where: "Templates › Make a template from a reel › after the scan", say: "Play the original and your copy together, then tap a shot to correct whatever is different.", words: "exact copy, not same, fix template, edit shots, shot editor, side by side, accuracy, copy colour", go: { page: "/templates" } },
  { id: "song-part", title: "Use the best part of the song", where: "Style › Song part", say: "Pick “Best part” to start from the most energetic part (the drop).", words: "start of song, best part, chorus, drop, song start, which part", go: { left: "styles", target: H("song-part") } },
  { id: "length", title: "Reel length (15 s, 30 s, full)", where: "Style › Reel length", say: "Pick 10–60 s or the full song.", words: "duration, length, seconds, long, short, 15, 30, 60, time", go: { left: "styles", target: H("reel-length") } },
  // Cuts and style
  { id: "cut-speed", title: "New shot on every beat", where: "Style › Beats and shots", say: "Choose Every beat / Every 2 / Every 4, then “Re-cut the reel”.", words: "fast cuts, every beat, cut speed, faster, slower, pace, change photo on beat, beat sync, har beat", go: { left: "styles", target: H("cut-speed") }, act: { label: "Every beat, re-cut now", id: "everyBeat" } },
  { id: "post", title: "Post to Facebook, YouTube, WhatsApp, Instagram", where: "Home › More › Post", say: "Open Post: pick the reel, tick the apps, choose a time. Connect accounts once under Accounts to post by itself.", words: "post, upload, publish, schedule, social media, share to instagram, facebook, youtube, whatsapp status, auto post, post later, timer", go: { page: "/post" } },
  { id: "slow-templates", title: "Slow-motion templates (auto slow-mo)", where: "Style › Slow motion", say: "Pick a template in the “Slow motion” group, then Regenerate: every video gets slow motion on the beats.", words: "slow motion template, slow-mo travel, travel reel, trip, vlog, place name, auto slow motion, all video slow, velocity, fast slow, speed ramp, slomo, slo mo, dheere, slow motion walk, slow-mo walk, walk in, walking, gym entrance, entry, cinematic walk", go: { left: "styles", target: H("style") } },
  { id: "style", title: "Change the style", where: "Style", say: "Pick a style (Trending, Cinematic, Hype…), then Regenerate.", words: "style, theme, preset, vibe, trending, cinematic, hype, template style, mood", go: { left: "styles", target: H("style") } },
  { id: "regenerate", title: "Make the reel again (regenerate)", where: "⋯ at the top › Make it again", say: "Makes the edit again. Locked clips stay. The old edit is saved in Versions.", words: "generate, regenerate, auto edit, redo edit, make reel, again, remake, auto", go: { left: "styles", target: H("edit-settings") }, act: { label: "Regenerate now", id: "regenerate" } },
  { id: "variation", title: "Try a different version", where: "⋯ at the top › New variation", say: "Same style, new random choices.", words: "variation, different, another, random, new version, shuffle edit", go: { left: "styles", target: H("seed") }, act: { label: "New variation", id: "variation" } },
  { id: "compare", title: "Compare 3 styles", where: "⋯ at the top › Compare 3 styles", say: "Makes 3 versions to choose from.", words: "compare, options, choose style, alternatives", go: { left: "versions", target: H("versions") }, act: { label: "Make 3", id: "compare" } },
  { id: "versions", title: "Go back to an earlier version", where: "Versions", say: "Every regenerate saves the old edit here. Tap one to restore it.", words: "history, restore, previous, old version, backup edit, versions, pehle wala", go: { left: "versions", target: H("versions") } },
  { id: "undo", title: "Undo", where: "Top of the screen › ↶", say: "Undo the last change (↷ to redo).", words: "undo, mistake, revert, back, galti, cancel change", go: {}, act: { label: "Undo now", id: "undo" } },
  { id: "redo", title: "Redo", where: "Top of the screen › ↷", say: "Redo what you undid.", words: "redo", go: {}, act: { label: "Redo now", id: "redo" } },
  { id: "cut-step", title: "Cut your videos before the timeline", where: "Guided setup › Clips › More options › Cut your videos", say: "Drag the yellow ends to pick the part that plays, and drag or zoom the picture to place yourself in the frame. Only that part goes to the timeline.", words: "cut, crop, trim before, select part, zoom video, frame, place in frame, shorten video, choose part, kaat", go: {}, act: { label: "Open guided setup", id: "wizard" } },
  { id: "challenge", title: "ChatGPT challenge reel", where: "Home › ChatGPT challenge", say: "ChatGPT dares you, you do it on the beat with a rep counter, the last reps play uncut, then passed or failed and its reaction. To change the words, the count or the clips later, open the guided setup.", words: "challenge, dare, rep counter, count reps, timer, clock, passed, failed, clean voice, noise reduction, voice clear, chunauti, chatgpt", go: { page: "/templates" } },
  { id: "simple", title: "Simple reel (whole video, no cuts)", where: "Home › Simple", say: "Add your video, a song and your words. Nothing is cut: effects hit on the big beats. To cut, stop the white line, tap the video, then Split.", words: "simple, no cuts, uncut, whole video, full video, plain, manual", go: { page: "/templates" } },
  { id: "clean-voice", title: "Clean voice (remove noise, make talking clearer)", where: "Tap the clip › Volume › Clean voice", say: "Takes away the noise around someone talking (traffic, a fan, wind, music in the gym), and makes the words clearer and evenly loud. It works without internet. Switch it off and on to compare. An AI Talk reel has it in its first step.", words: "noise, noise cancellation, noise reduction, denoise, background noise, remove noise, enhance voice, voice enhancer, clear voice, audio enhance, awaz saaf, shor hatao, fan noise, wind, echo", go: { inspector: "clip" } },
  { id: "water-drops", title: "Water drops reel (photo and song)", where: "Home › Water drops", say: "Add a photo and a song. The photo stays still, and a soft drop of water falls on it on every beat. In Water, set how strong the drops are, how slightly the photo floats, and tap the photo where drops should fall. Later, tap “Water drops” on the timeline.", words: "water, drop, drops, ripple, ring, rings, wave, float, floating, photo only, image only, one photo, still photo, paani, boond, lehar", go: { page: "/templates" } },
  { id: "steps-ideas", title: "Beat Steps: keep people watching to the end", where: "Home › Beat Steps › Look › Keep people watching", say: "Two balls: two photos (you and someone you love, two friends) fall on their own sides, meet on the song’s big moment, and end inside a heart with your names under it. My own place: choose a photo of your room, desk or café and tap where the ball may land; it bounces on those real things and lights them up. Hidden picture: choose a photo; every landing shows one piece of it, and the last beat shows all of it. Tap the face (or what gives it away) in the small photo: that part comes last. Endless tower: every reel is one floor. The ball falls out through a hole in the ground, and your next Beat Steps reel starts one floor lower, where it comes through the ceiling, with another look if you like. Almost falls: just before the song’s big moment the ball hangs on the edge of a step in the dark, and is saved on the beat. Hidden picture, Endless tower and Almost falls can be in one reel; Two balls and My own place are each a reel of their own.", words: "two balls, couple, love, love story, partner, husband, wife, friends, anniversary, wedding, valentine, names, heart, my room, my place, own photo, real things, cup, table, desk, cafe, tap to land, ghar, jodi, pyaar, hidden picture, reveal, puzzle, photo pieces, suspense, floor, tower, level, series, next part, episode, near miss, edge, slow motion, cliffhanger, watch time, hook, followers", go: { page: "/templates" } },
  { id: "steps-up", title: "Beat Steps: the ball goes up and down", where: "Home › Beat Steps › Look › Up & down", say: "The ball strikes a step, flies up against one above it, comes down on the next or goes off the side of another, every strike on its beat. “Up & down” is warm, “Up & down, cool” is blue, and the ball is a red cricket ball with a white seam. It works with every kind of step: open Steps, tap “Up & down” at the top and choose any step below it: small tiles, curved plates, light tubes, calm tubes, drums, piano keys, guitars, neon… Chosen there it stays, also when you tap another ready look; tap Mix, Side to side or Stairs to end it. It works for slow and fast songs; in quiet parts the ball rolls down curved rails. With two balls, the tower, “Almost falls” or your own place the ball only goes down. “Curved plates” is a calm look with long plates on black arms. Wall › “Smooth, one colour” is a wall with nothing on it.", words: "change steps, other steps, every step, all steps, small steps, calm tubes, ball goes up, up steps, upwards, strike above, jump up, bounce up, cricket ball, cricket, red ball, seam, leather, plain wall, plain colour, one colour wall, tiles, curved plates, plates, marble, ping pong", go: { page: "/templates" } },
  { id: "steps-toys", title: "Beat Steps: toy cricketers hit the ball", where: "Home › Beat Steps › Look › Toy cricketers", say: "Little figures stand on the wall and hit the cricket ball with their bat, each hit exactly on its beat; the bat lights up. Soft notes are small taps, loud ones long shots, and the ball goes to and fro, up and straight back, never the same way twice. Under “Who hits the ball” pick one of 12: wooden toy, doll, bee, robot, astronaut, panda, cat, teddy, dinosaur, ninja, king or ghost, or “Mixed” for several in one reel. Below are ready colours for that figure. “More colours” has the cap or helmet, clothes, shoes, skin, bat, stand and the light of the bat; “Mixed” gives everyone another one. Each figure keeps its own colours when you try another. With Heavy the ball rolls on rails between the hits. The 3D name, wall pictures, zoom and every ending work too. Two balls, the tower, a hidden picture, your own place and “Almost falls” have wooden steps instead.", words: "cricket, cricketer, batsman, bat, player, doll, toy, toys, figure, character, bee, robot, panda, cat, teddy, dinosaur, king, ghost, ninja, astronaut, dress, shirt colour, team, jersey, helmet, cap, hit the ball, khel, khiladi, guddi, balla", go: { page: "/templates" } },
  { id: "steps-heavy", title: "Beat Steps: steps only on heavy beats (choose dB and Hz)", where: "Home › Beat Steps › Song › The ball lands on › Heavy · later: Style › The ball lands on", say: "Too many steps? Tap “Heavy”. The picture shows every sound of your song, louder ones higher. Drag the white line: a sound that reaches it gets a step, and below it the ball rolls on the rail until the next one. Under “Which sounds count” choose Deep (kick and bass), Middle (voice, guitar), High (hi-hats, claps) or All, or drag the two dots to your own range in Hz. Turn on “Hear it” to check it with the song. Beats you set by hand always get a step. A song from before this version is listened to once more first.", words: "heavy beats, heavy, only bass, only kick, big beats, strong beats, loud beats, less steps, fewer steps, too many steps, every beat, db, decibel, hertz, hz, frequency, pitch, threshold, line, limit, loud, soft, roll, rolling, rail, stairs, sensitivity, bhari beat", go: { page: "/templates" } },
  { id: "steps-zoom", title: "Beat Steps: make everything smaller or larger (zoom)", where: "Beat Steps reel › − and + beside the video", say: "Minus makes the ball and the steps smaller, so more of the way is seen; plus goes closer. From 50 % to 120 %. Tap the number to go back to normal. The saved video has exactly the size you see. No step and no beat moves, and the shape at the end stays easy to read. With two balls or the camera “Close” 100 % is the largest; your own place fills the picture and has no size. All steps and rails stand there from the start.", words: "zoom, zoom in, zoom out, minus, plus, smaller, bigger, larger, size, scale, far, near, chota, bada, more steps, export size", go: { page: "/templates" } },
  { id: "steps-name", title: "Beat Steps: 3D letters on the wall", where: "Home › Beat Steps › Look › Your name in 3D on the wall", say: "Type your Instagram name or any words (up to 30 letters, any language, emoji too). It hangs on the wall above the first steps when the reel starts, and comes large at the end; “On the way too” adds it in between, where the wall has room. 19 kinds of letters: first the film titles (Trident, Lava, Ice, Legend, Castle), then lights, diamonds, chrome, crystal, graffiti and more; Metal, Neon, Balloon and Soft colours come in several colours. Choose the size, and Start, End or both. Nothing is ever in front of it, and the next reel starts with the same name. With a hidden picture, the tower, your own place or the flat style it waits until you switch that off.", words: "3d name, 3d text, instagram 3d, 3d title, wall text, letters, trishul, trident, shiva, mahadev, lava, fire text, ice text, frost, castle, magic, neon sign, gold text, metal text, diamond, graffiti", go: { page: "/templates" } },
  { id: "steps-wall", title: "Beat Steps: pictures and 3D objects on the wall", where: "Home › Beat Steps › Look › Scene › Pictures on the wall", say: "Little stickers hang on the wall behind the ball: cute pets, love, music or space. “Add your own photos” hangs up to 6 of yours between them; “My photos” shows only yours; “None” leaves the wall empty. A picture with a see-through background becomes a sticker, a normal photo an instant photo with a white edge. “3D objects” hangs real 3D things instead: headphones, a microphone, a boombox, a record, a camera, a crown, a rocket and more; tap the ones you want. They find their own places, where the steps hide them least.", words: "3d objects, 3d things, 3d images, 3d stickers, headphones, crown, rocket, camera, boombox, bat, sticker, stickers on the wall, wall images, background images, cat, panda, own photo on the wall, polaroid, poster, decoration, cute", go: { page: "/templates" } },
  { id: "beat-steps", title: "Beat Steps reel (a glowing ball lands on every beat)", where: "Home › Beat Steps", say: "Add only a song. The ball shoots from side to side and hits a step on every beat; in quiet parts it rolls down a rail. Under “The ball lands on” (Song step, later Style) it follows only the steady Beats at first: Notes adds every note you clearly hear, also the fast ones. A slow song that is struck twice as often as the music: tap Half. Missed beats: tap Notes, or type the speed in Music › Manual BPM and analyse again. The song’s words can be on the steps, and they form a heart, a name or your logo at the end. Look has 22 ready looks in real 3D; “Toy cricketers” (figures that hit the ball with a bat) is the first. In “Up & down” the ball also flies up and strikes steps above it (see below). Every kind of step is under Steps, in every look and for every way of the ball. Ball, Steps, Hits, Wall, Scene (pictures on the wall, camera, snow, petals…) and End make it your own. Everything starts soft; the sliders make it brighter. On an older phone, “Flat glow” is lighter. “Keep people watching” adds two balls that meet, your own room to bounce in, a hidden picture, an endless tower or a near miss (see below). Later, tap “Beat steps” on the timeline to change all of it. To move a landing, move its beat on the Beats row.", words: "too many hits, hits on every sound, small sounds, small music, wrong beats, misses beats, missed beats, off beat, every note, notes, light tubes, neon tubes, pipes, calm, soft, cool colours, less bright, too bright, glow less, smaller ball, beat steps, falling ball, bouncing ball, ball drop, marble, stairs, steps, tiles, piano tiles, music ball, satisfying, glowing ball, only song, song video, 3d, chrome ball, gold ball, drums, guitar, piano, curtain, neon, snow, camera, heart ending, name ending, gend, seedhi", go: { page: "/templates" } },
  { id: "ai-talk", title: "AI Talk reel (two AIs and a talking ball)", where: "Home › AI Talk", say: "Add the recording of two AIs, check who talks when, then pick the title and colours. The ball between them grows and sparks with the voices. Later, tap “Talking ball” on the timeline to change it.", words: "ai talk, two ais, robots, debate, ball, sparks, orb, energy ball, podcast, voice visualizer, audio visualizer, speaking, ai vs ai", go: { page: "/templates" } },
  { id: "crop-sound", title: "Crop a sound (song, voice, recording)", where: "Tap the sound on the timeline › Crop", say: "Drag the yellow ends over the picture of the sound, or play it and tap “Start here” and “End here”. “Use all” brings everything back. To take out a piece in the middle, tap Split at both ends of it and delete it.", words: "crop audio, trim audio, cut audio, cut song, shorten sound, trim music, audio crop, audio trim, part of the song, awaz kaato, gaana kaato", go: { tool: "sound", inspector: "clip", target: H("crop-sound") } },
  { id: "ai-talk-sound", title: "AI Talk: cut or change the recording, match again", where: "Music (in an AI Talk reel)", say: "Crop the recording, add a new one, or put quiet music under the talk. When you cut the sound or the picture, everything is cut together, so AI 1, AI 2 and the ball stay matched. “Match again” listens to the sound once more.", words: "match, sync, left ai, right ai, not matching, ball not moving, out of sync, refresh, replace recording, change voice, trim talk, background music", go: { left: "music", target: H("ai-talk-sound") } },
  { id: "ask-chatgpt", title: "Ask ChatGPT workout reel", where: "Home › Ask ChatGPT workout", say: "Your talk with ChatGPT, its workout as a list, then every exercise on the beat with its name. To change the talk, the list or the clips later, open the guided setup.", words: "chatgpt, chat gpt, ai workout, workout list, exercise names, day series, talk, conversation, gym template", go: { page: "/templates" } },
  { id: "wizard", title: "Guided setup (start step by step)", where: "⋯ at the top › Guided setup", say: "Clips → song → style → make. Everything else is under “More options” in each step.", words: "guide, wizard, setup, step by step, beginner, start, help me start, new reel", go: { panel: "more", target: "[data-setup-open]" }, act: { label: "Open it", id: "wizard" } },
  // Beat FX row
  { id: "fill-beats", title: "Fill missing beats with effects", where: "Effects › Fill missing beats", say: "Adds an effect on every beat that has none. “Match the music” picks them for you.", words: "missing beats, empty beats, all beats, every beat effect, fill, auto effects, beats not covered", go: { left: "effects", target: H("fill-beats") }, act: { label: "Fill now (match the music)", id: "fillBeats" } },
  { id: "flash", title: "Flash on the beat", where: "Effects › Beat effects › + Flash", say: "Move the white line to the beat and tap “+ Flash”.", words: "flash, white flash, blink, chamak, light", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatFlash" } },
  { id: "zoom-punch", title: "Zoom punch on the beat", where: "Effects › Beat effects › + Zoom punch", say: "Move the white line to the beat and tap “+ Zoom punch”.", words: "zoom punch, punch, zoom on beat, kick, bump, pulse", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatZoom" } },
  { id: "beat-shake", title: "Camera shake on one beat", where: "Effects › Beat effects › + Camera shake", say: "A short shake at the white line. For the whole photo, tap it and use FX › Shake.", words: "camera shake, shake beat, short shake, jolt, jhatka", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatShake" } },
  { id: "rgb", title: "RGB split / glitch on the beat", where: "Effects › Beat effects › + RGB split", say: "A colour glitch at the white line.", words: "rgb, glitch, chromatic, split colour, vhs", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatRgb" } },
  { id: "strobe", title: "Strobe (flicker)", where: "Effects › Beat effects › + Strobe", say: "Fast flicker, good on drops.", words: "strobe, flicker, blinking, party", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatStrobe" } },
  { id: "blur-pulse", title: "Blur pulse on the beat", where: "Effects › Beat effects › + Blur pulse", say: "A soft blur that clears on the beat.", words: "blur pulse, blur, soft, dreamy hit", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatBlur" } },
  { id: "blur-start", title: "Blur the start of the reel (first 3–4 seconds)", where: "Effects › Blur the start", say: "Pick how long (2–5 s) and how strong, then tap “Blur the first 4 s”. Every clip there is blurred and your text stays sharp; it can clear slowly at the end. Drag the Blur layer’s edge on the FX row to change the length, or tap it to change the strength.", words: "blur start, blur beginning, blur first seconds, blurred intro, blur 3 seconds, blur 4 seconds, starting blur, bloor, blurry start, out of focus start, focus in, defocus, dhundla, blur whole video", go: { left: "effects", target: H("blur-start") }, act: { label: "Blur the first 4 s", id: "blurStart" } },
  { id: "letterbox", title: "Cinema bars (letterbox)", where: "Effects › Beat effects › + Letterbox", say: "Black bars top and bottom, like a film.", words: "letterbox, black bars, cinematic bars, movie bars", go: { left: "effects", target: H("beat-fx") }, act: { label: "Add at the white line", id: "beatLetterbox" } },
  { id: "match-under", title: "Edit an effect on the Beat FX row", where: "Tap the block on the Beat FX row › Effect", say: "Tap a block on the Beat FX row, then Effect: change type, strength, length.", words: "beat fx row, edit effect, change effect type, effect strength, fx block, intensity", go: { panel: "timeline", target: '[data-row="fx"]' } },
  // Clip: motion, look, effects
  { id: "clip-shake", title: "Shake the whole photo", where: "Tap the photo › FX › Shake", say: "Tap the photo on the timeline, open FX and turn on Shake. It shakes from start to end.", words: "shake photo, shake whole, shake image, continuous shake, vibrate, tremble, hilao, hilana, photo hilao, shaking, jitter", go: { tool: "fx", inspector: "fx", clip: true, target: H("clip-effects-list") }, act: { label: "Turn on Shake", id: "clipShake" } },
  { id: "clip-glow", title: "Glow on a photo", where: "Tap the photo › FX › Glow", say: "Turn on Glow for a dreamy look.", words: "glow, bloom, dreamy, shine, soft light", go: { tool: "fx", inspector: "fx", clip: true, target: H("clip-effects-list") }, act: { label: "Turn on Glow", id: "clipGlow" } },
  { id: "clip-rgb", title: "RGB split on a whole photo", where: "Tap the photo › FX › RGB split", say: "A colour split for the whole clip.", words: "rgb photo, chromatic aberration, colour split clip", go: { tool: "fx", inspector: "fx", clip: true, target: H("clip-effects-list") }, act: { label: "Turn on RGB split", id: "clipRgb" } },
  { id: "clip-blur", title: "Motion blur", where: "Tap the photo › FX › Motion blur", say: "Smooths fast moves like a real camera.", words: "motion blur, smooth, smear", go: { tool: "fx", inspector: "fx", clip: true, target: H("clip-effects-list") }, act: { label: "Turn on Motion blur", id: "clipBlur" } },
  { id: "clip-pixel", title: "Pixelate", where: "Tap the photo › FX › Pixelate", say: "Big pixels, retro look.", words: "pixelate, pixel, mosaic, censor, retro", go: { tool: "fx", inspector: "fx", clip: true, target: H("clip-effects-list") }, act: { label: "Turn on Pixelate", id: "clipPixelate" } },
  { id: "motion", title: "Motion: zoom, pan, Ken Burns", where: "Tap the photo › Motion", say: "Pick how the photo moves: zoom in/out, pan, Ken Burns, pulse…", words: "motion, movement, zoom in, zoom out, pan, ken burns, move photo, animate photo, slow zoom, animation", go: { tool: "motion", inspector: "animation", clip: true, target: H("motion") }, act: { label: "Slow zoom in", id: "motionZoomIn" } },
  { id: "look", title: "Colour filter / look on a photo", where: "Tap the photo › Filter · whole reel: Guided setup › Style › More options › Filter", say: "Tap a filter: each one is shown on your own photo. Brightness, contrast and colour are under Adjust. For the whole reel, the guided setup plays your video with each filter on.", words: "gym filter, gym look, hd, hd look, clarity, sharp, sharpen, crisp, muscle, workout, fitness, pump, beast mode, gritty, iron, filter step, preview filter, filter, look, colour, color, grade, lut, vintage, black and white, warm, cool, rang, brightness, contrast, saturation", go: { tool: "filter", inspector: "effects", clip: true, target: H("look") } },
  { id: "reel-look", title: "Filter on the whole reel", where: "Whole reel (nothing selected) › Whole-reel look", say: "With nothing selected, pick a look for the whole reel.", words: "whole reel filter, all photos filter, global look, every clip colour", go: { inspector: "project", clear: true, target: H("reel-look") } },
  { id: "copy-left", title: "Copy effects/motion from the left clip", where: "Tap the photo › FX, Motion or Filter › From left clip (at the end)", say: "Copies motion, look and effects from the clip on the left.", words: "copy, same as left, copy left, previous clip, same effect, paste effect, copy motion", go: { tool: "fx", inspector: "fx", clip: true, target: "[data-copy-from]" }, act: { label: "Copy from left", id: "copyLeft" } },
  { id: "copy-right", title: "Copy effects/motion from the right clip", where: "Tap the photo › FX, Motion or Filter › From right clip (at the end)", say: "Copies motion, look and effects from the clip on the right.", words: "copy right, next clip, same as right", go: { tool: "fx", inspector: "fx", clip: true, target: "[data-copy-from]" }, act: { label: "Copy from right", id: "copyRight" } },
  { id: "crop", title: "Show only part of the photo (crop)", where: "Tap the photo › Crop › Part of the picture", say: "Pick Close-up, Left, Right, Top or Bottom.", words: "crop, close up, closeup, zoom part, cut photo, left side, right side, face", go: { tool: "crop", inspector: "clip", clip: true, target: H("crop") } },
  { id: "framing", title: "Fit or fill the frame", where: "Tap the photo › Crop › Background", say: "Fill (crop to frame), fit with blur, or fit with bars.", words: "fit, fill, black bars, blur background, framing, full screen photo", go: { tool: "bg", inspector: "clip", clip: true, target: H("framing") } },
  { id: "transform", title: "Move, resize or rotate a photo", where: "Tap the photo › Crop › Position or Rotate, or drag it in the preview", say: "Change position, size and rotation.", words: "move, position, size, scale, rotate, resize, bigger photo, smaller photo, flip", go: { tool: "position", inspector: "transform", clip: true } },
  { id: "timing", title: "Change how long a photo shows", where: "Tap the clip › drag its white edges, or Trim", say: "Tap the clip and drag its white edges: the length shows while you drag. Or tap Trim and type the length.", words: "duration, longer, shorter, trim, length of photo, time of photo", go: { tool: "trim", inspector: "clip", clip: true, target: H("timing") } },
  { id: "speed", title: "Video speed and sound", where: "Tap the video › Speed or Volume", say: "Slow motion, fast, and the clip's own sound. With several clips selected it changes all of them.", words: "speed, slow motion, slowmo, fast forward, video sound, mute, volume", go: { tool: "speed", inspector: "clip", clip: true, target: H("speed") } },
  { id: "transition", title: "Transition between photos", where: "Timeline › + between two clips (or tap the photo › Transition)", say: "Pick how this clip comes in: fade, slide, zoom, glitch…", words: "transition, fade, slide, wipe, dissolve, between clips, crossfade", go: { tool: "transition", inspector: "transition", clip: true, target: H("transition") }, act: { label: "Random transitions on all", id: "randomTransitions" } },
  // Timeline
  { id: "select-row", title: "Select the whole row (all photos and videos)", where: "Timeline › tap a clip › More › Select row", say: "Tap any clip on Main, then More › Select row. Pick a motion, filter or transition: it goes on all of them at once. The row’s name menu has it too.", words: "select all, select whole row, all clips, all photos, all images, entire row, every clip, same motion for all, apply to all, sab select", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "time-row", title: "Drag the playhead along the time row", where: "Timeline › swipe left or right", say: "The white line stays in the middle and the video moves under it: swipe the timeline anywhere, and stop where you want to cut or add something. With a mouse, drag the line or click the Time row.", words: "playhead, purple line, blue line, scrub, seek, drag time, time row, ruler, move the line", go: { panel: "timeline", target: "[data-time-row]" } },
  { id: "select-many", title: "Select several clips", where: "Timeline › hold a clip, or tap a clip › Select", say: "Hold one clip and let go, or tap it and then Select on the right, then tap more. Every tool below changes all of them: volume, speed, filter, position, opacity… Tap Done to drag or trim them together.", words: "multiple select, select many, select all, several clips, bulk, many photos at once, ek saath", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "split", title: "Split a clip", where: "Tap the clip › Split", say: "Swipe until the white line is where you want the cut, then tap Split. Tapping a clip never moves the line.", words: "split, cut clip, divide, break, kaato", go: { panel: "timeline" }, act: { label: "Split at the white line", id: "split" } },
  { id: "duplicate", title: "Duplicate a clip", where: "Tap the clip › More › Duplicate", say: "Copies the selected clip next to it.", words: "duplicate, copy clip, clone", go: { panel: "timeline" }, act: { label: "Duplicate selected", id: "duplicate" } },
  { id: "ai-editor", title: "Edit with AI (Claude)", where: "⋯ at the top › AI editor", say: "Open the AI editor and type what you want (“make it cinematic”, “start with my best rep”, “slow-mo on the drop”). Claude looks at your videos and the reel, makes the edits with the editor's tools and checks the result. One request = one Undo. It needs your own Claude API key (console.anthropic.com › API keys), saved on this device only.", words: "ai, claude, ai edit, auto edit, edit for me, prompt, chat, assistant, robot, cinematic, smart edit, api key, mcp, ai se edit", go: { panel: "more", target: "[data-ai-open]" } },
  { id: "delete", title: "Delete a clip", where: "Tap the clip › Delete", say: "Tap the clip, then Delete. On the main row the next clips move up and stay on the beats, with their text; the music and the beat effects stay where they are. With Media order “Continue”, the rest of the video fills the end of the reel. “Delete, leave a gap” is in the clip's ⋯ menu.", words: "delete, remove, erase, hatao, trash, empty space, gap, blank, hole, close gap", go: { panel: "timeline" }, act: { label: "Delete selected", id: "delete" } },
  { id: "trim-here", title: "Trim a clip at the white line", where: "⋯ at the top › Cut before / after the line · or tap the clip › Trim", say: "Move the white line inside a clip on the main row and tap “Cut before the line” or “Cut after the line”. No need to select the clip; the next clips move up on the beats, and the music and beat effects stay where they are. With Media order “Continue”, the next clip of the same video plays on from the new end instead.", words: "trim, cut part, shorten video, cut start, cut end, remove part of video, chhota, crop time", go: { panel: "more", target: '[data-trim-here="start"]' }, act: { label: "Trim the end here", id: "trimEnd" } },
  { id: "reorder", title: "Move a clip to another place", where: "Timeline › hold a clip, then drag it", say: "Hold a clip until it lifts, then drag it left or right and let go where it should play. The others make room and every cut stays on the beat.", words: "move clip, reorder, rearrange, drag clip, change order, put before, put after, aage, peeche", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "beat-recipe", title: "Beat effects by loudness (dB), instrument or your own taps", where: "Guided setup › Style › More options › Beat effects", say: "Your video plays with the song and the effects hit on its beats. Beats are grouped by how loud they are in dB (Big hits, Strong, Medium, Soft) or by instrument; give each group an effect or a random mix, set how busy it gets, tap one bar to change a single beat, or Tap along to place hits yourself. Generate puts exactly these on the reel.", words: "beat effects step, beat fx, beat recipe, db, decibel, loudness, loud beats, volume, 9 db, groups, random mix, shuffle effects, effect per beat, tap along, tap the beat, kick, snare, hi-hat, drop combo, big hit, cut on big hits, gym hype, max energy, save recipe, my recipe", go: {}, act: { label: "Open Beat FX", id: "beatFxStep" } },
  { id: "continue-video", title: "Play each video to the end, one after another", where: "Style › Media order › Continue · Guided setup › Clips › More options › How videos play", say: "Set Media order to “Continue”: each video plays from start to end, cut on the beats, then the next one, in the Media order. The reel is as long as your videos, or as the song when the song is shorter (the song plays once; the video plays straight on with nothing skipped). The guided setup picks it by itself when you add a long video. Delete a part on the timeline and the video after it moves up, the rest of the video filling the end; the song and beat effects stay where they are. Trim a clip and the next clip plays on from the new cut, so no part of the video is skipped.", words: "continue video, full video, whole video, complete video, till end, one by one, one after another, video order, not only start, first few seconds, poora video, long video, big video, chunks, next clip continues, trim continue, short song, video cropped, video cut out, delete part, skip part", go: { left: "styles", target: H("media-order") } },
  { id: "lock", title: "Keep a clip when regenerating (lock)", where: "Tap the clip › More › Lock", say: "Locked clips stay when you regenerate.", words: "lock, keep, protect, fix clip, dont change", go: { panel: "timeline", tool: "more", clip: true }, act: { label: "Lock selected", id: "lock" } },
  { id: "clip-tools", title: "Tools for a clip (bottom bar)", where: "Tap a clip › the bar at the bottom", say: "Tap a clip and swipe the bar: Split, Trim, Delete, Speed, Volume, Filter, FX, Crop, Motion, Transition, Cut-out. Related tools are tabs of one panel, and More has the rest. Tap ✓, or an empty place, to close.", words: "tools, toolbar, bottom bar, opacity, transparent, options, buttons, menu of clip", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "beat-snap", title: "Beat snap on or off (exact trims)", where: "Under the preview › Snap", say: "On: cuts land on the beats. Off: a clip ends exactly where you let go.", words: "snap, magnet, exact trim, precise, free trim, jumps to beat, trim not correct, stop snapping", go: { panel: "timeline", target: "[data-snap]" } },
  { id: "clip-copy-style", title: "Copy one clip's settings to others", where: "Tap a clip › More › Copy style, then select others › Paste style", say: "Copies the filter, colours, effects, motion, position, transition and volume. Each clip keeps its own video, words, length and speed.", words: "copy settings, paste settings, same settings, copy style, paste style, apply to all, same look", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "overlay", title: "Put a clip over another (picture in picture)", where: "Tap a clip on Main › More › To overlay", say: "The clip goes on the Overlay row at half size; drag it in the preview, or use Position, to move and resize it.", words: "overlay, pip, picture in picture, video on video, layer, two videos", go: { panel: "timeline", target: '[data-row="v1"]' } },
  { id: "rows", title: "Move timeline rows / make them small", where: "Timeline › ⋮⋮ grip and ⋯ menu on a row · Show empty rows", say: "Drag the ⋮⋮ grip to move a row; ⋯ to make it small or big. Phones hide the rows with nothing on them: tap “Show empty rows” under the rows to see them.", words: "row order, move row, rows, track order, small row, big row, rearrange tracks", go: { panel: "timeline", target: "[data-row-grip]" }, act: { label: "Reset row order", id: "resetRows" } },
  { id: "panel-size", title: "Bigger editing area / bigger preview", where: "Bar above the panel", say: "Drag the bar up for more editing room, down for a bigger preview. Tap to fold.", words: "bigger panel, small preview, resize, more space, full timeline, expand", go: { target: "[data-panel-handle]" } },
  // Text, name, export
  { id: "text", title: "Add text or a title", where: "Text", say: "Move the white line, then tap a text style. To change it later, tap the words in the preview, then Text.", words: "text, title, caption, words, write, font, likho, likhna, heading, quote, subtitle", go: { left: "text", target: H("add-text") }, act: { label: "Add a title here", id: "addText" } },
  { id: "text-template", title: "Text templates", where: "Style › Text on the reel", say: "Ready-made text that changes with the music.", words: "text template, animated text, words template, lyrics", go: { left: "styles", target: H("text-template") } },
  { id: "watermark", title: "Your name / watermark", where: "Whole reel (nothing selected) › Your name; also in Export", say: "Type your name: small in a corner, plus an end card in the last 1.5 s.", words: "watermark, name, my name, write my name, name text, logo, signature, handle, brand, credit, naam, end card, credits", go: { inspector: "project", clear: true, target: H("watermark") }, act: { label: "Use my saved name", id: "watermark" } },
  { id: "export", title: "Save the video (export)", where: "Top bar › Export", say: "Tap Export, pick Reels / feed. In the app the finished video goes to your gallery (album Reel Studio) by itself. Its name is the theme, the date and the time; write your own under File name if you like.", words: "file name, rename video, auto save, save, download, export, render, mp4, share, gallery save, video save, post, instagram upload", go: {}, act: { label: "Open Export", id: "export" } },
  { id: "fast-export", title: "Faster exports (ready copies, where the time went)", where: "Export › “where the time went” · Settings › Fast export", say: "4K videos get a 1440p ready copy in the phone's memory in the background; the export reads it, much quicker. After an export, open “where the time went” to see what took longest.", words: "slow export, export takes long, export time, faster export, quick export, speed up export, 4k, ready copy, proxy, optimized media, phone memory, export speed, 30 seconds", go: {}, act: { label: "Open Export", id: "export" } },
  { id: "preview", title: "Play the reel", where: "Preview › ▶", say: "Play from the start.", words: "play, preview, watch, full screen, dekho", go: {}, act: { label: "Play from start", id: "preview" } },
  { id: "backup", title: "Back up or restore a reel", where: "Projects › ⋯ on a reel › Back up to phone", say: "On the Projects page, tap ⋯ on a reel › “Back up to phone”. “Restore backup” brings it back.", words: "backup, restore, save project, move to new phone, reinstall, transfer", go: { page: "/projects" } },
  { id: "whats-new", title: "What's new in this version (test list)", where: "Tap the version (v1.0.x) at the top of the home screen, or More › What’s new", say: "Every update with steps to test it. Mark each one ✓ works or ✗ problem.", words: "whats new, what is new, new features, update, release, changelog, version, latest, test, naya", go: { page: "/whats-new" } },
  { id: "backlight", title: "Backlight (all black, a warm light behind you on the beat)", where: "Home › Backlight, or Effects › Backlight", say: "For a photo or a video from a normal camera. Everything turns black, your room disappears, and a soft warm light behind you comes up on every beat. Pick one of 11 looks, then change the warmth, colours, size, beat, how well you are seen, the bright edge on your hair, smoke, shadow and dust. Your own mix can be saved with “Save as my look”. If your microphone or guitar disappears, turn up “Show the room and what you hold”.", words: "black background, dark, spotlight, halo, amber, golden, tungsten, orange light, stage, concert, singer, guitar, silhouette, low key, cinematic, moody, reveal, photo, back light, rim light, fog, smoke, rays, beat, pulse", go: { left: "effects", target: H("backlight") } },
  { id: "beat-glow", title: "Beat Glow (dark video, a light behind you on the beat)", where: "Effects › Beat Glow, or Home › Beat Glow", say: "Made for gym videos. The video goes dark like a film, and a light behind the person hits on every beat: one for the kick, one for the clap. It gets dark for one beat before the song’s big moment, then everything shines. Tap one of 8 looks; tap the “Beat Glow” layer on the Light row to change the lights, colours, darkness, size and place. The first time it downloads a small free file that finds the person.", words: "gym, workout, fitness, dark, cinematic, moody, neon ring, led, glow, light behind, backlight, beat light, pulse, flash, drop, outline, hexagon, smoke, black and white, bodybuilding, sport", go: { left: "effects", target: H("beat-glow") } },
  { id: "lights", title: "Cinematic light, neon, smoke and fog", where: "Effects › Light & atmosphere", say: "Tap a light (window sun, rim light, neon, light leak…) or smoke/fog/dust: it goes over the photo at the white line. Tap the yellow layer on the Light row to change colour, position, strength, fades.", words: "light, lighting, sunlight, window light, golden, rim light, backlight, neon, glow, rgb light, smoke, fog, haze, dust, particles, light leak, lens flare, spotlight, silhouette, dark cinematic, roshni", go: { left: "effects", target: H("lights") } },
  { id: "look-presets", title: "Reference looks: window sun, dark rim, golden smoke, text ending", where: "Effects › Light & atmosphere › Looks from the reference reel", say: "Four ready looks. Text ending adds a black card with “Comment Light” at the end; tap the text to change it.", words: "reference look, window sunlight, dark rim light, golden smoke, text ending, ending card, comment light, black screen end", go: { left: "effects", target: "[data-look-presets]" } },
  { id: "light-edit", title: "Change a light (colour, place, strength, fade)", where: "Tap the yellow layer on the Light row › More › All settings", say: "Every value is editable: light type, strength, opacity, colours, where it comes from (or drag it on the preview), direction, size, shadows, speed, blend, smoke/fog, fade in/out and timing. “On” turns it off without deleting.", words: "edit light, light colour, move light, light position, fade light, turn off light, disable effect, light strength", go: { panel: "timeline", target: '[data-track="light"]' } },
  { id: "hold-compare", title: "Hold to compare (before / after)", where: "⋯ at the top › Before", say: "Press and hold “Before”: the preview shows the reel without looks, lights and effects. Let go to see them again.", words: "compare, before after, original, without effect, hold, difference, asli", go: { panel: "more", target: "[data-hold-compare]" } },
  { id: "feel", title: "Feel: Subtle, Balanced, Dynamic, Cinematic, High energy", where: "Style › Edit settings › Feel", say: "One choice that tunes auto-edit: how strong the moves and effects are, which moves it prefers, and whether it adds lights and speed edits. Regenerate after changing it.", words: "feel, mood, vibe, subtle, calm, balanced, dynamic, cinematic, high energy, intense, aggressive, soft edit", go: { left: "styles", target: H("feel") } },
  { id: "auto-lights", title: "Light effects from the music", where: "Style › Light effects from the music", say: "Auto-edit adds light that grows through build-ups, a dramatic light on the drop, soft light on calm parts, pulses on loud parts, and a fade to black for Cinematic.", words: "auto light, light on drop, light on beat, light pulse, music light", go: { left: "styles", target: H("feel") } },
  { id: "steady", title: "Steady a shaky video", where: "Tap a video › Motion › Steady · Guided setup › Clips › More options", say: "In the guided setup, tap “Steady my videos” to check them (it takes about as long as the videos play). Each video is checked for shake once. Auto steadies only the shaky ones (a little of the edges is cropped); On steadies it anyway; Off leaves it as filmed.", words: "stabilise, stabilize, stabilisation, stabilization, steady, steadier, shaky, shake, shaking, jitter, handheld, anti shake, smooth video, wobble, gimbal", go: { tool: "steady", inspector: "clip", clip: true, target: H("steady") } },
  { id: "speed-edits", title: "Slow motion, speed ramps and freeze (videos)", where: "Tap a video › Speed › Speed edits", say: "One tap: Slow motion, Fast → slow-mo → fast, Speed up, Slow-mo on the hit, Freeze on the hit, Speed pulse. Built on the clip's beats. Slow motion asks: Make it longer (later clips move along), Longer, keep the drop, or Keep the length.", words: "make clip longer, stretch clip, slow motion longer, slow motion, slowmo, slo mo, speed ramp, velocity, freeze, freeze frame, fast then slow, speed up, time remap", go: { tool: "speed", inspector: "clip", clip: true, target: H("speed-edits") } },
  { id: "beat-sounds", title: "Beats by instrument and loudness", where: "Timeline › Beats row · Effects › Effects by instrument & loudness", say: "On the Beats row the dot is the instrument (blue = kick / bass, pink = snare / clap, white = hi-hat) and the line's colour is how loud the beat is (red = loud, yellow = medium, green = soft). In Effects › Effects by instrument & loudness, pick a group, then add an effect on those beats or a transition on the cuts there. Older songs: analyse the song again.", words: "instrument, instruments, kick, snare, clap, hi hat, hihat, cymbal, drum, loud beats, soft beats, beat colour, beat color, red beats, green beats, yellow beats, volume, which instrument", go: { left: "effects", target: H("beat-sounds") } },
  { id: "bass", title: "Bass hits (kicks, 808s)", where: "Timeline › Beats row › blue dots", say: "Beats with a blue dot land on a bass hit. Auto-edit puts a zoom punch or shake on them. Older songs: re-analyse the music to find them.", words: "bass, kick, 808, bass drop, bass hit, thump, boom", go: { panel: "timeline", target: "[data-bass]" } },
  { id: "squeeze", title: "Squeeze and stretch motion", where: "Effects › Motion › Squeeze / Stretch", say: "Squeeze squashes the picture on every beat and springs back; Stretch slowly stretches it taller.", words: "squeeze, squash, stretch, elastic, rubber, bounce scale", go: { left: "effects", target: H("motion-list") } },
  { id: "neon-text", title: "Neon glowing text", where: "Tap the text › Style › Neon glow", say: "Turn on Neon glow and pick its colour.", words: "neon text, glowing text, glow text, text glow", go: { left: "text" } },
  { id: "smooth-slow", title: "Smooth slow motion (videos)", where: "Tap a video › Speed › Smooth slow motion", say: "Slowed parts blend between frames so they don't stutter. It shows in the saved video.", words: "smooth slow motion, frame blending, optical flow, interpolation, choppy slow motion, stutter, jerky", go: { tool: "speed", inspector: "clip", clip: true, target: "[data-smooth-slow]" } },
  { id: "cutout", title: "Person cut-out (blur, darken or remove the background)", where: "Tap a photo or video › Cut-out", say: "Pick Blur, Dark, Black & white, Colour or Remove: the person stays, the background changes. Glow puts a light around the person. The first time it downloads a small free file (needs internet once).", words: "cut out, cutout, remove background, background remover, bg remove, blur background, portrait, bokeh, isolate person, outline, glow around person, silhouette, segment", go: { tool: "cutout", inspector: "clip", clip: true, target: H("cutout") } },
  { id: "text-behind", title: "Text behind the person", where: "Text › Behind the person (or tap the text › Behind the person)", say: "Big text goes behind the person, so the person stands in front of the words.", words: "text behind person, text behind subject, behind head, depth text, layered text", go: { left: "text", target: "[data-text-preset=\"Behind the person\"]" } },
  { id: "follow", title: "Follow: text or sticker moves with something", where: "Tap the text or sticker › Follow", say: "Tap Follow something, then tap the thing in the preview (a face, a ball, a car). The text moves with it.", words: "motion tracking, track, tracking, follow, stick to, attach text, pin, follow object, follow face", go: { left: "text" } },
  { id: "green-screen", title: "Green screen (remove a green or blue background)", where: "Tap a photo or video › Cut-out › Green screen", say: "Pick Green or Blue: that colour becomes see-through. Put the clip on the Overlay row so a picture shows behind it.", words: "green screen, chroma key, chroma, blue screen, key out, transparent background, keying", go: { tool: "chroma", inspector: "clip", clip: true, target: H("green-screen") } },
  { id: "stickers", title: "Stickers (emoji and badges)", where: "Text › Stickers", say: "Move the white line, then tap a sticker. Drag it in the preview; change its size under Style.", words: "sticker, stickers, emoji, emoji pop, like button, subscribe, follow for more, sale, badge, arrow, heart, fire", go: { left: "text", target: H("stickers") } },
  { id: "captions", title: "Auto captions (subtitles from speech)", where: "Text › Auto captions", say: "Pick where the talking is (videos, song or voice), the language and a style, then tap Make captions. The word being said lights up. The first time it downloads a free speech file (needs internet once).", words: "captions, subtitles, auto captions, auto subtitles, transcribe, transcript, speech to text, words on screen, karaoke, lyrics", go: { left: "text", target: H("captions") } },
  { id: "settings", title: "App settings (defaults)", where: "Settings", say: "Default style, length, quality and your name for new reels.", words: "settings, defaults, preferences, quality default", go: { page: "/settings" } },
];

/* ------------------------------------------------------------------ */
/* Matching                                                            */
/* ------------------------------------------------------------------ */

const STOP = new Set(
  "how do i to the a an my can where is want wanna add make me on in of for please it this that with and or be get put use using should find show tell what which kaise kare karo kar karna hai ka ki ke mein me se ko wala wali chahiye mujhe hoga kya kahan".split(" "),
);

/** Words that mean the same thing (first one is what is matched). */
const SYNONYMS: string[][] = [
  ["photo", "photos", "pic", "pics", "picture", "pictures", "image", "images", "img", "foto", "tasveer", "tasvir", "selfie"],
  ["video", "videos", "clip", "clips", "vid"],
  ["music", "song", "songs", "audio", "gaana", "gana", "gane", "track", "bgm", "sound", "mp3"],
  ["shake", "shaking", "hilao", "hilana", "hila", "jhatka", "vibrate", "tremble", "jitter", "shaky", "wobble"],
  ["text", "title", "caption", "likho", "likhna", "words", "heading"],
  ["name", "naam", "watermark", "logo", "signature", "handle"],
  ["save", "download", "export", "render", "mp4"],
  ["colour", "color", "rang", "filter", "look", "grade"],
  ["zoom", "zooming", "zoomin"],
  ["delete", "remove", "hatao", "hata", "erase"],
  ["twice", "2x", "double", "two"],
  ["beat", "beats", "taal", "rhythm"],
  ["bigger", "bada", "badi", "large", "expand"],
  ["smaller", "chhota", "choti", "small"],
  ["effect", "effects", "fx"],
  ["change", "badlo", "badal", "switch", "replace", "swap"],
  ["cut", "cuts", "kaato", "kato"],
  ["again", "regenerate", "redo"],
];
const CANON = new Map<string, string>();
for (const g of SYNONYMS) for (const w of g) CANON.set(w, g[0]);

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[×]/g, "x")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function rawTokens(s: string): string[] {
  return normalize(s)
    .split(" ")
    .filter((w) => w && !STOP.has(w));
}

function tokens(s: string): string[] {
  return rawTokens(s)
    .map((w) => CANON.get(w) ?? (w.length > 4 && w.endsWith("s") ? CANON.get(w.slice(0, -1)) : undefined) ?? w);
}

/** Edit distance with a cap (cheap for short words). */
function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

interface Indexed {
  entry: HelpEntry;
  title: Set<string>;
  all: Set<string>;
  text: string;
}

let INDEX: Indexed[] | null = null;
function index(): Indexed[] {
  INDEX ??= HELP.map((entry) => {
    const title = new Set(tokens(entry.title));
    // Both the words as written and their shared meaning, so typos of either still match.
    const all = new Set([...title, ...tokens(entry.words), ...tokens(entry.where), ...rawTokens(entry.title), ...rawTokens(entry.words)]);
    return { entry, title, all, text: normalize(`${entry.title} ${entry.words}`) };
  });
  return INDEX;
}

function wordScore(q: string, vocab: Set<string>): number {
  if (vocab.has(q)) return 1;
  let best = 0;
  for (const w of vocab) {
    if (q.length >= 3 && w.startsWith(q)) best = Math.max(best, 0.75);
    else if (w.length >= 4 && q.startsWith(w)) best = Math.max(best, 0.6);
    else if (q.length >= 4 && w.length >= 4 && q[0] === w[0]) {
      const max = q.length >= 7 ? 2 : 1;
      const d = distance(q, w, max);
      if (d <= max) best = Math.max(best, d === 1 ? 0.7 : 0.5);
    }
  }
  return best;
}

/** Best matching features for what the user typed (empty → nothing). */
export function searchHelp(query: string, limit = 6): HelpEntry[] {
  const q = tokens(query);
  const raw = normalize(query);
  if (!q.length) return [];
  const scored = index().map((x) => {
    let s = 0;
    for (const w of q) {
      const inAll = wordScore(w, x.all);
      s += inAll + (inAll && x.title.has(w) ? 0.35 : 0);
    }
    s /= q.length;
    if (raw.length >= 4 && x.text.includes(raw)) s += 0.6;
    return { entry: x.entry, s };
  });
  return scored
    .filter((x) => x.s >= 0.55)
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((x) => x.entry);
}

/** Shown before typing. */
export const POPULAR = ["clip-shake", "use-times", "fill-beats", "buildups", "text", "watermark", "cut-speed", "export"].map((id) => HELP.find((h) => h.id === id)!);
