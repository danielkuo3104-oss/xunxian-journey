import "leaflet/dist/leaflet.css";
import "./styles/main.css";
import { TravelMap } from "./map.js";
import { Panel } from "./panel.js";
import { Quiz } from "./quiz.js";
import { runOpening } from "./opening.js";
import { toast, isMobile } from "./util.js";

const load = (name) => fetch(`data/${name}.json`).then((r) => r.json());

async function init() {
  const [site, places, route, quiz, land] = await Promise.all([load("site"), load("places"), load("route"), load("quiz"), load("land")]);
  const byId = Object.fromEntries(places.map((p) => [p.id, p]));

  // 文字內容由 site.json 提供
  document.querySelectorAll("[data-text]").forEach((el) => {
    const v = site[el.dataset.text];
    if (v) el.textContent = v;
  });

  const introCard = document.querySelector(".intro-card");
  if (isMobile()) introCard.classList.add("is-collapsed");

  const status = document.getElementById("player-status");
  const btnPlay = document.getElementById("btn-play");

  let map;
  const panel = new Panel(document.getElementById("panel"), {
    onClose: () => map.setActive(null),
  });

  const openPlace = (p, opts) => {
    map.setActive(p.id);
    panel.open(p, opts);
  };

  map = new TravelMap(document.getElementById("map"), {
    places,
    route,
    land,
    onSelect: (p) => openPlace(p),
    onStatus: (s) => {
      if (s.state === "playing") {
        btnPlay.textContent = "❚❚ 暫停";
        if (s.place) status.textContent = `${s.place.name_zh}　${s.date || ""}`;
        else if (s.phaseLabel) status.textContent = s.phaseLabel;
      } else if (s.state === "paused") {
        btnPlay.textContent = "▶ 繼續";
      } else if (s.state === "done") {
        btnPlay.textContent = "▶ 播放旅程";
        status.textContent = "旅程結束：1928 年 5 月抵達橫濱";
      }
    },
  });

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
    map.pause();
    map.flyToPlace(p.id);
    if (!isMobile()) toast(`${site.depart_toast}${p.name_zh}`);
    setTimeout(() => openPlace(p, { banner: `${site.depart_label}・今天跟著林獻堂來到${p.name_zh}` }), 600);
  });

  // 獻在去哪
  const q = new Quiz(document.getElementById("quiz"), {
    quiz,
    byId,
    onGoPlace: (p) => {
      map.pause();
      map.flyToPlace(p.id);
      setTimeout(() => openPlace(p), 600);
    },
  });
  document.getElementById("btn-quiz").addEventListener("click", () => {
    map.pause();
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
