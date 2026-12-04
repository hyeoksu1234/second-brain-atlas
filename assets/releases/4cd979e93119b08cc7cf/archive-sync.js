import { getArchiveDelta, getArchiveState, loadArchive, loadPerspectiveData, sortArchive } from "./api.js";
import { decryptArchiveCache, readArchiveCache, saveArchiveCache } from "./archive-cache.js";

class IncompleteHistory extends Error {}
const applicationKey = (source, target) => source + "/" + target;

async function fetchSnapshot(cursor, {signal, onProgress}) {
  const [records, perspectives] = await Promise.all([
    loadArchive({signal, onProgress}), loadPerspectiveData({signal}).catch(error => {
      if (error.code === "AUTH_REQUIRED" || signal.aborted) throw error;
      return {evidence: [], applications: [], perspectiveError: error.message};
    })
  ]);
  return {records, ...perspectives, cursor: perspectives.perspectiveError ? null : cursor};
}

async function applyChanges(snapshot, until, signal) {
  const records = new Map(snapshot.records.map(row => [row.id, row]));
  const evidence = new Map(snapshot.evidence.map(row => [row.recordId, row]));
  const applications = new Map(snapshot.applications.map(row => [applicationKey(row.sourceId, row.targetId), row]));
  let cursor = snapshot.cursor;
  let recordsChanged = false;
  while (cursor !== until) {
    const changes = await getArchiveDelta(cursor, until, {signal});
    if (!changes.length) throw new IncompleteHistory();
    for (const change of changes) {
      if (String(BigInt(cursor) + 1n) !== change.sequence) throw new IncompleteHistory();
      let target;
      let id = change.record_id;
      switch (change.collection) {
        case "record": target = records; recordsChanged = true; break;
        case "perspective": target = evidence; break;
        case "application": target = applications; id = applicationKey(id, change.target_id); break;
        default: throw new IncompleteHistory();
      }
      if (change.entry) target.set(id, change.entry);
      else target.delete(id);
      cursor = change.sequence;
    }
  }
  return {
    cursor, records: recordsChanged ? sortArchive([...records.values()]) : snapshot.records,
    evidence: [...evidence.values()], applications: [...applications.values()]
  };
}

export async function syncArchive(ownerId, previous, { signal, onCached, onProgress }) {
  const [initial, envelope] = await Promise.all([
    getArchiveState({signal}).catch(error => {
      if (error.status === 404) return null; // An older server can still provide the full archive.
      throw error;
    }),
    previous?.cursor != null ? null : readArchiveCache(ownerId)
  ]);
  if (!initial) return fetchSnapshot(null, {signal, onProgress});
  let latest = initial;
  let snapshot = previous?.cursor != null ? previous : await decryptArchiveCache(ownerId, latest.key, envelope);
  signal.throwIfAborted();
  if (snapshot && BigInt(snapshot.cursor) > BigInt(latest.cursor)) latest = await getArchiveState({signal});
  if (snapshot && BigInt(snapshot.cursor) > BigInt(latest.cursor)) snapshot = null;
  if (snapshot && snapshot !== previous) onCached(snapshot);

  let next;
  if (!snapshot) {
    next = await fetchSnapshot(latest.cursor, {signal, onProgress});
  } else if (snapshot.cursor === latest.cursor) {
    return snapshot;
  } else {
    try {
      next = await applyChanges(snapshot, latest.cursor, signal);
    } catch (error) {
      if (!(error instanceof IncompleteHistory)) throw error;
      next = await fetchSnapshot(latest.cursor, {signal, onProgress});
    }
  }
  signal.throwIfAborted();
  if (next.cursor != null) void saveArchiveCache(ownerId, latest.key, next);
  return next;
}
