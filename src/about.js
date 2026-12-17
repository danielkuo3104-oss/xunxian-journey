import { esc } from "./util.js";

/** 「關於我們」小視窗：內容全部來自 site.json 的 about */
export function setupAbout(root, about) {
  if (!about) return { open() {} };
  const body = root.querySelector(".quiz__body");
  body.innerHTML = `
    <p class="q-kicker">尋獻之旅</p>
    <h2 class="q-title">${esc(about.title)}</h2>
    <section class="ab-sec">
      <h3>${esc(about.course_label)}</h3>
      <p class="ab-course">${esc(about.course)}</p>
      ${about.course_info ? `<p class="ab-muted">${esc(about.course_info)}</p>` : ""}
      <p>${esc(about.intro)}</p>
    </section>
    <section class="ab-sec">
      <h3>${esc(about.members_label)}</h3>
      <ul class="ab-members">${(about.members || []).map((m) => `<li><strong>${esc(m.name)}</strong>${m.role ? `<span>${esc(m.role)}</span>` : ""}</li>`).join("")}</ul>
    </section>
    <section class="ab-sec">
      <h3>${esc(about.sources_label)}</h3>
      <ul class="ab-sources">${(about.sources || []).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
    </section>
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
