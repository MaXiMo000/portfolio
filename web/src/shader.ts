// The shader every plate is drawn with: it gives the plate the shape of its depth map, cuts its openings,
// blurs it by its distance from the focus and crossfades its textures and themes.
import type { Portal } from './worlds.ts'

export const MAX_EXITS = 4 // openings a world may have, so holes a plate may
export const LEVELS = 4 // textures a plate may be drawn with at once
export const GONE = 0.15 // a foreground point has faded away by the time this share of its distance is left, of that at the start view or to the opening behind it
export const GRID = 4 // the mesh has a point every so many pixels of a depth map
// What is less solid than the first is the soft edge of something blurred: counted as so many times further
// away, it hides nothing of what its plate has behind it.
const SOLID = 0.9, LAST = 64
// How far off the surface a point may be: by so many steps of the depth map, or so many pixels on screen.
const NOISE = '0.05', OFF = '0.35'
const GLANCE = '0.15' // steps by which a filtered read of the mesh's points may be wrong
const STEEP = '6.0' // steps from one pixel of the depth map to the next that may be an outline which is not marked
const EDGE = '2.0' // depth map pixels along an outline that may have some of the nearer thing's colour
const STRIDE = 4 // depth map pixels the search along a ray first goes at once, then twice as many each time: it should not step over things

// A plate's uv is a direction from its world's start camera; its depth map says how far along it
// the surface lies, so the mesh takes the scene's real shape and moves with true parallax.
export const VS = `#version 300 es
in vec2 a_pos;         // a point of a row of cells: how many along, and on its upper (0) or lower (1) side
uniform vec4 u_cells;  // the first cell on its plate, uv: its corner (xy) and size (zw); every instance is a row further down
uniform vec3 u_org;    // the world's origin from the camera: across, up, and depth ahead
uniform float u_s;     // the world's scale
uniform vec2 u_ray;    // uv to direction: 2 tan(fov / 2) times the plate's span
uniform vec2 u_f;      // projection: 1 / tan of the half field of view, across and up
uniform vec2 u_shift;  // lens shift: where the view's centre lands, in NDC
uniform vec2 u_depth;  // the inverse depth at the depth map's first step, and how much more it is at its last (0 when flat)
uniform float u_near;  // the nearest distance drawn; as the depth buffer holds it over the distance, a larger one also brings a draw forward
uniform highp sampler2D u_d; // the depth map (see surface() below)
// The mesh's points: how far the plate is there, in the depth map's steps (red) and 256ths of one (green).
// Near things reach past their outlines, so that every cell which shows any of one is all on it.
uniform highp sampler2D u_mesh;
out vec3 v_at;  // where this point is on its plate, uv times depth, and its depth
out float v_w;  // its depth ahead of the camera
void main() {
  vec2 uv = u_cells.xy + (a_pos + vec2(0, gl_InstanceID)) * u_cells.zw;
  ivec2 i = ivec2(floor(uv * vec2(textureSize(u_d, 0)))) / ${GRID}; // past its edges, a plate goes on as far away as they are
  vec2 at = round(255.0 * texelFetch(u_mesh, clamp(i, ivec2(0), textureSize(u_mesh, 0) - 1), 0).rg);
  float d = 1.0 / (u_depth.x + u_depth.y * (at.r + at.g / 256.0) / 255.0);
  vec2 p = vec2(uv.x - 0.5, 0.5 - uv.y) * u_ray * d;
  v_at = vec3(uv, 1.0) * d;
  v_w = u_org.z + u_s * d;
  gl_Position = vec4(u_f * (u_org.xy + u_s * p) + u_shift * v_w, v_w - 2.0 * u_near, v_w);
}`

/**
 * A GLSL function: the plate's picture at uv in one theme, from the sharpest of its textures there, and
 * how much of a picture there is. Its textures are those of sampler array `textures`, of which GLSL
 * takes only a constant index; where they are on the plate comes from place `from` on.
 */
const picture = (name: string, textures: string, count: string, from: number) => `
vec4 ${name}(vec2 uv, float pixel, float blur, bool behind, out float there) {
  vec4 c = vec4(0.0);
  there = 0.0;
  for (int n = ${count} - 1; n >= 0 && there < 1.0; n--) {
    vec4 at = u_tex[${from} + n];
    vec2 tc = (uv - at.xy) / at.zw, e = min(tc, 1.0 - tc);
    float soft = u_feather[${from} + n], shows = (1.0 - there) * (soft > 0.0 ? smoothstep(0.0, soft, min(e.x, e.y)) : 1.0);
    if (shows > 0.0) c += shows * (${Array.from({ length: LEVELS }, (_, n) => `${n < LEVELS - 1 ? `n == ${n} ? ` : ''}look(${textures}[${n}], tc, pixel / at.w, blur, behind)`).join(' : ')});
    there += shows;
  }
  return c;
}`

export const FS = `#version 300 es
precision highp float;
in vec3 v_at;
in float v_w;
// The plate's textures in the current theme and, while some of it shows, in the previous one: coarsest first,
// each fading into the next, sharper one at that one's edges.
uniform ivec2 u_levels;                 // how many there are of each theme
uniform vec4 u_tex[${2 * LEVELS}];      // where each is on the plate, uv: min (xy) and size (zw); those of the previous theme come after ${LEVELS}
uniform float u_feather[${2 * LEVELS}]; // and how far it fades in from its edges, in its own uv
uniform sampler2D u_a[${LEVELS}];
uniform sampler2D u_b[${LEVELS}];
uniform vec3 u_org;      // where the world and the plate are, and what of them shows, as above
uniform float u_s;
uniform vec2 u_ray;
uniform vec2 u_f;
uniform vec2 u_shift;
uniform vec2 u_depth;
uniform float u_near;
uniform vec2 u_pixel;    // a pixel's size, in NDC
// The depth map: how far the plate's surface is at the pixels along outlines, in 255 steps of inverse depth.
// Red counts whole steps, and green 128ths of one. Right at an outline, where it is 128 or more, its low half is
// sixteenths of a step and its high half less 7 the side: from 1 to 4 on the nearer thing and from 5 to 8 on what
// is behind it, higher the more of a pixel is past it. Everywhere else both are 0, and the mesh's points say it all.
uniform highp sampler2D u_d;
uniform highp sampler2D u_mesh;
uniform highp vec4 u_cells;
uniform bool u_exact;    // whether pixels where the mesh is off the surface look for it
uniform float u_mix;     // the share of the previous theme that still shows, or less than 0 when there is nothing to show of it
uniform vec4 u_spread;   // the current theme spreads as a widening circle: its centre, its radius and its soft edge, in pixels; 0 when it does not
uniform int u_mode;      // 0 plain, 1 cut the openings open, 2 only mark the openings (on the stencil or in the depth buffer), 3 light the first one's edge
uniform vec4 u_holes[${MAX_EXITS}]; // openings' centres (xy) and half sizes (zw), in plate heights
uniform vec2 u_radii[${MAX_EXITS}]; // their corner radii in plate heights, at the top and at the bottom; negative for an ellipse
uniform int u_count;     // how many openings are cut
// An opening further forward, whose world is drawn over this plate: in pixels on screen, its centre (y down), its half sizes (0 without one) and its corner radii.
uniform vec4 u_front;
uniform vec2 u_corners;
uniform float u_alpha;
// For foreground plates, how far off the opening behind them is, and a bound that sinks until that fills the
// screen; 0 for the others. Each of their points fades as the camera reaches it, so none fills the screen.
uniform vec2 u_fade;
uniform float u_aspect;  // the plate's width over its height
uniform vec3 u_focus;    // focus distance, blur circle at infinity in pixels, largest blur in mip levels
uniform vec4 u_gleam;    // the light round an edge: its colour, and how many turns it has run
uniform float u_line;    // its width in pixels
out vec4 o;

// Signed distance to an opening's edge, negative inside; holeDistance() below mirrors it.
float hole(vec2 p, vec4 h, vec2 radii) {
  vec2 q = p - h.xy;
  float r = q.y < 0.0 ? radii.x : radii.y;
  if (r < 0.0) {
    float k0 = length(q / h.zw), k1 = length(q / (h.zw * h.zw));
    return k1 > 1e-6 ? k0 * (k0 - 1.0) / k1 : -min(h.z, h.w);
  }
  vec2 e = abs(q) - h.zw + r;
  return length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - r;
}

bool own, along; // whether surface() last read pixels of the map's own, which there are for some way around outlines, and any right at one
float steep;     // and by how many steps those differed, where there was no outline

// How far the plate's surface is at uv, in steps of the depth map: between pixels on both sides of an
// outline, only those on the same side as uv count.
float surface(vec2 uv) {
  vec2 size = vec2(textureSize(u_d, 0)), p = clamp(uv * size - 0.5, vec2(0.0), size - 1.001), f = fract(p);
  ivec2 i = ivec2(p);
  vec2 a = texelFetch(u_d, i, 0).rg, b = texelFetch(u_d, i + ivec2(1, 0), 0).rg, c = texelFetch(u_d, i + ivec2(0, 1), 0).rg, d = texelFetch(u_d, i + 1, 0).rg;
  own = a != vec2(0.0) && b != vec2(0.0) && c != vec2(0.0) && d != vec2(0.0);
  along = false;
  steep = 0.0;
  if (!own) {
    p = min(p / ${GRID}.0, vec2(textureSize(u_mesh, 0)) - 1.001);
    f = fract(p);
    i = ivec2(p);
    a = texelFetch(u_mesh, i, 0).rg, b = texelFetch(u_mesh, i + ivec2(1, 0), 0).rg, c = texelFetch(u_mesh, i + ivec2(0, 1), 0).rg, d = texelFetch(u_mesh, i + 1, 0).rg;
  }
  vec4 share = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec4 r = round(255.0 * vec4(a.r, b.r, c.r, d.r)), g = round(255.0 * vec4(a.g, b.g, c.g, d.g));
  if (!own) return dot(share, r + g / 256.0);
  along = any(greaterThan(g, vec4(127.5)));
  if (!along) {
    vec4 all = r + g / 128.0;
    steep = max(max(all.x, all.y), max(all.z, all.w)) - min(min(all.x, all.y), min(all.z, all.w));
    return dot(share, all);
  }
  vec4 edge = step(127.5, g), side = mix(vec4(4.5), floor(g / 16.0) - 7.0, edge), behind = edge * step(4.5, side), front = edge - behind;
  if (any(greaterThan(behind, vec4(0.0))) && any(greaterThan(front, vec4(0.0)))) share *= dot(share, side) > 4.5 ? behind : front;
  return dot(share, r + mix(g / 128.0, fract(g / 16.0), edge)) / dot(share, vec4(1.0));
}

// How solid the plate's picture is at uv.
float solid(vec2 uv) {
  if (u_levels.x > 0) return textureLod(u_a[0], (uv - u_tex[0].xy) / u_tex[0].zw, 0.0).a;
  return textureLod(u_b[0], (uv - u_tex[${LEVELS}].xy) / u_tex[${LEVELS}].zw, 0.0).a;
}

// Where the mesh is off the plate's surface, moves a point of it along the view ray to where that meets the
// surface: across the plate the ray is a straight line, run through evenly with inverse depth. Returns how many
// pixels the point is behind the outline of a nearer thing that hides it in the picture: the last of the surface
// that does show goes on there, taken from clear of the outline once that has moved off. A pixel is so many
// plate heights high there.
float meet(inout vec2 uv, inout float depth, float pixel) {
  vec2 size = vec2(textureSize(u_d, 0));
  bool told = textureLod(u_d, uv, 0.0).rg != vec2(0.0), all = u_cells.z * size.x < ${GRID}.5; // by its own pixels; whether the mesh drawn has all of its points
  if (!told && all) return 0.0; // right on it
  vec2 t = (gl_FragCoord.xy * u_pixel - 1.0 - u_shift) / u_f, dir = (t * u_org.z - u_org.xy) / u_s;
  vec2 per = vec2(dir.x, -dir.y) / u_ray * u_depth.y / 255.0; // how far along the line each step of the depth map is
  float here = 255.0 * (1.0 / depth - u_depth.x) / u_depth.y, shift = length(per * vec2(u_aspect, 1.0)) / pixel;
  float most = max(${NOISE}, ${OFF} / max(shift, 1e-9)), least = 0.2 * most, stride = ${STRIDE}.0 / length(per * size);
  if (!told) { // near enough, at a glance?
    vec2 at = 255.0 * textureLod(u_mesh, ((uv * size - 0.5) / ${GRID}.0 + 0.5) / vec2(textureSize(u_mesh, 0)), 0.0).rg;
    if (abs(at.r + at.g / 256.0 - here) < most - ${GLANCE}) return 0.0;
  }
  float off = surface(uv) - here;
  if (abs(off) < least) return 0.0;
  // two points of the ray, a and b, and how much further than them the surface is there; b starts only halfway to
  // where the surface should be met, if that is not near: one that comes nearer is met sooner, and may end soon after
  float a = here, over = off, far = stride, b = here + (abs(off) < 0.5 * far ? off : clamp(0.5 * off, -far, far)), left = surface(uv + per * (b - here)) - b;
  for (int n = 0; n < 16 && abs(b - a) * shift > ${OFF}; n++) {
    bool between = over * left < 0.0; // it is met between them
    float slope = (b - a) / (over - left);
    if (abs(left) < most && abs(left * slope) * shift < ${OFF}) break; // the second is far larger where the ray only grazes the surface
    if (!between) far *= 2.0;
    float c = between && n > 1 && abs(left) > most ? 0.5 * (a + b) : b + clamp(left * (between ? slope : slope > 0.0 ? min(slope, 4.0) : 1.0), -far, far);
    float rest = surface(uv + per * (c - here)) - c;
    if (!between || left * rest < 0.0) {
      a = b;
      over = left;
    }
    b = c;
    left = rest;
  }
  // how far along the ray the mixed colours of an outline reach
  float edge = max(${EDGE} / size.y, pixel) / (shift * pixel), hidden = 0.0, to;
  bool met = abs(left) <= most;
  float back = sign(met ? -over : left) * sign(b - a); // the way along the ray to what shows, away from what hides the rest
  if (!met || steep > ${STEEP}) {
    vec2 cover = uv + per * ((met || left < 0.0 ? b : a) - 0.5 * back * edge - here);
    if (solid(cover) < 0.1) { // nothing is there that could
      uv = cover;
      return 0.0;
    }
  }
  if (!met) {
    float near = left < 0.0 ? b + left : a + over; // how far that is
    if (left < 0.0) {
      b = a;
      left = over;
    }
    left = max(left, 0.0);
    hidden = left * shift;
    float clear = clamp(b + left - near, 0.0, edge), wide = clear + 0.25 * left; // the further in, the more it is blurred
    vec2 there = uv + per * (b + back * wide - here);
    bool on = surface(there) > 0.5 * (near + b + left) && solid(there) > 0.9 * solid(uv + per * (b + back * clear - here));
    to = b + back * (on ? wide : clear);
  } else {
    left = 0.0;
    to = here + (b - here) * smoothstep(least, 2.0 * least, abs(off));
    bool wide = pixel * size.y > ${EDGE}; // too coarse to see the outlines themselves
    for (int n = 0; n < 4 && (own || n > 0); n++) { // away from the outline of a nearer thing, if one is that close
      float by = edge * (n < 2 ? 0.333 : 0.667), way = n % 2 == 0 ? 1.0 : -1.0, near = surface(uv + per * (b + way * by - here));
      if (near < b - by && (along || wide)) {
        to -= way * (min(edge, b - near) - by);
        break;
      }
    }
  }
  uv += per * (to - here);
  depth = 1.0 / (u_depth.x + u_depth.y * (b + left) / 255.0);
  return hidden;
}

// A texture at tc, so many of its heights to a pixel, blurred by so many mip levels more: what goes on
// behind something is as solid as the last of it that shows.
vec4 look(sampler2D t, vec2 tc, float pixel, float blur, bool behind) {
  float sharp = log2(pixel * float(textureSize(t, 0).y));
  vec4 c = textureLod(t, tc, sharp + blur);
  return behind ? c * textureLod(t, tc, sharp).a / max(c.a, 1e-3) : c;
}

${picture('current', 'u_a', 'u_levels.x', 0)}
${picture('previous', 'u_b', 'u_levels.y', LEVELS)}

// The depth a point so far ahead of the camera has in the depth buffer.
float buffered(float w) {
  return gl_DepthRange.near + gl_DepthRange.diff * (1.0 - u_near / w);
}

void main() {
  if (u_front.z > 0.0 && hole(gl_FragCoord.xy * vec2(1, -1), u_front, u_corners) < -2.0) discard; // with a margin, as edges are soft
  // divided per pixel: uv is not linear over a triangle whose corners lie at different depths, and
  // interpolating it as if it were would bend the picture wherever depth jumps
  vec2 uv = v_at.xy / v_at.z;
  float depth = v_at.z, w = v_w, pixel = u_pixel.y / (u_f.y * u_s * u_ray.y), hidden = 0.0; // pixel: times w / depth, its height on the plate
  if (u_depth.y != 0.0 && u_exact) {
    hidden = meet(uv, depth, pixel * w / depth);
    w = u_org.z + u_s * depth;
  }
  pixel *= w / depth;
  hidden = max(hidden, length(max(max(-uv, uv - 1.0), 0.0) * vec2(u_aspect, 1.0)) / pixel); // past the plate's edges, those go on the same way
  gl_FragDepth = buffered(w * (uv == v_at.xy / v_at.z ? 1.0 : 1.001)); // what the mesh has right beats what was looked for
  vec2 at = vec2(uv.x * u_aspect, uv.y);
  float d = 1e6; // to the nearest opening
  for (int i = 0; i < ${MAX_EXITS}; i++) {
    if (i >= u_count) break;
    d = min(d, hole(at, u_holes[i], u_radii[i]));
  }
  float px = 1.25 * pixel; // between a straight and a slanting edge's
  if (u_mode == 2) {
    if (d > px) discard;
    o = vec4(0.0);
    return;
  }
  if (u_mode == 3) {
    vec2 r = (at - u_holes[0].xy) / u_holes[0].zw;
    float behind = fract(u_gleam.a - atan(r.x, -r.y) / 6.2832); // 0 at the light's head, up to 1 once round behind it
    float along = 0.22 + pow(1.0 - behind, 4.0) + smoothstep(0.95, 1.0, behind), off = abs(d) / (px * u_line);
    float a = along * (0.8 * exp(-off * off) + 0.4 * exp(-0.35 * off));
    o = vec4(u_gleam.rgb * a, 0.0);
    return;
  }
  if (u_mode == 1 && d < -0.5 * px) discard;
  float blur = max(min(log2(1.0 + u_focus.y * abs(1.0 - u_focus.x / w)), u_focus.z), log2(1.0 + 0.25 * hidden));
  float there = 0.0, was = 0.0;
  vec4 c = vec4(0.0);
  if (u_mix < 0.0) c = current(uv, pixel, blur, hidden > 0.0, there);
  else {
    float before = u_mix; // how much of the previous theme shows here
    if (u_spread.w > 0.0) before = max(before, smoothstep(u_spread.z - u_spread.w, u_spread.z, distance(gl_FragCoord.xy, u_spread.xy)));
    if (before < 1.0) c = current(uv, pixel, blur, hidden > 0.0, there) * (1.0 - before);
    if (before > 0.0) c += previous(uv, pixel, blur, hidden > 0.0, was) * before;
    there = mix(there, was, before);
  }
  if (u_depth.y != 0.0 && c.a < ${SOLID} * there) gl_FragDepth = buffered(${LAST}.0 * w);
  if (u_mode == 1) c *= min(d / px + 0.5, 1.0);
  o = c * u_alpha;
  if (u_fade.x > 0.0) o *= smoothstep(${GONE}, 0.4, max(w / max(u_s * depth, 1e-12), min(w / u_fade.x, u_fade.y)));
  if (o.a < 0.004) discard; // what is not there hides nothing
}`

/** hole() of the shader above, for an opening on a plate `aspect` times wider than tall, at a point in plate heights. */
export function holeDistance(p: Portal, aspect: number, x: number, y: number) {
  const qx = x - p.cx * aspect, qy = y - p.cy
  const hx = p.hw * aspect, hy = p.hh
  if (p.shape === 'ellipse') {
    const k0 = Math.hypot(qx / hx, qy / hy), k1 = Math.hypot(qx / (hx * hx), qy / (hy * hy))
    return k1 > 1e-6 ? (k0 * (k0 - 1)) / k1 : -Math.min(hx, hy)
  }
  const r = p.shape === 'arch' && qy >= 0 ? 0 : p.r * aspect, ex = Math.abs(qx) - hx + r, ey = Math.abs(qy) - hy + r
  return Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) + Math.min(Math.max(ex, ey), 0) - r
}
