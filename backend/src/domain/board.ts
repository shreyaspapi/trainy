/** Pure logic that turns station calls into departure or arrival board rows. */
import type { BoardRow, BoardRowStatus, BoardType } from './contract.js';
import type { BoardEntry } from './model.js';

/** Status of a row. A train standing at the platform is "boarding" for departures and "arrived" for arrivals. */
export function boardRowStatus(entry: Pick<BoardEntry, 'state' | 'delayMinutes'>, type: BoardType): BoardRowStatus {
  if (entry.state === 'cancelled') return 'cancelled';
  if (type === 'departures') {
    if (entry.state === 'departed') return 'departed';
    if (entry.state === 'at_station') return 'boarding';
  } else if (entry.state === 'departed' || entry.state === 'at_station') {
    return 'arrived';
  }
  return (entry.delayMinutes ?? 0) > 0 ? 'late' : 'on_time';
}

/**
 * Rows of a departures or arrivals board, earliest first. Trains that start
 * here have no arrival row and trains that end here have no departure row.
 */
export function toBoardRows(entries: readonly BoardEntry[], type: BoardType): BoardRow[] {
  const rows: BoardRow[] = [];
  for (const entry of entries) {
    const scheduledTime = type === 'departures' ? entry.scheduledDeparture : entry.scheduledArrival;
    if (scheduledTime === null) continue;
    const cancelled = entry.state === 'cancelled';
    rows.push({
      trainNumber: entry.trainNumber,
      trainName: entry.trainName,
      scheduledTime,
      expectedTime: cancelled ? null : type === 'departures' ? entry.expectedDeparture : entry.expectedArrival,
      delayMinutes: cancelled ? null : entry.delayMinutes,
      platform: entry.platform,
      origin: entry.origin,
      destination: entry.destination,
      status: boardRowStatus(entry, type),
    });
  }
  // All timestamps share the +05:30 offset and a fixed width, so string order is time order.
  return rows.sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
}
