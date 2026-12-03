// Interactive WebGL2 / WebGL Fluid Simulation Background for Astra
let activeCleanup = null;

export function stopFluidBg() {
  if (activeCleanup) {
    try { activeCleanup(); } catch {}
    activeCleanup = null;
  }
}

export function startFluidBg() {
  stopFluidBg();
  const stage = document.getElementById('bgStage');
  if (!stage) return;

  const canvas = document.createElement('canvas');
  canvas.id = 'astraFluidCanvas';
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none;opacity:0.92;';
  stage.appendChild(canvas);

  const params = { alpha: false, depth: false, stencil: false, antialias: false, preserveDrawingBuffer: false };
  let gl = canvas.getContext('webgl2', params);
  const isWebGL2 = !!gl;
  if (!isWebGL2) gl = canvas.getContext('webgl', params) || canvas.getContext('experimental-webgl', params);
  if (!gl) {
    canvas.remove();
    return;
  }

  let halfFloatTexType;
  let supportLinearFiltering;
  if (isWebGL2) {
    gl.getExtension('EXT_color_buffer_float');
    supportLinearFiltering = !!gl.getExtension('OES_texture_float_linear');
    halfFloatTexType = gl.HALF_FLOAT;
  } else {
    const halfFloat = gl.getExtension('OES_texture_half_float');
    supportLinearFiltering = !!gl.getExtension('OES_texture_half_float_linear');
    halfFloatTexType = halfFloat ? halfFloat.HALF_FLOAT_OES : gl.UNSIGNED_BYTE;
  }

  const formatRGBA = isWebGL2
    ? { internalFormat: gl.RGBA16F, format: gl.RGBA }
    : { internalFormat: gl.RGBA, format: gl.RGBA };
  const formatRG = isWebGL2
    ? { internalFormat: gl.RG16F, format: gl.RG }
    : { internalFormat: gl.RGBA, format: gl.RGBA };
  const formatR = isWebGL2
    ? { internalFormat: gl.R16F, format: gl.RED }
    : { internalFormat: gl.RGBA, format: gl.RGBA };

  function compileShader(type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  }
  function createProgram(vsSource, fsSource) {
    const p = gl.createProgram();
    gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSource));
    gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSource));
    gl.linkProgram(p);
    const uniforms = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const name = gl.getActiveUniform(p, i).name;
      uniforms[name] = gl.getUniformLocation(p, name);
    }
    return { program: p, uniforms };
  }

  const baseVS = `
    precision highp float;
    attribute vec2 aPosition;
    varying vec2 vUv;
    varying vec2 vL;
    varying vec2 vR;
    varying vec2 vT;
    varying vec2 vB;
    uniform vec2 texelSize;
    void main () {
      vUv = aPosition * 0.5 + 0.5;
      vL = vUv - vec2(texelSize.x, 0.0);
      vR = vUv + vec2(texelSize.x, 0.0);
      vT = vUv + vec2(0.0, texelSize.y);
      vB = vUv - vec2(0.0, texelSize.y);
      gl_Position = vec4(aPosition, 0.0, 1.0);
    }`;

  const clearFS = `
    precision mediump float;
    varying highp vec2 vUv;
    uniform sampler2D uTexture;
    uniform float value;
    void main () { gl_FragColor = value * texture2D(uTexture, vUv); }`;

  const displayFS = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uTexture;
    void main () {
      vec3 c = texture2D(uTexture, vUv).rgb;
      float a = max(c.r, max(c.g, c.b));
      vec3 bg = vec3(0.025, 0.025, 0.04);
      gl_FragColor = vec4(mix(bg, c, clamp(a * 1.15, 0.0, 1.0)), 1.0);
    }`;

  const splatFS = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uTarget;
    uniform float aspectRatio;
    uniform vec3 color;
    uniform vec2 point;
    uniform float radius;
    void main () {
      vec2 p = vUv - point.xy;
      p.x *= aspectRatio;
      vec3 splat = exp(-dot(p, p) / radius) * color;
      vec3 base = texture2D(uTarget, vUv).xyz;
      gl_FragColor = vec4(base + splat, 1.0);
    }`;

  const advectionFS = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uVelocity;
    uniform sampler2D uSource;
    uniform vec2 texelSize;
    uniform float dt;
    uniform float dissipation;
    void main () {
      vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
      gl_FragColor = dissipation * texture2D(uSource, coord);
    }`;

  const divergenceFS = `
    precision mediump float;
    varying highp vec2 vUv;
    varying highp vec2 vL;
    varying highp vec2 vR;
    varying highp vec2 vT;
    varying highp vec2 vB;
    uniform sampler2D uVelocity;
    void main () {
      float L = texture2D(uVelocity, vL).x;
      float R = texture2D(uVelocity, vR).x;
      float T = texture2D(uVelocity, vT).y;
      float B = texture2D(uVelocity, vB).y;
      vec2 C = texture2D(uVelocity, vUv).xy;
      if (vL.x < 0.0) L = -C.x;
      if (vR.x > 1.0) R = -C.x;
      if (vT.y > 1.0) T = -C.y;
      if (vB.y < 0.0) B = -C.y;
      gl_FragColor = vec4(0.5 * (R - L + T - B), 0.0, 0.0, 1.0);
    }`;

  const curlFS = `
    precision mediump float;
    varying highp vec2 vUv;
    varying highp vec2 vL;
    varying highp vec2 vR;
    varying highp vec2 vT;
    varying highp vec2 vB;
    uniform sampler2D uVelocity;
    void main () {
      float L = texture2D(uVelocity, vL).y;
      float R = texture2D(uVelocity, vR).y;
      float T = texture2D(uVelocity, vT).x;
      float B = texture2D(uVelocity, vB).x;
      gl_FragColor = vec4(0.5 * (R - L - T + B), 0.0, 0.0, 1.0);
    }`;

  const vorticityFS = `
    precision highp float;
    varying vec2 vUv;
    varying vec2 vL;
    varying vec2 vR;
    varying vec2 vT;
    varying vec2 vB;
    uniform sampler2D uVelocity;
    uniform sampler2D uCurl;
    uniform float curl;
    uniform float dt;
    void main () {
      float L = texture2D(uCurl, vL).x;
      float R = texture2D(uCurl, vR).x;
      float T = texture2D(uCurl, vT).x;
      float B = texture2D(uCurl, vB).x;
      float C = texture2D(uCurl, vUv).x;
      vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
      force /= length(force) + 0.0001;
      force *= curl * C;
      force.y *= -1.0;
      vec2 vel = texture2D(uVelocity, vUv).xy;
      gl_FragColor = vec4(vel + force * dt, 0.0, 1.0);
    }`;

  const pressureFS = `
    precision mediump float;
    varying highp vec2 vUv;
    varying highp vec2 vL;
    varying highp vec2 vR;
    varying highp vec2 vT;
    varying highp vec2 vB;
    uniform sampler2D uPressure;
    uniform sampler2D uDivergence;
    void main () {
      float L = texture2D(uPressure, vL).x;
      float R = texture2D(uPressure, vR).x;
      float T = texture2D(uPressure, vT).x;
      float B = texture2D(uPressure, vB).x;
      float div = texture2D(uDivergence, vUv).x;
      gl_FragColor = vec4((L + R + B + T - div) * 0.25, 0.0, 0.0, 1.0);
    }`;

  const gradSubFS = `
    precision mediump float;
    varying highp vec2 vUv;
    varying highp vec2 vL;
    varying highp vec2 vR;
    varying highp vec2 vT;
    varying highp vec2 vB;
    uniform sampler2D uPressure;
    uniform sampler2D uVelocity;
    void main () {
      float L = texture2D(uPressure, vL).x;
      float R = texture2D(uPressure, vR).x;
      float T = texture2D(uPressure, vT).x;
      float B = texture2D(uPressure, vB).x;
      vec2 vel = texture2D(uVelocity, vUv).xy;
      vel.xy -= vec2(R - L, T - B);
      gl_FragColor = vec4(vel, 0.0, 1.0);
    }`;

  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
  const ibo = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);

  function blit(target) {
    if (target == null) {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    } else {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  function createFBO(w, h, internalFormat, format, type, param) {
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, w, h, 0, format, type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return {
      texture, fbo, width: w, height: h,
      texelSizeX: 1.0 / w, texelSizeY: 1.0 / h,
      attach(id) { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, texture); return id; }
    };
  }

  function createDoubleFBO(w, h, internalFormat, format, type, param) {
    let f1 = createFBO(w, h, internalFormat, format, type, param);
    let f2 = createFBO(w, h, internalFormat, format, type, param);
    return {
      width: w, height: h, texelSizeX: f1.texelSizeX, texelSizeY: f1.texelSizeY,
      get read() { return f1; },
      set read(v) { f1 = v; },
      get write() { return f2; },
      set write(v) { f2 = v; },
      swap() { const t = f1; f1 = f2; f2 = t; }
    };
  }

  const clearProg = createProgram(baseVS, clearFS);
  const displayProg = createProgram(baseVS, displayFS);
  const splatProg = createProgram(baseVS, splatFS);
  const advProg = createProgram(baseVS, advectionFS);
  const divProg = createProgram(baseVS, divergenceFS);
  const curlProg = createProgram(baseVS, curlFS);
  const vortProg = createProgram(baseVS, vorticityFS);
  const pressProg = createProgram(baseVS, pressureFS);
  const gradProg = createProgram(baseVS, gradSubFS);

  const filter = supportLinearFiltering ? gl.LINEAR : gl.NEAREST;
  let simW = 128, simH = 128, dyeW = 512, dyeH = 512;
  let dye, velocity, divergence, curlFbo, pressure;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.max(2, Math.floor(window.innerWidth * dpr));
    canvas.height = Math.max(2, Math.floor(window.innerHeight * dpr));
    const aspect = canvas.width / Math.max(1, canvas.height);
    simW = aspect >= 1 ? Math.round(128 * aspect) : 128;
    simH = aspect >= 1 ? 128 : Math.round(128 / aspect);
    dyeW = aspect >= 1 ? Math.round(512 * aspect) : 512;
    dyeH = aspect >= 1 ? 512 : Math.round(512 / aspect);
    dye = createDoubleFBO(dyeW, dyeH, formatRGBA.internalFormat, formatRGBA.format, halfFloatTexType, filter);
    velocity = createDoubleFBO(simW, simH, formatRG.internalFormat, formatRG.format, halfFloatTexType, filter);
    divergence = createFBO(simW, simH, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    curlFbo = createFBO(simW, simH, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
    pressure = createDoubleFBO(simW, simH, formatR.internalFormat, formatR.format, halfFloatTexType, gl.NEAREST);
  }
  resize();

  function splat(x, y, dx, dy, color) {
    gl.useProgram(splatProg.program);
    gl.uniform1i(splatProg.uniforms.uTarget, velocity.read.attach(0));
    gl.uniform1f(splatProg.uniforms.aspectRatio, canvas.width / Math.max(1, canvas.height));
    gl.uniform2f(splatProg.uniforms.point, x, y);
    gl.uniform3f(splatProg.uniforms.color, dx, dy, 0.0);
    gl.uniform1f(splatProg.uniforms.radius, 0.0028);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(splatProg.uniforms.uTarget, dye.read.attach(0));
    gl.uniform3f(splatProg.uniforms.color, color.r, color.g, color.b);
    blit(dye.write);
    dye.swap();
  }

  function hsvToRgb(h) {
    const i = Math.floor(h * 6);
    const f = h * 6 - i;
    const q = 1 - f;
    let r = 0, g = 0, b = 0;
    switch (i % 6) {
      case 0: r = 1; g = f; b = 0; break;
      case 1: r = q; g = 1; b = 0; break;
      case 2: r = 0; g = 1; b = f; break;
      case 3: r = 0; g = q; b = 1; break;
      case 4: r = f; g = 0; b = 1; break;
      case 5: r = 1; g = 0; b = q; break;
    }
    return { r: r * 0.22, g: g * 0.22, b: b * 0.28 };
  }

  // Initial ambient splats
  for (let i = 0; i < 5; i++) {
    const c = hsvToRgb(Math.random());
    splat(Math.random(), Math.random(), 600 * (Math.random() - 0.5), 600 * (Math.random() - 0.5), c);
  }

  let lastX = 0.5, lastY = 0.5, hue = 0.55;
  const onPointerMove = (e) => {
    const nx = e.clientX / Math.max(1, window.innerWidth);
    const ny = 1.0 - e.clientY / Math.max(1, window.innerHeight);
    const dx = (nx - lastX) * 4200;
    const dy = (ny - lastY) * 4200;
    lastX = nx;
    lastY = ny;
    hue = (hue + 0.008) % 1.0;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      splat(nx, ny, dx, dy, hsvToRgb(hue));
    }
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('resize', resize);

  let rafId = 0;
  let lastT = performance.now();
  let ambientT = 0;
  function frame(now) {
    const dt = Math.min((now - lastT) / 1000, 0.0166);
    lastT = now;
    ambientT += dt;
    if (ambientT > 1.8) {
      ambientT = 0;
      hue = (hue + 0.13) % 1.0;
      splat(0.15 + Math.random() * 0.7, 0.15 + Math.random() * 0.7, 420 * (Math.random() - 0.5), 420 * (Math.random() - 0.5), hsvToRgb(hue));
    }

    gl.useProgram(curlProg.program);
    gl.uniform2f(curlProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(curlProg.uniforms.uVelocity, velocity.read.attach(0));
    blit(curlFbo);

    gl.useProgram(vortProg.program);
    gl.uniform2f(vortProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(vortProg.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(vortProg.uniforms.uCurl, curlFbo.attach(1));
    gl.uniform1f(vortProg.uniforms.curl, 26);
    gl.uniform1f(vortProg.uniforms.dt, dt);
    blit(velocity.write);
    velocity.swap();

    gl.useProgram(divProg.program);
    gl.uniform2f(divProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(divProg.uniforms.uVelocity, velocity.read.attach(0));
    blit(divergence);

    gl.useProgram(clearProg.program);
    gl.uniform1i(clearProg.uniforms.uTexture, pressure.read.attach(0));
    gl.uniform1f(clearProg.uniforms.value, 0.8);
    blit(pressure.write);
    pressure.swap();

    gl.useProgram(pressProg.program);
    gl.uniform2f(pressProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(pressProg.uniforms.uDivergence, divergence.attach(0));
    for (let i = 0; i < 16; i++) {
      gl.uniform1i(pressProg.uniforms.uPressure, pressure.read.attach(1));
      blit(pressure.write);
      pressure.swap();
    }

    gl.useProgram(gradProg.program);
    gl.uniform2f(gradProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(gradProg.uniforms.uPressure, pressure.read.attach(0));
    gl.uniform1i(gradProg.uniforms.uVelocity, velocity.read.attach(1));
    blit(velocity.write);
    velocity.swap();

    gl.useProgram(advProg.program);
    gl.uniform2f(advProg.uniforms.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    const velId = velocity.read.attach(0);
    gl.uniform1i(advProg.uniforms.uVelocity, velId);
    gl.uniform1i(advProg.uniforms.uSource, velId);
    gl.uniform1f(advProg.uniforms.dt, dt);
    gl.uniform1f(advProg.uniforms.dissipation, 0.98);
    blit(velocity.write);
    velocity.swap();

    gl.uniform1i(advProg.uniforms.uVelocity, velocity.read.attach(0));
    gl.uniform1i(advProg.uniforms.uSource, dye.read.attach(1));
    gl.uniform1f(advProg.uniforms.dissipation, 0.972);
    blit(dye.write);
    dye.swap();

    gl.useProgram(displayProg.program);
    gl.uniform1i(displayProg.uniforms.uTexture, dye.read.attach(0));
    blit(null);

    rafId = requestAnimationFrame(frame);
  }
  rafId = requestAnimationFrame(frame);

  activeCleanup = () => {
    cancelAnimationFrame(rafId);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('resize', resize);
    try { canvas.remove(); } catch {}
  };
}
