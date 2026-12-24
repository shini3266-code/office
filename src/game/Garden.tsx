import { memo } from "react";
import type { Cat, Decor, Garden as GardenData } from "../data/types";
import { DECOR } from "../data/growth";
import { roomOf, TILE } from "./world";

// 한 글자가 한 픽셀이다. 점은 빈칸.
const COLORS: Record<string, string> = {
  k: "#4a2b3c", g: "#5dbb7f", d: "#2f8f65", b: "#b07a52", w: "#ffffff", y: "#ffd83d", u: "#8fd3f4", s: "#a8a2b3", p: "#ff8fc0",
};
const DECOR_ART: Record<Decor, { x: number; y: number; rows: string[] }> = {
  tree: { x: 5, y: 1, rows: ["...ggg...", "..ggggg..", ".ggpgggg.", "ggggggpgg", "gdggggdgg", ".gdgpgdg.", "...bbb...", "...bbb...", "..kbbbk.."] },
  bench: { x: 9, y: 2, rows: ["bbbbbbbbbbb", ".k.......k.", "bbbbbbbbbbb", "bbbbbbbbbbb", ".k.......k.", ".k.......k."] },
  pond: { x: 1, y: 8, rows: ["...sssssss...", ".ssuuuuuuuss.", "suuuwwuuuuuus", "suuuuuuugguus", "suuuuuuuguuus", ".ssuuuuuuuss.", "...sssssss..."] },
  light: { x: 1.4, y: 3.2, rows: ["k.....k.....k.....k.....k.....k.....k.....k", ".kk.kk.kk.kk.kk.kk.kk.kk.kk.kk.kk.kk.kk.kk.", "...y.....y.....y.....y.....y.....y.....y..."] },
};
const CAT_ROWS = ["a...a.....", "aa.aa....b", "akakab...b", "aapaab..ab", ".aaaaaaaab", ".aabaabaa.", ".aaaaaaaa.", ".a.a..a.a."];
const CAT_COLORS: Record<Exclude<Cat, "none">, [string, string]> = { cheese: ["#f6b04c", "#d9822b"], black: ["#4b4453", "#2f2a35"], calico: ["#fff6ea", "#e08a3c"] };

function Pixels({ rows, x, y, colors = COLORS, name }: { rows: string[]; x: number; y: number; colors?: Record<string, string>; name: string }) {
  const room = roomOf("partner");
  const w = rows[0].length;
  return (
    <svg className="garden" role="img" aria-label={name} viewBox={`0 0 ${w} ${rows.length}`} width={w * 5} height={rows.length * 5}
      style={{ left: (room.x + x) * TILE, top: (room.y + y) * TILE }}>
      {rows.flatMap((row, r) => [...row].map((c, i) => (c === "." ? null : <rect key={`${r}-${i}`} x={i} y={r} width="1.05" height="1.05" fill={colors[c]} />)))}
    </svg>
  );
}

/** 옥상 정원 방 안의 장식. 그림일 뿐이라 직원의 길을 막지 않는다. */
export default memo(function Garden({ garden: { cat, decor } }: { garden: GardenData }) {
  const room = roomOf("partner");
  return (
    <>
      <div className="garden-lawn" style={{ left: (room.x + 0.4) * TILE, top: (room.y + 7.6) * TILE, width: (room.w - 0.8) * TILE, height: 3 * TILE }} />
      {decor.map((d) => <Pixels key={d} name={DECOR[d]} {...DECOR_ART[d]} />)}
      {cat === "none" ? null : <Pixels name="고양이" x={7} y={8.2} rows={CAT_ROWS} colors={{ ...COLORS, a: CAT_COLORS[cat][0], b: CAT_COLORS[cat][1] }} />}
    </>
  );
});
