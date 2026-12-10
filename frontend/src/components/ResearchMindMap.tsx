import { useMemo, useRef, useState, type MouseEvent } from "react";
import type {
  ResearchMindMapNode,
  ResearchMindMapNodeKind,
} from "../types/research";
import { CloseIcon, CompassIcon } from "./Icons";

interface ResearchMindMapProps {
  root: ResearchMindMapNode;
  onSelectPaperId?: (paperId: string) => void;
  onSelectBookId?: (bookId: string) => void;
  onSelectFacultyId?: (facultyId: string) => void;
}

const NODE_COLORS: Record<
  ResearchMindMapNodeKind,
  { fill: string; stroke: string; text: string }
> = {
  ROOT: { fill: "#4f46e5", stroke: "#312e81", text: "#ffffff" },
  BRANCH: { fill: "#0ea5e9", stroke: "#0369a1", text: "#ffffff" },
  DIRECTION: { fill: "#ede9fe", stroke: "#7c3aed", text: "#4c1d95" },
  PAPER: { fill: "#dcfce7", stroke: "#15803d", text: "#14532d" },
  BOOK: { fill: "#e0f2fe", stroke: "#0284c7", text: "#0c4a6e" },
  FACULTY: { fill: "#fef3c7", stroke: "#d97706", text: "#78350f" },
  SKILL: { fill: "#fce7f3", stroke: "#db2777", text: "#831843" },
  OPPORTUNITY: { fill: "#ccfbf1", stroke: "#0d9488", text: "#134e4a" },
};

interface PositionedNode {
  node: ResearchMindMapNode;
  x: number;
  y: number;
  w: number;
  h: number;
  parentId?: string;
}

function buildTreeLayout(
  root: ResearchMindMapNode,
  collapsedIds: Set<string>
): {
  nodes: PositionedNode[];
  edges: Array<{ x1: number; y1: number; x2: number; y2: number; stroke: string }>;
  width: number;
  height: number;
} {
  const nodes: PositionedNode[] = [];
  const edges: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    stroke: string;
  }> = [];

  const branches = root.children ?? [];
  let currentY = 34;

  const branchPositions: Array<{
    branch: ResearchMindMapNode;
    bx: number;
    by: number;
    bw: number;
    bh: number;
  }> = [];

  for (const branch of branches) {
    const isCollapsed = collapsedIds.has(branch.id);
    const children = isCollapsed ? [] : branch.children ?? [];
    const childCount = children.length;
    const blockHeight = Math.max(44, childCount * 40);
    const by = currentY + blockHeight / 2 - 16;
    const bx = 215;
    const bw = 138;
    const bh = 32;

    branchPositions.push({ branch, bx, by, bw, bh });
    nodes.push({ node: branch, x: bx, y: by, w: bw, h: bh, parentId: root.id });

    children.forEach((child, cIdx) => {
      const cy = currentY + cIdx * 38;
      const cx = 398;
      const cw = 210;
      const ch = 30;
      nodes.push({ node: child, x: cx, y: cy, w: cw, h: ch, parentId: branch.id });
      edges.push({
        x1: bx + bw,
        y1: by + bh / 2,
        x2: cx,
        y2: cy + ch / 2,
        stroke: NODE_COLORS[child.kind].stroke,
      });
    });

    currentY += blockHeight + 18;
  }

  const totalHeight = Math.max(320, currentY + 20);
  const rootW = 158;
  const rootH = 44;
  const rootX = 18;
  const rootY = totalHeight / 2 - rootH / 2;

  nodes.unshift({ node: root, x: rootX, y: rootY, w: rootW, h: rootH });

  for (const bp of branchPositions) {
    edges.unshift({
      x1: rootX + rootW,
      y1: rootY + rootH / 2,
      x2: bp.bx,
      y2: bp.by + bp.bh / 2,
      stroke: "#6366f1",
    });
  }

  return { nodes, edges, width: 640, height: totalHeight };
}

export function ResearchMindMap({
  root,
  onSelectPaperId,
  onSelectBookId,
  onSelectFacultyId,
}: ResearchMindMapProps) {
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [selectedNode, setSelectedNode] = useState<ResearchMindMapNode>(root);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isExpandedModal, setIsExpandedModal] = useState(false);

  const draggingRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0 });

  const layout = useMemo(
    () => buildTreeLayout(root, collapsedIds),
    [root, collapsedIds]
  );

  const toggleBranch = (branchId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(branchId)) {
        next.delete(branchId);
      } else {
        next.add(branchId);
      }
      return next;
    });
  };

  const handleMouseDown = (e: MouseEvent<SVGSVGElement>) => {
    if ((e.target as HTMLElement).closest(".rmm-node-group")) return;
    draggingRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
  };

  const handleMouseMove = (e: MouseEvent<SVGSVGElement>) => {
    if (!draggingRef.current.active) return;
    const dx = (e.clientX - draggingRef.current.startX) / zoom;
    const dy = (e.clientY - draggingRef.current.startY) / zoom;
    setPan({
      x: draggingRef.current.origPanX + dx,
      y: draggingRef.current.origPanY + dy,
    });
  };

  const handleMouseUp = () => {
    draggingRef.current.active = false;
  };

  const handleResetView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setCollapsedIds(new Set());
  };

  const renderSvgCanvas = (tall: boolean) => (
    <div className={`rmm-canvas-wrap ${tall ? "rmm-tall" : ""}`}>
      <div className="rmm-toolbar">
        <div className="rmm-zoom-controls">
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => setZoom((z) => Math.min(2, Number((z + 0.2).toFixed(2))))}
            title="Zoom in"
          >
            +
          </button>
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.2).toFixed(2))))}
            title="Zoom out"
          >
            −
          </button>
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={handleResetView}
            title="Reset zoom, pan and expand all branches"
          >
            Reset
          </button>
        </div>

        {!tall && (
          <button
            type="button"
            className="secondary-btn btn-sm"
            onClick={() => setIsExpandedModal(true)}
          >
            Expand View
          </button>
        )}
      </div>

      <svg
        viewBox={`0 0 ${layout.width} ${layout.height}`}
        className="rmm-svg"
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        role="img"
        aria-label={`Interactive research mind map for ${root.label}`}
      >
        <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
          {layout.edges.map((edge, idx) => {
            const midX = (edge.x1 + edge.x2) / 2;
            const pathD = `M ${edge.x1} ${edge.y1} C ${midX} ${edge.y1}, ${midX} ${edge.y2}, ${edge.x2} ${edge.y2}`;
            return (
              <path
                key={idx}
                d={pathD}
                fill="none"
                stroke={edge.stroke}
                strokeOpacity={0.55}
                strokeWidth="1.6"
              />
            );
          })}

          {layout.nodes.map(({ node, x, y, w, h }) => {
            const colors = NODE_COLORS[node.kind];
            const isSelected = selectedNode.id === node.id;
            const hasChildren = (node.children?.length ?? 0) > 0;
            const isCollapsed = collapsedIds.has(node.id);
            const displayLabel =
              node.label.length > 26
                ? `${node.label.slice(0, 24)}…`
                : node.label;

            return (
              <g
                key={node.id}
                className="rmm-node-group"
                onClick={() => {
                  setSelectedNode(node);
                  if (node.kind === "BRANCH" && hasChildren) {
                    toggleBranch(node.id);
                  }
                }}
              >
                <rect
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx="8"
                  fill={colors.fill}
                  stroke={isSelected ? "#111827" : colors.stroke}
                  strokeWidth={isSelected ? "2.2" : "1.2"}
                />
                <text
                  x={x + 10}
                  y={y + h / 2 + 3.5}
                  fontSize={node.kind === "ROOT" ? "11.5" : "10"}
                  fontWeight={node.kind === "ROOT" || node.kind === "BRANCH" ? "700" : "600"}
                  fill={colors.text}
                >
                  {displayLabel}
                </text>
                {node.kind === "BRANCH" && hasChildren && (
                  <text
                    x={x + w - 14}
                    y={y + h / 2 + 3.5}
                    fontSize="11"
                    fontWeight="700"
                    fill={colors.text}
                  >
                    {isCollapsed ? "+" : "−"}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Interactive Node Details Inspector */}
      <div className="rmm-node-inspector">
        <div className="rmm-inspector-head">
          <span className="badge badge-level-subtle">{selectedNode.kind}</span>
          <strong>{selectedNode.label}</strong>
        </div>
        {selectedNode.subtitle && (
          <p className="rmm-inspector-sub">{selectedNode.subtitle}</p>
        )}
        {selectedNode.details && (
          <p className="rmm-inspector-details">{selectedNode.details}</p>
        )}

        <div className="rmm-inspector-actions">
          {selectedNode.kind === "PAPER" && selectedNode.refId && onSelectPaperId && (
            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={() => {
                setIsExpandedModal(false);
                onSelectPaperId(selectedNode.refId!);
              }}
            >
              Inspect Paper Breakdown
            </button>
          )}
          {selectedNode.url && (
            <a
              href={selectedNode.url}
              target="_blank"
              rel="noopener noreferrer"
              className="secondary-btn btn-sm"
            >
              Open Original Source
            </a>
          )}
          {selectedNode.kind === "BOOK" && selectedNode.refId && onSelectBookId && (
            <button
              type="button"
              className="secondary-btn btn-sm"
              onClick={() => {
                setIsExpandedModal(false);
                onSelectBookId(selectedNode.refId!);
              }}
            >
              Open Library Book
            </button>
          )}
          {selectedNode.kind === "FACULTY" &&
            selectedNode.refId &&
            onSelectFacultyId && (
              <button
                type="button"
                className="secondary-btn btn-sm"
                onClick={() => {
                  setIsExpandedModal(false);
                  onSelectFacultyId(selectedNode.refId!);
                }}
              >
                View Faculty Profile
              </button>
            )}
        </div>
      </div>
    </div>
  );

  return (
    <>
      {renderSvgCanvas(false)}

      {isExpandedModal && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Expanded Research Mind Map"
          onClick={(e) => {
            if (e.target === e.currentTarget) setIsExpandedModal(false);
          }}
        >
          <div className="modal-card rmm-expanded-modal">
            <button
              type="button"
              className="modal-close-btn"
              onClick={() => setIsExpandedModal(false)}
              aria-label="Close expanded mind map"
            >
              <CloseIcon className="icon-sm" />
            </button>
            <div className="rmm-modal-head">
              <CompassIcon className="icon-sm" />
              <div>
                <h3>Interactive Research Mind Map — {root.label}</h3>
                <p className="dashboard-sub">
                  Drag to pan, zoom in/out, click branch nodes to collapse/expand, and select nodes for live details.
                </p>
              </div>
            </div>
            {renderSvgCanvas(true)}
          </div>
        </div>
      )}
    </>
  );
}
