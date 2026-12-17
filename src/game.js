import { esc, sleep } from "./util.js";

const shuffle = (a) => {
  const b = [...a];
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

/**
 * 地名時光機：看〈環球遊記〉裡的寫法，猜今天的地名。
 * 題庫在 names.json，每輪隨機抽題；答題時背景地圖會飛到那個地方。
 */
export class NameGame {
  constructor(root, { data, byId, onShowPlace, onGoPlace }) {
    this.root = root;
    this.body = root.querySelector(".quiz__body");
    this.d = data;
    this.byId = byId;
    this.onShowPlace = onShowPlace || (() => {});
    this.onGoPlace = onGoPlace || (() => {});
    root.querySelector(".quiz__close").addEventListener("click", () => this.close());
    root.addEventListener("click", (e) => {
      if (e.target === root) this.close();
    });
    document.addEventListener("keydown", (e) => {
      if (root.hidden) return;
      if (e.key === "Escape") this.close();
      const n = Number(e.key);
      if (n >= 1 && n <= 4) this.body.querySelectorAll(".g-option:not([disabled])")[n - 1]?.click();
      if (e.key === "Enter") this.body.querySelector(".g-next")?.click();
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

  header() {
    return `<p class="q-kicker">${esc(this.d.subtitle)}</p><h2 class="q-title">${esc(this.d.title)}</h2>`;
  }

  renderIntro() {
    const sample = shuffle(this.d.items).slice(0, 3);
    this.body.innerHTML = `${this.header()}
      <p class="g-intro">${esc(this.d.intro)}</p>
      <p class="g-sample">${sample.map((x) => `<span>${esc(x.old)}</span>`).join("")}</p>
      <button class="btn btn--solid q-start" type="button">開始（${Math.min(this.d.rounds || 8, this.d.items.length)} 題）</button>`;
    this.body.querySelector(".q-start").addEventListener("click", () => this.start());
    this.body.querySelector(".q-start").focus();
  }

  start() {
    const n = Math.min(this.d.rounds || 8, this.d.items.length);
    this.deck = shuffle(this.d.items).slice(0, n);
    this.step = 0;
    this.right = 0;
    this.log = [];
    this.ask();
  }

  /** 選項：正解＋三個其他地名（優先挑同一國家的，比較有挑戰性） */
  options(item) {
    const others = this.d.items.filter((x) => x.modern !== item.modern);
    const same = shuffle(others.filter((x) => x.country === item.country));
    const rest = shuffle(others.filter((x) => x.country !== item.country));
    const picks = [];
    for (const x of [...same.slice(0, 2), ...rest]) {
      if (picks.length >= 3) break;
      if (!picks.includes(x.modern)) picks.push(x.modern);
    }
    return shuffle([item.modern, ...picks]);
  }

  ask() {
    const item = this.deck[this.step];
    const n = this.deck.length;
    const opts = this.options(item);
    this.body.innerHTML = `${this.header()}
      <div class="q-progress">${this.deck.map((_, i) => `<i class="${i < this.step ? (this.log[i] ? "on" : "miss") : ""}"></i>`).join("")}</div>
      <p class="q-count">第 ${this.step + 1} 題／共 ${n} 題　答對 ${this.right} 題</p>
      <p class="g-prompt">林獻堂寫的</p>
      <p class="g-old">${esc(item.old)}</p>
      <p class="g-prompt">今天叫做？</p>
      <div class="q-options g-options">${opts.map((o, i) => `<button class="q-option g-option" type="button" data-v="${esc(o)}"><span class="q-key">${i + 1}</span>${esc(o)}</button>`).join("")}</div>
      <button class="g-hint" type="button">提示：在哪一國？</button>
      <div class="g-feedback" aria-live="polite"></div>`;
    this.body.querySelector(".g-hint").addEventListener("click", (e) => {
      e.currentTarget.textContent = `提示：${item.country}`;
      e.currentTarget.disabled = true;
    });
    this.body.querySelectorAll(".g-option").forEach((b) => b.addEventListener("click", () => this.answer(item, b)));
    this.body.querySelector(".g-option")?.focus();
  }

  answer(item, btn) {
    const ok = btn.dataset.v === item.modern;
    this.log[this.step] = ok;
    if (ok) this.right++;
    this.body.querySelectorAll(".g-option").forEach((b) => {
      b.disabled = true;
      if (b.dataset.v === item.modern) b.classList.add("is-right");
      else if (b === btn) b.classList.add("is-wrong");
    });
    this.body.querySelector(".g-hint")?.remove();
    const last = this.step + 1 >= this.deck.length;
    this.body.querySelector(".g-feedback").innerHTML = `
      <p class="g-verdict ${ok ? "is-ok" : "is-no"}">${ok ? "答對了！" : "差一點！"}</p>
      <p class="g-fact">「${esc(item.old)}」就是今天的<strong>${esc(item.modern)}</strong>（${esc(item.en)}，${esc(item.country)}）。</p>
      <p class="g-src">出處：${esc(item.source)}</p>
      <button class="btn btn--solid g-next" type="button">${last ? "看成績" : "下一題 →"}</button>`;
    // 背景地圖飛到這個地方
    if (this.byId[item.place]) this.onShowPlace(this.byId[item.place]);
    const next = this.body.querySelector(".g-next");
    next.addEventListener("click", () => {
      this.step++;
      if (last) this.renderResult();
      else this.ask();
    });
    sleep(50).then(() => next.focus());
  }

  renderResult() {
    const n = this.deck.length;
    const rank = (this.d.ranks || []).find((r) => this.right >= r.min * (n / (this.d.rounds || n))) || { title: "", note: "" };
    this.body.innerHTML = `${this.header()}
      <p class="g-score"><strong>${this.right}</strong> / ${n}</p>
      ${rank.title ? `<p class="g-rank">你是<strong>${esc(rank.title)}</strong>。${esc(rank.note)}</p>` : ""}
      <ol class="g-review">${this.deck
        .map(
          (x, i) => `<li class="${this.log[i] ? "is-ok" : "is-no"}"><button type="button" data-place="${esc(x.place)}"><span class="g-review__old">${esc(x.old)}</span><span class="g-review__arrow">→</span><span>${esc(x.modern)}</span><em>${this.log[i] ? "○" : "×"}</em></button></li>`
        )
        .join("")}</ol>
      <p class="g-src">點地名可以看林獻堂在那裡的紀錄。</p>
      <div class="r-actions">
        <button class="btn btn--solid" type="button" data-act="again">再玩一次</button>
        <button class="btn btn--ghost" type="button" data-act="map">回到地圖</button>
      </div>`;
    this.body.querySelectorAll(".g-review button").forEach((b) =>
      b.addEventListener("click", () => {
        const p = this.byId[b.dataset.place];
        if (!p) return;
        this.close();
        this.onGoPlace(p);
      })
    );
    this.body.querySelector('[data-act="again"]').addEventListener("click", () => this.start());
    this.body.querySelector('[data-act="map"]').addEventListener("click", () => this.close());
    this.body.querySelector('[data-act="again"]').focus();
  }
}
