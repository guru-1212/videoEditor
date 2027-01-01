"use client";
/** The user's own name in real 3D letters on the wall of a "Beat Steps" reel, and which 3D things hang there. */
import { ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rememberSign } from "@/lib/client/steps-prefs";
import { setStepsLook } from "@/lib/editor/steps-look";
import { useEditor } from "@/lib/editor/store";
import { ART_OBJECTS, newArt, objectsOf } from "@/lib/engine/beat-steps-art";
import { SIGN_STYLES, signStyle } from "@/lib/engine/beat-steps-sign-styles";
import { newSign, SIGN_MAX, signWhy } from "@/lib/engine/beat-steps-signs";
import type { BeatStepsLook, StepsSign } from "@/lib/engine/types";
import { Button, cn, Field, Segmented, TextInput, Toggle } from "@/components/ui";
import { Grid, type Moment, Tile } from "./BeatSteps";

const S = () => useEditor.getState();
/** The film titles; the others come with one more tap. */
const FIRST = 6;
/** A name is made only when typing stops for a moment. */
const PAUSE = 450;

const setSign = (fn: (s: StepsSign) => void, opts?: { history?: boolean }) => {
  setStepsLook((l) => fn((l.sign ??= newSign())), opts);
  const p = S().project;
  if (p) rememberSign(p);
};

/** The field: all that is typed in one go is one step back with Undo. */
function NameField({ value, onShow }: { value: string; onShow?: (m: Moment) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typed = useRef<string | null>(null);
  const put = () => {
    if (wait.current) clearTimeout(wait.current);
    wait.current = null;
    const text = typed.current;
    typed.current = null;
    if (text == null) return;
    setSign((s) => void ((s.text = text), (s.on = true)));
  };
  const done = () => {
    put();
    setDraft(null);
    S().commit();
  };
  const last = useRef(done);
  useEffect(() => void (last.current = done));
  // Another tab, or the next step, while it was typed: nothing is lost.
  useEffect(() => () => void (typed.current != null && last.current()), []);
  return (
    <TextInput
      aria-label="3D name on the wall"
      value={draft ?? value}
      maxLength={SIGN_MAX}
      placeholder="@your_name"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      className="h-11 text-base sm:text-sm"
      data-steps-sign-text
      onChange={(e) => {
        if (draft == null) S().begin();
        setDraft(e.target.value);
        typed.current = e.target.value;
        if (wait.current) clearTimeout(wait.current);
        wait.current = setTimeout(() => {
          const first = !value.trim();
          put();
          if (first) onShow?.("start");
        }, PAUSE);
      }}
      onBlur={() => draft != null && done()}
    />
  );
}

export function StepsName({ look, onShow }: { look: BeatStepsLook; onShow?: (m: Moment) => void }) {
  const sign = look.sign ?? null;
  const has = !!sign?.text.trim();
  const on = has && sign!.on;
  const why = has ? signWhy(look) : null;
  const [all, setAll] = useState(false);
  const style = signStyle(sign?.style ?? "trident");
  // (The chosen one is always seen.)
  const shown = all ? SIGN_STYLES : SIGN_STYLES.filter((s, i) => i < FIRST || s.id === style.id);
  return (
    <div className="space-y-3 rounded-xl border border-line bg-panel-2/60 p-3" data-steps-sign>
      <Field label="Your name in 3D on the wall" hint={`any words, up to ${SIGN_MAX} letters`}>
        <NameField value={sign?.text ?? ""} onShow={onShow} />
        {!has && <p className="mt-1 text-[11px] text-faint">Type your Instagram name: it shines on the wall when the reel starts, and large at the end.</p>}
      </Field>
      {has && <Toggle label="Show it in this reel" checked={on} onChange={(v) => setSign((s) => void (s.on = v))} />}
      {on && why && (
        <p className="text-[11px] text-warn" data-steps-sign-why>
          {why}
        </p>
      )}
      {on && look.style !== "3d" && (
        <Button size="sm" className="h-10" onClick={() => setStepsLook((l) => void (l.style = "3d"))}>
          Switch to real 3D
        </Button>
      )}
      {on && !why && (
        <>
          <Grid label="Letters">
            {shown.map((s) => (
              <Tile
                key={s.id}
                id={`sign-${s.id}`}
                name={s.name}
                solid
                on={style.id === s.id}
                onClick={() => {
                  setSign((x) => {
                    x.style = s.id;
                    delete x.color;
                  });
                  onShow?.(sign!.where === "end" ? "end" : "start");
                }}
              />
            ))}
          </Grid>
          {!all && (
            <Button className="h-10 w-full" icon={<ChevronDown size={15} />} onClick={() => setAll(true)} data-steps-sign-more>
              All {SIGN_STYLES.length} kinds of letters
            </Button>
          )}
          {style.colors && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Colours of the letters">
              {style.colors.map((c, i) => {
                const mine = (sign!.color ?? style.colors![0].id) === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={mine}
                    data-steps-sign-color={c.id}
                    onClick={() => setSign((s) => void (i ? (s.color = c.id) : delete s.color))}
                    className={cn("flex h-11 items-center gap-2 rounded-lg border px-2.5 text-xs", mine ? "border-accent bg-accent-soft text-fg" : "border-line bg-panel-2 text-muted hover:border-line-2")}
                  >
                    <i className="h-5 w-8 rounded" style={{ background: `linear-gradient(90deg, ${c.tone[0]}, ${c.tone[1]})` }} />
                    {c.name}
                  </button>
                );
              })}
            </div>
          )}
          <Field label="Size">
            <Segmented
              className="w-full [&>button]:h-10"
              value={sign!.size < 0.9 ? "small" : sign!.size > 1.05 ? "large" : "normal"}
              onChange={(v) => setSign((s) => void (s.size = v === "small" ? 0.75 : v === "large" ? 1.2 : 1))}
              options={[
                { value: "small", label: "Small" },
                { value: "normal", label: "Normal" },
                { value: "large", label: "Large" },
              ]}
            />
          </Field>
          <Field label="When">
            <Segmented<StepsSign["where"]>
              className="w-full [&>button]:h-10"
              value={sign!.where}
              onChange={(where) => {
                setSign((s) => void (s.where = where));
                onShow?.(where === "end" ? "end" : "start");
              }}
              options={[
                { value: "start", label: "Start", title: "Above the first steps, as soon as the reel starts" },
                { value: "both", label: "Start and end" },
                { value: "end", label: "End", title: "Large, when the ball is done" },
              ]}
            />
          </Field>
          <Toggle label="On the way too, where the wall has room" checked={sign!.way} onChange={(v) => setSign((s) => void (s.way = v))} />
        </>
      )}
    </div>
  );
}

/** Which of the 3D things hang on the wall. */
export function WallObjects({ look }: { look: BeatStepsLook }) {
  const mine = objectsOf(look.art ?? newArt("objects"));
  return (
    <div className="space-y-2" data-steps-objects>
      <p className="text-[11px] text-muted">Tap the ones you want. The more you choose, the more different it gets.</p>
      <div role="group" aria-label="3D objects" className="grid grid-cols-4 gap-2">
        {ART_OBJECTS.map((o) => {
          const on = mine.includes(o.id);
          return (
            <Tile
              key={o.id}
              id={`object-${o.id}`}
              name={o.name}
              multi
              solid
              on={on}
              onClick={() => {
                // (One always stays: “None” takes all of them off.)
                if (on && mine.length === 1) return;
                setStepsLook((l) => void ((l.art ??= newArt("objects")).objects = on ? mine.filter((x) => x !== o.id) : [...mine, o.id]));
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
