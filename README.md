# 尋獻之旅｜林獻堂的環球紀行

課堂展示用的初代概念板：以互動世界地圖探索林獻堂 1927–1928 年的環球旅行與《環球遊記》史料。

- **獻在出發**：隨機帶你到一個有完整介紹的地點。
- **獻在去哪｜你的世界座標**：三題旅行偏好測驗，找出與你共鳴的城市。
- 首次進入會播放黑底白字開場（每次瀏覽只播一次）。網址加 `?opening` 可強制重播開場，加 `?skip` 可跳過。
- 路線動畫全程約 50 秒；網址加 `?speed=2` 可加快一倍（可與其他參數合用，例如 `?opening&speed=2`）。

## 不用寫程式就能改的地方

所有內容都在 `public/data/`，改完推上 GitHub，Vercel 會自動重新部署。

| 檔案 | 內容 |
| --- | --- |
| `site.json` | 網站名稱、主標語、簡介、頁尾文字 |
| `places.json` | 每個地點的名稱、座標、日期、摘要、引文、照片、報紙影像、Google 地圖連結、查核狀態 |
| `route.json` | 實際旅行順序（不是報紙連載順序）；`verified: false` 的路段會畫成虛線 |
| `quiz.json` | 「獻在去哪」的題目、選項與對應城市 |

### 補照片或報紙截圖

1. 把圖片放進 `public/images/`，檔名建議：`1928-03-04_臺灣民報_第198號_第7版_整版.png`。
2. 在 `places.json` 對應地點的 `images`、`newspaper` 或 `modern` 裡，把 `"file": ""` 改成檔名，例如 `"file": "1928-03-04_臺灣民報_第198號_第7版_整版.png"`。
3. `file` 留空時，網站會自動顯示「照片待補」框。

### 查核狀態

`verification_status` 可填：`confirmed`（已有研究依據）、`partial`（部分待查核）、`unverified`（待查核）。引文的 `status` 填 `unverified` 時會顯示「引文待對原文」。

### 新增地點

在 `places.json` 加一筆資料。`has_panel: true` 會顯示完整介紹，並加入「獻在出發」的抽選範圍；要讓它出現在路線上，再到 `route.json` 依旅行順序插入。

## 換風格

顏色、字體、間距都在 `src/styles/tokens.css`。

## 開發

```bash
npm install
npm run dev      # 本機預覽
npm run build    # 輸出到 dist/，可整包複製當離線備援
```

部署：Vercel 匯入此儲存庫即可（Framework 選 Vite，Build Command `npm run build`，Output `dist`）。

## 資料來源

- 地圖：Natural Earth（公有領域），經 world-atlas 轉換；`node scripts/build-land.cjs` 可重新產生 1:50m（靜止時）與 1:110m（鏡頭移動時）兩份陸地資料。
- 史料內容整理自本組報告、講稿，以及許雪姬、陳岫傑等研究；標示「待查核」者尚未回到原件確認。
