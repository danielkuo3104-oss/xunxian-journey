// 由 world-atlas（Natural Earth）產生地圖陸地資料：
//   public/data/land.json         1:50m，靜止時顯示的精細海岸線
//   public/data/land-coarse.json  1:110m，鏡頭移動時即時重繪用
// 處理跨換日線的多邊形，並移除南極洲。執行：node scripts/build-land.cjs
const fs = require("fs");
const { feature } = require("topojson-client");

function build(src, dest, digits) {
  const topo = require(src);
  const g = feature(topo, topo.objects.land);
  const round = ([x, y]) => [+x.toFixed(digits), +y.toFixed(digits)];
  const out = [];
  for (const f of g.features) {
    const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      const outer = poly[0];
      const xs = outer.map((p) => p[0]);
      const ys = outer.map((p) => p[1]);
      if (Math.max(...ys) < -55) continue; // 南極洲與周邊島嶼
      const wraps = Math.max(...xs) - Math.min(...xs) > 300;
      out.push(poly.map((ring) => ring.map(([x, y]) => round([wraps && x < -150 ? x + 360 : x, y]))));
    }
  }
  fs.writeFileSync(
    dest,
    JSON.stringify({ type: "FeatureCollection", features: out.map((coordinates) => ({ type: "Feature", properties: {}, geometry: { type: "Polygon", coordinates } })) })
  );
  console.log(dest, "polygons:", out.length);
}

build("world-atlas/land-50m.json", "public/data/land.json", 2);
build("world-atlas/land-110m.json", "public/data/land-coarse.json", 1);
