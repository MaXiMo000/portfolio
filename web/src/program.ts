// Compiles shaders into the programs that draw the plates, the motes and the lens.

/** A program's uniforms, by name. */
export type Uniforms = Record<string, WebGLUniformLocation | null>

/**
 * A program made of these shaders, its attributes bound to 0, 1... in order, and where its uniforms
 * (named here without their `u_`) are. With the context lost it gives one that draws nothing, which
 * its owner replaces once the context is back.
 */
export function createProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string, attributes: string[], uniforms: string[]) {
  const prog = gl.createProgram(), loc: Uniforms = {}
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader')
    gl.attachShader(prog, s)
  }
  attributes.forEach((name, i) => gl.bindAttribLocation(prog, i, name))
  gl.linkProgram(prog)
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(prog) ?? 'link')
  for (const name of uniforms) loc[name] = gl.getUniformLocation(prog, `u_${name}`)
  return { prog, loc }
}
