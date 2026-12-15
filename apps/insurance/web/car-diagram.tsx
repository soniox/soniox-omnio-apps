import { Check } from "lucide-react";

/**
 * Where the car is damaged, the way an accident report form asks it: the car
 * seen from above, front at the top, cut into the areas of the damage field.
 * Tap a part (or its name in the list) to mark it; marked parts turn red.
 */

// The car's outline, 200 × 400, front at the top.
const BODY =
  "M58 18 Q100 6 142 18 Q172 28 176 70 L180 150 L180 300 Q178 360 162 380 Q138 396 100 396 Q62 396 38 380 Q22 360 20 300 L20 150 L24 70 Q28 28 58 18 Z";

/** Each area of the damage field, as a region of the outline (clipped to it). */
const AREAS: { name: string; d: string; label: [number, number] }[] = [
  { name: "Front left", d: "M0 0 H62 V128 H0 Z", label: [40, 84] },
  { name: "Front", d: "M62 0 H138 V104 H62 Z", label: [100, 62] },
  { name: "Front right", d: "M138 0 H200 V128 H138 Z", label: [160, 84] },
  { name: "Windshield", d: "M62 104 H138 L132 150 H68 Z", label: [100, 132] },
  { name: "Left side", d: "M0 128 H62 L68 150 V262 L62 280 H0 Z", label: [40, 205] },
  { name: "Roof", d: "M68 150 H132 V262 H68 Z", label: [100, 205] },
  { name: "Right side", d: "M138 128 H200 V280 H138 L132 262 V150 Z", label: [160, 205] },
  { name: "Rear left", d: "M0 280 H62 V400 H0 Z", label: [40, 335] },
  { name: "Rear", d: "M62 262 H138 L138 280 V400 H62 V280 Z", label: [100, 340] },
  { name: "Rear right", d: "M138 280 H200 V400 H138 Z", label: [160, 335] },
];

export function CarDiagram({ selected, onToggle }: { selected: string[]; onToggle: (zone: string) => void }) {
  return (
    <div className="car">
      <svg viewBox="-24 -26 248 450" className="car-svg" role="group" aria-label="Your car from above, front at the top">
        <defs>
          <clipPath id="car-body">
            <path d={BODY} />
          </clipPath>
        </defs>
        <text x="100" y="-9" className="car-front" textAnchor="middle">
          Front
        </text>
        {/* Wheels and mirrors, under the body. */}
        <rect x="8" y="78" width="20" height="52" rx="7" className="car-wheel" />
        <rect x="172" y="78" width="20" height="52" rx="7" className="car-wheel" />
        <rect x="8" y="286" width="20" height="54" rx="7" className="car-wheel" />
        <rect x="172" y="286" width="20" height="54" rx="7" className="car-wheel" />
        <path d="M22 132 L4 126 Q0 138 6 142 L22 144 Z" className="car-mirror" />
        <path d="M178 132 L196 126 Q200 138 194 142 L178 144 Z" className="car-mirror" />
        <path d={BODY} className="car-body" />
        <g clipPath="url(#car-body)">
          {AREAS.map((area) => {
            const hit = selected.includes(area.name);
            return (
              <path
                key={area.name}
                d={area.d}
                className={hit ? "car-area is-hit" : "car-area"}
                onClick={() => onToggle(area.name)}
              >
                <title>{area.name}</title>
              </path>
            );
          })}
          {/* Glass, door and panel lines, drawn over the areas. */}
          <path d="M68 108 Q100 98 132 108 L126 146 Q100 140 74 146 Z" className="car-glass" />
          <path d="M72 266 Q100 272 128 266 L132 292 Q100 300 68 292 Z" className="car-glass" />
          <path d="M62 30 V104 M138 30 V104 M20 212 H62 M138 212 H180 M62 280 V380 M138 280 V380" className="car-line" />
        </g>
        <path d={BODY} className="car-outline" />
        {AREAS.filter((a) => selected.includes(a.name)).map((a) => (
          <circle key={a.name} cx={a.label[0]} cy={a.label[1]} r="9" className="car-dot" />
        ))}
      </svg>
      <div className="car-side">
        <p className="car-help">Tap where your car is damaged.</p>
        <div className="car-list" role="group" aria-label="Damaged areas">
          {AREAS.map((area) => {
            const hit = selected.includes(area.name);
            return (
              <button
                key={area.name}
                type="button"
                className={hit ? "car-chip is-hit" : "car-chip"}
                aria-pressed={hit}
                onClick={() => onToggle(area.name)}
              >
                <span className="car-check" aria-hidden>
                  {hit && <Check size={13} strokeWidth={3.5} />}
                </span>
                {area.name}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
