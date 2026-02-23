/**
 * Liquid Ripple WebGL Shader
 * Overlays the .img-wrapper with a WebGL canvas that distorts
 * the image texture with a liquid ripple effect on hover.
 */

(function () {
    // ─── Vertex Shader ────────────────────────────────────────────────────────
    const VERT = /* glsl */ `
    attribute vec2 a_position;
    varying   vec2 v_uv;
    void main() {
      // a_position is in clip space [-1, 1]
      v_uv = a_position * 0.5 + 0.5;
      // flip Y so the image isn't upside-down
      v_uv.y = 1.0 - v_uv.y;
      gl_Position = vec4(a_position, 0.0, 1.0);
    }
  `;

    // ─── Fragment Shader ──────────────────────────────────────────────────────
    const FRAG = /* glsl */ `
    precision highp float;

    uniform sampler2D u_texture;
    uniform vec2      u_resolution;   // canvas size in px
    uniform vec2      u_mouse;        // mouse position in px (from bottom-left)
    uniform float     u_time;
    uniform float     u_hover;        // 0 → 1 transition weight
    uniform float     u_aspect;       // width / height

    varying vec2 v_uv;

    // ── helpers ──────────────────────────────────────────────────────────────
    float wave(float dist, float t, float speed, float freq, float decay) {
      return sin(dist * freq - t * speed) * exp(-dist * decay);
    }

    void main() {
      vec2 uv = v_uv;

      // normalise mouse to [0,1] UV space
      vec2 mouse = u_mouse / u_resolution;
      mouse.y    = 1.0 - mouse.y;   // flip to match UV

      // aspect-corrected distance from mouse
      vec2  delta = (uv - mouse) * vec2(u_aspect, 1.0);
      float dist  = length(delta);

      // ── primary ripple ────────────────────────────────────────────────────
      float r1 = wave(dist, u_time, 4.5, 28.0, 6.0);

      // ── secondary slower ripple ───────────────────────────────────────────
      float r2 = wave(dist, u_time, 2.8, 14.0, 4.5) * 0.45;

      // ── tertiary micro-turbulence ─────────────────────────────────────────
      float r3 = wave(dist, u_time, 6.0, 55.0, 12.0) * 0.15;

      float ripple = (r1 + r2 + r3) * u_hover;

      // push UVs along the radial direction
      vec2 dir    = (dist > 0.0001) ? normalize(delta) / vec2(u_aspect, 1.0) : vec2(0.0);
      vec2 offset = dir * ripple * 0.022;

      vec4 color = texture2D(u_texture, uv + offset);
      gl_FragColor = color;
    }
  `;

    // ─── Boot ─────────────────────────────────────────────────────────────────
    const imgWrapper = document.querySelector('.img-wrapper');
    const imgEl = imgWrapper.querySelector('img');

    // Make wrapper a positioning context
    imgWrapper.style.position = 'relative';
    imgWrapper.style.overflow = 'hidden';

    // Create canvas
    const canvas = document.createElement('canvas');
    canvas.style.cssText = `
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
    pointer-events: none;   /* let mouse events pass through to wrapper */
    z-index: 2;
  `;
    imgWrapper.appendChild(canvas);

    // ─── WebGL context ────────────────────────────────────────────────────────
    const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
    if (!gl) { console.warn('WebGL not supported'); return; }

    // ─── Compile helpers ──────────────────────────────────────────────────────
    function compileShader(type, src) {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
            console.error(gl.getShaderInfoLog(s));
        return s;
    }

    const prog = gl.createProgram();
    gl.attachShader(prog, compileShader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compileShader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    gl.useProgram(prog);

    // ─── Fullscreen quad ─────────────────────────────────────────────────────
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER,
        new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
        gl.STATIC_DRAW
    );
    const aPos = gl.getAttribLocation(prog, 'a_position');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    // ─── Uniforms ─────────────────────────────────────────────────────────────
    const uTex = gl.getUniformLocation(prog, 'u_texture');
    const uRes = gl.getUniformLocation(prog, 'u_resolution');
    const uMouse = gl.getUniformLocation(prog, 'u_mouse');
    const uTime = gl.getUniformLocation(prog, 'u_time');
    const uHover = gl.getUniformLocation(prog, 'u_hover');
    const uAsp = gl.getUniformLocation(prog, 'u_aspect');

    // ─── Texture from <img> ───────────────────────────────────────────────────
    const tex = gl.createTexture();

    function uploadTexture(source) {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    }

    function initFromImage() {
        uploadTexture(imgEl);
        // Hide the original <img> — the GL canvas renders it instead
        imgEl.style.opacity = '0';
        imgEl.style.position = 'absolute';
    }

    if (imgEl.complete && imgEl.naturalWidth > 0) {
        initFromImage();
    } else {
        imgEl.addEventListener('load', initFromImage, { once: true });
    }

    // ─── State ────────────────────────────────────────────────────────────────
    let mouseX = 0, mouseY = 0;
    let hoverTarget = 0;   // 0 or 1
    let hoverCurrent = 0;  // smoothly interpolated
    let rafId = null;
    let isRunning = false;

    // ─── Resize handler ───────────────────────────────────────────────────────
    function resize() {
        const { offsetWidth: w, offsetHeight: h } = imgWrapper;
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
    }

    const ro = new ResizeObserver(resize);
    ro.observe(imgWrapper);
    resize();

    // ─── Mouse tracking ───────────────────────────────────────────────────────
    imgWrapper.addEventListener('mousemove', (e) => {
        const r = imgWrapper.getBoundingClientRect();
        mouseX = e.clientX - r.left;
        mouseY = e.clientY - r.top;
    });

    imgWrapper.addEventListener('mouseenter', () => {
        hoverTarget = 1;
        if (!isRunning) startLoop();
    });

    imgWrapper.addEventListener('mouseleave', () => {
        hoverTarget = 0;
    });

    // ─── Render loop ──────────────────────────────────────────────────────────
    const LERP_SPEED = 0.055;

    function render(timestamp) {
        const t = timestamp * 0.001;

        // Smooth hover in/out
        hoverCurrent += (hoverTarget - hoverCurrent) * LERP_SPEED;

        const w = canvas.width;
        const h = canvas.height;

        gl.uniform1i(uTex, 0);
        gl.uniform2f(uRes, w, h);
        gl.uniform2f(uMouse, mouseX, mouseY);
        gl.uniform1f(uTime, t);
        gl.uniform1f(uHover, hoverCurrent);
        gl.uniform1f(uAsp, w / h);

        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Keep running while hovering or fading out
        if (hoverCurrent > 0.0005) {
            rafId = requestAnimationFrame(render);
        } else {
            hoverCurrent = 0;
            isRunning = false;
            rafId = null;
        }
    }

    function startLoop() {
        if (isRunning) return;
        isRunning = true;
        rafId = requestAnimationFrame(render);
    }

})();
