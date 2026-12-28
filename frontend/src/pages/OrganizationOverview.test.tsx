import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { ManagedAgent } from '../lib/api';
import { StationCard } from './OrganizationOverview';
import {
  BRAIN_COLLABORATORS, OWNER, REVIEW_STATION_NAME, lastUpdated, organizationLayout,
  renameLegacyReviewStation, stationHealth, type Box, type Station,
} from './organization-layout';

const station = (id: string, name: string, reportsTo: string): Station => ({
  id, name, reportsTo, code: id.slice(0, 3).toUpperCase(), purpose: 'Demo purpose', current: 'Demo note', status: 'ready',
});
const STATIONS = [
  station('brain', 'Shared Brain', 'No one'),
  station('dot', 'Dot', 'CEO / Director'),
  station('gm', 'General Manager', 'Dot'),
  station('ops', 'Operations Manager', 'Dot'),
  ...['a', 'b', 'c'].map((id) => station(id, `Team ${id}`, 'General Manager')),
  ...['d', 'e', 'f', 'g'].map((id) => station(id, `Team ${id}`, 'Operations Manager')),
];
const agent = (status: ManagedAgent['status'], extra: Partial<ManagedAgent> = {}): ManagedAgent => ({
  id: 'demo', name: 'Demo agent', agent_type: 'demo', config: {}, status, summary_memory: '',
  created_at: 0, updated_at: 0, ...extra,
});
const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width &&
  a.y < b.y + b.height && b.y < a.y + a.height;

describe('organization layout', () => {
  it.each([[1262, 'wide'], [860, 'branches'], [300, 'outline']] as const)(
    'fits every card at %ipx without overlap', (width, mode) => {
      const layout = organizationLayout(STATIONS, width);
      const cards = Object.entries(layout.boxes);
      expect(layout.mode).toBe(mode);
      expect(cards).toHaveLength(STATIONS.length + 1 + BRAIN_COLLABORATORS.length);
      expect(width / layout.width).toBeGreaterThanOrEqual(0.87);
      cards.forEach(([, box], index) => {
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(layout.width);
        expect(box.y + box.height).toBeLessThanOrEqual(layout.height);
        for (const [, other] of cards.slice(index + 1)) expect(overlaps(box, other)).toBe(false);
      });
    });

  it('keeps Shared Brain and its collaborators outside the agent frame', () => {
    for (const width of [1262, 860, 300]) {
      const { boxes, frame } = organizationLayout(STATIONS, width);
      for (const id of ['brain', ...BRAIN_COLLABORATORS.map((item) => item.id), OWNER.id]) {
        expect(overlaps(boxes[id], frame)).toBe(false);
      }
      expect(overlaps(boxes.dot, frame)).toBe(true);
    }
    expect(organizationLayout(STATIONS, 1262).boxes.brain.y)
      .toBe(organizationLayout(STATIONS, 1262).boxes[OWNER.id].y);
  });

  it('still places stations with a missing manager or a reporting loop', () => {
    const stations = [...STATIONS, station('lost', 'Lost', 'Nobody'),
      station('x', 'Loop X', 'Loop Y'), station('y', 'Loop Y', 'Loop X')];
    for (const width of [3000, 860, 300]) {
      const { boxes } = organizationLayout(stations, width);
      for (const item of stations) expect(boxes[item.id]).toBeDefined();
    }
  });
});

describe('review station rename', () => {
  const saved = [station('managers', 'Managers', 'Operations Manager'), station('z', 'Team z', 'Managers')];

  it('renames the saved default and keeps its reports attached', () => {
    const [review, report] = renameLegacyReviewStation(saved);
    expect(review.name).toBe(REVIEW_STATION_NAME);
    expect(report.reportsTo).toBe(REVIEW_STATION_NAME);
  });

  it('leaves a custom name or a name conflict alone', () => {
    const custom = [{ ...saved[0], name: 'My reviewers' }];
    const conflict = [...saved, station('other', REVIEW_STATION_NAME, 'Dot')];
    expect(renameLegacyReviewStation(custom)).toBe(custom);
    expect(renameLegacyReviewStation(conflict)).toBe(conflict);
  });
});

describe('station status', () => {
  it('reports real agent states and never invents one', () => {
    expect(stationHealth(undefined, false).label).toBe('No agent');
    expect(stationHealth(undefined, true).label).toBe('Unavailable');
    expect(stationHealth(agent('running'), true).kind).toBe('running');
    for (const status of ['error', 'stalled', 'needs_attention', 'budget_exceeded'] as const) {
      expect(stationHealth(agent(status), true).kind).toBe('blocked');
    }
  });

  it('uses the latest agent timestamp', () => {
    const now = 1_000_000_000;
    expect(lastUpdated(undefined, now)).toBe('No live updates');
    expect(lastUpdated(agent('idle', { updated_at: 1, last_run_at: now / 1000 - 300 }), now)).toBe('Updated 5m ago');
    expect(lastUpdated(agent('idle', { updated_at: now / 1000 - 7200 }), now)).toBe('Updated 2h ago');
  });

  it('shows status, note and manager on the card', () => {
    const markup = renderToStaticMarkup(
      <StationCard station={STATIONS[4]} agent={agent('paused')} linked onOpen={vi.fn()} />,
    );
    expect(markup).toContain('Paused');
    expect(markup).toContain('Demo note');
    expect(markup).toContain('Reports to General Manager');
  });
});
