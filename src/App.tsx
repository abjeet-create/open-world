/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { SlidersHorizontal, Volume2, VolumeX, Video, Pause, Star } from 'lucide-react';
import { GameEngine } from './game/GameEngine';
import { HudSnapshot, WorldSettings } from './world/types';
import { Minimap } from './components/Minimap';
import { TitleScreen } from './components/TitleScreen';
import { WorldDrawer } from './components/WorldDrawer';

const INITIAL_SETTINGS: WorldSettings = {
  timeOfDay: 15.8,
  autoCycleTime: false,
  weather: 'clear',
  windStrength: 0.78,
  waveHeight: 0.9,
  streamRadius: 3,
  quality: 'high',
  ikDebug: false,
  muted: false,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [settings, setSettings] = useState<WorldSettings>(INITIAL_SETTINGS);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const autostart = new URLSearchParams(window.location.search).get('autostart') === '1';
    const engine = new GameEngine(el, (snap) => setHud(snap), autostart);
    engineRef.current = engine;

    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'KeyM' || e.code === 'Tab') {
        e.preventDefault();
        setMenuOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const updateSettings = (partial: Partial<WorldSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      engineRef.current?.updateSettings(partial);
      return next;
    });
  };

  const fmtTime = (h: number) => {
    const hrs = Math.floor(h) % 24;
    const mins = Math.floor((h % 1) * 60);
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0b1019]">
      {/* Isolated WebGL canvas mount container */}
      <div ref={mountRef} data-testid="game-canvas" className="absolute inset-0 w-full h-full" />

      {/* Title Screen */}
      {hud?.phase === 'title' && (
        <TitleScreen onStart={() => engineRef.current?.startGame()} />
      )}

      {/* Active Playing HUD (unobstructed center, zero backdrop-blur) */}
      {hud && hud.phase === 'playing' && (
        <div className="fixed inset-0 z-10 pointer-events-none flex flex-col justify-between p-4 md:p-5">
          {/* Top row */}
          <div className="flex items-start justify-between gap-4">
            {/* Top-left: Radar Minimap + quiet district readout */}
            <div className="flex flex-col gap-1.5">
              <Minimap
                px={hud.x}
                pz={hud.z}
                heading={hud.heading}
                entities={hud.minimapEntities}
              />
              <div
                className="px-2.5 py-1 rounded-md text-xs text-slate-200 flex items-center gap-2 border border-white/10"
                style={{ backgroundColor: 'rgba(11, 16, 26, 0.78)' }}
              >
                <span className="font-medium text-white">{hud.district}</span>
                <span className="text-slate-400">·</span>
                <span className="tabular-nums text-amber-400">{fmtTime(hud.timeOfDay)}</span>
                <span className="text-slate-400">·</span>
                <span className="capitalize text-slate-300">{hud.weather}</span>
              </div>
            </div>

            {/* Top-right: Cash, Wanted Stars & compact icon controls */}
            <div className="flex flex-col items-end gap-2">
              <div className="flex items-center gap-2">
                <div
                  className="px-3.5 py-1.5 rounded-lg border border-white/10 font-display font-bold text-lg text-emerald-400 tabular-nums"
                  style={{ backgroundColor: 'rgba(11, 16, 26, 0.8)' }}
                  data-testid="cash-display"
                >
                  ${hud.cash.toLocaleString()}
                </div>

                <div className="flex items-center gap-1 pointer-events-auto">
                  <button
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      setMenuOpen((p) => !p);
                    }}
                    aria-label="Open world menu"
                    title="World Menu [M]"
                    className="p-2.5 rounded-lg border border-white/10 text-slate-200 hover:text-white hover:bg-amber-500/20 cursor-pointer"
                    style={{ backgroundColor: 'rgba(11, 16, 26, 0.8)' }}
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                  </button>
                  <button
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      engineRef.current?.cycleCamera();
                    }}
                    aria-label="Cycle camera"
                    title="Camera [V]"
                    className="p-2.5 rounded-lg border border-white/10 text-slate-200 hover:text-white cursor-pointer"
                    style={{ backgroundColor: 'rgba(11, 16, 26, 0.8)' }}
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  <button
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      updateSettings({ muted: !settings.muted });
                    }}
                    aria-label={settings.muted ? 'Unmute audio' : 'Mute audio'}
                    className="p-2.5 rounded-lg border border-white/10 text-slate-200 hover:text-white cursor-pointer"
                    style={{ backgroundColor: 'rgba(11, 16, 26, 0.8)' }}
                  >
                    {settings.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <button
                    tabIndex={-1}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      engineRef.current?.pauseGame();
                    }}
                    aria-label="Pause game"
                    title="Pause [Esc]"
                    className="p-2.5 rounded-lg border border-white/10 text-slate-200 hover:text-white cursor-pointer"
                    style={{ backgroundColor: 'rgba(11, 16, 26, 0.8)' }}
                  >
                    <Pause className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {hud.wantedStars > 0 && (
                <div
                  className="px-3 py-1 rounded-md border border-red-500/40 flex items-center gap-1"
                  style={{ backgroundColor: 'rgba(28, 12, 16, 0.86)' }}
                >
                  {[1, 2, 3, 4, 5].map((i) => (
                    <Star
                      key={i}
                      className={`w-3.5 h-3.5 ${
                        i <= hud.wantedStars ? 'fill-amber-400 text-amber-400' : 'text-slate-600'
                      }`}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Bottom row */}
          <div className="flex items-end justify-between gap-4">
            {/* Bottom-left: Active mission / Toast / Prompt */}
            <div className="flex flex-col gap-2 max-w-sm">
              {hud.activeMission && (
                <div
                  className="px-3.5 py-2.5 rounded-lg border border-amber-500/40 text-xs"
                  style={{ backgroundColor: 'rgba(11, 16, 26, 0.86)' }}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-display font-semibold text-amber-400">
                      {hud.activeMission.title}
                    </span>
                    <span className="text-[11px] font-medium text-amber-200 tabular-nums">
                      {hud.activeMission.timeLeft}s
                    </span>
                  </div>
                  <div className="text-slate-200 tabular-nums mt-0.5">
                    {hud.activeMission.checkpointLabel ? (
                      <>
                        {hud.activeMission.checkpointKind === 'pad' ? 'Touchdown' : 'Gate'} ·{' '}
                        {hud.activeMission.checkpointLabel}
                      </>
                    ) : (
                      <>Checkpoint {hud.activeMission.step}/{hud.activeMission.total}</>
                    )}
                  </div>
                  <div className="text-slate-400 tabular-nums mt-0.5 flex flex-wrap gap-x-2">
                    <span>
                      {hud.activeMission.step}/{hud.activeMission.total}
                    </span>
                    <span>· {hud.activeMission.distance}m</span>
                    {hud.activeMission.targetAlt !== undefined && (
                      <span className="text-sky-300">· Target {hud.activeMission.targetAlt}m</span>
                    )}
                    {hud.activeMission.precisionTouchdowns !== undefined && (
                      <span className="text-emerald-300">
                        · Landings {hud.activeMission.precisionTouchdowns}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {hud.toast && (
                <div
                  className="px-3 py-1.5 rounded-md border border-white/15 text-xs font-medium text-white"
                  style={{ backgroundColor: 'rgba(11, 16, 26, 0.88)' }}
                >
                  {hud.toast}
                </div>
              )}
            </div>

            {/* Center interact prompt */}
            {hud.interactPrompt && (
              <div
                className="px-4 py-2 rounded-lg border border-amber-400/50 text-xs md:text-sm font-medium text-amber-100 whitespace-nowrap"
                style={{ backgroundColor: 'rgba(11, 16, 26, 0.88)' }}
              >
                {hud.interactPrompt}
              </div>
            )}

            {/* Bottom-right: Speedometer (vehicle) OR Vitals (on foot) */}
            <div
              className="px-4 py-2.5 rounded-lg border border-white/10 min-w-[144px]"
              style={{ backgroundColor: 'rgba(11, 16, 26, 0.82)' }}
            >
              {hud.inVehicle ? (
                <div className="flex flex-col items-end">
                  <div className="text-[11px] font-medium text-amber-400 truncate max-w-[160px]">
                    {hud.vehicleName}
                  </div>
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-display text-3xl font-bold text-white tabular-nums leading-none">
                      {hud.speedKmh}
                    </span>
                    <span className="text-[11px] text-slate-400">KM/H</span>
                  </div>
                  <div className="w-full mt-2 flex items-center gap-2 text-[10px] text-slate-400 tabular-nums">
                    <div className="flex-1 h-1.5 bg-white/15 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-amber-500 transition-all"
                        style={{ width: `${hud.fuel}%` }}
                      />
                    </div>
                    <span>
                      {hud.vehicleCategory === 'helicopter' || hud.vehicleCategory === 'jet'
                        ? `${hud.altitude}m`
                        : `${hud.fuel}%`}
                    </span>
                  </div>
                  {(hud.vehicleCategory === 'helicopter' || hud.vehicleCategory === 'jet') ? (
                    <div className="text-[10px] text-slate-400 mt-1">
                      Space Climb · C Descend
                    </div>
                  ) : (
                    <div className="w-full mt-1.5 flex items-center gap-2 text-[10px] text-slate-400">
                      <div className="flex-1 h-1 bg-white/15 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-400 transition-all"
                          style={{ width: `${hud.boost}%` }}
                        />
                      </div>
                      <span>Shift Nitro</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-300 tabular-nums">
                    <span>{hud.isParachuting ? 'Parachute' : hud.isSwimming ? 'Swimming' : 'On Foot'}</span>
                    <span>{hud.hp}%</span>
                  </div>
                  <div className="w-32 h-1.5 bg-white/15 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-400" style={{ width: `${hud.hp}%` }} />
                  </div>
                  <div className="w-32 h-1 bg-white/15 rounded-full overflow-hidden">
                    <div className="h-full bg-sky-400" style={{ width: `${hud.stamina}%` }} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* World Systems Drawer */}
      {hud && (
        <WorldDrawer
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          hud={hud}
          settings={settings}
          onUpdateSettings={updateSettings}
          onSpawnVehicle={(id) => engineRef.current?.buyOrSpawnVehicle(id)}
          onApplyPaint={(hex) => engineRef.current?.applyPaint(hex)}
          onRepairVehicle={() => engineRef.current?.repairCurrentVehicle()}
          onBuyProperty={(id) => engineRef.current?.buyProperty(id)}
          onStartMission={(id) => engineRef.current?.startMission(id)}
          onLaunchRooftopChallenge={() => engineRef.current?.launchRooftopChallengeInHeli()}
          onTeleport={(x, z, yaw) => engineRef.current?.teleportTo(x, z, yaw)}
          onSave={() => engineRef.current?.saveGame(false)}
          onLoad={() => engineRef.current?.loadGame()}
        />
      )}

      {/* Pause Modal */}
      {hud?.phase === 'paused' && (
        <div
          className="fixed inset-0 z-30 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(6, 10, 18, 0.72)' }}
        >
          <div
            className="w-full max-w-sm rounded-xl border border-white/15 p-6 space-y-5 shadow-2xl"
            style={{ backgroundColor: '#0f1623' }}
            role="dialog"
            aria-label="Game paused"
          >
            <div>
              <h2 className="font-display text-2xl font-bold text-white">Paused</h2>
              <p className="text-xs text-slate-400 mt-1 tabular-nums">
                {hud.district} · ${hud.cash.toLocaleString()} · {hud.collectedStashes}/{hud.totalStashes} stashes
              </p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => engineRef.current?.resumeGame()}
                className="w-full py-2.5 rounded-lg bg-amber-500 text-slate-950 font-semibold text-sm hover:bg-amber-400 cursor-pointer"
              >
                Resume
              </button>
              <button
                onClick={() => {
                  engineRef.current?.resumeGame();
                  setMenuOpen(true);
                }}
                className="w-full py-2.5 rounded-lg bg-white/10 text-white font-medium text-sm hover:bg-white/20 cursor-pointer"
              >
                World Systems
              </button>
              <button
                onClick={() => engineRef.current?.restartGame()}
                className="w-full py-2.5 rounded-lg bg-white/10 text-white font-medium text-sm hover:bg-white/20 cursor-pointer"
              >
                Respawn Downtown
              </button>
              <button
                onClick={() => engineRef.current?.returnToTitle()}
                className="w-full py-2.5 rounded-lg text-slate-300 font-medium text-sm hover:bg-white/10 cursor-pointer"
              >
                Return to Title
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
