/**
 * Warm brown & cream dot-matrix folder glyphs and hardware motifs
 * preserving exact layout and geometry.
 */

export function DotFolderGlyph({
  pattern = 'specs',
  className = 'w-16 h-14',
}: {
  pattern?: 'specs' | 'design' | 'audio' | 'memory';
  className?: string;
}) {
  const dots: Record<'specs' | 'design' | 'audio' | 'memory', Array<[number, number]>> = {
    specs: [
      [1, 0], [2, 0],
      [0, 1], [1, 1], [2, 1], [3, 1],
      [1, 2], [2, 2],
      [0, 3], [1, 3], [3, 3],
      [1, 4], [2, 4],
    ],
    design: [
      [1, 0], [2, 0], [3, 0],
      [0, 1], [4, 1],
      [0, 2], [2, 2], [4, 2],
      [0, 3], [4, 3],
      [1, 4], [2, 4], [3, 4],
    ],
    audio: [
      [2, 0],
      [1, 1], [2, 1], [3, 1],
      [0, 2], [1, 2], [2, 2], [3, 2], [4, 2],
      [1, 3], [2, 3], [3, 3],
      [2, 4],
    ],
    memory: [
      [0, 0], [1, 0], [3, 0], [4, 0],
      [0, 1], [4, 1],
      [1, 2], [2, 2], [3, 2],
      [0, 3], [4, 3],
      [0, 4], [1, 4], [3, 4], [4, 4],
    ],
  };

  return (
    <svg
      viewBox="0 0 88 74"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Folder silhouette */}
      <path
        d="M4 18C4 12.477 8.477 8 14 8H31.5C34.3 8 36.9 9.2 38.7 11.2L41.8 14.8C43.1 16.2 44.9 17 46.8 17H74C79.523 17 84 21.477 84 27V58C84 63.523 79.523 68 74 68H14C8.477 68 4 63.523 4 58V18Z"
        fill="#FFFBF4"
        fillOpacity="0.96"
        stroke="rgba(42,28,20,0.12)"
        strokeWidth="1.2"
      />
      {/* Dot-matrix symbol inside folder */}
      {dots[pattern].map(([x, y], i) => (
        <circle
          key={i}
          cx={31 + x * 6.5}
          cy={29 + y * 6.5}
          r={2.2}
          fill="#2A1C14"
        />
      ))}
    </svg>
  );
}

/**
 * Transparent espresso-and-cream audio intelligence unit illustration.
 */
export function TransparentUnitIllustration({
  className = 'w-full h-full',
}: {
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 220 220"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Outer frosted case */}
      <rect
        x="24"
        y="24"
        width="172"
        height="172"
        rx="34"
        fill="#FFFBF4"
        fillOpacity="0.58"
        stroke="#2A1C14"
        strokeOpacity="0.22"
        strokeWidth="1.5"
      />
      {/* Inner polycarbonate recess */}
      <rect
        x="42"
        y="42"
        width="136"
        height="136"
        rx="24"
        fill="#2A1C14"
        fillOpacity="0.94"
      />
      {/* Subtle diagonal glass sheen */}
      <path
        d="M52 46L170 46C174 46 178 50 178 54V82L42 136V56C42 50 46 46 52 46Z"
        fill="url(#glassSheen)"
      />
      {/* Internal PCB ring */}
      <circle
        cx="110"
        cy="110"
        r="46"
        stroke="#FBF5EA"
        strokeOpacity="0.24"
        strokeWidth="1.2"
        strokeDasharray="3 4"
      />
      <circle
        cx="110"
        cy="110"
        r="34"
        fill="#3B281E"
        stroke="#FBF5EA"
        strokeOpacity="0.45"
        strokeWidth="1.2"
      />
      {/* Dot-matrix acoustic core */}
      {[-14, -7, 0, 7, 14].map((offset) => (
        <g key={offset}>
          <circle
            cx={110 + offset}
            cy={110 - (18 - Math.abs(offset) * 0.7)}
            r="1.8"
            fill="#FBF5EA"
            fillOpacity="0.88"
          />
          <circle
            cx={110 + offset}
            cy={110}
            r={offset === 0 ? 3 : 2.1}
            fill={offset === 0 ? '#D48A5C' : '#FBF5EA'}
          />
          <circle
            cx={110 + offset}
            cy={110 + (18 - Math.abs(offset) * 0.7)}
            r="1.8"
            fill="#FBF5EA"
            fillOpacity="0.88"
          />
        </g>
      ))}
      {/* Corner micro fasteners */}
      {[
        [54, 54],
        [166, 54],
        [54, 166],
        [166, 166],
      ].map(([cx, cy], i) => (
        <g key={i}>
          <circle cx={cx} cy={cy} r="3.5" stroke="#FBF5EA" strokeOpacity="0.35" strokeWidth="1" />
          <circle cx={cx} cy={cy} r="1.2" fill="#FBF5EA" fillOpacity="0.58" />
        </g>
      ))}
      <defs>
        <linearGradient id="glassSheen" x1="42" y1="42" x2="178" y2="148" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FFF8EC" stopOpacity="0.18" />
          <stop offset="1" stopColor="#FFF8EC" stopOpacity="0" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/**
 * Espresso dot-matrix acoustic silhouette illustration for the central landing stage.
 */
export function AcousticGridMotif({
  className = 'w-64 h-64',
}: {
  className?: string;
}) {
  const rings = [110, 86, 62, 38];
  const dots: Array<{ x: number; y: number; r: number; o: number }> = [];
  for (let i = 0; i < 11; i++) {
    for (let j = 0; j < 11; j++) {
      const dx = i - 5;
      const dy = j - 5;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= 5.2) {
        const wave = Math.cos(dist * 1.15) * 0.5 + 0.5;
        dots.push({
          x: 130 + dx * 20,
          y: 130 + dy * 20,
          r: 1.8 + wave * 3.8,
          o: 0.22 + wave * 0.76,
        });
      }
    }
  }

  return (
    <svg viewBox="0 0 260 260" fill="none" className={className} aria-hidden="true">
      {rings.map((r) => (
        <circle
          key={r}
          cx="130"
          cy="130"
          r={r}
          stroke="#2A1C14"
          strokeOpacity="0.11"
          strokeWidth="1"
          strokeDasharray="2 5"
        />
      ))}
      {dots.map((d, idx) => (
        <circle
          key={idx}
          cx={d.x}
          cy={d.y}
          r={d.r}
          fill="#2A1C14"
          fillOpacity={d.o}
        />
      ))}
      <circle cx="130" cy="130" r="10" fill="#2A1C14" />
      <circle cx="130" cy="130" r="3.5" fill="#FFFBF4" />
    </svg>
  );
}

/**
 * Mini companion app preview graphic in warm brown & cream.
 */
export function MiniCompanionPreview({
  className = 'w-full h-full',
}: {
  className?: string;
}) {
  const heights = [26, 42, 58, 34, 68, 48, 22];
  return (
    <div
      className={`rounded-xl bg-white border border-black/10 p-3 flex flex-col justify-between ${className}`}
      aria-hidden="true"
    >
      <div className="flex items-center justify-between text-[8px] font-mono text-neutral-500">
        <span>MEM.OS</span>
        <span>05</span>
      </div>
      <div className="flex items-end justify-between gap-1 h-12 my-1">
        {heights.map((h, i) => (
          <div
            key={i}
            className="w-1.5 rounded-full"
            style={{
              height: `${h}%`,
              backgroundColor: i === 4 ? '#A63A2B' : '#2A1C14',
              opacity: i === 4 ? 0.95 : 0.8,
            }}
          />
        ))}
      </div>
      <div className="space-y-1">
        <div className="h-1.5 w-full bg-neutral-200 rounded-full overflow-hidden">
          <div className="h-full w-3/4 bg-neutral-900 rounded-full" />
        </div>
        <div className="h-1 w-2/3 bg-neutral-200 rounded-full" />
      </div>
    </div>
  );
}

/**
 * Small transparent hardware capsule thumbnail inside the central hero card.
 */
export function MiniTransparentModule({
  className = 'w-20 h-20',
}: {
  className?: string;
}) {
  return (
    <svg viewBox="0 0 96 96" fill="none" className={className} aria-hidden="true">
      <rect
        x="10"
        y="10"
        width="76"
        height="76"
        rx="18"
        fill="#2A1C14"
        stroke="rgba(42,28,20,0.28)"
        strokeWidth="1.5"
      />
      <rect
        x="18"
        y="18"
        width="60"
        height="60"
        rx="12"
        fill="none"
        stroke="rgba(255,245,230,0.24)"
        strokeDasharray="2 3"
      />
      <circle cx="38" cy="42" r="10" fill="#433024" stroke="#FFFBF4" strokeOpacity="0.65" strokeWidth="1.2" />
      <circle cx="38" cy="42" r="3" fill="#FFFBF4" />
      <rect x="52" y="30" width="16" height="34" rx="8" fill="#433024" stroke="#FFFBF4" strokeOpacity="0.55" strokeWidth="1.2" />
      <circle cx="60" cy="39" r="2.2" fill="#FFFBF4" />
      <circle cx="60" cy="47" r="2.2" fill="#D48A5C" />
      <circle cx="60" cy="55" r="2.2" fill="#FFFBF4" fillOpacity="0.55" />
      <line x1="26" y1="64" x2="46" y2="64" stroke="#FFFBF4" strokeOpacity="0.45" strokeWidth="1.5" strokeDasharray="2 2" />
    </svg>
  );
}
