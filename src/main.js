import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./styles/main.css";
import { TravelMap } from "./map.js";
import { Panel } from "./panel.js";
import { Quiz } from "./quiz.js";
import { Timeline } from "./timeline.js";
import { NameGame } from "./game.js";
import { setupAbout } from "./about.js";
import { runOpening } from "./opening.js";
import { toast, isMobile } from "./util.js";

const load = (name) => fetch(`data/${name}.json`).then((r) => r.json());

async function init() {
  const [site, places, route, quiz, land, names] = await Promise.all([load("site"), load("places"), load("route"), load("quiz"), load("land"), load("names")]);
  const byId = Object.fromEntries(places.map((p) => [p.id, p]));

  // 文字內容由 site.json 提供
  document.querySelectorAll("[data-text]").forEach((el) => {
    const v = site[el.dataset.text];
    if (v) el.textContent = v;
  });

  // 關於我們（頁尾與地圖右下角的小連結）
  setupAbout(document.getElementById("about"), site.about);
  const copy = (site.about?.copyright || "").split("。")[0];
  if (copy) document.querySelector(".credits__copy").textContent = `　${copy}`;

  // 島內地圖：外部網站的連結入口（內容不併入本站）
  const il = site.island_link;
  const ilEl = document.querySelector(".island-link");
  if (il?.url && ilEl) {
    ilEl.innerHTML = `<span>${il.text || ""}</span><a href="${il.url}" target="_blank" rel="noopener">${il.label || "島內地圖 ↗"}</a>${il.note ? `<small>${il.note}</small>` : ""}`;
    // 簡介卡內的文字連結已由右下角圓形按鈕取代，保留但不顯示
    // 右下角的圓形按鈕
    const fab = document.getElementById("island-fab");
    fab.href = il.url;
    fab.title = `${il.text || ""}${il.label || ""}（${il.note || "外部網站"}）`;
    fab.setAttribute("aria-label", `${il.label || "島內地圖"}，${il.note || "外部網站"}，開新分頁`);
    fab.hidden = false;
  }

  const introCard = document.querySelector(".intro-card");
  if (isMobile()) introCard.classList.add("is-collapsed");
  // 手機版簡介卡橫跨底部，讓右下角按鈕浮在它上方
  new ResizeObserver(() => document.documentElement.style.setProperty("--ic-h", `${introCard.offsetHeight}px`)).observe(introCard);

  const status = document.getElementById("player-status");
  const btnPlay = document.getElementById("btn-play");

  const caption = document.getElementById("caption");
  const cap = {
    phase: caption.querySelector(".map-caption__phase"),
    phaseLabel: caption.querySelector(".ph-label"),
    phaseSub: caption.querySelector(".ph-sub"),
    place: caption.querySelector(".map-caption__place"),
    name: caption.querySelector(".pl-name"),
    date: caption.querySelector(".pl-date"),
    note: caption.querySelector(".map-caption__note"),
  };

  let map;
  let timeline;
  const panel = new Panel(document.getElementById("panel"), {
    onClose: () => map.setActive(null),
  });

  const openPlace = (p, opts) => {
    caption.classList.remove("is-on");
    if (isMobile() && timeline?.isOpen) timeline.close();
    map.setActive(p.id);
    panel.open(p, opts);
  };

  map = new TravelMap(document.getElementById("map"), {
    places,
    route,
    land,
    onSelect: (p) => openPlace(p),
    onHome: () => {
      map.finish();
      panel.close();
    },
    onStatus: (s) => {
      document.body.classList.toggle("is-playing", s.state === "playing" || s.state === "paused");
      if (s.state === "playing") {
        btnPlay.textContent = "❚❚ 暫停";
        caption.classList.add("is-on");
        if (s.phase) {
          cap.phaseLabel.textContent = s.phase.label;
          cap.phaseSub.textContent = s.phase.sub || "";
          cap.phase.classList.remove("is-fresh");
          void cap.phase.offsetWidth;
          cap.phase.classList.add("is-fresh");
          status.textContent = s.phase.label;
        }
        if (s.note) cap.note.textContent = s.note;
        if (s.index !== undefined) timeline?.setCurrent(s.index);
        if (s.place) {
          status.textContent = `${s.place.name_zh}　${s.date || ""}`;
          if (s.caption) {
            cap.name.textContent = s.place.name_zh;
            cap.date.textContent = s.date || "";
            cap.note.textContent = "";
            cap.place.classList.toggle("is-minor", !!s.minor);
            cap.place.classList.remove("is-fresh");
            void cap.place.offsetWidth;
            cap.place.classList.add("is-fresh");
          }
        }
      } else if (s.state === "paused") {
        btnPlay.textContent = "▶ 繼續";
      } else if (s.state === "done") {
        btnPlay.textContent = "▶ 播放旅程";
        status.textContent = "旅程結束：1928 年 5 月抵達橫濱";
        setTimeout(() => caption.classList.remove("is-on"), 2500);
      }
    },
  });

  // 看臺灣島時跳出島內地圖的入口：放大到臺灣，或在世界視角游標停在臺灣上
  if (il?.url && il.bounds) {
    const lm = map.map;
    const zone = L.latLngBounds(il.bounds);
    const tip = L.tooltip({ permanent: true, interactive: true, direction: "right", className: "island-hint", offset: [8, 0] })
      .setLatLng(il.hint_at || zone.getCenter())
      .setContent(`<a href="${il.url}" target="_blank" rel="noopener"><small>${il.hint || "臺灣島內"}</small>${il.label || "島內地圖 ↗"}</a>`);
    let hoverUntil = 0;
    const sync = () => {
      const near = lm.getZoom() >= (il.min_zoom || 4) && lm.getBounds().intersects(zone);
      const show = !map.playing && (near || Date.now() < hoverUntil);
      if (show && !lm.hasLayer(tip)) tip.addTo(lm);
      else if (!show && lm.hasLayer(tip)) tip.remove();
    };
    lm.on("moveend zoomend", sync);
    lm.getContainer().addEventListener("mousemove", (ev) => {
      if (map.playing || lm.getZoom() >= (il.min_zoom || 4)) return;
      if (zone.pad(0.4).contains(lm.mouseEventToLatLng(ev))) {
        hoverUntil = Date.now() + 4000;
        sync();
        setTimeout(sync, 4100);
      }
    });
    setInterval(sync, 1000);
  }

  // 旅程時間軸
  const btnTimeline = document.getElementById("btn-timeline");
  timeline = new Timeline(document.getElementById("timeline"), {
    route,
    byId,
    onPick: (p, item) => {
      map.finish();
      map.flyToPlace(p.id);
      const n = item.visits > 1 ? `第 ${item.visit} 次來到${p.name_zh}` : `第 ${item.i + 1} 站`;
      setTimeout(() => openPlace(p, { banner: `旅程時間軸・${n}・${item.label}` }), 500);
    },
    onPlayFrom: (i) => {
      panel.close();
      map.play(i);
    },
    onHover: (id) => map.ping(id),
    onToggle: (open) => {
      btnTimeline.setAttribute("aria-expanded", String(open));
      btnTimeline.classList.toggle("is-on", open);
      map.insetLeft = open && !isMobile() ? document.getElementById("timeline").offsetWidth : 0;
      if (open && isMobile()) panel.close();
    },
  });
  btnTimeline.addEventListener("click", () => timeline.toggle());

  // 播放速度：1× ⇄ 2×（網址 ?speed= 指定的速度當作起始值）
  const btnSpeed = document.getElementById("btn-speed");
  const syncSpeed = () => {
    const fast = map.speed >= 2;
    btnSpeed.textContent = fast ? "2×" : "1×";
    btnSpeed.classList.toggle("is-on", fast);
    btnSpeed.setAttribute("aria-label", fast ? "播放速度：二倍速，按一下切換為一倍速" : "播放速度：一倍速，按一下切換為二倍速");
  };
  btnSpeed.addEventListener("click", () => {
    map.setSpeed(map.speed >= 2 ? 1 : 2);
    syncSpeed();
  });
  syncSpeed();

  btnPlay.addEventListener("click", () => {
    if (map.playing && !map.paused) map.pause();
    else if (map.playing && map.paused) map.resume();
    else {
      panel.close();
      map.play();
    }
  });
  document.getElementById("btn-replay").addEventListener("click", () => {
    panel.close();
    map.play();
  });

  // 獻在出發：從有完整介紹的地點中隨機挑一個
  let lastDepart = null;
  document.getElementById("btn-depart").addEventListener("click", () => {
    const pool = places.filter((p) => p.has_panel && p.id !== lastDepart);
    const p = pool[Math.floor(Math.random() * pool.length)];
    lastDepart = p.id;
    map.finish();
    map.flyToPlace(p.id);
    if (!isMobile()) toast(`${site.depart_toast}${p.name_zh}`);
    setTimeout(() => openPlace(p, { banner: `${site.depart_label}・今天跟著林獻堂來到${p.name_zh}` }), 600);
  });

  // 獻在去哪
  const q = new Quiz(document.getElementById("quiz"), {
    quiz,
    byId,
    onGoPlace: (p) => {
      map.finish();
      map.flyToPlace(p.id);
      setTimeout(() => openPlace(p), 600);
    },
  });
  // 地名時光機
  const game = new NameGame(document.getElementById("game"), {
    data: names,
    byId,
    onShowPlace: (p) => {
      map.finish();
      panel.close();
      map.setActive(p.id);
      // 桌機：遊戲視窗在左，地點放右側；手機：視窗在下，地點放上方
      if (isMobile()) map.flyToPlaceAt(p.id, 4, 0.5, 0.18);
      else map.flyToPlaceAt(p.id, 4, 0.78, 0.5);
    },
    onGoPlace: (p) => {
      map.flyToPlace(p.id);
      setTimeout(() => openPlace(p), 600);
    },
  });
  document.getElementById("btn-game").addEventListener("click", () => {
    map.finish();
    game.open();
  });

  document.getElementById("btn-quiz").addEventListener("click", () => {
    map.finish();
    q.open();
  });

  const played = await runOpening(site);
  if (played) map.play();
  else map.drawFull();
}

init().catch((err) => {
  console.error(err);
  document.getElementById("map").innerHTML = '<p style="padding:2rem">資料載入失敗，請重新整理頁面。</p>';
});
