// Interactive 3D model of the Arc 7 Gravity Mark 2 v2 drone (project page #arc-7-gravity).
// Model: models/arc7-mk2v2.json, a binary glTF stored as base64 so it can be served as a plain data file.
// Node names come from the SolidWorks/STEP assembly: top_2A, bottom_1D, duct_ring_3, frame, motor_2,
// prop_disc_4, canopy_hatch, belly_hatch, and fx_<piece> for the bolts and nuts on each piece.
{
  const root = document.getElementById('arc7-3d');
  if (root) {
    const stage = root.querySelector('.sv-stage');
    const status = root.querySelector('.sv-status');
    const tip = root.querySelector('.av-tip');
    const labelBox = root.querySelector('.av-labels');
    const modeBtns = [...root.querySelectorAll('[data-mode]')];
    const layerBtns = [...root.querySelectorAll('[data-layer]')];
    const cutBtn = root.querySelector('[data-cut]');
    const zoomBtns = [...root.querySelectorAll('[data-zoom]')];
    const resetBtn = root.querySelector('[data-reset]');
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const say = (t) => { status.textContent = t; status.hidden = !t; };
    let started = false;
    new IntersectionObserver((en) => {
      if (en.some((e) => e.isIntersecting) && !started) { started = true; boot(); }
    }, { rootMargin: '200px' }).observe(stage);

    async function fetchWithProgress(url, label) {
      const res = await fetch(url);
      if (!res.ok) throw new Error(url + ' ' + res.status);
      const total = +res.headers.get('content-length') || 0;
      if (!res.body || !res.body.getReader) return new Uint8Array(await res.arrayBuffer());
      const reader = res.body.getReader(); const parts = []; let got = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        parts.push(value); got += value.length;
        say(label + ' ' + (got / 1048576).toFixed(1) + (total ? ' of ' + (total / 1048576).toFixed(1) : '') + ' MB');
      }
      const buf = new Uint8Array(got); let o = 0;
      for (const p of parts) { buf.set(p, o); o += p.length; }
      return buf;
    }

    // which layer of the exploded stack each part belongs to
    const LAYERS = ['canopy', 'top', 'duct', 'frame', 'bottom', 'belly'];
    function layerOf(n) {
      const h = n.startsWith('fx_') ? n.slice(3) : n;
      if (h.startsWith('canopy')) return 'canopy';
      if (h.startsWith('top_')) return 'top';
      if (h.startsWith('duct')) return 'duct';
      if (h.startsWith('bottom_')) return 'bottom';
      if (h.startsWith('belly')) return 'belly';
      return 'frame';
    }
    function label(n) {
      if (n.startsWith('fx_')) return 'M3 bolts and nuts on ' + label(n.slice(3)).toLowerCase();
      let m;
      if ((m = n.match(/^top_(\w+)$/))) return 'Top shell, piece ' + m[1];
      if ((m = n.match(/^bottom_(\w+)$/))) return 'Bottom shell, piece ' + m[1];
      if ((m = n.match(/^duct_ring_(\d)$/))) return 'Duct ring ' + m[1];
      if ((m = n.match(/^motor_(\d)$/))) return 'Motor ' + m[1];
      if ((m = n.match(/^prop_disc_(\d)$/))) return 'Prop ' + m[1] + ' (disc shows the swept area)';
      if (n === 'frame') return 'Carbon frame and electronics (not printed)';
      if (n === 'canopy_hatch') return 'Canopy';
      if (n === 'belly_hatch') return 'Belly pod';
      return n;
    }
    // exploded stack, in mm, the same order as the assembly map: canopy on top, belly pod at the bottom
    const STACK = { canopy: 330, top: 240, duct: 145, frame: 50, bottom: -35, belly: -110 };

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
      try { renderer = new THREE.WebGLRenderer({ antialias: true }); } catch (err) { say('3D needs WebGL, which this browser has turned off. This is a still render.'); return; }
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.0;
      const canvas = renderer.domElement;
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', '3D model of the Mark 2 v2 drone. Drag to turn it.');
      stage.insertBefore(canvas, labelBox);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color('#ffffff');
      scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
      const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(-300, 900, 500); scene.add(key);
      scene.add(new THREE.HemisphereLight(0xffffff, 0xdfe3ea, 0.55));

      const camera = new THREE.PerspectiveCamera(30, 1, 5, 20000);
      const controls = new OrbitControls(camera, canvas);
      controls.enableDamping = !reduce; controls.dampingFactor = 0.08;
      controls.enablePan = false; controls.enableZoom = false;
      controls.minDistance = 350; controls.maxDistance = 4500;
      if (coarse) controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
      const dir = new THREE.Vector3(0.62, 0.55, 1).normalize();
      const homeTarget = { assembled: 20, exploded: 120, pieces: 50 };
      const homeDist = { assembled: 1450, exploded: 2050, pieces: 2150 };
      function resetView(mode) {
        controls.target.set(0, homeTarget[mode], 0);
        camera.position.copy(dir).multiplyScalar(homeDist[mode] * (camera.aspect < 1.2 ? 1.25 : 1)).add(controls.target);
        controls.update();
      }

      // parts, each in a group so explode offsets don't fight the model's own transforms
      const parts = []; // {name, layer, group, centre, radial}
      const meshList = [];
      let raw;
      try {
        raw = await fetchWithProgress('models/arc7-mk2v2.json', 'Loading the model…');
      } catch (err) { canvas.remove(); say('The 3D model did not load, so this is a still render.'); return; }
      const b64 = JSON.parse(new TextDecoder().decode(raw)).data;
      const bin = atob(b64); const buf = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
      const gltf = await new GLTFLoader().parseAsync(buf.buffer, '');
      gltf.scene.updateMatrixWorld(true);
      const named = (o) => { let q = o; while (q && !/^(top_|bottom_|duct_|motor_|prop_|frame|canopy|belly|fx_)/.test(q.name)) q = q.parent; return q ? q.name : ''; };
      const byName = {};
      const meshes = []; gltf.scene.traverse((o) => { if (o.isMesh) meshes.push(o); });
      const world = new THREE.Group(); scene.add(world);
      for (const m of meshes) {
        const n = named(m); if (!n) continue;
        let p = byName[n];
        if (!p) {
          p = byName[n] = { name: n, layer: layerOf(n), group: new THREE.Group() };
          p.group.name = n; world.add(p.group); parts.push(p);
        }
        const mat = m.material;
        mat.side = THREE.DoubleSide; // so the cut-away view shows the inside of the shell
        if (mat.name === 'prop') { mat.transparent = true; mat.opacity = 0.45; mat.depthWrite = false; }
        p.group.attach(m); m.userData.part = n; meshList.push(m);
      }
      // centres for the print-pieces spread; bolts follow the piece they sit on
      for (const p of parts) {
        const c = new THREE.Box3().setFromObject(p.group).getCenter(new THREE.Vector3());
        p.centre = c;
      }
      for (const p of parts) {
        const host = p.name.startsWith('fx_') ? byName[p.name.slice(3)] : p;
        const c = (host || p).centre;
        const r = Math.hypot(c.x, c.z);
        const shell = p.layer === 'top' || p.layer === 'bottom';
        p.radial = shell && r > 1 ? new THREE.Vector3(c.x / r, 0, c.z / r).multiplyScalar(0.2 * r) : new THREE.Vector3();
      }

      // exploded-view labels on the right edge of each layer
      const labelText = { canopy: 'Canopy', top: 'Top shell, 19 pieces', duct: 'Duct rings', frame: 'Frame, motors and props', bottom: 'Bottom shell, 19 pieces', belly: 'Belly pod' };
      const labelEls = {};
      for (const L of LAYERS) {
        const d = document.createElement('span'); d.textContent = labelText[L]; labelBox.appendChild(d); labelEls[L] = d;
      }
      const layerBox = {};
      for (const L of LAYERS) {
        const b = new THREE.Box3(); for (const p of parts) if (p.layer === L) b.expandByObject(p.group);
        layerBox[L] = b;
      }

      // state
      const state = { mode: 'assembled', ex: 0, pc: 0, cut: false, hidden: new Set() };
      const cutPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0);
      function apply() {
        for (const p of parts) {
          p.group.visible = !state.hidden.has(p.layer) && !(state.hidden.has('fx') && p.name.startsWith('fx_'));
          const y = STACK[p.layer] * state.ex + (p.layer === 'top' || p.layer === 'canopy' ? 150 : p.layer === 'bottom' || p.layer === 'belly' ? -70 : 0) * state.pc;
          p.group.position.set(p.radial.x * state.pc, y, p.radial.z * state.pc);
        }
        renderer.clippingPlanes = state.cut ? [cutPlane] : [];
        need();
      }
      const v = new THREE.Vector3();
      function placeLabels() {
        const on = state.ex > 0.6 && state.mode === 'exploded';
        labelBox.hidden = !on; if (!on) return;
        const w = stage.clientWidth, h = stage.clientHeight;
        for (const L of LAYERS) {
          const b = layerBox[L], el = labelEls[L];
          if (state.hidden.has(L)) { el.hidden = true; continue; }
          el.hidden = false;
          v.set(b.max.x, (b.min.y + b.max.y) / 2 + STACK[L] * state.ex, 0).project(camera);
          el.style.transform = 'translate(' + Math.round(Math.min((v.x * 0.5 + 0.5) * w + 14, w - el.offsetWidth - 8)) + 'px,' + Math.round((-v.y * 0.5 + 0.5) * h) + 'px) translateY(-50%)';
        }
      }

      function size() {
        const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return;
        renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); need();
      }
      new ResizeObserver(size).observe(stage);

      let raf = 0, spinning = !reduce, tween = null, visible = true;
      function need() { if (!raf && visible) raf = requestAnimationFrame(frame); }
      function frame(t) {
        raf = 0; let moving = false;
        if (tween) {
          const k = Math.min(1, (t - tween.t0) / tween.dur), s = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
          state.ex = tween.ex0 + (tween.ex1 - tween.ex0) * s; state.pc = tween.pc0 + (tween.pc1 - tween.pc0) * s;
          controls.target.y = tween.ty0 + (tween.ty1 - tween.ty0) * s;
          apply(); if (k >= 1) tween = null; else moving = true;
        }
        controls.autoRotate = spinning; controls.autoRotateSpeed = 0.8; if (spinning) moving = true;
        if (controls.update()) moving = true;
        renderer.render(scene, camera); placeLabels();
        if (moving) need();
      }
      controls.addEventListener('change', need);
      const stop = () => { spinning = false; };
      canvas.addEventListener('pointerdown', stop);
      new IntersectionObserver((en) => { visible = en.some((e) => e.isIntersecting); if (visible) need(); }).observe(stage);

      function setMode(m) {
        state.mode = m;
        modeBtns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === m)));
        const ex1 = m === 'exploded' ? 1 : 0, pc1 = m === 'pieces' ? 1 : 0;
        if (reduce) { state.ex = ex1; state.pc = pc1; controls.target.y = homeTarget[m]; apply(); controls.update(); return; }
        tween = { ex0: state.ex, ex1, pc0: state.pc, pc1, ty0: controls.target.y, ty1: homeTarget[m], t0: performance.now(), dur: 900 };
        need();
      }
      modeBtns.forEach((b) => b.addEventListener('click', () => { stop(); setMode(b.dataset.mode); }));
      cutBtn.addEventListener('click', () => { state.cut = !state.cut; cutBtn.setAttribute('aria-pressed', String(state.cut)); apply(); });
      layerBtns.forEach((b) => b.addEventListener('click', () => {
        const L = b.dataset.layer, on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on));
        if (on) state.hidden.delete(L); else state.hidden.add(L);
        apply();
      }));
      zoomBtns.forEach((b) => b.addEventListener('click', () => {
        stop();
        const off = camera.position.clone().sub(controls.target).multiplyScalar(b.dataset.zoom === 'in' ? 0.8 : 1.25);
        off.setLength(THREE.MathUtils.clamp(off.length(), controls.minDistance, controls.maxDistance));
        camera.position.copy(controls.target).add(off); controls.update(); need();
      }));
      resetBtn.addEventListener('click', () => { resetView(state.mode); need(); });

      // point at a part to see its name (tap on touch screens)
      const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
      let lastPick = 0, down = null;
      function pick(e) {
        const r = canvas.getBoundingClientRect();
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const vis = meshList.filter((m) => { let q = m; while (q) { if (!q.visible) return false; q = q.parent; } return true; });
        const hits = ray.intersectObjects(vis, false).filter((h) => !state.cut || cutPlane.distanceToPoint(h.point) >= 0);
        if (!hits.length) { tip.hidden = true; return; }
        tip.textContent = label(hits[0].object.userData.part);
        tip.hidden = false;
        const x = e.clientX - r.left, y = e.clientY - r.top;
        tip.style.transform = 'translate(' + Math.min(x + 14, r.width - tip.offsetWidth - 8) + 'px,' + Math.max(y - 34, 6) + 'px)';
      }
      canvas.addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || e.buttons) { if (e.buttons) tip.hidden = true; return; }
        const now = performance.now(); if (now - lastPick < 40) return; lastPick = now; pick(e);
      });
      canvas.addEventListener('pointerleave', () => { tip.hidden = true; });
      canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
      canvas.addEventListener('pointerup', (e) => {
        if (e.pointerType === 'mouse' || !down) return;
        if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 8) pick(e);
      });

      size(); resetView('assembled'); apply();
      stage.classList.add('is-live'); root.querySelector('.sv-bar').classList.add('is-live');
      root.querySelector('.av-layers').classList.add('is-live');
      say('');
      if (coarse) canvas.style.touchAction = 'pan-y';
    }
  }
}
