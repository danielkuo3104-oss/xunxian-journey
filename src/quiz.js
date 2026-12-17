import { esc, formatCoord, reducedMotion, sleep, toast } from "./util.js";

const QUOTE_NOTE = { checked: "摘錄已對報紙原件", db: "已對資料庫全文・出處待補", unverified: "摘錄待對報紙原件" };

/** 兩點的大圓距離（公里） */
function km(a, b) {
  const r = (d) => (d * Math.PI) / 180;
  const h = Math.sin(r(b.lat - a.lat) / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(r(b.lng - a.lng) / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(h)));
}

/**
 * 獻在去哪：每題選項替地點加分（quiz.json 的 scores），總分最高的城市就是結果，同分時抽籤。
 * 題目、分數與每座城市的共鳴理由都在 quiz.json，不用改程式。
 */
export class Quiz {
  constructor(root, { quiz, byId, onGoPlace, origin = "keelung" }) {
    this.root = root;
    this.body = root.querySelector(".quiz__body");
    this.q = quiz;
    this.byId = byId;
    this.origin = byId[origin];
    this.onGoPlace = onGoPlace;
    root.querySelector(".quiz__close").addEventListener("click", () => this.close());
    root.addEventListener("click", (e) => {
      if (e.target === root) this.close();
    });
    document.addEventListener("keydown", (e) => {
      if (root.hidden) return;
      if (e.key === "Escape") this.close();
      // 作答時可用數字鍵 1–4 選答案
      const n = Number(e.key);
      if (n >= 1 && n <= 4) this.body.querySelectorAll(".q-option")[n - 1]?.click();
    });
  }

  open() {
    this.lastFocus = document.activeElement;
    this.root.hidden = false;
    this.renderIntro();
  }

  close() {
    this.root.hidden = true;
    this.lastFocus?.focus?.();
  }

  get questions() {
    return this.q.questions;
  }

  header() {
    return `<p class="q-kicker">${esc(this.q.subtitle)}</p><h2 class="q-title">${esc(this.q.title)}</h2>`;
  }

  progress(step) {
    const n = this.questions.length;
    return `<div class="q-progress" aria-label="第 ${step + 1} 題，共 ${n} 題">${this.questions.map((_, i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>`;
  }

  /** 可能測出的城市（有出現在任何選項分數裡的），依地點資料的順序排列 */
  cities() {
    const ids = new Set();
    for (const q of this.questions) for (const o of q.options) for (const id of Object.keys(o.scores || {})) if (this.byId[id]) ids.add(id);
    return Object.keys(this.byId).filter((id) => ids.has(id)).map((id) => this.byId[id]);
  }

  renderIntro() {
    this.picks = [];
    const cities = this.cities();
    this.body.innerHTML = `${this.header()}
      <p class="q-sub">${esc(this.q.intro)}</p>
      <div class="q-cities">
        <p>收錄的 ${cities.length} 座城市<small>點城市可先看林獻堂在那裡的紀錄</small></p>
        <ul>${cities.map((p) => `<li><button type="button" data-id="${esc(p.id)}"><strong>${esc(p.name_zh)}</strong><span>${esc(p.country)}</span></button></li>`).join("")}</ul>
      </div>
      <button class="btn btn--solid q-start" type="button">開始</button>`;
    this.body.querySelectorAll(".q-cities button").forEach((b) =>
      b.addEventListener("click", () => {
        this.close();
        this.onGoPlace(this.byId[b.dataset.id]);
      })
    );
    this.body.querySelector(".q-start").addEventListener("click", () => this.ask(0));
    this.body.querySelector(".q-start").focus();
  }

  ask(step) {
    const question = this.questions[step];
    const chosen = this.picks[step];
    this.body.innerHTML = `${this.header()}${this.progress(step)}
      <p class="q-count">第 ${step + 1} 題／共 ${this.questions.length} 題</p>
      <p class="q-question">${esc(question.text)}</p>
      <div class="q-options">${question.options
        .map((o, i) => `<button class="q-option${chosen === i ? " is-chosen" : ""}" type="button" data-i="${i}"><span class="q-key">${i + 1}</span>${esc(o.text)}</button>`)
        .join("")}</div>
      ${step > 0 ? `<button class="q-back" type="button">← 上一題</button>` : ""}`;
    this.body.querySelectorAll(".q-option").forEach((b) =>
      b.addEventListener("click", () => {
        this.picks[step] = +b.dataset.i;
        this.picks.length = step + 1;
        if (step + 1 < this.questions.length) this.ask(step + 1);
        else this.draw();
      })
    );
    this.body.querySelector(".q-back")?.addEventListener("click", () => this.ask(step - 1));
    (this.body.querySelector(".q-option.is-chosen") || this.body.querySelector(".q-option"))?.focus();
  }

  /** 加總分數，回傳依分數排序的地點 */
  score() {
    const total = {};
    this.picks.forEach((oi, qi) => {
      for (const [id, v] of Object.entries(this.questions[qi].options[oi].scores || {})) {
        if (this.byId[id]) total[id] = (total[id] || 0) + v;
      }
    });
    return Object.entries(total)
      .map(([id, v]) => ({ id, v, r: Math.random() }))
      .sort((a, b) => b.v - a.v || a.r - b.r);
  }

  async draw() {
    const ranked = this.score();
    const top = ranked.filter((x) => x.v === ranked[0].v).map((x) => x.id);
    const pick = ranked[0].id;
    if (!reducedMotion()) {
      // 同分時才是真的抽籤；不同分也播一小段轉動，作為揭曉的節奏
      const pool = top.length > 1 ? top : ranked.slice(0, 4).map((x) => x.id);
      this.body.innerHTML = `${this.header()}<div class="q-draw">${top.length > 1 ? `有 ${top.length} 座城市同分，旅途正在為你抽籤……` : "正在找出與你共鳴的城市……"}<br /><span class="spin"></span></div>`;
      const spin = this.body.querySelector(".spin");
      const seq = [];
      for (let i = 0; i < 10; i++) seq.push(pool[i % pool.length]);
      seq.push(pick);
      for (let i = 0; i < seq.length; i++) {
        spin.textContent = this.byId[seq[i]].name_zh;
        await sleep(80 + i * 16);
      }
      await sleep(350);
    }
    this.renderResult(pick, ranked, top.length);
  }

  /** 結果用的引文：優先用已對原文的 */
  quoteOf(p) {
    const qs = p.quotes || [];
    const featured = p.featured_quote && qs.find((q) => q.text.includes(p.featured_quote));
    const q = featured || qs.find((x) => x.status === "checked") || qs[0];
    if (!q) return null;
    const text = featured ? p.featured_quote : q.text.length > 70 ? `${q.text.slice(0, 68)}……` : q.text;
    return { text, source: q.source, status: q.status };
  }

  renderResult(id, ranked, tied) {
    const p = this.byId[id];
    const last = this.questions[this.questions.length - 1];
    const t = last.options[this.picks[this.picks.length - 1]] || {};
    const reason = this.q.profiles?.[id] || `你和${p.name_zh}很有共鳴`;
    const quote = this.quoteOf(p);
    const max = ranked[0].v || 1;
    const runners = ranked.filter((x) => x.id !== id).slice(0, 2);
    const dist = this.origin && id !== this.origin.id ? km(this.origin, p) : 0;
    const drawNote = tied > 1 ? `這次有 ${tied} 座城市同分，由旅途抽籤決定；再測一次可能抽到不同的城市。` : "";

    this.body.innerHTML = `
      <p class="r-head">${esc(this.q.title)}・${esc(this.q.result_title)}</p>
      <h2 class="r-city">${esc(p.name_zh)}<small>${esc(p.name_en)}</small></h2>
      <p class="r-coord">你的世界座標　${formatCoord(p.lat, p.lng)}${dist ? `<span>距離出發地基隆約 ${dist.toLocaleString("zh-TW")} 公里</span>` : ""}</p>
      <p class="r-why">${esc(reason)}。</p>
      <p class="r-when">百年前　<strong>${esc(p.date_label || "日期待查核")}</strong></p>
      ${quote ? `<div class="quote"><blockquote>${esc(quote.text)}</blockquote><cite>林獻堂〈環球遊記〉原文摘錄・${esc(QUOTE_NOTE[quote.status] || "")}<br />${esc(quote.source)}</cite></div>` : ""}
      ${t.trait ? `<p class="r-trait">你是<strong>${esc(t.trait)}</strong>。${esc(t.trait_note || "")}</p>` : ""}
      ${
        runners.length
          ? `<div class="r-also"><p>也與你共鳴</p>${runners
              .map(
                (x) => `<button type="button" class="r-also__item" data-id="${esc(x.id)}"><span>${esc(this.byId[x.id].name_zh)}</span><i style="width:${Math.round((x.v / max) * 100)}%"></i></button>`
              )
              .join("")}</div>`
          : ""
      }
      ${drawNote ? `<p class="r-draw-note">${esc(drawNote)}</p>` : ""}
      <div class="r-actions">
        <button class="btn btn--solid" type="button" data-act="go">看林獻堂在這裡的紀錄</button>
        <button class="btn btn--ghost" type="button" data-act="share">複製結果</button>
        <button class="btn btn--ghost" type="button" data-act="again">再測一次</button>
      </div>`;

    const go = (place) => {
      this.close();
      this.onGoPlace(place);
    };
    this.body.querySelector('[data-act="go"]').addEventListener("click", () => go(p));
    this.body.querySelectorAll(".r-also__item").forEach((b) => b.addEventListener("click", () => go(this.byId[b.dataset.id])));
    this.body.querySelector('[data-act="again"]').addEventListener("click", () => this.renderIntro());
    this.body.querySelector('[data-act="share"]').addEventListener("click", () => this.share(p, t));
    this.body.querySelector('[data-act="go"]').focus();
  }

  async share(p, t) {
    const text = [
      `我在《尋獻之旅》的「${this.q.title}」測出：與我共鳴的城市是${p.name_zh}（${formatCoord(p.lat, p.lng).replace("　", " ")}）`,
      t.trait ? `我是${t.trait}。` : "",
      `百年前，林獻堂也曾來到這裡。現在，換你出發：${this.q.share_url || location.origin}`,
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      toast("已複製結果，可以貼給朋友");
    } catch {
      toast("這個瀏覽器不能自動複製，請手動截圖分享");
    }
  }
}
