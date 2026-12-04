import { summarizeStats } from './rtc-stats.util';

type Entry = { id: string; type: string; timestamp?: number } & Record<string, unknown>;

function report(entries: Entry[], timestamp = 10_000): RTCStatsReport {
  return new Map(entries.map((e) => [e.id, { timestamp, ...e }])) as unknown as RTCStatsReport;
}

/** A Chrome-like report: a LAN call receiving 720p. */
function chromeCall(timestamp: number, bytesIn: number, bytesOut: number): RTCStatsReport {
  return report(
    [
      { id: 'T1', type: 'transport', selectedCandidatePairId: 'CP1' },
      { id: 'CP0', type: 'candidate-pair', localCandidateId: 'L2', remoteCandidateId: 'R1', currentRoundTripTime: 0.9 },
      { id: 'CP1', type: 'candidate-pair', localCandidateId: 'L1', remoteCandidateId: 'R1', currentRoundTripTime: 0.0421 },
      { id: 'L1', type: 'local-candidate', candidateType: 'host' },
      { id: 'L2', type: 'local-candidate', candidateType: 'relay' },
      { id: 'R1', type: 'remote-candidate', candidateType: 'srflx' },
      { id: 'IA', type: 'inbound-rtp', kind: 'audio', bytesReceived: bytesIn / 4, packetsLost: 2 },
      { id: 'IV', type: 'inbound-rtp', kind: 'video', bytesReceived: (bytesIn * 3) / 4, packetsLost: 5, frameWidth: 1280, frameHeight: 720, framesPerSecond: 29.7 },
      { id: 'OA', type: 'outbound-rtp', kind: 'audio', bytesSent: bytesOut / 2 },
      { id: 'OV', type: 'outbound-rtp', kind: 'video', bytesSent: bytesOut / 2 },
    ],
    timestamp,
  );
}

describe('summarizeStats', () => {
  it('reads the path ICE selected: round trip and candidate types', () => {
    const stats = summarizeStats(chromeCall(10_000, 0, 0), null);

    expect(stats.roundTripTimeMs).toBe(42);
    expect(stats.candidateType).toBe('host'); // CP1, not the unused relay pair CP0
    expect(stats.remoteCandidateType).toBe('srflx');
  });

  it('falls back to the nominated, succeeded pair (Firefox has no selectedCandidatePairId)', () => {
    const stats = summarizeStats(
      report([
        { id: 'CP1', type: 'candidate-pair', nominated: false, state: 'succeeded', localCandidateId: 'L1', remoteCandidateId: 'R1' },
        { id: 'CP2', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'L2', remoteCandidateId: 'R1', currentRoundTripTime: 0.25 },
        { id: 'L1', type: 'local-candidate', candidateType: 'host' },
        { id: 'L2', type: 'local-candidate', candidateType: 'relay' },
        { id: 'R1', type: 'remote-candidate', candidateType: 'relay' },
      ]),
      null,
    );

    expect(stats.candidateType).toBe('relay');
    expect(stats.roundTripTimeMs).toBe(250);
  });

  it('computes bitrate from the difference between two samples', () => {
    const first = summarizeStats(chromeCall(10_000, 1_000_000, 500_000), null);
    expect(first.bitrateInKbps).toBe(0); // nothing to compare with yet

    // 2 s later: +500 kB in, +250 kB out.
    const second = summarizeStats(chromeCall(12_000, 1_500_000, 750_000), first);
    expect(second.bitrateInKbps).toBe(2000); // 500 000 B × 8 / 2000 ms
    expect(second.bitrateOutKbps).toBe(1000);
  });

  it('sums lost packets and reads the received video', () => {
    const stats = summarizeStats(chromeCall(10_000, 0, 0), null);

    expect(stats.packetsLost).toBe(7);
    expect([stats.frameWidth, stats.frameHeight, stats.fps]).toEqual([1280, 720, 30]);
  });

  it('never shows a negative bitrate (counters reset by a new connection)', () => {
    const before = summarizeStats(chromeCall(10_000, 9_000_000, 9_000_000), null);
    expect(summarizeStats(chromeCall(12_000, 1000, 1000), before).bitrateInKbps).toBe(0);
  });

  it('an empty report gives nothing to show', () => {
    expect(summarizeStats(report([]), null)).toEqual(
      expect.objectContaining({
        roundTripTimeMs: null,
        candidateType: null,
        remoteCandidateType: null,
        frameWidth: null,
        fps: null,
        packetsLost: 0,
        bitrateInKbps: 0,
      }),
    );
  });
});
