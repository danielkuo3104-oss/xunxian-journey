import L from "leaflet";
import { reducedMotion, formatDate, sleep, isMobile } from "./util.js";

/**
 * 地圖顏色讀自 tokens.css。部分手機瀏覽器（例如 iOS 內建瀏覽器）執行程式時樣式表可能還沒套用，
 * 讀到空字串會讓畫布用預設黑色畫陸地與航線，所以一律附上備用色，並延到建立地圖時才讀取。
 */
const COLOR = {
  route: "#d9692b",
  dashed: "#a99f91",
  land: "#faf7f0",
  coast: "#8c8173",
};

function readColors() {
  const css = getComputedStyle(document.documentElement);
  const get = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  COLOR.route = get("--c-accent", COLOR.route);
  COLOR.land = get("--c-land", COLOR.land);
  COLOR.coast = get("--c-coast", COLOR.coast);
}

/** 把經度調整到與前一點相差不超過 180 度，讓跨太平洋的路線不會繞回地圖另一端 */
function unwrap(prevLng, lng) {
  while (lng - prevLng > 180) lng -= 360;
  while (lng - prevLng < -180) lng += 360;
  return lng;
}

/** 兩點間的弧線（海路彎一點，陸路幾乎直線） */
function arc(a, b, bend) {
  const [lat1, lng1] = a;
  const [lat2, lng2] = b;
  const mx = (lat1 + lat2) / 2;
  const my = (lng1 + lng2) / 2;
  const dx = lat2 - lat1;
  const dy = lng2 - lng1;
  const cx = mx - dy * bend;
  const cy = my + dx * bend;
  const pts = [];
  const n = 24;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    pts.push([u * u * lat1 + 2 * u * t * cx + t * t * lat2, u * u * lng1 + 2 * u * t * cy + t * t * lng2]);
  }
  return pts;
}

/** 經過中途點的平滑曲線（Catmull-Rom） */
function spline(points, perSeg = 14) {
  if (points.length < 3) return points;
  const out = [];
  const P = [points[0], ...points, points[points.length - 1]];
  for (let i = 1; i < P.length - 2; i++) {
    const [p0, p1, p2, p3] = [P[i - 1], P[i], P[i + 1], P[i + 2]];
    for (let s = 0; s < perSeg; s++) {
      const t = s / perSeg;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

const dist = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(((a[0] + b[0]) / 2) * (Math.PI / 180)));
const easeInOut = (x) => 0.5 - 0.5 * Math.cos(Math.PI * x);

export class TravelMap {
  constructor(el, { places, route, land, onSelect, onStatus, onHome }) {
    this.places = places;
    this.byId = Object.fromEntries(places.map((p) => [p.id, p]));
    this.route = route;
    this.onSelect = onSelect;
    this.onStatus = onStatus || (() => {});
    this.onHome = onHome;
    this.markers = {};
    this.playing = false;
    this.paused = false;
    this.runId = 0;
    this.insetLeft = 0; // 左側時間軸打開時的寬度，鏡頭會避開
    // 網址加 ?speed=1.5 可加快播放（課堂時間緊時使用）
    this.speed = Math.min(4, Math.max(0.25, Number(new URLSearchParams(location.search).get("speed")) || 1));
    readColors();

    this.map = L.map(el, {
      zoomSnap: 0.25,
      minZoom: 0.75,
      maxZoom: 8,
      zoomControl: true,
      attributionControl: true,
      worldCopyJump: false,
    });
    this.map.attributionControl.setPrefix(false);
    this.map.attributionControl.addAttribution('地圖：Natural Earth｜<a href="#about" data-open-about>關於我們</a>｜© 2026');
    this.map.zoomControl.setPosition("topleft");
    this.addHomeControl();

    this.drawLand(land);
    this.computePositions();
    this.buildSegments();
    this.routeLayer = L.layerGroup().addTo(this.map);
    this.drawMarkers();
    this.drawSeaLabels();
    const syncZoom = () => el.classList.toggle("is-far", this.map.getZoom() < 3);
    this.map.on("zoomend", syncZoom);
    this.fitWorld(false);
    syncZoom();
    this.setupHoverZoom(route.hover_zoom || []);
  }

  /** 世界視角時，游標停在密集區（如歐洲）一下就自動放大；區域在 route.json 的 hover_zoom 設定 */
  setupHoverZoom(regions) {
    if (!regions.length || isMobile() || !window.matchMedia("(hover: hover)").matches) return;
    const zones = regions.map((r) => ({ ...r, b: L.latLngBounds(r.bounds) }));
    const far = (r) => this.map.getZoom() < (r.max_zoom || 3);
    let timer = null, target = null;
    this.hoverZone = null; // 目前因游標停留而放大的區域
    const cancel = () => { clearTimeout(timer); timer = null; target = null; };
    const release = () => { this.hoverZone = null; };
    // 監聽整個地圖容器（游標在地點標記上時 Leaflet 不會送出地圖的 mousemove）
    const onMove = (ev) => {
      const e = { latlng: this.map.mouseEventToLatLng(ev) };
      if (this.playing || !e.latlng) return cancel();
      // 已因停留而放大：游標離開該區域就自動回到全圖
      if (this.hoverZone) {
        if (this.hoverZone.b.contains(e.latlng)) return cancel();
        if (target === "out") return;
        cancel();
        target = "out";
        timer = setTimeout(() => { cancel(); release(); this.fitWorld(true); }, 450);
        return;
      }
      const hit = zones.find((r) => far(r) && r.b.contains(e.latlng));
      if (!hit) return cancel();
      if (target === hit) return;
      cancel();
      target = hit;
      timer = setTimeout(() => {
        cancel();
        this.map.flyToBounds(hit.b, { duration: 0.9, easeLinearity: 0.25, ...this.framePadding() });
        this.map.once("moveend", () => { this.hoverZone = hit; });
      }, hit.delay || 600);
    };
    const el = this.map.getContainer();
    el.addEventListener("mousemove", onMove);
    el.addEventListener("mouseleave", cancel);
    // 使用者自己縮放、拖曳或點地點時，就不再自動回復
    el.addEventListener("wheel", () => { cancel(); release(); }, { passive: true });
    el.addEventListener("mousedown", () => { cancel(); release(); });
    this.releaseHoverZone = () => { cancel(); release(); };

    // 偶爾跳出提示（只在世界視角、沒在播放時）
    const hintZone = zones[0];
    const tip = L.tooltip({ permanent: true, direction: "top", className: "hover-zone__hint", offset: [0, -4], interactive: false })
      .setLatLng([hintZone.b.getNorth(), hintZone.b.getCenter().lng])
      .setContent(hintZone.hint || `游標停留，放大${hintZone.name}`);
    const show = () => {
      if (this.playing || this.hoverZone || !far(hintZone) || document.querySelector(".panel.is-open, .quiz:not([hidden]), .timeline.is-open")) return;
      tip.addTo(this.map);
      const node = tip.getElement();
      node?.classList.remove("is-out");
      setTimeout(() => node?.classList.add("is-out"), 3200);
      setTimeout(() => tip.remove(), 3800);
    };
    setTimeout(show, 4000);
    setInterval(show, hintZone.hint_every || 40000);
  }


  /** 「主畫面」按鈕：回到完整路線的最佳大小與位置 */
  addHomeControl() {
    const Home = L.Control.extend({
      options: { position: "topleft" },
      onAdd: () => {
        const bar = L.DomUtil.create("div", "leaflet-bar home-control");
        const btn = L.DomUtil.create("a", "home-control__btn", bar);
        btn.href = "#";
        btn.title = "主畫面：回到完整路線";
        btn.setAttribute("role", "button");
        btn.setAttribute("aria-label", "主畫面：回到完整路線");
        btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5M5.5 9.8V20h5v-6h3v6h5V9.8" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span>主畫面</span>';
        L.DomEvent.disableClickPropagation(bar);
        L.DomEvent.on(btn, "click", (e) => {
          L.DomEvent.preventDefault(e);
          this.onHome?.();
          this.fitWorld(true);
        });
        return bar;
      },
    });
    new Home().addTo(this.map);
  }

  /** 陸地使用簡化海岸線（1:110m），鏡頭飛行時每一格即時重繪，畫面不會出現空白 */
  drawLand(land) {
    const map = this.map;
    map.createPane("land").style.zIndex = 200;
    this.landRenderer = L.canvas({ pane: "land", padding: 0.4 });
    this.routeRenderer = L.canvas({ padding: 0.4 });

    const style = { color: COLOR.coast, weight: 0.6, fillColor: COLOR.land, fillOpacity: 1, interactive: false, renderer: this.landRenderer };
    // 第二份世界（往西移 360 度）只需要東亞與太平洋一帶，給橫濱那一端使用
    for (const shift of [0, -360]) {
      L.geoJSON(land, {
        style,
        filter: (f) => shift === 0 || f.geometry.coordinates[0].some(([x]) => x > 60),
        coordsToLatLng: (c) => L.latLng(c[1], c[0] + shift),
      }).addTo(map);
    }

    let raf = 0;
    const redraw = () => {
      raf = 0;
      if (map._animatingZoom) return;
      // 畫布尚未加入地圖（例如還沒畫任何航線）時跳過
      for (const r of [this.landRenderer, this.routeRenderer]) if (r._map) r._reset();
    };
    map.on("move", () => {
      if (!raf) raf = requestAnimationFrame(redraw);
    });
  }

  computePositions() {
    this.pos = {}; // place id -> [lat, lng]（第一次出現在路線上的位置）
    this.stopPos = [];
    let prev = null;
    for (const stop of this.route.stops) {
      const p = this.byId[stop.place];
      const lng = prev === null ? p.lng : unwrap(prev, p.lng);
      prev = lng;
      const ll = [p.lat, lng];
      this.stopPos.push(ll);
      if (!this.pos[p.id]) this.pos[p.id] = ll;
    }
    this.afterPos = (this.route.after || []).map((a) => {
      const from = this.pos[a.from];
      const to = this.byId[a.to];
      return [from, [to.lat, unwrap(from[1], to.lng)]];
    });
    for (const p of this.places) if (!this.pos[p.id]) this.pos[p.id] = [p.lat, p.lng];
    this.onRoute = new Set(this.route.stops.map((s) => s.place));
  }

  buildSegments() {
    this.segments = [];
    for (let i = 1; i < this.route.stops.length; i++) {
      const stop = this.route.stops[i];
      const a = this.stopPos[i - 1];
      const b = this.stopPos[i];
      let pts;
      if (stop.via && stop.via.length) {
        let prev = a[1];
        const via = stop.via.map(([lat, lng]) => {
          prev = unwrap(prev, lng);
          return [lat, prev];
        });
        pts = spline([a, ...via, b]);
      } else {
        pts = arc(a, b, stop.mode === "sea" ? 0.12 : 0.05);
      }
      const cum = [0];
      for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + dist(pts[k - 1], pts[k]));
      this.segments.push({ stop, index: i, pts, cum, len: cum[cum.length - 1] });
    }
  }

  /** 依距離決定每段動畫時間：長途航程慢、歐洲短程快 */
  segDuration(seg) {
    const eu = seg.stop.phase === "europe";
    // 歐洲小站（沒有完整介紹的，例如英國各地、德國沿萊茵河）快速帶過
    const minor = eu && !this.byId[seg.stop.place].has_panel;
    const per = minor ? 38 : eu ? 55 : 42;
    const min = minor ? 280 : eu ? 420 : 650;
    return Math.max(min, Math.min(4200, seg.len * per)) / this.speed;
  }

  /** 取得線段上某個比例位置的點，以及到該點為止的所有點 */
  pointsUntil(seg, frac) {
    const target = seg.len * frac;
    const out = [seg.pts[0]];
    for (let k = 1; k < seg.pts.length; k++) {
      if (seg.cum[k] <= target) out.push(seg.pts[k]);
      else {
        const span = seg.cum[k] - seg.cum[k - 1] || 1;
        const r = (target - seg.cum[k - 1]) / span;
        const a = seg.pts[k - 1];
        const b = seg.pts[k];
        out.push([a[0] + (b[0] - a[0]) * r, a[1] + (b[1] - a[1]) * r]);
        break;
      }
    }
    return out;
  }

  /** 以 requestAnimationFrame 逐格畫線，暫停時時間不前進 */
  animateSegment(seg, line, dot, run) {
    // 用「一倍速」的時間計算，每格依目前倍速前進，播放中切換倍速可立即生效
    const dur = this.segDuration(seg) * this.speed;
    return new Promise((resolve) => {
      let elapsed = 0;
      let last = performance.now();
      const frame = (now) => {
        if (run !== this.runId) return resolve(false);
        const dt = now - last;
        last = now;
        if (!this.paused) elapsed += dt * this.speed;
        const f = easeInOut(Math.min(1, elapsed / dur));
        const pts = this.pointsUntil(seg, f);
        line.setLatLngs(pts);
        dot.setLatLng(pts[pts.length - 1]);
        if (elapsed >= dur) return resolve(true);
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }

  drawSeaLabels() {
    this.labelLayer = L.layerGroup().addTo(this.map);
    this.seaLabels = (this.route.labels || []).map((l) => {
      const m = L.marker([l.lat, l.lng], {
        icon: L.divIcon({ className: "sea-label", html: `<span>${l.text}</span>`, iconSize: [0, 0] }),
        interactive: false,
      });
      m._minZoom = l.min_zoom || 4;
      return m;
    });
    const sync = () => {
      const z = this.map.getZoom();
      for (const m of this.seaLabels) {
        if (z >= m._minZoom) m.addTo(this.labelLayer);
        else this.labelLayer.removeLayer(m);
      }
    };
    this.map.on("zoomend", sync);
    sync();
  }

  lineStyle(verified) {
    const renderer = this.routeRenderer;
    return verified
      ? { color: COLOR.route, weight: 2.6, opacity: 0.95, lineCap: "round", renderer }
      : { color: COLOR.dashed, weight: 2.2, opacity: 0.95, dashArray: "6 7", lineCap: "round", renderer };
  }

  drawMarkers() {
    for (const p of this.places) {
      const full = p.has_panel;
      const kind = full ? "full" : this.onRoute.has(p.id) ? "node" : "off";
      const size = full ? 16 : kind === "node" ? 11 : 10;
      const cls = `mk mk--${kind}${p.type === "country" ? " mk--country" : ""}`;
      const icon = L.divIcon({
        className: "mk-wrap",
        html: `<div class="${cls}" style="width:${size}px;height:${size}px"></div>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      });
      const m = L.marker(this.pos[p.id], { icon, keyboard: true, title: p.name_zh, riseOnHover: true, zIndexOffset: full ? 500 : 0 }).addTo(this.map);
      const dir = p.label_dir || "right";
      const off = { right: [8, 0], left: [-8, 0], top: [0, -8], bottom: [0, 8] }[dir];
      m.bindTooltip(p.name_zh, {
        permanent: full || p.label_world,
        direction: dir,
        offset: off,
        className: `mk-label${full && !p.label_world ? " mk-label--minor" : ""}`,
      });
      m.on("click", () => {
        this.finish();
        this.onSelect(p);
      });
      this.markers[p.id] = m;
    }
  }

  setActive(id) {
    for (const [pid, m] of Object.entries(this.markers)) {
      const el = m.getElement()?.querySelector(".mk");
      if (el) el.classList.toggle("is-active", pid === id);
    }
  }

  lightAll(on) {
    for (const m of Object.values(this.markers)) m.getElement()?.querySelector(".mk")?.classList.toggle("is-lit", on);
  }

  light(id, pulse = false) {
    const el = this.markers[id]?.getElement()?.querySelector(".mk");
    if (!el) return;
    el.classList.add("is-lit");
    if (pulse) {
      el.classList.remove("is-pulse");
      void el.offsetWidth;
      el.classList.add("is-pulse");
    }
  }

  fitWorld(animate = true) {
    this.releaseHoverZone?.();
    const mobile = window.matchMedia("(max-width: 720px)").matches;
    // 桌機：路線放在簡介卡上方；手機：只看主要路線
    this.map.fitBounds(
      mobile
        ? [
            [0, -78],
            [56, 142],
          ]
        : [
            [5, -226],
            [60, 146],
          ],
      { animate, duration: 1, paddingTopLeft: mobile ? [4, 20] : [20 + this.insetLeft, 30], paddingBottomRight: mobile ? [4, 110] : [20, this.insetLeft ? 60 : 300] }
    );
  }

  /** 播放時鏡頭留白：上方留給字卡，左下留給縮小後的播放列 */
  framePadding() {
    const mobile = window.matchMedia("(max-width: 720px)").matches;
    return mobile ? { paddingTopLeft: [20, 120], paddingBottomRight: [20, 90] } : { paddingTopLeft: [60 + this.insetLeft, 150], paddingBottomRight: [60, 90] };
  }

  /** 飛到地點，並避開地點面板（桌機在右、手機在下） */
  flyToPlace(id, zoom = 4.5) {
    this.releaseHoverZone?.();
    const ll = L.latLng(this.pos[id]);
    const mobile = window.matchMedia("(max-width: 720px)").matches;
    const size = this.map.getSize();
    const shift = mobile ? L.point(0, size.y * 0.36) : L.point((Math.min(460, size.x) - this.insetLeft) / 2, 0);
    const center = this.map.unproject(this.map.project(ll, zoom).add(shift), zoom);
    if (reducedMotion()) this.map.setView(center, zoom);
    else this.map.flyTo(center, zoom, { duration: 1.1 });
  }

  /** 飛到地點，並讓它落在畫面中的指定位置（rx, ry 為 0–1 的比例，例如遊戲視窗在左時放右半邊） */
  flyToPlaceAt(id, zoom, rx = 0.5, ry = 0.5) {
    this.releaseHoverZone?.();
    const ll = L.latLng(this.pos[id]);
    const size = this.map.getSize();
    const shift = L.point(size.x * (0.5 - rx), size.y * (0.5 - ry));
    const center = this.map.unproject(this.map.project(ll, zoom).add(shift), zoom);
    if (reducedMotion()) this.map.setView(center, zoom);
    else this.map.flyTo(center, zoom, { duration: 1.1 });
  }

  /** 靜態畫出完整路線 */
  drawFull() {
    this.routeLayer.clearLayers();
    for (const seg of this.segments) L.polyline(seg.pts, this.lineStyle(seg.stop.verified)).addTo(this.routeLayer);
    for (const pts of this.afterPos) L.polyline(arc(pts[0], pts[1], 0.1), this.lineStyle(false)).addTo(this.routeLayer);
    this.lightAll(true);
  }

  /** 使用者開始自行探索時：結束播放並顯示完整路線，避免畫面停在半條航線 */
  finish() {
    if (!this.playing) return;
    this.runId++;
    this.playing = false;
    this.paused = false;
    this.drawFull();
    this.onStatus({ state: "done" });
  }

  pause() {
    if (this.playing) {
      this.paused = true;
      this.onStatus({ state: "paused" });
    }
  }

  resume() {
    if (this.playing && this.paused) {
      this.paused = false;
      this.onStatus({ state: "playing" });
    }
  }

  async wait(ms, run) {
    let left = ms;
    while (left > 0) {
      if (run !== this.runId) return false;
      const step = Math.min(50, left / this.speed);
      await sleep(step);
      if (!this.paused) left -= step * this.speed;
    }
    return run === this.runId;
  }

  setSpeed(v) {
    this.speed = Math.min(4, Math.max(0.25, v));
  }

  /** 時間軸滑鼠移到某站時，讓地圖上的點閃一下 */
  ping(id) {
    this.light(id, true);
  }

  /** 播放旅程；from 為起始站的索引（時間軸「從這一站播放」），之前的路線直接畫好 */
  async play(from = 0) {
    const run = ++this.runId;
    this.playing = true;
    this.paused = false;
    this.routeLayer.clearLayers();
    this.lightAll(false);
    this.onStatus({ state: "playing" });

    if (reducedMotion()) {
      this.drawFull();
      this.fitWorld(false);
      this.playing = false;
      this.onStatus({ state: "done" });
      return;
    }

    from = Math.max(0, Math.min(from, this.route.stops.length - 2));
    for (const seg of this.segments.slice(0, from)) L.polyline(seg.pts, this.lineStyle(seg.stop.verified)).addTo(this.routeLayer);
    for (let k = 0; k < from; k++) this.light(this.route.stops[k].place);
    const first = this.route.stops[from];
    const p0 = this.byId[first.place];
    this.light(first.place, true);
    this.onStatus({ state: "playing", place: p0, index: from, date: first.date_label || (first.date && from ? formatDate(first.date) : p0.date_label), caption: true });
    let phase = null;
    if (from) {
      const b = this.route.phases[first.phase];
      this.map.flyToBounds(b ? b.bounds : L.latLng(this.stopPos[from]).toBounds(2e6), { duration: 1.2 / this.speed, easeLinearity: 0.2, ...this.framePadding() });
      if (b) this.onStatus({ state: "playing", phase: b });
      phase = first.phase;
      if (!(await this.wait(1300, run))) return;
    }
    const dot = L.marker(this.stopPos[from], { icon: L.divIcon({ className: "", html: '<div class="travel-dot"></div>', iconSize: [14, 14], iconAnchor: [7, 7] }), interactive: false, zIndexOffset: 1000 }).addTo(this.routeLayer);

    for (const seg of this.segments.slice(from)) {
      const st = seg.stop;
      if (st.phase !== phase) {
        phase = st.phase;
        const b = this.route.phases[phase];
        if (b) {
          this.onStatus({ state: "playing", phase: b });
          this.map.flyToBounds(b.bounds, { duration: 1.6 / this.speed, easeLinearity: 0.2, ...this.framePadding() });
          if (!(await this.wait(1750, run))) return;
        }
      }
      if (st.camera) {
        this.map.flyToBounds(st.camera.bounds, { duration: 1.4 / this.speed, easeLinearity: 0.2, ...this.framePadding() });
        if (!(await this.wait(1500, run))) return;
      }
      if (st.note) this.onStatus({ state: "playing", note: st.note });
      const line = L.polyline([seg.pts[0]], this.lineStyle(st.verified)).addTo(this.routeLayer);
      if (!(await this.animateSegment(seg, line, dot, run))) return;
      const p = this.byId[st.place];
      this.light(p.id, true);
      this.onStatus({ state: "playing", place: p, index: seg.index, date: st.date_label || (st.date ? formatDate(st.date) : p.date_label), caption: true, minor: !p.has_panel });
      const hold = p.has_panel ? 700 : st.phase === "europe" ? 120 : 380;
      if (!(await this.wait(hold, run))) return;
    }
    this.routeLayer.removeLayer(dot);
    for (const pts of this.afterPos) L.polyline(arc(pts[0], pts[1], 0.1), this.lineStyle(false)).addTo(this.routeLayer);
    this.fitWorld(true);
    this.playing = false;
    this.onStatus({ state: "done" });
  }
}
