import { useEffect, useRef, useState } from 'react';
import { getTerrainHeight } from '../world/noise';
import { buildRoadDefs } from '../world/roads';
import { MinimapEntity, WATER_LEVEL } from '../world/types';

interface MinimapProps {
  px: number;
  pz: number;
  heading: number;
  entities: MinimapEntity[];
}

// Precompute static coastline & road map canvas once at module load for crisp 60fps radar
let cachedMapCanvas: HTMLCanvasElement | null = null;
const MAP_WORLD_HALF = 1450;
const MAP_SIZE = 280;

function getStaticMapCanvas(): HTMLCanvasElement {
  if (cachedMapCanvas) return cachedMapCanvas;
  const c = document.createElement('canvas');
  c.width = MAP_SIZE;
  c.height = MAP_SIZE;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(MAP_SIZE, MAP_SIZE);

  for (let py = 0; py < MAP_SIZE; py++) {
    const wz = (py / MAP_SIZE) * (MAP_WORLD_HALF * 2) - MAP_WORLD_HALF;
    for (let px = 0; px < MAP_SIZE; px++) {
      const wx = (px / MAP_SIZE) * (MAP_WORLD_HALF * 2) - MAP_WORLD_HALF;
      const h = getTerrainHeight(wx, wz);
      const idx = (py * MAP_SIZE + px) * 4;
      if (h < WATER_LEVEL) {
        img.data[idx] = 17;
        img.data[idx + 1] = 43;
        img.data[idx + 2] = 68;
      } else if (h < WATER_LEVEL + 2.6 && wz > 30) {
        img.data[idx] = 140;
        img.data[idx + 1] = 122;
        img.data[idx + 2] = 88;
      } else if (h > 64) {
        img.data[idx] = 186;
        img.data[idx + 1] = 198;
        img.data[idx + 2] = 212;
      } else if (h > 34) {
        img.data[idx] = 86;
        img.data[idx + 1] = 84;
        img.data[idx + 2] = 79;
      } else if (wx > 290 && wz < 260) {
        img.data[idx] = 128;
        img.data[idx + 1] = 82;
        img.data[idx + 2] = 56;
      } else if (wx < -280) {
        img.data[idx] = 36;
        img.data[idx + 1] = 62;
        img.data[idx + 2] = 38;
      } else {
        img.data[idx] = 52;
        img.data[idx + 1] = 72;
        img.data[idx + 2] = 50;
      }
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Overlay real spline roads, bridges, raceway, and railway
  const roads = buildRoadDefs();
  for (const r of roads) {
    ctx.beginPath();
    r.samples.forEach((s, i) => {
      const sx = ((s.x + MAP_WORLD_HALF) / (MAP_WORLD_HALF * 2)) * MAP_SIZE;
      const sy = ((s.z + MAP_WORLD_HALF) / (MAP_WORLD_HALF * 2)) * MAP_SIZE;
      if (i === 0) ctx.moveTo(sx, sy);
      else ctx.lineTo(sx, sy);
    });
    if (r.isRail) {
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.72)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([3, 3]);
    } else if (r.id === 'grand_expressway') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 2.0;
      ctx.setLineDash([]);
    } else if (r.id === 'raceway_oval') {
      ctx.strokeStyle = 'rgba(248, 113, 113, 0.92)';
      ctx.lineWidth = 1.9;
      ctx.setLineDash([]);
    } else {
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([]);
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  cachedMapCanvas = c;
  return c;
}

export function Minimap({ px, pz, heading, entities }: MinimapProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyN') {
        setExpanded((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, 8);
    ctx.clip();

    const base = getStaticMapCanvas();
    const zoom = expanded ? 0.74 : 2.35;
    const centerX = expanded ? 80 : px;
    const centerZ = expanded ? 40 : pz;
    const mapPx = ((centerX + MAP_WORLD_HALF) / (MAP_WORLD_HALF * 2)) * MAP_SIZE;
    const mapPy = ((centerZ + MAP_WORLD_HALF) / (MAP_WORLD_HALF * 2)) * MAP_SIZE;

    ctx.fillStyle = '#0e2236';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(base, w / 2 - mapPx * zoom, h / 2 - mapPy * zoom, MAP_SIZE * zoom, MAP_SIZE * zoom);

    const toScreen = (ex: number, ez: number) => ({
      sx: w / 2 + ((ex - centerX) / (MAP_WORLD_HALF * 2)) * MAP_SIZE * zoom,
      sy: h / 2 + ((ez - centerZ) / (MAP_WORLD_HALF * 2)) * MAP_SIZE * zoom,
    });

    for (const e of entities) {
      const { sx, sy } = toScreen(e.x, e.z);
      if (sx < -6 || sx > w + 6 || sy < -6 || sy > h + 6) continue;
      if (e.type === 'mission') {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.arc(sx, sy, 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fef3c7';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      } else if (e.type === 'police') {
        ctx.fillStyle = '#3b82f6';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      } else if (e.type === 'property') {
        ctx.fillStyle = '#fbbf24';
        ctx.fillRect(sx - 2.6, sy - 2.6, 5.2, 5.2);
      } else if (e.type === 'train') {
        ctx.fillStyle = '#f97316';
        ctx.fillRect(sx - 3, sy - 3, 6, 6);
      } else if (e.type === 'ramp') {
        ctx.fillStyle = '#f59e0b';
        ctx.beginPath();
        ctx.moveTo(sx, sy - 3);
        ctx.lineTo(sx + 3, sy + 2.5);
        ctx.lineTo(sx - 3, sy + 2.5);
        ctx.closePath();
        ctx.fill();
      } else if (e.type === 'speedtrap') {
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(sx - 2, sy - 2, 4, 4);
      } else if (e.type === 'helipad') {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.arc(sx, sy, expanded ? 3.8 : 4.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.1;
        ctx.stroke();
        if (!expanded) {
          ctx.fillStyle = '#e0f2fe';
          ctx.font = 'bold 7px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('H', sx, sy + 0.5);
        }
      } else if (!expanded) {
        ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
        ctx.beginPath();
        ctx.arc(sx, sy, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (expanded) {
      const labels: Array<[string, number, number]> = [
        ['ALPINE', -160, -760],
        ['TIMBERLINE', -680, -560],
        ['CRATER LAKE', -680, -180],
        ['CANYON', 780, -290],
        ['DOWNTOWN', 0, -20],
        ['RACEWAY', 680, 420],
        ['PORT VERDE', 420, 860],
        ['SUNSET IS.', -740, 740],
        ['ATOLL', 80, 1130],
      ];
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const [text, lx, lz] of labels) {
        const pt = toScreen(lx, lz);
        ctx.fillStyle = 'rgba(11, 16, 26, 0.72)';
        ctx.fillText(text, pt.sx + 0.8, pt.sy + 0.8);
        ctx.fillStyle = 'rgba(241, 245, 249, 0.88)';
        ctx.fillText(text, pt.sx, pt.sy);
      }
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.font = '600 8px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('WORLD MAP · N', w - 8, 12);
    }

    // Player chevron arrow
    const pPt = toScreen(px, pz);
    ctx.translate(pPt.sx, pPt.sy);
    ctx.rotate(-heading + Math.PI);
    ctx.fillStyle = '#f59e0b';
    ctx.strokeStyle = '#0b1019';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.5, 4.5);
    ctx.lineTo(0, 2.2);
    ctx.lineTo(-4.5, 4.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }, [px, pz, heading, entities, expanded]);

  return (
    <button
      type="button"
      tabIndex={-1}
      onClick={(e) => {
        e.currentTarget.blur();
        setExpanded((prev) => !prev);
      }}
      title="Click or press N to toggle full map view"
      className="pointer-events-auto cursor-pointer block rounded-lg overflow-hidden border border-white/15 shadow-lg"
    >
      <canvas
        ref={canvasRef}
        width={expanded ? 280 : 176}
        height={expanded ? 210 : 128}
        className="block"
        aria-label="Radar minimap"
      />
    </button>
  );
}
