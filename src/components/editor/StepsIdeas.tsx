"use client";
/** What makes people watch a "Beat Steps" reel to its end: two balls, the user's own place, the hidden picture, the endless tower and the near miss. */
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { IDEAS } from "@/lib/client/steps-shots";
import { setStepsLook } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { PLACES_MAX } from "@/lib/engine/beat-steps-place";
import { FLOOR_MAX, newFloor, newHidden, newPair, newPlace } from "@/lib/engine/beat-steps-story";
import type { BeatStepsLook, StepsFloor, StepsHidden, StepsPair, StepsPlace } from "@/lib/engine/types";
import { Button, Field, IconButton, Slider, TextInput, Toggle } from "@/components/ui";
import { Grid, type Moment, PickPicture, pickImage, Tile } from "./BeatSteps";

const S = () => useEditor.getState();
const setHidden = (fn: (h: StepsHidden) => void) => setStepsLook((l) => fn((l.hidden ??= newHidden())));
const setFloor = (fn: (f: StepsFloor) => void) => setStepsLook((l) => fn((l.floor ??= newFloor())));
const setPair = (fn: (p: StepsPair) => void) => setStepsLook((l) => fn((l.pair ??= newPair())));
const setPlace = (fn: (p: StepsPlace) => void) => setStepsLook((l) => fn((l.place ??= newPlace())));
const ratioOf = (id: string) => {
  const a = S().assets[id];
  return a?.width && a.height ? Math.round((a.width / a.height) * 1000) / 1000 : 0.75;
};
/** The first of two balls, until the user picks a colour: it goes with the second one's pink. */
const FIRST: BeatStepsLook["ballColors"] = ["#bfe2ff", "#4fb4ff", "#ffffff"];
const same = (a: readonly string[], b: readonly string[]) => a.join() === b.join();
const pairOn = (l: BeatStepsLook) => {
  const pair = (l.pair ??= newPair());
  pair.on = true;
  if (!pair.was || same(pair.was, l.ballColors)) [pair.was, l.ballColors] = [[...l.ballColors], [...FIRST]];
  if (l.ending === "none") l.ending = "heart";
};
const pairOff = (l: BeatStepsLook) => {
  if (!l.pair?.on) return;
  l.pair.on = false;
  if (l.pair.was && same(l.ballColors, FIRST)) l.ballColors = [...l.pair.was];
};
/** Two balls and the own place are each a whole reel; the other three go together. */
const turnOff = (l: BeatStepsLook, ids: ("pair" | "place" | "hidden" | "floor" | "almost")[]) => {
  for (const id of ids)
    if (id === "almost") l.almost = false;
    else if (id === "pair") pairOff(l);
    else if (l[id]) l[id].on = false;
};

export function StepsIdeas({ look, onShow }: { look: BeatStepsLook; onShow?: (m: Moment) => void }) {
  const solid = look.style === "3d";
  const [hidden, floor] = [look.hidden?.on ? look.hidden : null, look.floor?.on ? look.floor : null];
  const [pair, place] = [look.pair?.on ? look.pair : null, look.place?.on ? look.place : null];
  const tap = {
    pair: () => {
      const on = !pair;
      setStepsLook((l) => {
        if (!on) return pairOff(l);
        pairOn(l);
        turnOff(l, ["place", "hidden", "floor", "almost"]);
      });
      if (on) onShow?.("drop");
    },
    place: () => {
      const on = !place;
      setStepsLook((l) => {
        (l.place ??= newPlace()).on = on;
        if (on) turnOff(l, ["pair", "hidden", "floor", "almost"]);
      });
      if (on && look.place?.photo) onShow?.("start");
    },
    hidden: () => {
      const on = !hidden;
      setStepsLook((l) => {
        (l.hidden ??= newHidden()).on = on;
        if (on) turnOff(l, ["pair", "place"]);
      });
      if (on && look.hidden?.photo) onShow?.("end");
    },
    floor: () => {
      const on = !floor;
      setStepsLook((l) => {
        (l.floor ??= newFloor()).on = on;
        if (on) turnOff(l, ["pair", "place"]);
      });
      if (on) onShow?.("start");
    },
    almost: () => {
      const on = !look.almost;
      setStepsLook((l) => {
        l.almost = on;
        if (on) turnOff(l, ["pair", "place"]);
      });
      if (on) onShow?.("drop");
    },
  };
  const on = { pair: !!pair, place: !!place, hidden: !!hidden, floor: !!floor, almost: !!look.almost };
  return (
    <section className="space-y-3" data-steps-ideas>
      <div>
        <p className="text-xs font-medium text-muted">Keep people watching</p>
        <p className="text-[11px] text-faint">Hidden picture, Endless tower and Almost falls can go together. Tap again to take one off.</p>
      </div>
      <Grid label="Keep people watching">
        {IDEAS.map((x) => (
          <Tile key={x.id} id={`idea-${x.id}`} name={x.name} multi solid={solid} on={on[x.id]} onClick={tap[x.id]} />
        ))}
      </Grid>
      {pair && <TwoBalls look={look} pair={pair} onShow={onShow} />}
      {place && <OwnPlace place={place} bright={look.bright} onShow={onShow} />}
      {hidden && <HiddenPicture hidden={hidden} onShow={onShow} />}
      {floor && <Tower floor={floor} onShow={onShow} />}
      {look.almost && <p className="rounded-xl bg-panel-2 p-3 text-[11px] text-muted">Just before the song’s big moment the ball hangs on the edge of a step, everything goes dark, and it is saved on the beat. No beat is left out.</p>}
    </section>
  );
}

/** The two pictures, their colours, and the names under the heart. */
function TwoBalls({ look, pair, onShow }: { look: BeatStepsLook; pair: StepsPair; onShow?: (m: Moment) => void }) {
  const first = useEditor((s) => (look.ball === "photo" && look.photo ? s.assets[look.photo] : undefined));
  const second = useEditor((s) => (pair.photo ? s.assets[pair.photo] : undefined));
  const [busy, setBusy] = useState<0 | 1 | 2>(0);
  const choose = async (who: 1 | 2, files: File[]) => {
    setBusy(who);
    const id = await pickImage(files);
    if (id) {
      if (who === 1) setStepsLook((l) => void Object.assign(l, { ball: "photo", photo: id }));
      else setPair((p) => void (p.photo = id));
      onShow?.("drop");
    }
    setBusy(0);
  };
  const side = (who: 1 | 2, photo: typeof first, color: string, setColor: (v: string) => void) => (
    <div className="min-w-0 flex-1 space-y-2">
      <div className="flex items-center gap-2">
        <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-full border-[3px] bg-panel text-sm font-semibold text-muted" style={{ borderColor: color }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={fileUrl(photo.files.preview ?? photo.files.original)} alt={`Ball ${who}`} draggable={false} className="h-full w-full object-cover" /> : who}
        </span>
        <input type="color" aria-label={`Colour of ball ${who}`} value={color} onChange={(e) => setColor(e.target.value)} className="h-10 min-w-0 flex-1 cursor-pointer rounded-md border border-line bg-panel" />
      </div>
      <PickPicture id={`pair-${who}`} busy={busy === who} label={photo ? "Another photo" : who === 1 ? "Left photo" : "Right photo"} onPick={(f) => void choose(who, f)} />
    </div>
  );
  return (
    <div className="space-y-3 rounded-xl bg-panel-2 p-3" data-steps-pair>
      <p className="text-xs">Each ball falls on its own side. They meet at the song’s big moment{look.ending === "none" ? "." : ", and at the end the steps are a heart around both."}</p>
      <div className="flex gap-3">
        {side(1, first, look.ballColors[1], (v) => setStepsLook((l) => void (l.ballColors[1] = v)))}
        {side(2, second, pair.color, (v) => setPair((p) => void (p.color = v)))}
      </div>
      {look.ending === "none" ? (
        <p className="text-[11px] text-muted">The end is set to “No shape”: no heart and no names. Pick a shape under End to have them.</p>
      ) : (
        <Field label="Names under the heart" hint="empty = nothing">
          <TextInput aria-label="Names under the heart" value={pair.text} maxLength={28} placeholder="Aarav &amp; Meera" className="h-10 text-base sm:text-sm" onChange={(e) => setPair((p) => void (p.text = e.target.value))} />
        </Field>
      )}
      {look.words && <p className="text-[11px] text-muted">The song’s words are not on the steps here: there is no room for them next to two balls.</p>}
    </div>
  );
}

/** The user's own photo, and the things in it the ball lands on. */
function OwnPlace({ place, bright, onShow }: { place: StepsPlace; bright: number; onShow?: (m: Moment) => void }) {
  const photo = useEditor((s) => (place.photo ? s.assets[place.photo] : undefined));
  const [busy, setBusy] = useState(false);
  const choose = async (files: File[]) => {
    setBusy(true);
    const id = await pickImage(files);
    if (id) {
      setPlace((p) => void Object.assign(p, newPlace(id, ratioOf(id))));
      onShow?.("start");
    }
    setBusy(false);
  };
  const tap = (x: number, y: number) => {
    // A tap on a number takes it away.
    const near = place.spots.findIndex((s) => Math.hypot(s.x - x, (s.y - y) / Math.max(0.2, place.ratio)) < 0.08);
    if (near < 0 && place.spots.length >= PLACES_MAX) return S().notify(`${PLACES_MAX} places are the most. Tap a number to take it away.`);
    setPlace((p) => void (near < 0 ? p.spots.push({ x, y }) : p.spots.splice(near, 1)));
    onShow?.("start");
  };
  return (
    <div className="space-y-3 rounded-xl bg-panel-2 p-3" data-steps-place={place.spots.length}>
      {photo ? (
        <>
          <p className="text-xs">Tap where the ball may land: the rim of a cup, a table, a shelf. It goes from 1 to 2 to 3, one on every beat. Tap a number to take it away.</p>
          <button
            type="button"
            aria-label="Tap where the ball may land"
            data-steps-places
            className="relative mx-auto block w-full max-w-64 touch-manipulation overflow-hidden rounded-lg"
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect();
              // From the keyboard there is no place: the middle.
              const at = (v: number, from: number, size: number) => (e.detail ? Math.round(Math.max(0, Math.min(1, (v - from) / size)) * 1000) / 1000 : 0.5);
              tap(at(e.clientX, b.left, b.width), at(e.clientY, b.top, b.height));
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(photo.files.preview ?? photo.files.original)} alt="Your place" draggable={false} className="block w-full" />
            {place.spots.map((s, i) => (
              <span key={i} className="pointer-events-none absolute grid h-7 w-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-accent text-xs font-bold text-white shadow-[0_0_0_2px_rgba(0,0,0,0.5)]" style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%` }}>
                {i + 1}
              </span>
            ))}
          </button>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <PickPicture id="place" busy={busy} label="Another photo" onPick={(f) => void choose(f)} />
            </div>
            <Button disabled={!place.spots.length} onClick={() => setPlace((p) => void (p.spots = []))}>
              Clear
            </Button>
          </div>
          {!place.spots.length && <p className="text-[11px] text-muted">Nothing tapped yet: the ball uses three places of its own.</p>}
        </>
      ) : (
        <>
          <p className="text-xs">Take an upright photo of your room, desk or café. The ball bounces on the real things in it, and every hit lights them up.</p>
          <PickPicture id="place" busy={busy} label="Choose a photo of your place" onPick={(f) => void choose(f)} />
        </>
      )}
      {photo && <Slider label="Light in the photo between the beats" value={bright} min={0} max={1} step={0.01} defaultValue={0.45} format={(v) => `${Math.round(v * 100)}%`} onStart={() => S().begin()} onEnd={() => S().commit()} onChange={(v) => setStepsLook((l) => void (l.bright = Math.round(v * 100) / 100))} />}
      <p className="text-[11px] text-muted">There are no steps, wall, words or end shape in this reel.</p>
    </div>
  );
}

/** The photo, and the place in it that is shown last. */
function HiddenPicture({ hidden, onShow }: { hidden: StepsHidden; onShow?: (m: Moment) => void }) {
  const photo = useEditor((s) => (hidden.photo ? s.assets[hidden.photo] : undefined));
  const [busy, setBusy] = useState(false);
  const choose = async (files: File[]) => {
    setBusy(true);
    const id = await pickImage(files);
    if (id) {
      setHidden((h) => void Object.assign(h, newHidden(id, ratioOf(id)), { text: h.text }));
      onShow?.("end");
    }
    setBusy(false);
  };
  return (
    <div className="space-y-3 rounded-xl bg-panel-2 p-3" data-steps-hidden>
      {photo ? (
        <div className="flex gap-3">
          <button
            type="button"
            aria-label="Tap what is shown last"
            data-steps-spot
            className="relative w-28 shrink-0 self-start overflow-hidden rounded-lg"
            onClick={(e) => {
              const b = e.currentTarget.getBoundingClientRect();
              // From the keyboard there is no place: the middle.
              const at = (v: number, from: number, size: number) => (e.detail ? Math.round(Math.max(0, Math.min(1, (v - from) / size)) * 1000) / 1000 : 0.5);
              setHidden((h) => void ((h.x = at(e.clientX, b.left, b.width)), (h.y = at(e.clientY, b.top, b.height))));
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(photo.files.preview ?? photo.files.original)} alt="Your hidden picture" draggable={false} className="block w-full" />
            <span className="pointer-events-none absolute h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.6)]" style={{ left: `${hidden.x * 100}%`, top: `${hidden.y * 100}%` }} />
          </button>
          <div className="min-w-0 flex-1 space-y-2">
            <p className="text-xs">Tap the face, or whatever gives it away. It is shown last.</p>
            <PickPicture id="hidden" busy={busy} label="Another photo" onPick={(f) => void choose(f)} />
          </div>
        </div>
      ) : (
        <>
          <p className="text-xs">Every landing shows one piece of your photo. The last beat shows all of it.</p>
          <PickPicture id="hidden" busy={busy} label="Choose the photo to hide" onPick={(f) => void choose(f)} />
        </>
      )}
      <Field label="Under the picture at the end" hint="empty = nothing">
        <TextInput aria-label="Under the picture at the end" value={hidden.text} maxLength={28} placeholder="It’s Bruno!" className="h-10 text-base sm:text-sm" onChange={(e) => setHidden((h) => void (h.text = e.target.value))} />
      </Field>
    </div>
  );
}

/** Which floor of the tower this reel is. */
function Tower({ floor, onShow }: { floor: StepsFloor; onShow?: (m: Moment) => void }) {
  const go = (n: number) => {
    setFloor((f) => void (f.n = Math.max(1, Math.min(FLOOR_MAX, Math.round(n) || 1))));
    onShow?.("start");
  };
  return (
    <div className="space-y-3 rounded-xl bg-panel-2 p-3" data-steps-floor={floor.n}>
      <div className="flex items-end gap-2">
        <Field label="Called" className="min-w-0 flex-1">
          <TextInput aria-label="What a floor is called" value={floor.word} maxLength={10} placeholder="FLOOR" className="h-10 text-base sm:text-sm" onChange={(e) => setFloor((f) => void (f.word = e.target.value))} />
        </Field>
        <IconButton size="lg" label="One floor less" disabled={floor.n <= 1} onClick={() => go(floor.n - 1)}>
          <Minus size={16} />
        </IconButton>
        <TextInput aria-label="Number of this floor" inputMode="numeric" onFocus={(e) => e.target.select()} value={String(floor.n)} className="h-10 w-14 text-center text-base sm:text-sm" onChange={(e) => go(Number(e.target.value.replace(/\D/g, "")))} />
        <IconButton size="lg" label="One floor more" disabled={floor.n >= FLOOR_MAX} onClick={() => go(floor.n + 1)}>
          <Plus size={16} />
        </IconButton>
      </div>
      <p className="text-[11px] text-muted">
        The ball falls out through the ground. Your next Beat Steps reel starts on {floor.word.trim() || "number"} {floor.n + 1} by itself, where the ball comes through the ceiling.
      </p>
      <Toggle label="Another look on the next floor" checked={floor.fresh} onChange={(v) => setFloor((f) => void (f.fresh = v))} />
    </div>
  );
}
