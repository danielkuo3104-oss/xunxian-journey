import { reducedMotion } from "./util.js";

const KEY = "xunxian_opening_seen";

/** 開場序幕：每個瀏覽工作階段播放一次，可跳過。回傳 Promise，結束時 resolve(true 表示有播放)。 */
export function runOpening(site) {
  return new Promise((resolve) => {
    const el = document.getElementById("opening");
    const params = new URLSearchParams(location.search);
    const force = params.has("opening");
    let seen = false;
    try {
      seen = sessionStorage.getItem(KEY) === "1";
    } catch {}
    if ((seen && !force) || params.has("skip")) return resolve(false);

    const [l1, l2] = el.querySelectorAll(".opening__line");
    l1.textContent = site.slogan_1;
    l2.textContent = site.slogan_2;
    el.hidden = false;
    const timers = [];
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      try {
        sessionStorage.setItem(KEY, "1");
      } catch {}
      el.classList.add("is-leaving");
      setTimeout(() => {
        el.hidden = true;
        el.classList.remove("is-leaving");
        resolve(true);
      }, reducedMotion() ? 0 : 1000);
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => {
      if (["Escape", " ", "Enter"].includes(e.key)) {
        e.preventDefault();
        finish();
      }
    };
    document.addEventListener("keydown", onKey);
    el.addEventListener("click", finish, { once: true });

    if (reducedMotion()) {
      l1.classList.add("is-on");
      l2.classList.add("is-on");
      timers.push(setTimeout(finish, 2200));
      return;
    }
    // 方案 A 靜默淡入：0.5 秒黑幕 → 第一句 → 停頓 → 第二句 → 淡出
    timers.push(setTimeout(() => l1.classList.add("is-on"), 500));
    timers.push(setTimeout(() => l2.classList.add("is-on"), 3300));
    timers.push(setTimeout(finish, 6000));
  });
}
