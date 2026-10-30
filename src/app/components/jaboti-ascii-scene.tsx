"use client";

import { useEffect, useRef } from "react";

// Original top-view jaboti: domed, plated shell, short legs, head and tail.
// Four text layers retain the complete static artwork in server-rendered HTML.
const columns = 76;
const rows = 34;
const plates = [
  [34, 17],
  [24, 11],
  [24, 23],
  [44, 11],
  [44, 23],
  [34, 5],
  [34, 29],
  [14, 17],
  [54, 17],
];
function ellipse(
  x: number,
  y: number,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
) {
  return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
}
const artwork = Array.from({ length: rows }, (_, y) => {
  const cells = Array.from({ length: columns }, (_, x) => {
    const shell = ellipse(x, y, 34, 17, 21, 11);
    const head = ellipse(x, y, 61, 17, 6, 3.6);
    const leg = [
      [22, 5],
      [46, 6],
      [22, 29],
      [46, 28],
    ].some(([cx = 0, cy = 0]) => ellipse(x, y, cx, cy, 4.5, 3.2) < 1);
    const tail = x > 6 && x < 16 && Math.abs(y - 17) < (x - 6) / 5;
    if (shell > 1 && head > 1 && !leg && !tail) return { char: " ", shade: 0 };
    const distances = plates
      .map(([cx = 0, cy = 0]) => Math.hypot((x - cx) * 0.8, y - cy))
      .sort((a, b) => a - b);
    const seam =
      shell < 0.9 && (distances[1] ?? 0) - (distances[0] ?? 0) < 0.65;
    const light = Math.max(0, 1 - ellipse(x, y, 30, 12, 28, 20));
    const shade =
      shell > 1
        ? head < 1
          ? 2
          : leg
            ? 1
            : 0
        : seam || shell > 0.88
          ? 0
          : Math.min(3, Math.floor(light * 4));
    const chars = seam ? ".:·" : "·:+*#%";
    const char =
      head < 1 && x === 63 && (y === 15 || y === 19)
        ? "●"
        : chars[(x * 7 + y * 11) % chars.length];
    return { char, shade };
  });
  return Array.from({ length: 4 }, (_, shade) =>
    cells.map((cell) => (cell.shade === shade ? cell.char : " ")).join(""),
  );
});

export function JabotiAsciiScene({ className = "" }: { className?: string }) {
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    let visible = false;
    const update = () => {
      element.dataset.playing = String(visible && !document.hidden);
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = Boolean(entry?.isIntersecting);
      update();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return (
    <div
      ref={scene}
      className={`jaboti-scene ${className}`}
      aria-hidden="true"
      data-playing="false"
    >
      <div className="jaboti-aura" />
      <svg
        viewBox="0 0 570 340"
        className="jaboti-ascii"
        focusable="false"
        fill="currentColor"
      >
        <g transform="rotate(-12 285 170)" className="jaboti-figure">
          {artwork.flatMap((layers, y) =>
            layers.map((line, shade) => (
              <text
                key={`${y}:${shade}`}
                x="0"
                y={y * 9 + 28}
                xmlSpace="preserve"
                className={`ascii-shade-${shade}`}
              >
                {line}
              </text>
            )),
          )}
        </g>
      </svg>
      <span className="scene-coordinate">JBT / 01</span>
    </div>
  );
}
