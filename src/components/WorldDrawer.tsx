import { useState } from 'react';
import { X, Compass, Car, Home, Flag, Save } from 'lucide-react';
import {
  GraphicsQuality,
  HudSnapshot,
  MISSIONS,
  PAINT_SWATCHES,
  PROPERTIES,
  VEHICLE_CATALOG,
  WeatherMode,
  WorldSettings,
} from '../world/types';

type Tab = 'world' | 'garage' | 'properties' | 'missions' | 'save';

interface WorldDrawerProps {
  open: boolean;
  onClose: () => void;
  hud: HudSnapshot;
  settings: WorldSettings;
  onUpdateSettings: (partial: Partial<WorldSettings>) => void;
  onSpawnVehicle: (id: string) => void;
  onApplyPaint: (hex: string) => void;
  onRepairVehicle: () => void;
  onBuyProperty: (id: string) => void;
  onStartMission: (id: string) => void;
  onLaunchRooftopChallenge: () => void;
  onTeleport: (x: number, z: number, facingYaw?: number) => void;
  onSave: () => void;
  onLoad: () => void;
}

const TELEPORTS: Array<{ label: string; x: number; z: number; yaw?: number }> = [
  { label: 'Downtown', x: 0, z: 28, yaw: 0 },
  { label: 'Ferris Pier', x: -55, z: 134, yaw: Math.PI },
  { label: 'Harbor', x: -144, z: 182, yaw: 0.45 },
  { label: 'Speedway', x: 616, z: 342, yaw: -Math.PI / 2 },
  { label: 'Redrock Canyon', x: 718, z: -210, yaw: -1.1 },
  { label: 'Airfield', x: 222, z: 66, yaw: -Math.PI / 2 },
  { label: 'Alpine Village', x: -180, z: -642, yaw: 0 },
  { label: 'Timberline Lake', x: -665, z: -512, yaw: 2.3 },
  { label: 'Port Verde', x: 420, z: 810, yaw: Math.PI },
  { label: 'Sunset Island', x: -740, z: 675, yaw: 0 },
  { label: 'Westshore', x: -780, z: 240, yaw: Math.PI / 2 },
  { label: 'Beacon Island', x: -240, z: 235, yaw: 0.8 },
];

export function WorldDrawer({
  open,
  onClose,
  hud,
  settings,
  onUpdateSettings,
  onSpawnVehicle,
  onApplyPaint,
  onRepairVehicle,
  onBuyProperty,
  onStartMission,
  onLaunchRooftopChallenge,
  onTeleport,
  onSave,
  onLoad,
}: WorldDrawerProps) {
  const [tab, setTab] = useState<Tab>('world');
  if (!open) return null;

  const tabs: Array<{ id: Tab; label: string; icon: typeof Compass }> = [
    { id: 'world', label: 'World', icon: Compass },
    { id: 'garage', label: 'Garage', icon: Car },
    { id: 'properties', label: 'Estate', icon: Home },
    { id: 'missions', label: 'Missions', icon: Flag },
    { id: 'save', label: 'Save', icon: Save },
  ];

  const fmtTime = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-end p-4 pointer-events-none">
      <div
        className="pointer-events-auto w-full max-w-md max-h-[88vh] flex flex-col rounded-xl border border-white/15 shadow-2xl overflow-hidden text-slate-100"
        style={{ backgroundColor: 'rgba(11, 16, 26, 0.94)' }}
        role="dialog"
        aria-label="Solstice Coast World Systems"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
          <div>
            <h2 className="font-display text-lg font-semibold tracking-tight text-white">
              Solstice Coast
            </h2>
            <p className="text-xs text-slate-400 tabular-nums">
              {hud.district} · ${hud.cash.toLocaleString()} · {hud.chunksLoaded} chunks
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close menu"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented tabs */}
        <div className="flex gap-1 p-2 border-b border-white/10 bg-black/25">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  active ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
          {tab === 'world' && (
            <>
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-300">Time of Day</span>
                  <span className="text-xs font-medium text-amber-400 tabular-nums">
                    {fmtTime(settings.timeOfDay)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={23.9}
                  step={0.1}
                  value={settings.timeOfDay}
                  onChange={(e) => onUpdateSettings({ timeOfDay: Number(e.target.value), autoCycleTime: false })}
                  className="world-slider"
                />
                <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.autoCycleTime}
                    onChange={(e) => onUpdateSettings({ autoCycleTime: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Auto day-night cycle
                </label>
              </section>

              <section className="space-y-2">
                <span className="text-xs font-medium text-slate-300 block">Weather & Atmosphere</span>
                <div className="grid grid-cols-5 gap-1.5">
                  {(['clear', 'sunset', 'overcast', 'storm', 'night'] as WeatherMode[]).map((w) => (
                    <button
                      key={w}
                      onClick={() => onUpdateSettings({ weather: w })}
                      className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                        settings.weather === w
                          ? 'bg-amber-500 text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {w}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Wind Shader Strength</span>
                    <span className="text-slate-400 tabular-nums">{settings.windStrength.toFixed(1)}x</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.1}
                    value={settings.windStrength}
                    onChange={(e) => onUpdateSettings({ windStrength: Number(e.target.value) })}
                    className="world-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Ocean Wave Amplitude</span>
                    <span className="text-slate-400 tabular-nums">{settings.waveHeight.toFixed(1)}m</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={2.4}
                    step={0.1}
                    value={settings.waveHeight}
                    onChange={(e) => onUpdateSettings({ waveHeight: Number(e.target.value) })}
                    className="world-slider"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-slate-300">Chunk Stream Radius</span>
                    <span className="text-slate-400 tabular-nums">{settings.streamRadius} chunks</span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={6}
                    step={1}
                    value={settings.streamRadius}
                    onChange={(e) => onUpdateSettings({ streamRadius: Number(e.target.value) })}
                    className="world-slider"
                  />
                </div>
              </section>

              <section className="space-y-2">
                <span className="text-xs font-medium text-slate-300 block">Graphics Scalability</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map((q) => (
                    <button
                      key={q}
                      onClick={() => onUpdateSettings({ quality: q })}
                      className={`py-1.5 rounded-md text-xs font-medium capitalize transition-colors cursor-pointer ${
                        settings.quality === q
                          ? 'bg-white text-slate-950'
                          : 'bg-white/5 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {q}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-400 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={settings.ikDebug}
                    onChange={(e) => onUpdateSettings({ ikDebug: e.target.checked })}
                    className="accent-amber-500"
                  />
                  Show 2-bone IK foot targets
                </label>
              </section>

              <section className="space-y-2 pt-2 border-t border-white/10">
                <span className="text-xs font-medium text-slate-300 block">Fast Travel</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {TELEPORTS.map((tp) => (
                    <button
                      key={tp.label}
                      onClick={() => {
                        onTeleport(tp.x, tp.z, tp.yaw);
                        onClose();
                      }}
                      className="py-1.5 px-2 rounded-md text-xs bg-white/5 hover:bg-white/15 text-slate-200 transition-colors cursor-pointer"
                    >
                      {tp.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="pt-2 border-t border-white/10 text-xs text-slate-400 space-y-1">
                <div className="text-slate-300 font-medium">Active World Telemetry</div>
                <div className="flex justify-between tabular-nums">
                  <span>Biome</span>
                  <span className="text-slate-200 capitalize">{hud.biome}</span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span>IK Foot Grounding (L / R)</span>
                  <span className="text-slate-200">
                    {hud.ikLeftFootY.toFixed(2)}m / {hud.ikRightFootY.toFixed(2)}m
                  </span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span>Streamed Chunks</span>
                  <span className="text-slate-200">{hud.chunksLoaded}</span>
                </div>
                <div className="flex justify-between tabular-nums">
                  <span>Stashes Collected</span>
                  <span className="text-slate-200">
                    {hud.collectedStashes} / {hud.totalStashes}
                  </span>
                </div>
              </section>
            </>
          )}

          {tab === 'garage' && (
            <div className="space-y-4">
              <div>
                <div className="text-xs font-medium text-slate-300 mb-2">Custom Paint Finish</div>
                <div className="flex items-center gap-2">
                  {PAINT_SWATCHES.map((s) => (
                    <button
                      key={s.hex}
                      onClick={() => onApplyPaint(s.hex)}
                      title={s.name}
                      aria-label={`Paint ${s.name}`}
                      className={`w-8 h-8 rounded-full border-2 transition-transform hover:scale-105 cursor-pointer ${
                        hud.selectedPaint === s.hex ? 'border-amber-400 scale-110' : 'border-white/25'
                      }`}
                      style={{ backgroundColor: s.hex }}
                    />
                  ))}
                  {hud.inVehicle && (
                    <button
                      onClick={onRepairVehicle}
                      className="ml-auto px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/20 text-xs font-medium cursor-pointer"
                    >
                      Repair $250
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-white/10">
                {VEHICLE_CATALOG.map((v) => {
                  const owned = hud.ownedVehicles.includes(v.id);
                  return (
                    <div key={v.id} className="py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">{v.name}</div>
                        <div className="text-xs text-slate-400 truncate">{v.description}</div>
                      </div>
                      <button
                        onClick={() => {
                          onSpawnVehicle(v.id);
                          onClose();
                        }}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold tabular-nums cursor-pointer ${
                          owned
                            ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                            : 'bg-white/10 text-white hover:bg-white/20'
                        }`}
                      >
                        {owned ? 'Deliver' : `$${v.price.toLocaleString()}`}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'properties' && (
            <div className="divide-y divide-white/10">
              {PROPERTIES.map((p) => {
                const owned = hud.ownedProperties.includes(p.id);
                return (
                  <div key={p.id} className="py-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-medium text-white">{p.name}</div>
                        <div className="text-xs text-slate-400">
                          {p.district} · +${p.incomePerMin.toLocaleString()}/min
                        </div>
                      </div>
                      {owned ? (
                        <span className="text-xs font-medium text-emerald-400 shrink-0">Owned</span>
                      ) : (
                        <button
                          onClick={() => onBuyProperty(p.id)}
                          className="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500 text-slate-950 hover:bg-amber-400 tabular-nums cursor-pointer"
                        >
                          Buy ${p.price.toLocaleString()}
                        </button>
                      )}
                    </div>
                    <p className="text-xs text-slate-400">{p.description}</p>
                    <button
                      onClick={() => {
                        onTeleport(p.x, p.z + 6);
                        onClose();
                      }}
                      className="text-xs text-amber-400 hover:underline cursor-pointer"
                    >
                      Visit location
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'missions' && (
            <div className="divide-y divide-white/10">
              {MISSIONS.map((m) => {
                const completed = hud.completedMissions.includes(m.id);
                const active = hud.activeMission?.id === m.id;
                const isRooftop = m.id === 'rooftop_circuit';
                return (
                  <div key={m.id} className="py-3.5 space-y-1.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium text-white flex items-center gap-2">
                          <span>{m.title}</span>
                          {isRooftop && hud.bestRooftopTimeSec !== null && (
                            <span className="text-[11px] font-medium text-sky-400 tabular-nums">
                              Best {hud.bestRooftopTimeSec.toFixed(1)}s
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-400 capitalize tabular-nums">
                          {m.type} · ${m.reward.toLocaleString()} reward · {m.timeLimit}s
                          {isRooftop ? ' · +$1,500/landing' : ''}
                        </div>
                      </div>
                      <button
                        onClick={() => {
                          if (isRooftop) {
                            onLaunchRooftopChallenge();
                          } else {
                            onStartMission(m.id);
                          }
                          onClose();
                        }}
                        className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                          active
                            ? 'bg-emerald-500 text-slate-950'
                            : isRooftop
                              ? 'bg-sky-400 text-slate-950 hover:bg-sky-300'
                              : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                        }`}
                      >
                        {active ? 'Active' : isRooftop ? 'Launch in Heli' : completed ? 'Replay' : 'Start'}
                      </button>
                    </div>
                    <p className="text-xs text-slate-400">{m.description}</p>
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'save' && (
            <div className="space-y-4">
              <p className="text-xs text-slate-400 leading-relaxed">
                Progress saves locally in your browser, including cash balance, owned properties,
                unlocked vehicles, paint finish, collected stashes, and player location.
              </p>
              <div className="flex gap-2">
                <button
                  onClick={onSave}
                  className="flex-1 py-2.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-semibold hover:bg-amber-400 cursor-pointer"
                >
                  Save Progress
                </button>
                <button
                  onClick={onLoad}
                  className="flex-1 py-2.5 rounded-lg bg-white/10 text-white text-xs font-semibold hover:bg-white/20 cursor-pointer"
                >
                  Load Save
                </button>
              </div>
              <div className="pt-3 border-t border-white/10 text-xs text-slate-400 space-y-1">
                <div className="text-slate-200 font-medium mb-1">Controls</div>
                <div>WASD / Arrows — Move, Drive, Pilot, or Steer</div>
                <div>E — Enter / Exit Vehicle or Buy Property</div>
                <div>Shift — Sprint / Nitro Boost · C — Crouch / Descend</div>
                <div>Space — Jump / Drift / Ascend · N — Toggle Full Map</div>
                <div>V — Switch Camera · H — Horn · Drag Mouse — Orbit Camera</div>
                <div>M — World Systems · Esc / P — Pause</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
