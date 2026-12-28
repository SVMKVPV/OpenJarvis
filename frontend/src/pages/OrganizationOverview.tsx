import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Background, Handle, MarkerType, Position, ReactFlow,
  type Edge, type Node, type NodeProps,
} from '@xyflow/react';

import type { ManagedAgent } from '../lib/api';
import { DEFAULT_COMMAND_ACCENT } from '../lib/command-accent';
import {
  BRAIN_COLLABORATORS, OWNER, lastUpdated, organizationLayout, stationHealth,
  type Station,
} from './organization-layout';

type StationData = { station: Station; agent?: ManagedAgent; linked: boolean; onOpen: (id: string) => void };
type StationNode = Node<StationData, 'organization'>;
type FrameNode = Node<{ brainOffset: number; label: string }, 'frame'>;

const isCollaborator = (id: string) => BRAIN_COLLABORATORS.some((station) => station.id === id);

export function StationCard({ station, agent, linked, onOpen }: StationData) {
  const isOwner = station.id === OWNER.id;
  const isBrain = station.id === 'brain';
  const isPeer = isBrain || isCollaborator(station.id);
  const health = isOwner || isPeer ? null : stationHealth(agent, linked);
  const updated = health && lastUpdated(agent);
  const footer = isOwner ? 'Organization owner'
    : isBrain ? 'Shared by every agent'
    : isPeer ? 'Works through Shared Brain'
    : `Reports to ${station.reportsTo}`;
  const content = <>
    <div className="org-node-head">
      <span>{station.code}</span>
      {health && <span className="org-node-status" data-status={health.kind}><i />{health.label}</span>}
    </div>
    <strong>{station.name}</strong>
    <small>{station.current}</small>
    {updated && <time>{updated}</time>}
    <em>{footer}</em>
  </>;
  if (isOwner) return <div className="org-node owner-node" data-station={station.id}>{content}</div>;
  const target = isCollaborator(station.id) ? 'Shared Brain' : station.name;
  return (
    <button type="button" className={`org-node ${isPeer ? 'brain-node' : ''}`} data-station={station.id}
      title={`${station.name}: ${station.current}`}
      aria-label={[
        isCollaborator(station.id) ? `${station.name}. Open Shared Brain workstation` : `Open ${target} workstation`,
        station.current, health?.label, updated, footer,
      ].filter(Boolean).join('. ')}
      onClick={(event) => {
        event.stopPropagation();
        onOpen(isCollaborator(station.id) ? 'brain' : station.id);
      }}>
      {content}
    </button>
  );
}

/** Keeps arrow tips clear of the card shadow. */
const ARROW_CLEARANCE = -7;

function OrganizationStation({ data }: NodeProps<StationNode>) {
  return <>
    <Handle type="source" position={Position.Top} id="up" />
    <Handle type="source" position={Position.Left} id="left" />
    <Handle type="source" position={Position.Right} id="right" />
    <Handle type="source" position={Position.Bottom} id="down" />
    <Handle type="target" position={Position.Top} id="in-top" />
    <Handle type="target" position={Position.Left} id="in-left" />
    <Handle type="target" position={Position.Right} id="in-right" />
    <Handle type="target" position={Position.Bottom} id="in-bottom" style={{ bottom: ARROW_CLEARANCE }} />
    <Handle type="target" position={Position.Bottom} id="in-elbow" style={{ left: 12, bottom: ARROW_CLEARANCE }} />
    <StationCard {...data} />
  </>;
}

function BrainFrame({ data }: NodeProps<FrameNode>) {
  return (
    <div className="org-frame">
      <span>{data.label}</span>
      <Handle type="target" position={Position.Top} id="top" style={{ left: data.brainOffset }} />
      <Handle type="target" position={Position.Right} id="right" style={{ top: data.brainOffset }} />
      <Handle type="target" position={Position.Bottom} id="bottom" style={{ left: data.brainOffset }} />
    </div>
  );
}

const nodeTypes = { organization: OrganizationStation, frame: BrainFrame };

export function OrganizationOverview({ stations, stationAgents, linkedStationIds, onOpen, accent }: {
  stations: Station[];
  stationAgents: ReadonlyMap<string, ManagedAgent>;
  linkedStationIds: ReadonlySet<string>;
  onOpen: (id: string) => void;
  accent: string;
}) {
  const mapRef = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const observer = new ResizeObserver(() => setWidth(map.clientWidth));
    observer.observe(map);
    return () => observer.disconnect();
  }, []);

  const padding = width < 700 ? 10 : 20;
  const available = Math.max(width - padding * 2, 1);
  const layout = useMemo(() => organizationLayout(stations, available), [stations, available]);
  const zoom = Math.min(available / layout.width, 1.15);
  const viewport = { x: (width - layout.width * zoom) / 2, y: padding, zoom };

  const nodes = useMemo<(StationNode | FrameNode)[]>(() => {
    const brain = layout.boxes.brain;
    const { frame } = layout;
    const brainOffset = layout.mode === 'branches'
      ? brain.y + brain.height / 2 - frame.y : brain.x + brain.width / 2 - frame.x;
    // The full label only fits left of the line from Dot to the owner.
    const owner = layout.boxes[OWNER.id];
    const label = owner.x + owner.width / 2 > 260
      ? 'Every agent in this frame shares one brain' : 'Shared Brain';
    return [
      {
        id: 'brain-frame', type: 'frame', position: { x: frame.x, y: frame.y },
        width: frame.width, height: frame.height, zIndex: -1, data: { brainOffset, label },
      },
      ...[OWNER, ...stations, ...BRAIN_COLLABORATORS].map((station): StationNode => {
        const box = layout.boxes[station.id];
        return {
          id: station.id, type: 'organization', position: { x: box.x, y: box.y },
          width: box.width, height: box.height,
          data: {
            station, agent: stationAgents.get(station.id),
            linked: linkedStationIds.has(station.id), onOpen,
          },
        };
      }),
    ];
  }, [layout, stations, stationAgents, linkedStationIds, onOpen]);

  const edges = useMemo<Edge[]>(() => {
    const color = accent === DEFAULT_COMMAND_ACCENT ? '#d6ad52' : accent;
    const reporting = layout.links.map(({ source, target, elbow }): Edge => ({
      id: `org-${source}-${target}`, source, target,
      sourceHandle: elbow ? 'left' : 'up', targetHandle: elbow ? 'in-elbow' : 'in-bottom',
      type: 'smoothstep', animated: source === 'dot',
      pathOptions: { offset: 14, borderRadius: 0 },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 18, height: 18 },
      style: { stroke: color, strokeWidth: 1.6 },
    } as Edge));
    const shared = { type: 'straight', style: { stroke: '#b59c66', strokeWidth: 1.5, strokeDasharray: '5 5' } };
    const [first, second] = BRAIN_COLLABORATORS.map((station) => station.id);
    const [toFrame, frameSide, toFirst, inFirst, toSecond, inSecond] = {
      wide: ['down', 'top', 'left', 'in-right', 'right', 'in-left'],
      branches: ['left', 'right', 'up', 'in-bottom', 'down', 'in-top'],
      outline: ['up', 'bottom', '', '', '', ''],
    }[layout.mode];
    const frameEdge: Edge = {
      ...shared, id: 'brain-frame-link', source: 'brain', sourceHandle: toFrame,
      target: 'brain-frame', targetHandle: frameSide,
    };
    if (layout.mode === 'outline') {
      return [...reporting, frameEdge, ...[first, second].map((source): Edge => ({
        ...shared, type: 'smoothstep', id: `brain-${source}`, source, sourceHandle: 'left',
        target: 'brain', targetHandle: 'in-elbow', pathOptions: { offset: 14, borderRadius: 0 },
      } as Edge))];
    }
    return [
      ...reporting, frameEdge,
      { ...shared, id: `brain-${first}`, source: 'brain', sourceHandle: toFirst, target: first, targetHandle: inFirst },
      { ...shared, id: `brain-${second}`, source: 'brain', sourceHandle: toSecond, target: second, targetHandle: inSecond },
    ];
  }, [layout, accent]);

  return (
    <main className="overview-page">
      <div className="view-heading"><div><span>ORGANIZATION OVERVIEW</span><h2>Chain of command + shared communication</h2><p>Solid arrows report upward to you. Shared Brain is a peer service: the dashed frame marks every agent connected to it.</p></div><div className="overview-legend"><span><i data-kind="reporting" /> Reporting</span><span><i data-kind="brain" /> Shared Brain</span><span>Click a station to open</span></div></div>
      <section className="organization-map" ref={mapRef} aria-label="Organization connection overview"
        style={{ height: Math.ceil(layout.height * zoom + padding * 2) + 2 }}>
        <p className="organization-count">{stations.length} stations + you + {BRAIN_COLLABORATORS.length} collaborators</p>
        {width > 0 && (
          <ReactFlow<StationNode | FrameNode> nodes={nodes} edges={edges} nodeTypes={nodeTypes}
            viewport={viewport} minZoom={0.1}
            onNodeClick={(_, node) => {
              if (node.type === 'organization' && node.id !== OWNER.id) {
                node.data.onOpen(isCollaborator(node.id) ? 'brain' : node.id);
              }
            }}
            nodesDraggable={false} nodesConnectable={false} nodesFocusable={false} edgesFocusable={false}
            elementsSelectable={false} panOnDrag={false} zoomOnScroll={false} zoomOnPinch={false}
            zoomOnDoubleClick={false} preventScrolling={false}>
            <Background color="#211a0c" gap={24} size={1} />
          </ReactFlow>
        )}
      </section>
      <div className="overview-summary">
        <div><span>EXECUTIVE CHAIN</span><strong>Teams → Management → Dot → You</strong><small>Formal accountability remains separate from shared communication.</small></div>
        <div><span>YOUR ASSISTANT</span><strong>Dot → CEO / Director</strong><small>Dot is your personal agent, command link, and consolidated briefing layer.</small></div>
        <div><span>SHARED COMMUNICATION</span><strong>Every agent ↔ Shared Brain</strong><small>Common context, ownership tracking, and duplicate-work prevention.</small></div>
      </div>
    </main>
  );
}
