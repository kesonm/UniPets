import type { DeskPetActionSpec } from '../../../shared/desk-pets.mjs'

let pendingVideo: { filePath: string; title: string; owner: string } | undefined
export function stageCompanionVideo(filePath: string, title: string, owner: string) {
  pendingVideo = { filePath, title, owner }
}
export function takeCompanionVideo(owner: string) {
  const pending = pendingVideo
  pendingVideo = undefined
  return pending?.owner === owner ? pending : undefined
}

export interface SceneCanvas {
  width: number
  height: number
  createImage(): HTMLImageElement
  getContext(type: 'webgl', options: WebGLContextAttributes): WebGLRenderingContext | null
}

// Each texture contains the real frames of one generated or built-in pet action.
export async function prepareScene(canvas: SceneCanvas, actions: readonly DeskPetActionSpec[]) {
  canvas.width = 480
  canvas.height = 480
  const gl = canvas.getContext('webgl', { alpha: false, preserveDrawingBuffer: true })
  if (!gl) throw new Error('当前设备无法打开互动场景')
  const program = gl.createProgram()!
  function attach(type: number, source: string) {
    const shader = gl!.createShader(type)!
    gl!.shaderSource(shader, source)
    gl!.compileShader(shader)
    gl!.attachShader(program, shader)
    gl!.deleteShader(shader)
  }
  attach(
    gl.VERTEX_SHADER,
    `attribute vec2 pos; varying vec2 uv; uniform vec2 offset;
    void main(){uv=vec2((pos.x+1.)*.5,(1.-pos.y)*.5);gl_Position=vec4(pos*.64+offset,0.,1.);}`,
  )
  attach(
    gl.FRAGMENT_SHADER,
    `precision mediump float; varying vec2 uv; uniform sampler2D sheet; uniform vec2 grid,cell;
    void main(){vec4 color=texture2D(sheet,(cell+clamp(uv,.001,.999))/grid);gl_FragColor=vec4(mix(vec3(.91,.95,.88),color.rgb,color.a),1.);}`,
  )
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('互动场景初始化失败')
  gl.useProgram(program)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
  const pos = gl.getAttribLocation(program, 'pos')
  gl.enableVertexAttribArray(pos)
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0)
  const textures: WebGLTexture[] = []
  function dispose() {
    for (const t of textures) gl!.deleteTexture(t)
    gl!.deleteBuffer(buffer)
    gl!.deleteProgram(program)
  }
  try {
    for (const action of actions) {
      const image = canvas.createImage()
      await new Promise<void>((ok, fail) => {
        image.onload = () => ok()
        image.onerror = () => fail(new Error('宠物动作图片加载失败'))
        image.src = action.sheet
      })
      const texture = gl.createTexture()!
      textures.push(texture)
      gl.bindTexture(gl.TEXTURE_2D, texture)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    }
  } catch (e) {
    dispose()
    throw e
  }
  const grid = gl.getUniformLocation(program, 'grid'),
    cell = gl.getUniformLocation(program, 'cell'),
    offset = gl.getUniformLocation(program, 'offset')
  gl.clearColor(0.91, 0.95, 0.88, 1)
  gl.viewport(0, 0, 480, 480)
  return {
    dispose,
    draw(index: number, time: number, position: number) {
      const action = actions[index]
      const frame = Math.floor(time * action.fps) % action.frames
      gl!.clear(gl!.COLOR_BUFFER_BIT)
      gl!.bindTexture(gl!.TEXTURE_2D, textures[index])
      gl!.uniform2f(grid, action.columns, action.rows)
      gl!.uniform2f(cell, frame % action.columns, Math.floor(frame / action.columns))
      gl!.uniform2f(offset, position, 0)
      gl!.drawArrays(gl!.TRIANGLE_STRIP, 0, 4)
    },
  }
}
