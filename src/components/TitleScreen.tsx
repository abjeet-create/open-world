interface TitleScreenProps {
  onStart: () => void;
}

export function TitleScreen({ onStart }: TitleScreenProps) {
  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-8 md:p-14 pointer-events-none">
      {/* Subtle scrim on left side so bespoke title reads cleanly against live sunlit sky */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(105deg, rgba(11,16,26,0.68) 0%, rgba(11,16,26,0.22) 44%, rgba(11,16,26,0) 72%)',
        }}
      />

      <div className="relative max-w-xl pt-6 md:pt-12">
        {/* Bespoke inline SVG Title Lockup */}
        <svg
          viewBox="0 0 460 118"
          className="w-72 md:w-[420px] h-auto mb-4"
          aria-label="Solstice Coast"
        >
          <g fill="none" stroke="#f59e0b" strokeWidth="2.5">
            <path d="M 4 24 L 68 24" />
            <circle cx="80" cy="24" r="6" fill="#f59e0b" />
          </g>
          <text
            x="2"
            y="72"
            fill="#f8fafc"
            fontFamily="Outfit, system-ui, sans-serif"
            fontWeight="800"
            fontSize="54"
            letterSpacing="3"
          >
            SOLSTICE
          </text>
          <text
            x="4"
            y="108"
            fill="#f59e0b"
            fontFamily="Outfit, system-ui, sans-serif"
            fontWeight="600"
            fontSize="30"
            letterSpacing="12"
          >
            COAST
          </text>
        </svg>

        <p className="text-slate-200/90 text-sm md:text-base max-w-md mb-8 leading-relaxed">
          Seamless coastal metropolis, mountain ridge, harbor, and desert airfield powered by
          procedural terrain, spline roads, ocean shaders, and real-time IK locomotion.
        </p>

        <button
          data-start="true"
          onClick={onStart}
          className="pointer-events-auto font-display px-9 py-3.5 rounded-lg bg-amber-500 text-slate-950 font-bold text-base tracking-wide hover:bg-amber-400 active:scale-[0.98] transition-all shadow-xl cursor-pointer"
        >
          Play
        </button>
      </div>

      {/* Single flat, borderless control hint line */}
      <div className="relative text-xs md:text-sm text-slate-200/80 tracking-wide">
        WASD Move &amp; Drive · E Vehicle · Space Jump / Brake · V Camera · M World Menu · Esc Pause
      </div>
    </div>
  );
}
