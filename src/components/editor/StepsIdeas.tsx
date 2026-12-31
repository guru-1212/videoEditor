"use client";
/** What makes people watch a "Beat Steps" reel to its end: the hidden picture, the endless tower and the near miss. */
import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { fileUrl } from "@/lib/client/api";
import { IDEAS } from "@/lib/client/steps-shots";
import { setStepsLook } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { FLOOR_MAX, newFloor, newHidden } from "@/lib/engine/beat-steps-story";
import type { BeatStepsLook, StepsFloor, StepsHidden } from "@/lib/engine/types";
import { Field, IconButton, TextInput, Toggle } from "@/components/ui";
import { Grid, type Moment, PickPicture, pickImage, Tile } from "./BeatSteps";

const S = () => useEditor.getState();
const setHidden = (fn: (h: StepsHidden) => void) => setStepsLook((l) => fn((l.hidden ??= newHidden())));
const setFloor = (fn: (f: StepsFloor) => void) => setStepsLook((l) => fn((l.floor ??= newFloor())));

export function StepsIdeas({ look, onShow }: { look: BeatStepsLook; onShow?: (m: Moment) => void }) {
  const solid = look.style === "3d";
  const [hidden, floor] = [look.hidden?.on ? look.hidden : null, look.floor?.on ? look.floor : null];
  const tap = {
    hidden: () => {
      const on = !hidden;
      setHidden((h) => void (h.on = on));
      if (on && look.hidden?.photo) onShow?.("end");
    },
    floor: () => {
      const on = !floor;
      setFloor((f) => void (f.on = on));
      if (on) onShow?.("start");
    },
    almost: () => {
      const on = !look.almost;
      setStepsLook((l) => void (l.almost = on));
      if (on) onShow?.("drop");
    },
  };
  const on = { hidden: !!hidden, floor: !!floor, almost: !!look.almost };
  return (
    <section className="space-y-3" data-steps-ideas>
      <div>
        <p className="text-xs font-medium text-muted">Keep people watching</p>
        <p className="text-[11px] text-faint">Pick one or more. Tap again to take it off.</p>
      </div>
      <Grid label="Keep people watching">
        {IDEAS.map((x) => (
          <Tile key={x.id} id={`idea-${x.id}`} name={x.name} multi solid={solid} on={on[x.id]} onClick={tap[x.id]} />
        ))}
      </Grid>
      {hidden && <HiddenPicture hidden={hidden} onShow={onShow} />}
      {floor && <Tower floor={floor} onShow={onShow} />}
      {look.almost && <p className="rounded-xl bg-panel-2 p-3 text-[11px] text-muted">Just before the song’s big moment the ball hangs on the edge of a step, everything goes dark, and it is saved on the beat. No beat is left out.</p>}
    </section>
  );
}

/** The photo, and the place in it that is shown last. */
function HiddenPicture({ hidden, onShow }: { hidden: StepsHidden; onShow?: (m: Moment) => void }) {
  const photo = useEditor((s) => (hidden.photo ? s.assets[hidden.photo] : undefined));
  const [busy, setBusy] = useState(false);
  const choose = async (files: File[]) => {
    setBusy(true);
    const id = await pickImage(files);
    const a = id ? S().assets[id] : undefined;
    if (id) {
      setHidden((h) => void Object.assign(h, newHidden(id, a?.width && a.height ? Math.round((a.width / a.height) * 1000) / 1000 : 0.75), { text: h.text }));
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
