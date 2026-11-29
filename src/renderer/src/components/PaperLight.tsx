import { useEffect, useRef, type JSX } from 'react'

const vertexSource = `
  attribute vec2 position;
  varying vec2 uv;
  void main() {
    uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
  }
`

const fragmentSource = `
  precision mediump float;
  varying vec2 uv;
  uniform vec2 light;
  void main() {
    vec2 delta = uv - light;
    float shine = exp(-dot(delta, delta) * 4.6);
    float ridges = smoothstep(0.12, 0.72, sin(uv.x * 74.0 - uv.y * 112.0));
    gl_FragColor = vec4(vec3(0.98), shine * (0.10 + 0.25 * ridges));
  }
`

function compile(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

function createLight(gl: WebGLRenderingContext): {
  draw: (x: number, y: number) => void
  dispose: () => void
} | undefined {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  const buffer = gl.createBuffer()
  const dispose = (): void => {
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
  }
  if (!vertex || !fragment || !program || !buffer) {
    dispose()
    return
  }
  gl.attachShader(program, vertex)
  gl.attachShader(program, fragment)
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    dispose()
    return
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'position')
  const light = gl.getUniformLocation(program, 'light')
  gl.enableVertexAttribArray(position)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
  gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  return {
    draw(x, y) {
      gl.uniform2f(light, x, y)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    dispose
  }
}

/** An optional light pass over the printed image. Idle controls use the static print. */
export function PaperLight(): JSX.Element {
  const surface = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = surface.current
    const host = canvas?.parentElement
    if (!canvas || !host) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let pipeline: ReturnType<typeof createLight>
    let attempted = false
    let frame = 0
    const hide = (): void => {
      cancelAnimationFrame(frame)
      delete canvas.dataset.lit
    }
    const track = (event: PointerEvent): void => {
      if (reduced.matches || event.pointerType === 'touch') return
      if (!attempted) {
        attempted = true
        const gl = canvas.getContext('webgl', { antialias: false, depth: false, premultipliedAlpha: false })
        if (gl) pipeline = createLight(gl)
      }
      if (!pipeline) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const bounds = host.getBoundingClientRect()
        if (!bounds.width || !bounds.height) return
        pipeline?.draw((event.clientX - bounds.left) / bounds.width, 1 - (event.clientY - bounds.top) / bounds.height)
        canvas.dataset.lit = 'true'
      })
    }
    const lose = (event: Event): void => {
      event.preventDefault()
      hide()
      pipeline = undefined
    }
    const restore = (): void => { attempted = false }
    host.addEventListener('pointermove', track)
    host.addEventListener('pointerleave', hide)
    reduced.addEventListener('change', hide)
    canvas.addEventListener('webglcontextlost', lose)
    canvas.addEventListener('webglcontextrestored', restore)
    return () => {
      hide()
      host.removeEventListener('pointermove', track)
      host.removeEventListener('pointerleave', hide)
      reduced.removeEventListener('change', hide)
      canvas.removeEventListener('webglcontextlost', lose)
      canvas.removeEventListener('webglcontextrestored', restore)
      pipeline?.dispose()
    }
  }, [])
  return <canvas className="paper-light" ref={surface} width={256} height={160} aria-hidden="true" />
}
