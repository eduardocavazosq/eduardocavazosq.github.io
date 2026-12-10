// Interactive 3D model of the SET turbine stator (project page #stator).
// Loads three.js and the model only once the viewer scrolls into view on that page.
// Models: models/stator-assembly.json (inner part, casing, 4 screws) and
// models/stator-section.json (same parts with a quarter cut, loaded on first use).
// Each is a binary glTF stored as base64 in JSON, so it can be served as a plain data file.
{
  const root = document.getElementById('stator-3d');
  if (root) {
    const stage = root.querySelector('.sv-stage');
    const status = root.querySelector('.sv-status');
    const modeBtns = [...root.querySelectorAll('[data-mode]')];
    const casingBtn = root.querySelector('[data-casing]');
    const zoomBtns = [...root.querySelectorAll('[data-zoom]')];
    const resetBtn = root.querySelector('[data-reset]');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = matchMedia('(pointer: coarse)').matches;
    let started = false;

    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting) && !started) { started = true; boot(); }
    }, { rootMargin: '200px' });
    io.observe(stage);

    const say = (t) => { status.textContent = t; status.hidden = !t; };

    async function fetchWithProgress(url, label) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url + ' ' + res.status);
      const total = +res.headers.get('content-length') || 0;
      if (!res.body || !res.body.getReader) return res.arrayBuffer();
      const reader = res.body.getReader(); const parts = []; let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        say(label + ' ' + Math.round(got / 1024) + (total ? ' of ' + Math.round(total / 1024) : '') + ' KB');
      }
      const buf = new Uint8Array(got); let o = 0;
      for (const p of parts) { buf.set(p, o); o += p.length; }
      return buf.buffer;
    }

    async function boot() {
      let THREE, GLTFLoader, OrbitControls, RoomEnvironment;
      try {
        say('Loading the 3D viewer…');
        THREE = await import('three');
        ({ GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js'));
        ({ OrbitControls } = await import('three/addons/controls/OrbitControls.js'));
        ({ RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'));
      } catch (err) { say('The 3D viewer could not load here, so this is a still render.'); return; }

      let renderer;
      try {
        renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
      } catch (err) { say('3D needs WebGL, which this browser has turned off. This is a still render.'); return; }
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      const canvas = renderer.domElement;
      canvas.setAttribute('aria-label', '3D model of the stator. Drag to turn it.');
      canvas.setAttribute('role', 'img');
      stage.appendChild(canvas);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#ffffff');
      const pm = new THREE.PMREMGenerator(renderer);
      scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(-40, 90, 60); scene.add(key);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe3ea, 0.5));

      const camera = new THREE.PerspectiveCamera(26, 1, 1, 2000);
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = !reduce; controls.dampingFactor = 0.08;
      controls.enablePan = false; controls.enableZoom = false; // wheel scrolls the page; zoom with the buttons or a pinch
      controls.minDistance = 40; controls.maxDistance = 420;
      if (coarse) { controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE }; }

      const target = new THREE.Vector3(-4.65, 0, 0);
      const home = new THREE.Vector3(-0.95, 0.55, 1).normalize().multiplyScalar(140).add(target);
      function resetView() { camera.position.copy(home); controls.target.copy(target); controls.update(); }
      resetView();

      function size() {
        const w = stage.clientWidth, h = stage.clientHeight;
        if (!w || !h) return;
        renderer.setSize(w, h, false);
        camera.aspect = w / h;
        camera.fov = w / h < 1.2 ? 34 : 26;
        camera.updateProjectionMatrix();
        need();
      }
      const ro = new ResizeObserver(size); ro.observe(stage);

      // hatch textures for cut faces, like a drawing section
      function hatch(bg, fg, dir) {
        const c = document.createElement('canvas'); c.width = c.height = 64;
        const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, 64, 64);
        x.strokeStyle = fg; x.lineWidth = 7; x.beginPath();
        for (let i = -2; i <= 2; i++) {
          if (dir > 0) { x.moveTo(i * 64, 64); x.lineTo(i * 64 + 64, 0); } else { x.moveTo(i * 64, 0); x.lineTo(i * 64 + 64, 64); }
        }
        x.stroke();
        const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
      }
      const capMat = {
        inner: new THREE.MeshBasicMaterial({ map: hatch('#f6e3e6', '#a31f34', 1) }),
        shell: new THREE.MeshBasicMaterial({ map: hatch('#f3e7cf', '#8a6420', -1) }),
        screw: new THREE.MeshBasicMaterial({ color: '#4a4f57' })
      };

      // parts sit in groups so explode offsets don't fight the model's own (dequantising) transforms
      const sets = { assembly: null, section: null };
      function partOf(name) { return name.startsWith('shell') ? 'shell' : name.startsWith('screw') ? 'screw' : 'inner'; }
      function build(gltf) {
        gltf.scene.updateMatrixWorld(true);
        const meshes = []; gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
        const groups = { inner: new THREE.Group(), shell: new THREE.Group(), screws: [0, 1, 2, 3].map(() => new THREE.Group()) };
        const root = new THREE.Group();
        root.add(groups.inner, groups.shell, ...groups.screws);
        // gltfpack can put the mesh on an unnamed child node, so take the name from the nearest named parent
        const nameOf = (o) => { let q = o; while (q && !/^(inner|shell|screw\d)/.test(q.name)) q = q.parent; return q ? q.name : ''; };
        for (const m of meshes) {
          const n = nameOf(m); const part = partOf(n);
          if (n.endsWith('_cap')) {
            const g = m.geometry, p = g.attributes.position, uv = new Float32Array(p.count * 2), v = new THREE.Vector3();
            for (let i = 0; i < p.count; i++) {
              v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
              uv[2 * i] = v.x / 1.1; uv[2 * i + 1] = (Math.abs(v.z) < 1e-3 ? v.y : v.z) / 1.1;
            }
            g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
            m.material = capMat[part];
          } else if (part === 'shell') {
            m.material = m.material.clone(); m.userData.casing = true;
          }
          const dest = part === 'screw' ? groups.screws[+n.charAt(5)] : groups[part];
          dest.attach(m);
        }
        return { root, groups };
      }

      const loader = new GLTFLoader();
      async function loadSet(name, url, label) {
        const raw = await fetchWithProgress(url, label);
        const b64 = JSON.parse(new TextDecoder().decode(raw)).data;
        const bin = atob(b64); const buf = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
        const gltf = await loader.parseAsync(buf.buffer, '');
        const s = build(gltf); scene.add(s.root); sets[name] = s; applyState(1); return s;
      }

      // view state
      const state = { mode: 'assembled', ghost: false, ex: 0, exTarget: 0 };
      const FIN = [0, 90, 180, 270].map((a) => a * Math.PI / 180);
      function applyState() {
        const e = state.ex;
        for (const k of ['assembly', 'section']) {
          const s = sets[k]; if (!s) continue;
          s.root.visible = (k === 'section') === (state.mode === 'section');
          s.groups.shell.position.x = -30 * e;
          s.groups.screws.forEach((g, i) => g.position.set(-30 * e, Math.cos(FIN[i]) * 7 * e, Math.sin(FIN[i]) * 7 * e));
          s.groups.shell.traverse((o) => {
            if (o.isMesh && o.userData.casing) {
              const see = state.ghost && state.mode !== 'section';
              if (o.material.transparent !== see) o.material.needsUpdate = true;
              o.material.transparent = see; o.material.opacity = see ? 0.22 : 1; o.material.depthWrite = !see;
            }
          });
        }
        need();
      }

      // render on demand; loop only while something moves
      let raf = 0, spinning = !reduce, tween = null, visible = true;
      function need() { if (!raf && visible) raf = requestAnimationFrame(frame); }
      function frame(t) {
        raf = 0;
        let moving = false;
        if (tween) {
          const k = Math.min(1, (t - tween.t0) / tween.dur);
          const s = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          state.ex = tween.from + (tween.to - tween.from) * s; applyState();
          if (k >= 1) tween = null; else moving = true;
        }
        if (spinning) { controls.autoRotate = true; controls.autoRotateSpeed = 0.9; moving = true; } else controls.autoRotate = false;
        if (controls.update()) moving = true;
        renderer.render(scene, camera);
        if (moving) need();
      }
      controls.addEventListener('change', need);
      const stopSpin = () => { if (spinning) { spinning = false; } };
      canvas.addEventListener('pointerdown', stopSpin);
      new IntersectionObserver((en) => { visible = en.some((e) => e.isIntersecting); if (visible) need(); }).observe(stage);

      function setMode(m) {
        state.mode = m;
        modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
        casingBtn.disabled = m === 'section';
        const to = m === 'exploded' ? 1 : 0;
        if (reduce) { state.ex = to; tween = null; } else tween = { from: state.ex, to, t0: performance.now(), dur: 750 };
        applyState();
        if (m === 'section' && !sets.section) {
          loadSet('section', 'models/stator-section.json', 'Loading the section…').then(() => say('')).catch(() => say('The section view did not load. Try again in a moment.'));
        }
      }
      modeBtns.forEach((b) => b.addEventListener('click', () => { stopSpin(); setMode(b.dataset.mode); }));
      casingBtn.addEventListener('click', () => {
        state.ghost = !state.ghost; casingBtn.setAttribute('aria-pressed', String(state.ghost)); applyState();
      });
      zoomBtns.forEach((b) => b.addEventListener('click', () => {
        stopSpin();
        const f = b.dataset.zoom === 'in' ? 0.8 : 1.25;
        const off = camera.position.clone().sub(controls.target).multiplyScalar(f);
        const d = THREE.MathUtils.clamp(off.length(), controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).add(off.setLength(d)); controls.update(); need();
      }));
      resetBtn.addEventListener('click', () => { resetView(); need(); });

      try {
        await loadSet('assembly', 'models/stator-assembly.json', 'Loading the model…');
        size();
        stage.classList.add('is-live');
        root.querySelector('.sv-bar').classList.add('is-live');
        say('');
        if (coarse) canvas.style.touchAction = 'pan-y';
      } catch (err) {
        canvas.remove(); say('The 3D model did not load, so this is a still render.');
      }
    }
  }
}
