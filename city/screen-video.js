// Видео YouTube на большом экране офиса. iframe стоит за 3D-холстом и повторяет положение экрана
// (как CSS3DRenderer в three.js, только для одного объекта). Люди и мебель перед экраном его закрывают.
// iframe создаётся, только когда герой рядом с экраном. Отошёл недалеко — park(): ролик на паузе и спрятан,
// вернулся — играет дальше с того же места. Ушёл совсем — hide(): iframe удаляется, ролик не грузится зря.

const eps = (v) => (Math.abs(v) < 1e-10 ? 0 : v);

export function createScreenVideo(THREE, canvas) {
  const dom = document.createElement('div');
  dom.className = 'city-video-layer';
  dom.style.cssText = 'position:fixed;inset:0;overflow:hidden;pointer-events:none;display:none;background:#000';
  const camEl = document.createElement('div');
  camEl.style.cssText = 'position:absolute;inset:0;transform-style:preserve-3d';
  dom.appendChild(camEl);
  canvas.parentNode.insertBefore(dom, canvas);

  let parked = false, pre = false; // pre — грузится заранее, ещё не видно
  let frame = null, box = null, url = '', target = null, px = { w: 1280, h: 512 }, size = { w: 6, h: 2.4 };
  const m = new THREE.Matrix4(), sc = new THREE.Matrix4();

  function show(mesh, embedUrl, pxSize, worldSize) {
    target = mesh; px = pxSize; size = worldSize;
    if (url !== embedUrl || !frame) {
      if (box) box.remove();
      url = embedUrl;
      frame = document.createElement('iframe');
      frame.src = embedUrl;
      frame.title = 'Видео на большом экране';
      frame.allow = 'autoplay; encrypted-media; picture-in-picture';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.setAttribute('tabindex', '-1');
      // видео 16:9 заполняет экран целиком (как object-fit: cover): лишнее по краям обрезается рамкой
      const k = px.w / px.h, W = k > 16 / 9 ? px.w : px.h * 16 / 9, H = W * 9 / 16;
      frame.style.cssText = `position:absolute;left:${(px.w - W) / 2}px;top:${(px.h - H) / 2}px;width:${W}px;height:${H}px;border:0;background:#000;pointer-events:none`;
      box = document.createElement('div');
      box.style.cssText = `position:absolute;left:0;top:0;width:${px.w}px;height:${px.h}px;overflow:hidden;background:#000;pointer-events:none`;
      box.appendChild(frame);
      camEl.appendChild(box);
    }
    dom.style.display = '';
    pre = false;
    if (parked) { parked = false; post('playVideo'); }
  }

  /** Загрузить заранее: iframe создаётся и ролик идёт, но слой спрятан; show() просто показывает его — без ожидания */
  function preload(mesh, embedUrl, pxSize, worldSize) {
    if (frame && url === embedUrl) {
      // уже загружен (или был виден, а вы отошли к краю): играет дальше, но слой спрятан
      target = mesh;
      if (parked) { parked = false; post('playVideo'); }
    } else show(mesh, embedUrl, pxSize, worldSize);
    pre = true;
    dom.style.display = 'none';
  }

  /** Пауза без закрытия: iframe остаётся, слой спрятан */
  function park() {
    if (!frame || parked) return;
    parked = true;
    post('pauseVideo');
    dom.style.display = 'none';
  }

  function hide() {
    parked = false; pre = false;
    if (!target && !frame) return;
    target = null;
    if (box) box.remove();
    frame = null; box = null; url = '';
    dom.style.display = 'none';
  }

  function render(camera) {
    if (!target || !frame || parked || pre) return;
    const w = dom.clientWidth, h = dom.clientHeight;
    const fov = camera.projectionMatrix.elements[5] * h / 2;
    dom.style.perspective = `${fov}px`;
    camEl.style.width = `${w}px`; camEl.style.height = `${h}px`;
    const c = camera.matrixWorldInverse.elements;
    camEl.style.transform = `translateZ(${fov}px) matrix3d(${eps(c[0])},${eps(-c[1])},${eps(c[2])},${eps(c[3])},${eps(c[4])},${eps(-c[5])},${eps(c[6])},${eps(c[7])},${eps(c[8])},${eps(-c[9])},${eps(c[10])},${eps(c[11])},${eps(c[12])},${eps(-c[13])},${eps(c[14])},${eps(c[15])}) translate(${w / 2}px,${h / 2}px)`;
    target.updateWorldMatrix(true, false);
    sc.makeScale(size.w / px.w, size.h / px.h, 1);
    m.copy(target.matrixWorld).multiply(sc);
    const e = m.elements;
    box.style.transform = `translate(-50%,-50%) matrix3d(${eps(e[0])},${eps(e[1])},${eps(e[2])},${eps(e[3])},${eps(-e[4])},${eps(-e[5])},${eps(-e[6])},${eps(-e[7])},${eps(e[8])},${eps(e[9])},${eps(e[10])},${eps(e[11])},${eps(e[12])},${eps(e[13])},${eps(e[14])},${eps(e[15])})`;
  }

  /** Команда плееру YouTube (нужен enablejsapi=1): setVolume, unMute, mute */
  function post(func, args = []) {
    if (frame && frame.contentWindow) frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  }

  return { show, hide, park, preload, render, post, get on() { return !!target && !parked && !pre; }, get parked() { return parked; }, get loading() { return pre; } };
}
