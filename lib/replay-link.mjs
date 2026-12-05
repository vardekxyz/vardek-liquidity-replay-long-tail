/** A share URL is optional; invalid or out-of-window timestamps leave the default end view. */
export function replayTimeFromQuery(search, start, end) {
  const values = new URLSearchParams(search).getAll('at');
  if (values.length !== 1 || !/^\d{1,12}$/.test(values[0])) return end;
  const time = Number(values[0]);
  return Number.isSafeInteger(time) && time >= start && time <= end ? time : end;
}

/** Only real in-window event anchors can open evidence. Their timestamp is authoritative. */
export function replayLocation(search, hash, start, end, eventTimes) {
  const time = replayTimeFromQuery(search, start, end);
  if (hash === '#coverage') return { time, panel: 'coverage', target: 'coverage' };
  if (hash === '#evidence') return { time, panel: 'events', target: 'evidence' };
  if (/^#withdrawal-[1-9]\d*$/.test(hash)) {
    const eventTime = eventTimes[Number(hash.slice(12)) - 1];
    if (Number.isFinite(eventTime) && eventTime >= start && eventTime <= end) {
      return { time: eventTime, panel: 'events', target: hash.slice(1) };
    }
  }
  return { time, panel: 'chart', target: null };
}

export function replaySharePath(path, time, target) {
  const cursor = Number.isFinite(time) ? `?at=${Math.floor(time)}` : '';
  const fragment = typeof target === 'string' && /^(coverage|evidence|withdrawal-[1-9]\d*)$/.test(target) ? `#${target}` : '';
  return `${path}${cursor}${fragment}`;
}
