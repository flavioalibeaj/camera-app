/** How a candidate was found (see README → "STUN, TURN and the debug panel"). */
export type CandidateType = 'host' | 'srflx' | 'prflx' | 'relay';

/** The numbers shown in the debug panel, refreshed every 2 s. */
export interface CallStats {
  /** Time for a packet to reach the other side and come back. */
  roundTripTimeMs: number | null;
  bitrateInKbps: number;
  bitrateOutKbps: number;
  /** Packets that never arrived (audio + video), since the call started. */
  packetsLost: number;
  /** The video you RECEIVE. */
  frameWidth: number | null;
  frameHeight: number | null;
  fps: number | null;
  /** Your side / their side of the network path ICE chose. */
  candidateType: CandidateType | null;
  remoteCandidateType: CandidateType | null;
  /** Running totals, kept to compute the next bitrate. */
  timestamp: number;
  bytesIn: number;
  bytesOut: number;
}

/** A stats entry: every entry has these, plus type-specific fields. */
type Entry = { id: string; type: string; timestamp: number } & Record<string, unknown>;

/**
 * Turns a `pc.getStats()` report into a few readable numbers.
 *
 * The report is a Map of entries linked by ids:
 *   transport ──selectedCandidatePairId──► candidate-pair ──localCandidateId──► local-candidate (host/srflx/relay)
 *                                                          └─remoteCandidateId─► remote-candidate
 *   inbound-rtp / outbound-rtp: one per received / sent track (bytes, packets, frames)
 *
 * Byte counters are running totals, so a bitrate is the difference between
 * two samples divided by the time between them: pass the previous result.
 */
export function summarizeStats(report: RTCStatsReport, previous: CallStats | null): CallStats {
  const entries = [...(report as unknown as Map<string, Entry>).values()];
  const byId = new Map(entries.map((e) => [e.id, e]));

  const pair = selectedPair(entries, byId);
  const local = pair ? byId.get(String(pair['localCandidateId'])) : undefined;
  const remote = pair ? byId.get(String(pair['remoteCandidateId'])) : undefined;

  const inbound = entries.filter((e) => e.type === 'inbound-rtp');
  const outbound = entries.filter((e) => e.type === 'outbound-rtp');
  const video = inbound.find((e) => e['kind'] === 'video');

  const bytesIn = sum(inbound, 'bytesReceived');
  const bytesOut = sum(outbound, 'bytesSent');
  const timestamp = Math.max(0, ...entries.map((e) => e.timestamp ?? 0));

  const rtt = num(pair?.['currentRoundTripTime']); // seconds
  const fps = num(video?.['framesPerSecond']);

  return {
    roundTripTimeMs: rtt === null ? null : Math.round(rtt * 1000),
    bitrateInKbps: kbps(previous?.bytesIn, bytesIn, previous?.timestamp, timestamp),
    bitrateOutKbps: kbps(previous?.bytesOut, bytesOut, previous?.timestamp, timestamp),
    packetsLost: sum(inbound, 'packetsLost'),
    frameWidth: num(video?.['frameWidth']),
    frameHeight: num(video?.['frameHeight']),
    fps: fps === null ? null : Math.round(fps),
    candidateType: candidateType(local),
    remoteCandidateType: candidateType(remote),
    timestamp,
    bytesIn,
    bytesOut,
  };
}

/** The pair ICE is using. Chrome/Safari name it on the transport; Firefox marks it nominated. */
function selectedPair(entries: Entry[], byId: Map<string, Entry>): Entry | undefined {
  const transport = entries.find((e) => e.type === 'transport' && e['selectedCandidatePairId']);
  const named = transport ? byId.get(String(transport['selectedCandidatePairId'])) : undefined;
  return named ?? entries.find((e) => e.type === 'candidate-pair' && e['nominated'] === true && e['state'] === 'succeeded');
}

function candidateType(candidate: Entry | undefined): CandidateType | null {
  const type = candidate?.['candidateType'];
  return type === 'host' || type === 'srflx' || type === 'prflx' || type === 'relay' ? type : null;
}

function kbps(before: number | undefined, after: number, t0: number | undefined, t1: number): number {
  if (before === undefined || t0 === undefined || t1 <= t0 || after < before) return 0;
  return Math.round(((after - before) * 8) / (t1 - t0)); // bytes→bits, per ms = kbit/s
}

function sum(entries: Entry[], field: string): number {
  return entries.reduce((total, e) => total + (num(e[field]) ?? 0), 0);
}

function num(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
