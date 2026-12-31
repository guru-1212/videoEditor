/** The water of "Water drops" reels on the graphics chip: the formulas of lib/engine/water-draw.ts as a shader. */
import { MAX_DROPS, setWaterGL, waterGL, DROP_LIFE, type WaterFrame, type WaterGL } from "@/lib/engine/water-draw";
import type { Clip } from "@/lib/engine/types";

const VERTEX = `#version 300 es
in vec2 a; out vec2 v;
void main() { v = vec2(a.x * .5 + .5, .5 - a.y * .5); gl_Position = vec4(a, 0., 1.); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v; out vec4 o;
uniform sampler2D pic;
uniform vec2 size;           // the frame, in its shorter side
uniform float bend, shine, flo, keep;
uniform vec2 drift;
uniform vec4 slow;
uniform int n;
uniform vec4 d[${MAX_DROPS}]; // x, y, age, height
uniform vec2 e[${MAX_DROPS}]; // width, size
const float TAU = 6.28318530718;
float ring(float r, float age, float p, float s) {
  float lam = .085 * (.7 + .6 * s), x = r - .34 * (.75 + .5 * s) * age;
  float w = x > 0. ? lam * .55 : lam * (1.1 + 2.6 * smoothstep(0., .9, age));
  float q = x / w;
  if (q * q > 12.) return 0.;
  float a = p * exp(-age * 1.75) * smoothstep(0., .16, age) * (1. - smoothstep(${(DROP_LIFE - 0.6).toFixed(2)}, ${DROP_LIFE.toFixed(2)}, age));
  return a / sqrt(1. + r * 9.) * smoothstep(0., lam * .55, r + lam * .12) * exp(-q * q) * cos(TAU / lam * x) * TAU / lam * .055;
}
void main() {
  vec2 p = v * size, q = p * 6.;
  vec2 g = flo * .1 * vec2(cos(q.x * 1.1 + slow.x) + .7 * cos(q.x * .6 + q.y * .9 - slow.y), cos(q.y - slow.z) + .7 * cos(q.y * .7 - q.x * .8 + slow.w));
  vec2 b = g;
  for (int i = 0; i < n; i++) {
    vec2 D = p - d[i].xy; float r = length(D) + 1e-5;
    vec2 k = D / r * ring(r / e[i].y, d[i].z, d[i].w, e[i].x);
    g += k; b += k * e[i].y;
  }
  vec2 off = -b * bend;
  vec2 uv = ((p + drift + off) / size - .5) * keep + .5, c = off / size * .1;
  vec3 k = vec3(texture(pic, uv + c).r, texture(pic, uv).g, texture(pic, uv - c).b);
  vec3 N = normalize(vec3(-g * bend * 41.7, 1.)), L = normalize(vec3(-.55, -.75, .62)), M = normalize(L + vec3(0., 0., 1.));
  k *= 1. + (dot(N, L) - L.z) * .55 * shine;
  float sp = max(pow(max(dot(N, M), 0.), 60.) - pow(M.z, 60.), 0.);
  k += sp * mix(.8, .3, smoothstep(.25, .9, dot(k, vec3(.3, .59, .11)))) * shine;
  o = vec4(k, 1.);
}`;

const NAMES = ["pic", "size", "bend", "shine", "flo", "keep", "drift", "slow", "n", "d", "e"] as const;

let redraw: (() => void) | null = null;

class Water implements WaterGL {
  private canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private at = {} as Record<(typeof NAMES)[number], WebGLUniformLocation | null>;
  private lost = false;

  constructor() {
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL 2");
    this.gl = gl;
    this.canvas.addEventListener("webglcontextlost", (e) => {
      e.preventDefault();
      this.lost = true;
    });
    this.canvas.addEventListener("webglcontextrestored", () => {
      this.build();
      this.lost = false;
      redraw?.();
    });
    this.build();
  }

  private build() {
    const { gl } = this;
    const program = gl.createProgram()!;
    for (const [kind, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      gl.attachShader(program, s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "program");
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(program, "a");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    // Past the edge the picture goes on as its own mirror image, never black.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    for (const k of NAMES) this.at[k] = gl.getUniformLocation(program, k);
  }

  draw(photo: CanvasImageSource, f: WaterFrame, best: boolean): CanvasImageSource | null {
    const { gl, at, canvas } = this;
    if (this.lost || gl.isContextLost()) {
      // Never a video whose water stops in the middle.
      if (best) throw new Error("The phone needed its graphics memory for something else. Close other apps and export again.");
      return null;
    }
    if (canvas.width !== f.w || canvas.height !== f.h) [canvas.width, canvas.height] = [f.w, f.h];
    gl.viewport(0, 0, f.w, f.h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, photo as TexImageSource);
    const m = Math.min(f.w, f.h);
    gl.uniform2f(at.size, f.w / m, f.h / m);
    gl.uniform1f(at.bend, f.bend);
    gl.uniform1f(at.shine, f.shine);
    gl.uniform1f(at.flo, f.float);
    gl.uniform1f(at.keep, f.keep);
    gl.uniform2f(at.drift, f.dx, f.dy);
    // The phase only counts within one turn; small numbers stay exact on a phone.
    gl.uniform4fv(at.slow, f.slow.map((x) => x % (Math.PI * 2)));
    gl.uniform1i(at.n, f.drops.length);
    if (f.drops.length) {
      gl.uniform4fv(at.d, f.drops.flatMap((d) => [d.x, d.y, d.age, d.p]));
      gl.uniform2fv(at.e, f.drops.flatMap((d) => [d.s, d.z]));
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return canvas;
  }
}

/** Is there water on the timeline? */
export const usesWater = (clips: readonly Clip[]) => clips.some((c) => c.fx?.kind === "water");

/** Gets the graphics chip ready. Without one the water is worked out in plain code. `again`: the chip was away and is back. */
export function loadWater(again?: () => void) {
  if (again) redraw = again;
  if (waterGL()) return;
  try {
    setWaterGL(new Water());
  } catch (e) {
    console.warn("no graphics chip for the water", e);
  }
}
