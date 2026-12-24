// 건물 단계별 픽셀 그림. 층수와 너비만 다르고 같은 방식으로 그린다.
const SHAPES = [
  { floors: 1, columns: 2, wall: "#ffd1e5", name: "원룸" },
  { floors: 2, columns: 3, wall: "#fff3b0", name: "사무실" },
  { floors: 4, columns: 4, wall: "#b8f0dd", name: "한 층" },
  { floors: 6, columns: 5, wall: "#c9b8ff", name: "사옥" },
];
const INK = "#4a2b3c";

export default function Building({ level }: { level: number }) {
  const { floors, columns, wall, name } = SHAPES[level];
  const w = columns * 8 + 4;
  const h = floors * 9 + 3;
  const x = (52 - w) / 2;
  const top = 68 - h;
  return (
    <svg className="building" viewBox="0 0 52 72" role="img" aria-label={`건물: ${name}`} shapeRendering="crispEdges">
      <rect x="0" y="68" width="52" height="4" fill="#ffb9d9" />
      {level === 3 ? <><rect x="26" y={top - 9} width="1" height="9" fill={INK} /><rect x="27" y={top - 9} width="6" height="4" fill="#ff5fa8" /></> : null}
      {level === 0 ? <><rect x={x + 4} y={top - 6} width={w - 8} height="3" fill={INK} /><rect x={x + 1} y={top - 3} width={w - 2} height="3" fill="#ff5fa8" /></>
        : <rect x={x - 1} y={top - 2} width={w + 2} height="2" fill="#ff5fa8" />}
      <rect x={x} y={top} width={w} height={h} fill={INK} />
      <rect x={x + 1} y={top + 1} width={w - 2} height={h - 1} fill={wall} />
      {Array.from({ length: floors * columns }, (_, i) => {
        const col = i % columns;
        const floor = Math.floor(i / columns);
        const door = floor === floors - 1 && col === Math.floor(columns / 2);
        return <rect key={i} x={x + 3 + col * 8} y={top + 3 + floor * 9} width={door ? 6 : 5} height={door ? 9 : 5} fill={door ? INK : "#ffffff"} />;
      })}
    </svg>
  );
}
