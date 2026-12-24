type Renderer = {
  draw: (particles: Float32Array, count: number, width: number, height: number) => void
  dispose?: () => void
}

const vertexSource = `
  attribute vec4 a_flake;
  uniform vec2 u_size;
  uniform float u_scale;
  varying mediump vec2 v_flake;

  void main() {
    vec2 position = a_flake.xy / u_size * 2.0 - 1.0;
    gl_Position = vec4(position.x, -position.y, 0.0, 1.0);
    gl_PointSize = (a_flake.z + 4.0) * u_scale;
    v_flake = a_flake.zw;
  }
`

const fragmentSource = `
  precision mediump float;
  varying mediump vec2 v_flake;

  void main() {
    float radius = v_flake.x * 0.5;
    float distance = length(gl_PointCoord - vec2(0.5)) * (v_flake.x + 4.0);
    float snow = 1.0 - smoothstep(radius - 0.5, radius + 0.5, distance);
    float shadow = (1.0 - snow) * 0.55 * (1.0 - smoothstep(radius, radius + 2.0, distance));
    vec3 color = snow * vec3(0.93, 0.97, 1.0) + shadow * vec3(0.21, 0.36, 0.49);
    gl_FragColor = vec4(color, snow + shadow) * v_flake.y;
  }
`

function compile(gl: WebGLRenderingContext, type: number, source: string) {
  const shader = gl.createShader(type)
  if (!shader) return null
  gl.shaderSource(shader, source)
  gl.compileShader(shader)
  if (gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return shader
  gl.deleteShader(shader)
  return null
}

function initialize(gl: WebGLRenderingContext, capacity: number): Renderer | null {
  const vertex = compile(gl, gl.VERTEX_SHADER, vertexSource)
  const fragment = compile(gl, gl.FRAGMENT_SHADER, fragmentSource)
  const program = gl.createProgram()
  if (vertex && fragment && program) {
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
  }
  gl.deleteShader(vertex)
  gl.deleteShader(fragment)
  if (!program || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }

  const buffer = gl.createBuffer()
  if (!buffer) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, capacity * 4 * Float32Array.BYTES_PER_ELEMENT, gl.DYNAMIC_DRAW)
  const flake = gl.getAttribLocation(program, 'a_flake')
  gl.enableVertexAttribArray(flake)
  gl.vertexAttribPointer(flake, 4, gl.FLOAT, false, 0, 0)
  const size = gl.getUniformLocation(program, 'u_size')
  const scale = gl.getUniformLocation(program, 'u_scale')
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)

  return {
    draw(particles, count, width, height) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!count) return
      gl.uniform2f(size, width, height)
      gl.uniform1f(scale, gl.drawingBufferWidth / width)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, particles)
      gl.drawArrays(gl.POINTS, 0, count)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}

function gpuRenderer(canvas: HTMLCanvasElement, capacity: number): Renderer | null {
  const gl = canvas.getContext('webgl', { antialias: false, depth: false, stencil: false })
  if (!gl) return null
  let renderer = initialize(gl, capacity)
  if (!renderer) return null
  const onLost = (event: Event) => {
    event.preventDefault()
    renderer = null
  }
  const onRestored = () => { renderer = initialize(gl, capacity) }
  canvas.addEventListener('webglcontextlost', onLost)
  canvas.addEventListener('webglcontextrestored', onRestored)
  return {
    draw: (...args) => renderer?.draw(...args),
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost)
      canvas.removeEventListener('webglcontextrestored', onRestored)
      renderer?.dispose?.()
    },
  }
}

function canvasRenderer(canvas: HTMLCanvasElement): Renderer | null {
  const context = canvas.getContext('2d')
  const sprite = document.createElement('canvas')
  sprite.width = sprite.height = 24
  const brush = sprite.getContext('2d')
  if (!context || !brush) return null
  const gradient = brush.createRadialGradient(12, 12, 0, 12, 12, 12)
  gradient.addColorStop(0.42, '#edf7ff')
  gradient.addColorStop(0.57, 'rgba(54, 91, 125, 0.55)')
  gradient.addColorStop(1, 'rgba(54, 91, 125, 0)')
  brush.fillStyle = gradient
  brush.fillRect(0, 0, 24, 24)

  return {
    draw(particles, count, width, height) {
      context.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
      context.clearRect(0, 0, width, height)
      for (let offset = 0; offset < count * 4; offset += 4) {
        const size = particles[offset + 2] + 4
        context.globalAlpha = particles[offset + 3]
        context.drawImage(sprite, particles[offset] - size / 2, particles[offset + 1] - size / 2, size, size)
      }
    },
  }
}

export function createSnowfallRenderer(capacity: number) {
  let canvas = document.createElement('canvas')
  let renderer = gpuRenderer(canvas, capacity)
  if (!renderer) {
    canvas = document.createElement('canvas')
    renderer = canvasRenderer(canvas)
  }
  canvas.style.position = 'absolute'
  return renderer && { canvas, ...renderer }
}
