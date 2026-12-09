import {
  Background,
  Controls,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { type ReactNode } from "react";
import { type Artifact } from "@handovr/contracts";
import { Badge, label, State } from "./ui.js";

type Diagram = Extract<
  Artifact,
  { type: "process_workflow" | "knowledge_graph" }
>;

export default function Graph({
  artifact,
  cite,
}: {
  artifact: Diagram;
  cite: (ids: string[]) => ReactNode;
}) {
  const nodes: Node[] = artifact.nodes.map((item, index) => ({
    id: item.id,
    position: { x: (index % 3) * 245, y: Math.floor(index / 3) * 122 },
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    zIndex: 1,
    data: {
      label: (
        <>
          <small>{label(item.kind ?? "entity")}</small>
          <strong>{item.label}</strong>
        </>
      ),
    },
    className: "diagram-node " + item.support,
    ariaLabel: label(item.kind ?? "entity") + ": " + item.label,
  }));
  const edges: Edge[] = artifact.edges.map((item) => ({
    id: item.id,
    source: item.from,
    target: item.to,
    label:
      "label" in item ? item.label : (item.condition ?? label(item.support)),
    ...(item.support !== "unknown" && {
      markerEnd: { type: MarkerType.ArrowClosed, color: "#31786a" },
    }),
    style: {
      stroke: item.support === "unknown" ? "#849395" : "#31786a",
      strokeWidth: 2,
      strokeDasharray: item.support === "direct" ? undefined : "6 5",
    },
  }));
  const nodeName = (id: string) =>
    artifact.nodes.find((item) => item.id === id)?.label ?? id;
  const jump = (id: string) => {
    const record = document.getElementById("diagram-" + id);
    record?.scrollIntoView({ block: "nearest" });
    record?.focus();
  };
  if (!nodes.length) return <State title="No supported diagram entities" />;
  return (
    <>
      <div className="graph-legend">
        <Badge value="direct" /> <Badge value="inferred" />{" "}
        <Badge value="unknown" />
        <p>
          Arrows show supported or inferred direction. Unknown connections have
          no arrow.
        </p>
      </div>
      <div
        className="graph"
        aria-label={
          artifact.type === "process_workflow"
            ? "Process workflow diagram"
            : "Knowledge graph diagram"
        }
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          onNodeClick={(_event, node) => jump(node.id)}
          onEdgeClick={(_event, edge) => jump(edge.id)}
          minZoom={0.15}
          maxZoom={2}
          nodesDraggable={false}
          nodesConnectable={false}
          panOnDrag
          zoomOnScroll={false}
          deleteKeyCode={null}
        >
          <Background gap={20} color="#d5e5df" />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <h3>Entities and evidence</h3>
      <ul className="diagram-list">
        {artifact.nodes.map((item) => (
          <li key={item.id} id={"diagram-" + item.id} tabIndex={-1}>
            <div className="record-meta">
              <strong>{item.label}</strong>
              <span>{label(item.kind ?? "entity")}</span>
              <Badge value={item.support} />
            </div>
            {cite(item.sourceClaimIds)}
          </li>
        ))}
      </ul>
      <h3>
        {artifact.type === "process_workflow" ? "Transitions" : "Relationships"}
      </h3>
      {edges.length === 0 && <p className="muted">No connections recorded.</p>}
      <ul className="diagram-list">
        {artifact.edges.map((item) => (
          <li key={item.id} id={"diagram-" + item.id} tabIndex={-1}>
            <div className="record-meta">
              <strong>
                {nodeName(item.from)} {item.support === "unknown" ? "—" : "→"}{" "}
                {nodeName(item.to)}
              </strong>
              <Badge value={item.support} />
            </div>
            <p>{"label" in item ? item.label : item.condition}</p>
            {cite(item.sourceClaimIds)}
          </li>
        ))}
      </ul>
      {artifact.type === "process_workflow" &&
        artifact.unknownBranches.length > 0 && (
          <>
            <h3>Unknown branches</h3>
            <ul>
              {artifact.unknownBranches.map((item, index) => (
                <li key={item.nodeId + index}>
                  {nodeName(item.nodeId)} · {item.description}
                </li>
              ))}
            </ul>
          </>
        )}
    </>
  );
}
