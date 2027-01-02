/**
 * What the figures of figures.ts are made of: wool, cloth, fur, plush, metal, glass. One small texture
 * holds all patterns (one in each channel), and one material shows them all: so a figure of five stuffs
 * still takes one draw call for each of its parts.
 */
import * as T from "three";
import { finish, type Work } from "../names/work";

/** knit = wool with stitches, cloth = a fine weave, fur = smooth hair, plush = short and curly, metal = it mirrors. */
export type Stuff = "knit" | "cloth" | "fur" | "plush" | "metal";
export const KINDS: Record<Stuff, number> = { knit: 1, cloth: 2, fur: 3, plush: 4, metal: 5 };
/** How large one piece of the pattern is, in metres of the figure. */
export const TILE: Record<Stuff, number> = { knit: 0.15, cloth: 0.1, fur: 0.2, plush: 0.15, metal: 0.4 };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
let pattern: T.DataTexture | null = null;
const patterns = () => finish(patternWork());
/** Red: stitches, green: hair, blue: weave, alpha: curls. How high the stuff is there: the shader makes shade and bumps of it. */
export function* patternWork(): Work<T.DataTexture> {
  if (pattern) return pattern;
  const N = 256;
  const noise = (w: number, h: number, s: number) => {
    const g = new Float32Array(w * h);
    for (let i = 0; i < g.length; i++) {
      const v = Math.sin((i % w) * 127.1 + Math.floor(i / w) * 311.7 + s * 74.7) * 43758.5453;
      g[i] = v - Math.floor(v);
    }
    return (x: number, y: number) => {
      const [fx, fy] = [(x * w) / N, (y * h) / N];
      const [i, j] = [Math.floor(fx), Math.floor(fy)];
      const [a, b] = [fx - i, fy - j];
      const [k, l] = [a * a * (3 - 2 * a), b * b * (3 - 2 * b)];
      const [i1, j1] = [(i + 1) % w, (j + 1) % h];
      return lerp(lerp(g[(j % h) * w + (i % w)], g[(j % h) * w + i1], k), lerp(g[j1 * w + (i % w)], g[j1 * w + i1], k), l);
    };
  };
  const [hair, lock, curl, fine] = [noise(64, 7, 1), noise(20, 4, 2), noise(26, 26, 3), noise(64, 64, 4)];
  const d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    if (y % 16 === 15) yield;
    for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4;
      // Seven stitches, each like a V; the one above sits in it.
      const a = Math.abs((((x / N) * 7) % 1) * 2 - 1);
      const r = ((y / N) * 9 + 1 - a * 0.75) % 1;
      const stitch = Math.sqrt(Math.sin(Math.PI * Math.min(1, Math.max(0, a * 1.04 - 0.02)))) * (0.3 + 0.7 * Math.sqrt(Math.sin(Math.PI * r)));
      const [u, v] = [Math.sin((x / N) * 20 * Math.PI), Math.sin((y / N) * 20 * Math.PI)];
      const c = Math.abs(curl(x, y) - 0.5) * 2;
      d[i] = 255 * (0.88 * stitch + 0.12 * fine(x, y));
      d[i + 1] = 255 * (0.62 * hair(x, y) + 0.38 * lock(x, y));
      d[i + 2] = 255 * (0.5 + 0.32 * u * v + 0.18 * (fine(x, y) - 0.5) * 2);
      d[i + 3] = 255 * (0.62 * (1 - c) + 0.38 * fine(x, y));
    }
  }
  pattern = new T.DataTexture(d, N, N);
  pattern.wrapS = pattern.wrapT = T.RepeatWrapping;
  pattern.magFilter = T.LinearFilter;
  pattern.minFilter = T.LinearMipmapLinearFilter;
  pattern.generateMipmaps = true;
  pattern.anisotropy = 4;
  pattern.needsUpdate = true;
  return pattern;
}

const VERTEX = ["attribute vec3 how; attribute vec2 feel; attribute vec3 inkA; attribute vec3 inkB; attribute vec3 inkC; varying vec2 vHow; varying vec2 vFeel;", `
  vColor.rgb *= how.x < 0.5 ? vec3( 1.0 ) : how.x < 1.5 ? inkA : how.x < 2.5 ? inkB : inkC;
  vHow = how.yz; vFeel = feel;`];

/** All stuffs in one; each figure brings its own colours, as in toy.ts. */
export function soft(): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ vertexColors: true, map: patterns(), roughness: 0.62, metalness: 0, envMapIntensity: 0.8, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX[0]}`).replace("#include <color_vertex>", `#include <color_vertex>${VERTEX[1]}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vHow; varying vec2 vFeel;")
      .replace("#include <map_pars_fragment>", `#include <map_pars_fragment>
        float stuffAt( vec2 uv ) { vec4 p = texture2D( map, uv ); float k = vFeel.x; return k < 0.5 || k > 4.5 ? 0.5 : k < 1.5 ? p.r : k < 2.5 ? p.b : k < 3.5 ? p.g : p.a; }`)
      .replace("#include <map_fragment>", `
        float kind = vFeel.x;
        bool isKnit = kind > 0.5 && kind < 1.5, isCloth = kind > 1.5 && kind < 2.5, isHair = kind > 2.5 && kind < 4.5, isMetal = kind > 4.5;
        float high = stuffAt( vMapUv );
        float deep = isKnit ? 0.62 : isCloth ? 0.24 : isHair ? 0.42 : 0.0;
        diffuseColor.rgb *= 1.0 + deep * ( high - ( isKnit ? 0.72 : 0.5 ) );`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = isMetal ? 0.5 - 0.35 * vHow.y : deep > 0.0 ? 0.96 : roughness - 0.46 * vHow.y;")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = isMetal ? 0.72 : 0.0;")
      // A hair is lit like the fur under it, whichever side of it is seen.
      .replace("#include <normal_fragment_begin>", T.ShaderChunk.normal_fragment_begin.replace("gl_FrontFacing ? 1.0 : - 1.0", "gl_FrontFacing || ( vFeel.x > 2.5 && vFeel.x < 3.5 ) ? 1.0 : - 1.0"))
      .replace("#include <normal_fragment_maps>", `
        {
          vec2 du = dFdx( vMapUv ), dv = dFdy( vMapUv );
          vec2 slope = vec2( stuffAt( vMapUv + du ), stuffAt( vMapUv + dv ) ) - high;
          slope *= isKnit ? 0.011 : isCloth ? 0.003 : isHair ? 0.009 : 0.0;
          vec3 sx = dFdx( - vViewPosition ), sy = dFdy( - vViewPosition );
          vec3 r1 = cross( sy, normal ), r2 = cross( normal, sx );
          float det = dot( sx, r1 );
          vec3 bent = abs( det ) * normal - sign( det ) * ( slope.x * r1 + slope.y * r2 );
          if ( deep > 0.0 && dot( bent, bent ) > 1e-16 ) normal = normalize( bent );
        }`)
      // Wool and fur are brighter at the edge, where one looks along the hairs; and some things shine by themselves.
      .replace("#include <emissivemap_fragment>", `
        float edge = pow( 1.0 - min( 1.0, abs( dot( normal, normalize( vViewPosition ) ) ) ), 2.0 );
        diffuseColor.rgb *= 1.0 + edge * ( isHair ? 0.9 : isKnit ? 0.6 : isCloth ? 0.35 : 0.0 );
        totalEmissiveRadiance += diffuseColor.rgb * vFeel.y;`);
  };
  m.customProgramCacheKey = () => "toy-soft";
  return m;
}

/** Visors and wings: clear in the middle, seen at the edge and where something mirrors in them. */
export function glass(): T.MeshStandardMaterial {
  const m = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0, envMapIntensity: 0.9, transparent: true, depthWrite: false, side: T.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${VERTEX[0]}`).replace("#include <color_vertex>", `#include <color_vertex>${VERTEX[1]}`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vHow; varying vec2 vFeel;")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = 0.6 - 0.5 * vHow.y;")
      .replace("#include <opaque_fragment>", `
        float rim = pow( 1.0 - min( 1.0, abs( dot( normal, normalize( vViewPosition ) ) ) ), 2.5 );
        diffuseColor.a = clamp( vFeel.y * ( 1.0 + 1.6 * rim ) + 0.35 * rim * vHow.y + max( totalSpecular.r, max( totalSpecular.g, totalSpecular.b ) ), 0.0, 1.0 );
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => "toy-glass";
  return m;
}
