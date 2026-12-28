import type { ManagedAgent } from '../lib/api';

export type Station = {
  id: string;
  code: string;
  name: string;
  purpose: string;
  current: string;
  reportsTo: string;
  status: 'working' | 'review' | 'ready';
};

export const OWNER: Station = {
  id: 'ceo', code: 'CEO', name: 'You — CEO / Director', purpose: 'Organization owner',
  current: 'Direction, final approval, and accountability', reportsTo: 'No one', status: 'working',
};

export const BRAIN_COLLABORATORS: Station[] = [
  { id: 'brain-chatgpt', code: 'GPT', name: 'ChatGPT', purpose: 'Shared Brain collaborator', current: 'Manual brief and update sharing', reportsTo: 'No one', status: 'ready' },
  { id: 'brain-codex', code: 'CDX', name: 'Codex', purpose: 'Shared Brain collaborator', current: 'Manual brief and update sharing', reportsTo: 'No one', status: 'ready' },
];

export function reportingManager(station: Station, stations: Station[]): Station | undefined {
  if (station.id === 'brain' || station.id === 'dot') return;
  return stations.find((candidate) => candidate.id !== 'brain' &&
    candidate.id !== station.id && candidate.name === station.reportsTo);
}

const LEGACY_REVIEW_NAME = 'Managers';
export const REVIEW_STATION_NAME = 'Quality + Approvals';

/** Rename the saved review station, unless its owner already gave it another name. */
export function renameLegacyReviewStation(stations: Station[]): Station[] {
  const legacy = stations.find((station) => station.id === 'managers');
  if (legacy?.name !== LEGACY_REVIEW_NAME ||
    stations.some((station) => station.name === REVIEW_STATION_NAME)) return stations;
  return stations.map((station) => {
    if (station === legacy) {
      return { ...station, name: REVIEW_STATION_NAME, code: station.code === 'MGR' ? 'QLT' : station.code };
    }
    return station.reportsTo === LEGACY_REVIEW_NAME
      ? { ...station, reportsTo: REVIEW_STATION_NAME } : station;
  });
}

export type StationHealth = { kind: 'running' | 'idle' | 'paused' | 'blocked' | 'unknown'; label: string };

/** Only a linked agent has a real status; never infer one from the station note. */
export function stationHealth(agent: ManagedAgent | undefined, linked: boolean): StationHealth {
  if (!agent) return { kind: 'unknown', label: linked ? 'Unavailable' : 'No agent' };
  switch (agent.status) {
    case 'running': return { kind: 'running', label: 'Running' };
    case 'idle': return { kind: 'idle', label: 'Idle' };
    case 'paused': return { kind: 'paused', label: 'Paused' };
    default: return { kind: 'blocked', label: 'Blocked' };
  }
}

export function lastUpdated(agent: ManagedAgent | undefined, now = Date.now()): string {
  const seconds = Math.max(agent?.updated_at ?? 0, agent?.last_run_at ?? 0);
  if (!seconds) return 'No live updates';
  const minutes = Math.floor((now / 1000 - seconds) / 60);
  if (minutes < 1) return 'Updated just now';
  if (minutes < 60) return `Updated ${minutes}m ago`;
  if (minutes < 1440) return `Updated ${Math.floor(minutes / 60)}h ago`;
  return `Updated ${Math.floor(minutes / 1440)}d ago`;
}

export type LayoutMode = 'wide' | 'branches' | 'outline';
export type Box = { x: number; y: number; width: number; height: number };
export type OrganizationLayout = {
  mode: LayoutMode;
  width: number;
  height: number;
  boxes: Record<string, Box>;
  /** Encloses every agent that shares the brain. */
  frame: Box;
  /** Reporting lines; `elbow` lines run down the manager's left edge. */
  links: { source: string; target: string; elbow: boolean }[];
};

const CARD_WIDTH = 176;
const CARD_HEIGHT = 180;
/** The owner and shared service cards carry no agent status. */
const SHORT_HEIGHT = 124;
const GAP = 14;
const LEVEL_GAP = 48;
const STACK_GAP = 16;
const INDENT = 26;
const FRAME_PAD = 16;
const FRAME_TOP = 38;
const TOP = 34;
const PEER_GAP = 36;
/** Smallest scale that keeps card text readable. */
const MIN_SCALE = 0.87;

type Placed = { boxes: Record<string, Box>; width: number; height: number; anchor: number };

function shift(boxes: Record<string, Box>, x: number, y: number): Record<string, Box> {
  return Object.fromEntries(Object.entries(boxes)
    .map(([id, box]) => [id, { ...box, x: box.x + x, y: box.y + y }]));
}

function buildLayout(stations: Station[], mode: LayoutMode): OrganizationLayout {
  const agents = stations.filter((station) => station.id !== 'brain');
  const children = new Map<string, string[]>();
  const placed = new Set<string>();
  for (const station of agents) {
    const parent = station.id === 'dot' ? OWNER.id : reportingManager(station, stations)?.id;
    if (parent) children.set(parent, [...(children.get(parent) ?? []), station.id]);
  }
  const links: OrganizationLayout['links'] = [];
  // Stations at this depth and below stack in an indented column.
  const columnDepth = mode === 'wide' ? Infinity : mode === 'branches' ? 1 : 0;

  const place = (id: string, depth: number): Placed => {
    placed.add(id);
    const own = { x: 0, y: 0, width: CARD_WIDTH, height: CARD_HEIGHT };
    // A saved reporting loop must not recurse forever.
    const reports = (children.get(id) ?? []).filter((child) => !placed.has(child));
    const elbow = depth >= columnDepth;
    if (elbow) {
      let boxes: Record<string, Box> = { [id]: own };
      let y = CARD_HEIGHT;
      let width = CARD_WIDTH;
      for (const child of reports) {
        if (placed.has(child)) continue;
        links.push({ source: child, target: id, elbow });
        const branch = place(child, depth + 1);
        boxes = { ...boxes, ...shift(branch.boxes, INDENT, y + STACK_GAP) };
        y += STACK_GAP + branch.height;
        width = Math.max(width, INDENT + branch.width);
      }
      return { boxes, width, height: y, anchor: CARD_WIDTH / 2 };
    }
    let boxes: Record<string, Box> = {};
    let x = 0;
    let height = 0;
    const anchors: number[] = [];
    for (const child of reports) {
      if (placed.has(child)) continue;
      links.push({ source: child, target: id, elbow });
      const branch = place(child, depth + 1);
      boxes = { ...boxes, ...shift(branch.boxes, x, CARD_HEIGHT + LEVEL_GAP) };
      anchors.push(x + branch.anchor);
      x += branch.width + GAP;
      height = Math.max(height, LEVEL_GAP + branch.height);
    }
    const anchor = anchors.length
      ? Math.max(CARD_WIDTH / 2, (anchors[0] + anchors[anchors.length - 1]) / 2) : CARD_WIDTH / 2;
    return {
      boxes: { ...boxes, [id]: { ...own, x: anchor - CARD_WIDTH / 2 } },
      width: Math.max(x - GAP, anchor + CARD_WIDTH / 2), height: CARD_HEIGHT + height, anchor,
    };
  };

  // Dot leads the tree; stations without a known manager follow as their own trees.
  const targets = new Set([...children.values()].flat());
  const roots = agents.filter((station) => station.id === 'dot' || !targets.has(station.id))
    .sort((a, b) => Number(b.id === 'dot') - Number(a.id === 'dot'));
  let boxes: Record<string, Box> = {};
  let treeWidth = 0;
  let treeHeight = 0;
  let anchor = CARD_WIDTH / 2;
  const addTree = (id: string) => {
    const tree = place(id, 0);
    if (id === 'dot') anchor = tree.anchor;
    const y = treeHeight ? treeHeight + LEVEL_GAP : 0;
    boxes = { ...boxes, ...shift(tree.boxes, 0, y) };
    treeWidth = Math.max(treeWidth, tree.width);
    treeHeight = y + tree.height;
  };
  for (const root of roots) addTree(root.id);
  // Whatever is left belongs to a reporting loop.
  for (const station of agents) if (!placed.has(station.id)) addTree(station.id);

  const frameY = TOP + SHORT_HEIGHT + LEVEL_GAP - 12;
  const frame = {
    x: 0, y: frameY, width: treeWidth + FRAME_PAD * 2, height: treeHeight + FRAME_TOP + FRAME_PAD,
  };
  boxes = shift(boxes, FRAME_PAD, frameY + FRAME_TOP);
  const owner = {
    x: FRAME_PAD + anchor - CARD_WIDTH / 2, y: TOP, width: CARD_WIDTH, height: SHORT_HEIGHT,
  };
  boxes[OWNER.id] = owner;
  if (placed.has('dot')) links.push({ source: 'dot', target: OWNER.id, elbow: false });

  const short = { width: CARD_WIDTH, height: SHORT_HEIGHT };
  const [first, second] = BRAIN_COLLABORATORS;
  let width = frame.width;
  let height = frame.y + frame.height;
  if (mode === 'wide') {
    // Shared Brain sits level with the owner, between its two collaborators.
    const step = CARD_WIDTH + PEER_GAP;
    const rowWidth = step * 2 + CARD_WIDTH;
    const x = Math.max(frame.width - rowWidth, owner.x + CARD_WIDTH + PEER_GAP);
    boxes[first.id] = { ...short, x, y: TOP };
    boxes.brain = { ...short, x: x + step, y: TOP };
    boxes[second.id] = { ...short, x: x + step * 2, y: TOP };
    width = Math.max(width, x + rowWidth);
    frame.width = width;
  } else if (mode === 'branches') {
    const x = frame.width + PEER_GAP * 1.5;
    const y = frame.y + FRAME_TOP;
    const step = SHORT_HEIGHT + PEER_GAP;
    boxes[first.id] = { ...short, x, y };
    boxes.brain = { ...short, x, y: y + step };
    boxes[second.id] = { ...short, x, y: y + step * 2 };
    width = x + CARD_WIDTH;
    height = Math.max(height, y + step * 2 + SHORT_HEIGHT);
  } else {
    const y = height + PEER_GAP;
    boxes.brain = { ...short, x: FRAME_PAD, y };
    boxes[first.id] = { ...short, x: FRAME_PAD + INDENT, y: y + SHORT_HEIGHT + STACK_GAP };
    boxes[second.id] = { ...short, x: FRAME_PAD + INDENT, y: y + (SHORT_HEIGHT + STACK_GAP) * 2 };
    height = y + SHORT_HEIGHT * 3 + STACK_GAP * 2;
  }
  return { mode, width, height, boxes, frame, links };
}

/** Pick the widest arrangement whose text stays readable at this width. */
export function organizationLayout(stations: Station[], available: number): OrganizationLayout {
  for (const mode of ['wide', 'branches'] as const) {
    const layout = buildLayout(stations, mode);
    if (layout.width * MIN_SCALE <= available) return layout;
  }
  return buildLayout(stations, 'outline');
}
