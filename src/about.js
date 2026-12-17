import { esc } from "./util.js";

/** 「關於我們」小視窗：內容全部來自 site.json 的 about */
export function setupAbout(root, about) {
  if (!about) return { open() {} };
  const body = root.querySelector(".quiz__body");
  body.innerHTML = `
    <p class="q-kicker">尋獻之旅</p>
    <h2 class="q-title">${esc(about.title)}</h2>
    <p class="ab-intro">${esc(about.intro)}</p>
    ${(about.members || []).length ? `<section class="ab-sec"><h3>${esc(about.members_label || "組員")}</h3><p class="ab-names">${about.members.map((m) => `<span>${esc(typeof m === "string" ? m : m.name)}</span>`).join("")}</p></section>` : ""}
    ${about.course_note ? `<p class="ab-muted ab-course-note">${esc(about.course_note)}</p>` : ""}
    ${
      (about.sources || []).length
        ? `<section class="ab-sec"><h3>${esc(about.sources_label || "資料來源")}</h3><ul class="ab-sources">${about.sources.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></section>`
        : ""
    }
    <p class="ab-copy">${esc(about.copyright)}</p>`;
  let last;
  const open = () => {
    last = document.activeElement;
    root.hidden = false;
    root.querySelector(".quiz__close").focus();
  };
  const close = () => {
    root.hidden = true;
    last?.focus?.();
  };
  root.querySelector(".quiz__close").addEventListener("click", close);
  root.addEventListener("click", (e) => e.target === root && close());
  document.addEventListener("keydown", (e) => e.key === "Escape" && !root.hidden && close());
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-open-about]");
    if (!a) return;
    e.preventDefault();
    open();
  });
  return { open };
}
