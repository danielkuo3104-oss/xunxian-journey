import { esc, formatCoord, reducedMotion, sleep } from "./util.js";

export class Quiz {
  constructor(root, { quiz, byId, onGoPlace }) {
    this.root = root;
    this.body = root.querySelector(".quiz__body");
    this.q = quiz;
    this.byId = byId;
    this.onGoPlace = onGoPlace;
    this.qById = Object.fromEntries(quiz.questions.map((x) => [x.id, x]));
    root.querySelector(".quiz__close").addEventListener("click", () => this.close());
    root.addEventListener("click", (e) => {
      if (e.target === root) this.close();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !root.hidden) this.close();
    });
  }

  open() {
    this.root.hidden = false;
    this.renderIntro();
  }

  close() {
    this.root.hidden = true;
  }

  header() {
    return `<p class="q-kicker">${esc(this.q.subtitle)}</p><h2 class="q-title">${esc(this.q.title)}</h2>`;
  }

  progress(step) {
    return `<div class="q-progress">${[0, 1, 2].map((i) => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>`;
  }

  renderIntro() {
    this.answers = {};
    this.body.innerHTML = `${this.header()}
      <p class="q-sub">${esc(this.q.intro)}</p>
      <button class="btn btn--solid q-start" type="button">開始</button>`;
    this.body.querySelector(".q-start").addEventListener("click", () => this.ask("q1", 0));
    this.body.querySelector(".q-start").focus();
  }

  ask(id, step) {
    const question = this.qById[id];
    this.body.innerHTML = `${this.header()}${this.progress(step)}
      <p class="q-question">${esc(question.text)}</p>
      <div class="q-options">${question.options.map((o, i) => `<button class="q-option" type="button" data-i="${i}">${esc(o.text)}</button>`).join("")}</div>`;
    this.body.querySelectorAll(".q-option").forEach((b) =>
      b.addEventListener("click", () => {
        const o = question.options[+b.dataset.i];
        if (step === 0) this.ask(o.next, 1);
        else if (step === 1) {
          this.answers.candidates = o.candidates.filter((c) => this.byId[c]);
          this.answers.reason = o.reason;
          this.ask("q3", 2);
        } else {
          this.answers.trait = o;
          this.draw();
        }
      })
    );
    this.body.querySelector(".q-option")?.focus();
  }

  async draw() {
    const cands = this.answers.candidates;
    const pick = cands[Math.floor(Math.random() * cands.length)];
    if (cands.length > 1 && !reducedMotion()) {
      this.body.innerHTML = `${this.header()}<div class="q-draw">旅途正在為你抽選……<br /><span class="spin"></span></div>`;
      const spin = this.body.querySelector(".spin");
      const seq = [];
      for (let i = 0; i < 10; i++) seq.push(cands[i % cands.length]);
      seq.push(pick);
      for (let i = 0; i < seq.length; i++) {
        spin.textContent = this.byId[seq[i]].name_zh;
        await sleep(90 + i * 18);
      }
      await sleep(350);
    }
    this.renderResult(pick);
  }

  renderResult(id) {
    const p = this.byId[id];
    const cands = this.answers.candidates;
    const t = this.answers.trait;
    const drawNote =
      cands.length > 1
        ? `在與你共鳴的 ${cands.length} 個地點（${cands.map((c) => this.byId[c].name_zh).join("、")}）中，旅途抽中了${p.name_zh}。`
        : `與你的回答最契合的，就是${p.name_zh}。`;
    const quote = p.featured_quote || p.quotes?.[0]?.text || "";
    this.body.innerHTML = `
      <p class="r-head">${esc(this.q.title)}・${esc(this.q.result_title)}</p>
      <h2 class="r-city">${esc(p.name_zh)}<small>${esc(p.name_en)}</small></h2>
      <p class="r-coord">你的世界座標　${formatCoord(p.lat, p.lng)}</p>
      <p class="r-why">因為${esc(this.answers.reason)}。百年前（${esc(p.date_label || "日期待查核")}），林獻堂也曾來到這${p.type === "sight" ? "處景點" : "座城市"}。</p>
      ${quote ? `<div class="quote"><blockquote>${esc(quote)}</blockquote><cite>林獻堂《環球遊記》（引文待對原文）</cite></div>` : ""}
      <p class="r-trait">你是<strong>${esc(t.trait)}</strong>。${esc(t.trait_note)}</p>
      <p class="r-draw-note">${esc(drawNote)}</p>
      <div class="r-actions">
        <button class="btn btn--solid" type="button" data-act="go">看林獻堂在這裡的紀錄</button>
        <button class="btn btn--ghost" type="button" data-act="again">再測一次</button>
        <button class="btn btn--ghost" type="button" data-act="map">回到地圖</button>
      </div>`;
    this.body.querySelector('[data-act="go"]').addEventListener("click", () => {
      this.close();
      this.onGoPlace(p);
    });
    this.body.querySelector('[data-act="again"]').addEventListener("click", () => this.renderIntro());
    this.body.querySelector('[data-act="map"]').addEventListener("click", () => this.close());
    this.body.querySelector('[data-act="go"]').focus();
  }
}
