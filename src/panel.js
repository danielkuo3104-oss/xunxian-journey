import { esc, STATUS_LABEL } from "./util.js";

const QUOTE_BADGE = {
  unverified: '<span class="badge badge--unverified">摘錄待對報紙原件</span>',
  db: '<span class="badge badge--partial">已對資料庫全文・出處待補</span>',
  checked: '<span class="badge badge--confirmed">摘錄已對報紙原件</span>',
};

function badge(status) {
  if (!status) return "";
  return `<span class="badge badge--${esc(status)}">${esc(STATUS_LABEL[status] || status)}</span>`;
}

function figure(img, { paper = false } = {}) {
  if (img.file) {
    return `<figure class="fig">
      <img src="${esc(img.file.startsWith("http") ? img.file : `images/${img.file}`)}" alt="${esc(img.caption)}" loading="lazy" />
      <figcaption>${esc(img.caption)}<span class="src">${esc(img.source || "")}</span></figcaption>
    </figure>`;
  }
  return `<figure class="fig">
    <div class="ph${paper ? " ph--paper" : ""}">
      <strong>${paper ? "報紙影像待補" : "照片待補"}</strong>
      <span>${esc(img.caption)}</span>
    </div>
    ${img.source ? `<figcaption><span class="src">${esc(img.source)}</span></figcaption>` : ""}
  </figure>`;
}

function quoteBlock(q) {
  return `<div class="quote">
    <span class="tag">${esc(q.label || "原文摘錄")}</span>${QUOTE_BADGE[q.status] || ""}
    <blockquote>${esc(q.text)}</blockquote>
    ${q.plain ? `<p class="plain"><span class="tag tag--plain">白話</span>${esc(q.plain)}</p>` : ""}
    <cite>出處：${esc(q.source)}</cite>
  </div>`;
}

export function renderPanel(p, { banner = "" } = {}) {
  const head = `
    ${banner ? `<p class="p-depart">${esc(banner)}</p>` : ""}
    <p class="p-meta">${esc(p.country)}${p.type === "sight" ? "・景點" : p.type === "country" ? "・國家" : ""}</p>
    <h2 class="p-title">${esc(p.name_zh)}<small>${esc(p.name_en || "")}</small></h2>
    ${p.name_period && p.name_period !== p.name_zh ? `<p class="p-meta">遊記用字：${esc(p.name_period)}</p>` : ""}
    <p class="p-date">${esc(p.date_label || "日期待查核")}</p>
    ${badge(p.verification_status)}`;

  if (!p.has_panel) {
    return `${head}
      ${p.summary ? `<section class="p-section"><p>${esc(p.summary)}</p></section>` : ""}
      ${(p.images || []).some((i) => i.file) ? `<section class="p-section"><h3>歷史影像</h3>${p.images.filter((i) => i.file).map((i) => figure(i)).join("")}</section>` : ""}
      ${(p.newspaper || []).some((i) => i.file) ? `<section class="p-section"><h3>報紙原件</h3>${p.newspaper.filter((i) => i.file).map((i) => figure(i, { paper: true })).join("")}</section>` : ""}
      <section class="p-section"><div class="ph" style="aspect-ratio:auto;min-height:90px"><strong>內容整理中</strong><span>這個地點目前只有旅行節點資料</span></div></section>
      ${p.notes ? `<p class="p-notes">備註：${esc(p.notes)}</p>` : ""}`;
  }

  const images = (p.images || []).filter((i) => i.file);
  const papers = p.newspaper || [];

  return `${head}
    <section class="p-section">
      <h3>旅行紀錄</h3>
      <p>${esc(p.summary)}</p>
    </section>

    ${(p.quotes || []).length ? `<section class="p-section"><h3>林獻堂的文字</h3><p class="p-excerpt-note">以下為〈環球遊記〉原文的摘錄，不是全文；「……」表示中間有省略。</p>${p.quotes.map(quoteBlock).join("")}</section>` : ""}

    ${p.context ? `<section class="p-section"><p><span class="tag tag--context">背景</span>${esc(p.context)}</p></section>` : ""}
    ${p.analysis ? `<section class="p-section"><p><span class="tag tag--analysis">分析</span>${esc(p.analysis)}</p></section>` : ""}

    ${images.length ? `<section class="p-section"><h3>歷史影像</h3>${images.map((i) => figure(i)).join("")}</section>` : ""}

    <section class="p-section">
      <h3>報紙原件</h3>
      ${papers.length ? papers.map((i) => figure(i, { paper: true })).join("") : figure({ caption: "〈環球遊記〉相關刊載", source: "期號待查核" }, { paper: true })}
    </section>

    ${p.maps_url ? `<section class="p-section"><a class="maps-link" href="${esc(p.maps_url)}" target="_blank" rel="noopener">📍 ${esc(p.maps_label || "在 Google 地圖查看今日景點")} ↗</a></section>` : ""}

    ${p.notes ? `<p class="p-notes">備註：${esc(p.notes)}</p>` : ""}`;
}

export class Panel {
  constructor(el, { onClose }) {
    this.el = el;
    this.body = el.querySelector(".panel__body");
    this.onClose = onClose;
    el.querySelector(".panel__close").addEventListener("click", () => this.close());
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.isOpen) this.close();
    });
  }
  open(place, opts) {
    this.body.innerHTML = renderPanel(place, opts);
    this.el.scrollTop = 0;
    this.el.classList.add("is-open");
    this.el.setAttribute("aria-hidden", "false");
    this.isOpen = true;
  }
  close() {
    this.el.classList.remove("is-open");
    this.el.setAttribute("aria-hidden", "true");
    this.isOpen = false;
    this.onClose?.();
  }
}
