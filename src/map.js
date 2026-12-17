import L from "leaflet";
import { reducedMotion, formatDate, sleep } from "./util.js";

const COLOR = {
  route: getCss("--c-accent"),
  dashed: "#a99f91",
  land: getCss("--c-land"),
  coast: getCss("--c-coast"),
};

function getCss(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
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

export class TravelMap {
  constructor(el, { places, route, land, onSelect, onStatus }) {
    this.places = places;
    this.byId = Object.fromEntries(places.map((p) => [p.id, p]));
    this.route = route;
    this.onSelect = onSelect;
    this.onStatus = onStatus || (() => {});
    this.markers = {};
    this.playing = false;
    this.paused = false;
    this.runId = 0;

    this.map = L.map(el, {
      zoomSnap: 0.25,
      minZoom: 1.25,
      maxZoom: 8,
      preferCanvas: true,
      zoomControl: true,
      attributionControl: true,
      worldCopyJump: false,
    });
    this.map.attributionControl.setPrefix(false);
    this.map.attributionControl.addAttribution("地圖：Natural Earth");
    this.map.zoomControl.setPosition("topleft");

    this.drawLand(land);
    this.computePositions();
    this.buildSegments();
    this.routeLayer = L.layerGroup().addTo(this.map);
    this.drawMarkers();
    const syncZoom = () => el.classList.toggle("is-far", this.map.getZoom() < 3);
    this.map.on("zoomend", syncZoom);
    this.fitWorld(false);
    syncZoom();
  }

  drawLand(land) {
    const style = { color: COLOR.coast, weight: 0.6, fillColor: COLOR.land, fillOpacity: 1, interactive: false };
    // 畫三份世界，讓跨太平洋的路線兩端都有陸地
    for (const shift of [-360, 0, 360]) {
      L.geoJSON(land, {
        style,
        coordsToLatLng: (c) => L.latLng(c[1], c[0] + shift),
      }).addTo(this.map);
    }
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
      const bend = stop.mode === "sea" ? 0.12 : 0.05;
      this.segments.push({ stop, index: i, pts: arc(a, b, bend) });
    }
  }

  lineStyle(verified) {
    return verified
      ? { color: COLOR.route, weight: 2.6, opacity: 0.95, lineCap: "round" }
      : { color: COLOR.dashed, weight: 2.2, opacity: 0.95, dashArray: "6 7", lineCap: "round" };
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
        this.pause();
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

  light(id) {
    this.markers[id]?.getElement()?.querySelector(".mk")?.classList.add("is-lit");
  }

  fitWorld(animate = true) {
    const mobile = window.matchMedia("(max-width: 720px)").matches;
    // 桌機：路線放在簡介卡上方；手機：只看主要路線
    this.map.fitBounds(
      mobile
        ? [
            [-5, -130],
            [60, 125],
          ]
        : [
            [5, -226],
            [60, 146],
          ],
      { animate, duration: 1, paddingTopLeft: [20, 30], paddingBottomRight: mobile ? [10, 110] : [20, 300] }
    );
  }

  /** 飛到地點，並避開地點面板（桌機在右、手機在下） */
  flyToPlace(id, zoom = 4.5) {
    const ll = L.latLng(this.pos[id]);
    const mobile = window.matchMedia("(max-width: 720px)").matches;
    const size = this.map.getSize();
    const shift = mobile ? L.point(0, size.y * 0.36) : L.point(Math.min(460, size.x) / 2, 0);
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
      const step = Math.min(50, left);
      await sleep(step);
      if (!this.paused) left -= step;
    }
    return run === this.runId;
  }

  async play() {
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

    const first = this.route.stops[0];
    this.light(first.place);
    this.onStatus({ state: "playing", place: this.byId[first.place], date: this.byId[first.place].date_label });
    let phase = null;
    const dot = L.marker(this.stopPos[0], { icon: L.divIcon({ className: "", html: '<div class="travel-dot"></div>', iconSize: [12, 12], iconAnchor: [6, 6] }), interactive: false, zIndexOffset: 1000 }).addTo(this.routeLayer);

    for (const seg of this.segments) {
      const st = seg.stop;
      if (st.phase !== phase) {
        phase = st.phase;
        const b = this.route.phases[phase];
        if (b) {
          this.map.flyToBounds(b.bounds, { duration: 0.9, padding: [30, 30] });
          this.onStatus({ state: "playing", phaseLabel: b.label });
          if (!(await this.wait(950, run))) return;
        }
      }
      const line = L.polyline([seg.pts[0]], this.lineStyle(st.verified)).addTo(this.routeLayer);
      const dur = st.phase === "europe" ? 380 : 620;
      const steps = seg.pts.length;
      for (let i = 1; i < steps; i++) {
        if (!(await this.wait(dur / steps, run))) return;
        line.addLatLng(seg.pts[i]);
        dot.setLatLng(seg.pts[i]);
      }
      const p = this.byId[st.place];
      this.light(p.id);
      this.onStatus({ state: "playing", place: p, date: st.date ? formatDate(st.date) : p.date_label, note: st.note });
      if (!(await this.wait(st.phase === "europe" ? 160 : 260, run))) return;
    }
    this.routeLayer.removeLayer(dot);
    for (const pts of this.afterPos) L.polyline(arc(pts[0], pts[1], 0.1), this.lineStyle(false)).addTo(this.routeLayer);
    this.fitWorld(true);
    this.playing = false;
    this.onStatus({ state: "done" });
  }
}
