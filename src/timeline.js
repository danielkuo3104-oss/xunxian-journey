import { esc, formatDate, isMobile } from "./util.js";

const DAY = 86400000;
const toDay = (iso) => Date.UTC(...iso.split("-").map((n, i) => (i === 1 ? n - 1 : +n))) / DAY;

/** 從「1927 年 6 月 22 日…」這類文字取出年、月、日（日可能沒有） */
function parseLabel(text, fallbackYear) {
  const m = /(?:(\d{4}) 年 )?(\d{1,2}) 月(?: (\d{1,2}) ?[日–])?/.exec(text || "");
  if (!m) return null;
  return { y: m[1] ? +m[1] : fallbackYear, m: +m[2], d: m[3] ? +m[3] : null };
}

/**
 * 旅程時間軸：依 route.json 的旅行順序列出每一站。
 * 上方是依實際天數等比例的日期條，下方是可點的站點清單。
 */
export class Timeline {
  constructor(root, { route, byId, onPick, onPlayFrom, onHover, onToggle }) {
    this.root = root;
    this.route = route;
    this.byId = byId;
    this.onPick = onPick;
    this.onPlayFrom = onPlayFrom;
    this.onHover = onHover || (() => {});
    this.onToggle = onToggle || (() => {});
    this.current = -1;
    this.items = this.buildItems();
    this.render();

    root.querySelector(".timeline__close").addEventListener("click", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen && !document.querySelector(".panel.is-open")) this.close();
    });
  }

  /** 每一站的顯示日期、所屬月份與在日期條上的位置 */
  buildItems() {
    const tl = this.route.timeline || {};
    const start = toDay(tl.start || "1927-05-15");
    const end = toDay(tl.end || "1928-05-25");
    const visits = {};
    for (const s of this.route.stops) visits[s.place] = (visits[s.place] || 0) + 1;

    let year = +(tl.start || "1927").slice(0, 4);
    let lastDay = start;
    let lastMonth = null;
    return this.route.stops.map((s, i) => {
      const p = this.byId[s.place];
      const label = s.date_label || (visits[s.place] === 1 ? p.date_label : s.date ? formatDate(s.date) : "") || "日期待查核";
      let day = null;
      let ym = null;
      if (s.date) {
        day = toDay(s.date);
        ym = s.date.slice(0, 7);
      } else {
        const d = parseLabel(label, year);
        if (d) {
          ym = `${d.y}-${String(d.m).padStart(2, "0")}`;
          if (d.d) day = toDay(`${d.y}-${String(d.m).padStart(2, "0")}-${String(d.d).padStart(2, "0")}`);
        }
      }
      // 沒寫日期的站沿用前一站的月份與位置（只是排版用，不代表日期）
      if (day === null || day < lastDay) day = lastDay;
      if (!ym || ym < lastMonth) ym = lastMonth;
      lastDay = day;
      lastMonth = ym;
      year = +ym.slice(0, 4);
      const [yy, mm] = ym.split("-").map(Number);
      const short = s.date ? `${+s.date.slice(5, 7)}/${+s.date.slice(8, 10)}` : (() => {
        const d = parseLabel(label, year);
        // 推算的日期加「≈」，和原文有寫的日期區分
        if (label.includes("推算") && label.includes("之間")) return "推算";
        return d && d.d ? `${label.includes("推算") ? "≈" : ""}${d.m}/${d.d}` : "";
      })();
      return {
        i,
        stop: s,
        place: p,
        label,
        short,
        ym,
        monthText: `${yy} 年 ${mm} 月`,
        frac: Math.min(1, Math.max(0, (day - start) / (end - start))),
        visit: this.route.stops.slice(0, i + 1).filter((x) => x.place === s.place).length,
        visits: visits[s.place],
      };
    });
  }

  render() {
    const tl = this.route.timeline || {};
    const phases = this.route.phases || {};
    const startD = toDay(tl.start || "1927-05-15");
    const endD = toDay(tl.end || "1928-05-25");

    // 日期條上的各段（依每個階段第一站的位置切分）
    const bands = [];
    for (const it of this.items) {
      const ph = it.stop.phase;
      if (!bands.length || bands[bands.length - 1].phase !== ph) bands.push({ phase: ph, from: it.frac, first: it.i });
    }
    bands.forEach((b, k) => (b.to = k + 1 < bands.length ? bands[k + 1].from : 1));

    // 月份刻度
    const ticks = [];
    const s = new Date(tl.start || "1927-05-15");
    for (let y = s.getUTCFullYear(), m = s.getUTCMonth() + 1; ; m++) {
      if (m > 12) { m = 1; y++; }
      const d = toDay(`${y}-${String(m).padStart(2, "0")}-01`);
      if (d > endD) break;
      if (d >= startD) ticks.push({ frac: (d - startD) / (endD - startD), text: m === 1 ? `${y}` : `${m}月`, year: m === 1 });
    }

    let lastPhase = null;
    let lastMonth = null;
    const rows = this.items
      .map((it) => {
        let head = "";
        if (it.stop.phase !== lastPhase) {
          lastPhase = it.stop.phase;
          lastMonth = null;
          const ph = phases[lastPhase] || {};
          head += `<li class="tl-phase" data-phase="${esc(lastPhase)}"><strong>${esc(ph.label || lastPhase)}</strong><span>${esc(ph.sub || "")}</span></li>`;
        }
        if (it.ym !== lastMonth) {
          lastMonth = it.ym;
          head += `<li class="tl-month">${esc(it.monthText)}</li>`;
        }
        const p = it.place;
        const again = it.visits > 1 && it.visit > 1 ? `<span class="tl-again">第 ${it.visit} 次</span>` : "";
        const dash = it.stop.verified === false ? `<span class="tl-flag" title="這段路線的順序或日期待查核">待查核</span>` : "";
        return `${head}<li class="tl-item${p.has_panel ? " tl-item--full" : ""}" data-i="${it.i}">
          <button class="tl-go" type="button" data-i="${it.i}">
            <span class="tl-date">${esc(it.short || "—")}</span>
            <span class="tl-dot"></span>
            <span class="tl-text"><span class="tl-name">${esc(p.name_zh)}${again}${dash}</span><span class="tl-label">${esc(p.country || "")}・${esc(it.label)}</span></span>
          </button>
          <button class="tl-play" type="button" data-i="${it.i}" title="從這一站開始播放" aria-label="從${esc(p.name_zh)}開始播放">▶</button>
        </li>`;
      })
      .join("");

    this.root.querySelector(".timeline__body").innerHTML = `
      <div class="tl-head">
        <h2>${esc(tl.title || "旅程時間軸")}</h2>
        <p>${esc(tl.sub || "")}・共 ${this.items.length} 站</p>
      </div>
      <div class="tl-bar" role="group" aria-label="依日期等比例的旅程長條">
        <div class="tl-bar__track">
          ${bands.map((b) => `<button type="button" class="tl-band tl-band--${esc(b.phase)}" style="left:${(b.from * 100).toFixed(2)}%;width:${((b.to - b.from) * 100).toFixed(2)}%" data-i="${b.first}" title="${esc(phases[b.phase]?.label || b.phase)}"></button>`).join("")}
          <i class="tl-bar__now" hidden></i>
        </div>
        <div class="tl-bar__ticks">${ticks.map((t) => `<span class="${t.year ? "is-year" : ""}" style="left:${(t.frac * 100).toFixed(2)}%">${esc(t.text)}</span>`).join("")}</div>
        <div class="tl-bar__legend">${bands.map((b) => `<button type="button" data-i="${b.first}"><i class="tl-band--${esc(b.phase)}"></i>${esc(phases[b.phase]?.label || b.phase)}</button>`).join("")}</div>
      </div>
      <div class="tl-scroll">
        <ol class="tl-list">${rows}</ol>
        <p class="tl-foot">日期依〈環球遊記〉原文與研究整理；標「—」的站原文沒寫日期，標「推算」或「≈」的是依前後站推算的日期，標「待查核」的是順序或日期尚未確認的路段。</p>
      </div>`;

    const body = this.root.querySelector(".timeline__body");
    body.querySelectorAll(".tl-go").forEach((b) => {
      b.addEventListener("click", () => this.pick(+b.dataset.i));
      b.addEventListener("mouseenter", () => this.onHover(this.items[+b.dataset.i].place.id));
    });
    body.querySelectorAll(".tl-play").forEach((b) =>
      b.addEventListener("click", () => {
        const i = +b.dataset.i;
        if (isMobile()) this.close();
        this.onPlayFrom(i);
      })
    );
    body.querySelectorAll("[data-i].tl-band, .tl-bar__legend button").forEach((b) => b.addEventListener("click", () => this.scrollTo(+b.dataset.i, true)));
  }

  pick(i) {
    this.setCurrent(i, false);
    if (isMobile()) this.close();
    this.onPick(this.items[i].place, this.items[i]);
  }

  scrollTo(i, flash = false) {
    const row = this.root.querySelector(`.tl-item[data-i="${i}"]`);
    if (!row) return;
    const list = this.root.querySelector(".tl-scroll");
    const head = row.previousElementSibling?.classList.contains("tl-month") ? row.previousElementSibling : row;
    const top = (head.previousElementSibling?.classList.contains("tl-phase") ? head.previousElementSibling : head).offsetTop;
    list.scrollTo({ top: top - this.stickyOffset() - 4, behavior: "smooth" });
    if (flash) {
      row.classList.remove("is-flash");
      void row.offsetWidth;
      row.classList.add("is-flash");
    }
  }

  stickyOffset() {
    return 0;
  }

  /** 標出目前這一站（播放時跟著走） */
  setCurrent(i, follow = true) {
    this.current = i;
    this.root.querySelectorAll(".tl-item.is-current").forEach((el) => el.classList.remove("is-current"));
    this.root.querySelectorAll(".tl-item").forEach((el) => el.classList.toggle("is-past", +el.dataset.i < i));
    const row = this.root.querySelector(`.tl-item[data-i="${i}"]`);
    row?.classList.add("is-current");
    const now = this.root.querySelector(".tl-bar__now");
    if (now && this.items[i]) {
      now.hidden = false;
      now.style.left = `${(this.items[i].frac * 100).toFixed(2)}%`;
    }
    if (follow && this.isOpen && row) {
      const box = this.root.querySelector(".tl-scroll");
      const r = row.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      if (r.top < b.top + this.stickyOffset() + 20 || r.bottom > b.bottom - 20) box.scrollTo({ top: row.offsetTop - (box.clientHeight + this.stickyOffset()) / 2, behavior: "smooth" });
    }
  }

  clearCurrent() {
    this.current = -1;
    this.root.querySelectorAll(".tl-item").forEach((el) => el.classList.remove("is-current", "is-past"));
    const now = this.root.querySelector(".tl-bar__now");
    if (now) now.hidden = true;
  }

  toggle() {
    this.isOpen ? this.close() : this.open();
  }

  open() {
    this.isOpen = true;
    this.root.classList.add("is-open");
    this.root.setAttribute("aria-hidden", "false");
    document.body.classList.add("tl-open");
    this.onToggle(true);
    if (this.current >= 0) requestAnimationFrame(() => this.setCurrent(this.current));
  }

  close() {
    this.isOpen = false;
    this.root.classList.remove("is-open");
    this.root.setAttribute("aria-hidden", "true");
    document.body.classList.remove("tl-open");
    this.onToggle(false);
  }
}
