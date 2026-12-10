import type {
  FloorMapLayoutDto,
  LocationDirectionsDto,
} from "../types/library";
import { CompassIcon, MapPinIcon } from "./Icons";

interface InteractiveFloorMapProps {
  floorMaps: FloorMapLayoutDto[];
  activeFloorId?: string | null;
  highlightedRackId?: string | null;
  highlightedRackCode?: string | null;
  highlightedShelfCode?: string | null;
  highlightedSlotCode?: string | null;
  directions?: LocationDirectionsDto | null;
  onSelectFloor?: (floorId: string) => void;
  onSelectRack?: (rackId: string, rackCode: string) => void;
}

export function InteractiveFloorMap({
  floorMaps,
  activeFloorId,
  highlightedRackId,
  highlightedRackCode,
  highlightedShelfCode,
  highlightedSlotCode,
  directions,
  onSelectFloor,
  onSelectRack,
}: InteractiveFloorMapProps) {
  if (floorMaps.length === 0) {
    return (
      <div className="sl-map-empty">
        <CompassIcon className="icon-lg" />
        <h4>No Library Floor Maps Configured</h4>
        <p>
          An Administrator can configure buildings, floors, sections, and racks inside{" "}
          <strong>Admin &rarr; Physical Book Copies &amp; Locations</strong>.
        </p>
      </div>
    );
  }

  const activeMap =
    floorMaps.find((m) => m.floorId === activeFloorId) ??
    floorMaps.find((m) =>
      m.sections.some((sec) =>
        sec.racks.some(
          (r) => r.id === highlightedRackId || r.code === highlightedRackCode
        )
      )
    ) ??
    floorMaps[0]!;

  const targetSection = activeMap.sections.find((sec) =>
    sec.racks.some(
      (r) => r.id === highlightedRackId || r.code === highlightedRackCode
    )
  );
  const targetRack = targetSection?.racks.find(
    (r) => r.id === highlightedRackId || r.code === highlightedRackCode
  );

  const hasExactRoute =
    activeMap.hasConfiguredMapLayout &&
    activeMap.entranceX !== null &&
    activeMap.entranceY !== null &&
    targetRack?.mapX !== null &&
    targetRack?.mapX !== undefined &&
    targetRack?.mapY !== null &&
    targetRack?.mapY !== undefined;

  const entX = activeMap.entranceX ?? 8;
  const entY = activeMap.entranceY ?? activeMap.mapHeight / 2;
  const targetCenterX =
    targetRack && targetRack.mapX !== null
      ? targetRack.mapX + (targetRack.mapWidth ?? 12) / 2
      : 50;
  const targetCenterY =
    targetRack && targetRack.mapY !== null
      ? targetRack.mapY + (targetRack.mapHeight ?? 10) / 2
      : 50;

  // Orthogonal aisle waypoint from entrance along main corridor toward destination rack
  const aisleMidX = entX + (targetCenterX - entX) * 0.45;
  const routePoints = `${entX},${entY} ${aisleMidX},${entY} ${aisleMidX},${targetCenterY} ${targetCenterX},${targetCenterY}`;

  return (
    <div className="sl-map-card">
      <div className="sl-map-header">
        <div>
          <span
            className={`badge ${
              activeMap.hasConfiguredMapLayout
                ? "badge-category"
                : "badge-level-subtle"
            }`}
          >
            {activeMap.hasConfiguredMapLayout
              ? "CONFIGURED FLOOR LAYOUT"
              : "SCHEMATIC RACK LAYOUT (COORDINATES NOT CONFIGURED)"}
          </span>
          <h3>
            {activeMap.buildingName} &middot; {activeMap.floorName}
          </h3>
          {activeMap.routeNotes && (
            <p className="sl-map-note">{activeMap.routeNotes}</p>
          )}
        </div>

        {floorMaps.length > 1 && (
          <div className="sl-floor-pills" role="tablist" aria-label="Library floors">
            {floorMaps.map((fm) => (
              <button
                key={fm.floorId}
                type="button"
                className={`secondary-btn btn-sm ${
                  fm.floorId === activeMap.floorId ? "sl-pill-active" : ""
                }`}
                onClick={() => onSelectFloor?.(fm.floorId)}
              >
                {fm.buildingCode} &middot; {fm.floorCode}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeMap.hasConfiguredMapLayout ? (
        <div className="sl-svg-map-wrap">
          <svg
            viewBox={`0 0 ${activeMap.mapWidth} ${activeMap.mapHeight}`}
            className="sl-svg-map"
            role="img"
            aria-label={`Interactive map for ${activeMap.buildingName} ${activeMap.floorName}`}
          >
            <defs>
              <pattern
                id="sl-grid"
                width="10"
                height="10"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M 10 0 L 0 0 0 10"
                  fill="none"
                  stroke="rgba(148,163,184,0.18)"
                  strokeWidth="0.35"
                />
              </pattern>
            </defs>

            <rect
              x="0"
              y="0"
              width={activeMap.mapWidth}
              height={activeMap.mapHeight}
              fill="url(#sl-grid)"
              rx="3"
            />

            {/* Library sections */}
            {activeMap.sections.map((sec, sIdx) => {
              const sx = sec.x ?? 12 + (sIdx % 2) * 42;
              const sy = sec.y ?? 8 + Math.floor(sIdx / 2) * 44;
              const sw = sec.width ?? 38;
              const sh = sec.height ?? 38;
              const isTargetSec = targetSection?.id === sec.id;
              const color = sec.colorHex || "#4f46e5";

              return (
                <g key={sec.id}>
                  <rect
                    x={sx}
                    y={sy}
                    width={sw}
                    height={sh}
                    rx="2.5"
                    fill={color}
                    fillOpacity={isTargetSec ? 0.14 : 0.06}
                    stroke={color}
                    strokeWidth={isTargetSec ? "0.7" : "0.4"}
                    strokeOpacity={isTargetSec ? 0.9 : 0.45}
                  />
                  <text
                    x={sx + 2}
                    y={sy + 4.4}
                    fontSize="2.7"
                    fontWeight="700"
                    fill="#1e293b"
                  >
                    {sec.code} · {sec.name.slice(0, 26)}
                  </text>
                </g>
              );
            })}

            {/* Highlighted aisle route when target rack has map coordinates */}
            {hasExactRoute && (
              <polyline
                points={routePoints}
                fill="none"
                stroke="#4f46e5"
                strokeWidth="1.2"
                strokeDasharray="2.2 1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Floor Entrance */}
            {activeMap.entranceX !== null && activeMap.entranceY !== null && (
              <g>
                <circle
                  cx={activeMap.entranceX}
                  cy={activeMap.entranceY}
                  r="3.2"
                  fill="#0f766e"
                  stroke="#ffffff"
                  strokeWidth="0.7"
                />
                <text
                  x={activeMap.entranceX}
                  y={activeMap.entranceY + 5.8}
                  fontSize="2.4"
                  fontWeight="700"
                  textAnchor="middle"
                  fill="#0f766e"
                >
                  START
                </text>
              </g>
            )}

            {/* Racks */}
            {activeMap.sections.flatMap((sec) =>
              sec.racks.map((rack, rIdx) => {
                const rx = rack.mapX ?? (sec.x ?? 14) + 4 + (rIdx % 2) * 16;
                const ry = rack.mapY ?? (sec.y ?? 12) + 8 + Math.floor(rIdx / 2) * 12;
                const rw = rack.mapWidth ?? 13;
                const rh = rack.mapHeight ?? 9;
                const isTarget =
                  rack.id === highlightedRackId ||
                  rack.code === highlightedRackCode;

                return (
                  <g
                    key={rack.id}
                    className="sl-map-rack-node"
                    onClick={() => onSelectRack?.(rack.id, rack.code)}
                  >
                    {isTarget && (
                      <rect
                        x={rx - 1.2}
                        y={ry - 1.2}
                        width={rw + 2.4}
                        height={rh + 2.4}
                        rx="2"
                        fill="none"
                        stroke="#4f46e5"
                        strokeWidth="0.75"
                      />
                    )}
                    <rect
                      x={rx}
                      y={ry}
                      width={rw}
                      height={rh}
                      rx="1.5"
                      fill={isTarget ? "#4f46e5" : "#ffffff"}
                      stroke={isTarget ? "#312e81" : "#64748b"}
                      strokeWidth={isTarget ? "0.7" : "0.45"}
                    />
                    <text
                      x={rx + rw / 2}
                      y={ry + rh / 2 - 0.5}
                      fontSize="2.7"
                      fontWeight="700"
                      textAnchor="middle"
                      fill={isTarget ? "#ffffff" : "#0f172a"}
                    >
                      {rack.code}
                    </text>
                    <text
                      x={rx + rw / 2}
                      y={ry + rh / 2 + 2.4}
                      fontSize="1.9"
                      textAnchor="middle"
                      fill={isTarget ? "#e0e7ff" : "#475569"}
                    >
                      {rack.availableCopiesCount}/{rack.assignedCopiesCount} avail
                    </text>
                  </g>
                );
              })
            )}
          </svg>

          <div className="sl-map-legend">
            <span>
              <i className="sl-legend-dot start" />{" "}
              {activeMap.entranceLabel ?? "Configured Floor Entrance"}
            </span>
            <span>
              <i className="sl-legend-dot route" /> Highlighted Aisle Route
            </span>
            <span>
              <i className="sl-legend-dot target" />{" "}
              {highlightedRackCode
                ? `Destination: Rack ${highlightedRackCode}${
                    highlightedShelfCode ? ` · Shelf ${highlightedShelfCode}` : ""
                  }${highlightedSlotCode ? ` · Slot ${highlightedSlotCode}` : ""}`
                : "Click any rack to inspect its shelves"}
            </span>
          </div>
        </div>
      ) : (
        <div className="sl-schematic-wrap">
          <p className="sl-schematic-notice">
            Spatial floor coordinates have not been configured by an Admin for this
            floor. Showing a structural schematic of sections and racks.
          </p>
          <div className="sl-schematic-sections">
            {activeMap.sections.map((sec) => (
              <div key={sec.id} className="sl-schematic-section">
                <div className="sl-schematic-sec-head">
                  <strong>
                    {sec.code} &middot; {sec.name}
                  </strong>
                  {sec.categoryName && (
                    <span className="badge badge-category">{sec.categoryName}</span>
                  )}
                </div>
                <div className="sl-schematic-racks">
                  {sec.racks.map((rack) => {
                    const isTarget =
                      rack.id === highlightedRackId ||
                      rack.code === highlightedRackCode;
                    return (
                      <button
                        key={rack.id}
                        type="button"
                        className={`sl-schematic-rack-btn ${
                          isTarget ? "active" : ""
                        }`}
                        onClick={() => onSelectRack?.(rack.id, rack.code)}
                      >
                        <strong>Rack {rack.code}</strong>
                        <span>{rack.name}</span>
                        <small>
                          {rack.shelfCount} shelves · {rack.availableCopiesCount}/
                          {rack.assignedCopiesCount} avail
                        </small>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {directions && (
        <div className="sl-directions-panel">
          <div className="sl-directions-head">
            <MapPinIcon className="icon-sm" />
            <div>
              <h4>Step-by-Step Navigation</h4>
              <p className="sl-directions-dest">{directions.destinationLabel}</p>
            </div>
            <span
              className={`badge ${
                directions.routeType === "CONFIGURED_MAP"
                  ? "badge-category"
                  : directions.routeType === "HIERARCHY_ONLY"
                    ? "badge-level-subtle"
                    : "badge-sample"
              }`}
            >
              {directions.routeType === "CONFIGURED_MAP"
                ? "Map + Hierarchy Route"
                : directions.routeType === "HIERARCHY_ONLY"
                  ? "Hierarchy Directions"
                  : "Location Not Assigned"}
            </span>
          </div>

          <ol className="sl-directions-list">
            {directions.steps.map((step, i) => (
              <li key={i}>
                <span className="sl-step-num">{i + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
