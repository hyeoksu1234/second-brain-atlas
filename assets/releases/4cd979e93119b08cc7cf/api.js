import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from "./config.js";
import { passkeysSupported, presentPasskey } from "./passkeys.js";

export { passkeysSupported };

const origin = new URL(SUPABASE_URL).origin;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(origin) || !SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_")) {
  throw new Error("보관함 연결 설정을 확인해 주세요.");
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const pageSize = 450;
const listing = "id,kind,title,created_at,device,tags,url,state:record->>status";
const withDetails = ",body,source:record->>source,detail:record->>detail";
// Keep restoration scoped to this browser tab. GitHub project sites share an origin.
const tabSessionKey = "second-brain-atlas.session.v1";
let session = null;
let revision = 0;
let refreshing = null;

export class AuthError extends Error {
  constructor(message = "로그인 시간이 지났습니다. 다시 로그인해 주세요.") {
    super(message);
    this.name = "AuthError";
    this.code = "AUTH_REQUIRED";
  }
}

const passkeyErrors = new Map([
  ["passkey_disabled", "보관함 서버의 패스키 로그인이 꺼져 있습니다. 이메일로 로그인해 주세요."],
  ["too_many_passkeys", "이 계정의 패스키 등록 한도에 도달했습니다."],
  ["webauthn_credential_exists", "이 계정에 이미 등록한 패스키입니다."],
  ["webauthn_credential_not_found", "이 보관함에 등록한 패스키를 선택해 주세요."],
  ["webauthn_challenge_not_found", "패스키 요청이 종료되었습니다. 다시 시도해 주세요."],
  ["webauthn_challenge_expired", "패스키 요청 시간이 지났습니다. 다시 시도해 주세요."],
  ["webauthn_verification_failed", "패스키를 확인하지 못했습니다. 다시 시도해 주세요."]
]);

class HttpError extends Error {
  constructor(status, code) {
    super(passkeyErrors.get(code) || (status === 429 ? "요청이 많습니다. 잠시 뒤 다시 시도해 주세요." : "서버 요청을 처리하지 못했습니다. 잠시 뒤 다시 시도해 주세요."));
    this.status = status;
    this.code = code;
  }
}

function clearSession() {
  revision++;
  refreshing = null;
  session = null;
  try { globalThis.sessionStorage?.removeItem(tabSessionKey); } catch { /* Storage is optional. */ }
}

function readTabSession() {
  try {
    const saved = JSON.parse(globalThis.sessionStorage?.getItem(tabSessionKey) || "null");
    if (saved?.origin !== origin || !uuid.test(saved.userId) ||
        typeof saved.refreshToken !== "string" || !saved.refreshToken || saved.refreshToken.length > 1024) return null;
    return saved;
  } catch { return null; }
}

function setSession(next) {
  session = next;
  try {
    globalThis.sessionStorage?.setItem(tabSessionKey, JSON.stringify({
      origin, userId: next.user.id, refreshToken: next.refreshToken
    }));
  } catch { /* In private mode, login can still work with a session in memory. */ }
}

export function hasTabSession() {
  return readTabSession() !== null;
}

export function getSession() {
  return session ? { user: { ...session.user }, expiresAt: session.expiresAt } : null;
}

function verifyRevision(expected) {
  if (expected !== revision) throw new AuthError("로그인 계정이 변경되었습니다. 다시 열어 주세요.");
}

function decodeLogin(value) {
  if (!value || typeof value.access_token !== "string" || !value.access_token ||
      typeof value.refresh_token !== "string" || !value.refresh_token ||
      !uuid.test(value.user?.id) || typeof value.user?.email !== "string") {
    throw new Error("로그인 정보를 확인하지 못했습니다. 다시 로그인해 주세요.");
  }
  const expiry = value.expires_at ?? (Date.now() / 1000 + value.expires_in);
  if (!Number.isFinite(expiry) || expiry <= 0) throw new Error("로그인 유효 시간을 확인하지 못했습니다.");
  return {
    accessToken: value.access_token, refreshToken: value.refresh_token, expiresAt: expiry * 1000,
    user: { id: value.user.id, email: value.user.email }
  };
}

async function request(path, { method = "GET", token, body, signal, prefer } = {}) {
  if (signal?.aborted) throw new DOMException("조회가 취소되었습니다.", "AbortError");
  const controller = new AbortController();
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(cancel, 30000);
  const headers = { apikey: SUPABASE_PUBLISHABLE_KEY, Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (prefer) headers.Prefer = prefer;
  try {
    const response = await fetch(origin + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "error", referrerPolicy: "no-referrer", credentials: "omit",
      cache: "no-store", signal: controller.signal
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new HttpError(response.status, detail?.error_code ?? detail?.code);
    }
    const raw = await response.text();
    if (!raw) return null;
    try { return JSON.parse(raw); }
    catch { throw new Error("서버 응답을 읽을 수 없습니다. 다시 시도해 주세요."); }
  } catch (error) {
    if (signal?.aborted) throw new DOMException("조회가 취소되었습니다.", "AbortError");
    if (controller.signal.aborted) throw new Error("서버 응답이 지연되고 있습니다. 다시 시도해 주세요.");
    if (error instanceof TypeError) throw new Error("서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.");
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export async function signIn(email, password) {
  if (typeof email !== "string" || !email.trim() || typeof password !== "string" || !password) {
    throw new Error("이메일과 비밀번호를 입력해 주세요.");
  }
  clearSession();
  const expected = revision;
  try {
    const result = await request("/auth/v1/token?grant_type=password", {
      method: "POST", body: { email: email.trim(), password }
    });
    verifyRevision(expected);
    setSession(decodeLogin(result));
    return getSession();
  } catch (error) {
    if ([400, 401, 403, 422].includes(error.status)) throw new Error("이메일 또는 앱 비밀번호를 확인해 주세요.");
    throw error;
  }
}

export async function signInWithPasskey({ signal } = {}) {
  clearSession();
  const expected = revision;
  const path = "/auth/v1/passkeys/authentication/";
  const options = await request(path + "options", { method: "POST", body: {}, signal });
  verifyRevision(expected);
  const body = await presentPasskey(options, false, signal);
  verifyRevision(expected);
  const result = await request(path + "verify", { method: "POST", body, signal });
  verifyRevision(expected);
  setSession(decodeLogin(result));
  return getSession();
}

export async function restoreTabSession() {
  if (session) return getSession();
  const saved = readTabSession();
  if (!saved) return null;
  await renewSession(saved.refreshToken, saved.userId, revision);
  return getSession();
}

export async function registerPasskey({ signal } = {}) {
  const expected = revision;
  const path = "/auth/v1/passkeys/registration/";
  const options = await authenticatedRequest(path + "options", { method: "POST", body: {}, signal }, expected);
  const body = await presentPasskey(options, true, signal);
  const registration = await authenticatedRequest(path + "verify", { method: "POST", body, signal }, expected);
  if (!registration?.id) throw new Error("패스키 등록 결과를 확인하지 못했습니다.");
}

async function refreshSession(expected) {
  verifyRevision(expected);
  if (!session) throw new AuthError();
  return renewSession(session.refreshToken, session.user.id, expected);
}

async function renewSession(refreshToken, userId, expected) {
  verifyRevision(expected);
  if (refreshing) return refreshing;
  const promise = (async () => {
    try {
      const result = await request("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", body: { refresh_token: refreshToken }
      });
      verifyRevision(expected);
      const next = decodeLogin(result);
      if (next.user.id !== userId) throw new AuthError();
      setSession(next);
      return next;
    } catch (error) {
      if (expected === revision && ([400, 401, 403, 422].includes(error.status) || error instanceof AuthError)) {
        clearSession();
        throw new AuthError();
      }
      throw error;
    }
  })();
  refreshing = promise;
  try { return await promise; }
  finally { if (refreshing === promise) refreshing = null; }
}

export async function signOut() {
  const token = session?.accessToken;
  clearSession();
  if (!token) return;
  try { await request("/auth/v1/logout?scope=local", { method: "POST", token }); }
  catch (error) {
    if (![401, 403].includes(error.status)) throw new Error("이 탭에서 로그아웃했습니다. 서버의 세션 종료 여부는 확인할 수 없습니다.");
  }
}

async function authenticatedRequest(path, options, expected) {
  verifyRevision(expected);
  if (!session) throw new AuthError("보관함을 보려면 로그인해 주세요.");
  let current = session.expiresAt <= Date.now() + 45000 ? await refreshSession(expected) : session;
  verifyRevision(expected);
  let result;
  try { result = await request(path, { ...options, token: current.accessToken }); }
  catch (error) {
    if (error.status !== 401) throw error;
    verifyRevision(expected);
    if (session?.accessToken === current.accessToken) await refreshSession(expected);
    verifyRevision(expected);
    current = session;
    try { result = await request(path, { ...options, token: current.accessToken }); }
    catch (retryError) {
      if (retryError.status === 401 && expected === revision) {
        clearSession();
        throw new AuthError();
      }
      throw retryError;
    }
  }
  verifyRevision(expected);
  return result;
}

// OAuth request IDs are opaque URL-safe tokens. User and record IDs are UUIDs.
export function isMacAuthorizationId(value) {
  return typeof value === "string" && value.length >= 16 && value.length <= 128 &&
    !/[^A-Za-z0-9_-]/.test(value);
}

function macAuthorizationPath(id) {
  if (!isMacAuthorizationId(id)) throw new Error("맥 연결 요청 주소를 확인해 주세요.");
  return "/auth/v1/oauth/authorizations/" + encodeURIComponent(id);
}

export async function getMacAuthorization(id) {
  return authenticatedRequest(macAuthorizationPath(id), {}, revision);
}

export async function decideMacAuthorization(id, approve) {
  if (typeof approve !== "boolean") throw new Error("맥 연결 허용 여부를 선택해 주세요.");
  return authenticatedRequest(macAuthorizationPath(id) + "/consent", {
    method: "POST", body: { action: approve ? "approve" : "deny" }
  }, revision);
}

async function rows(params, expected, signal) {
  verifyRevision(expected);
  if (!session) throw new AuthError("보관함을 보려면 로그인해 주세요.");
  // Restrict by owner explicitly even though Supabase also enforces ownership using RLS.
  params.set("owner_id", "eq." + session.user.id);
  const result = await authenticatedRequest("/rest/v1/second_brain_knowledge?" + params, { signal }, expected);
  if (!Array.isArray(result)) throw new Error("보관함 목록의 형식을 읽을 수 없습니다.");
  return result;
}

const text = value => typeof value === "string" ? value : "";
const lines = value => Array.isArray(value) ? value.filter(item => typeof item === "string") : [];

function safeUrl(value) {
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch { return ""; }
}

function normalize(row) {
  if (!row || !uuid.test(row.id) || !text(row.title) || !text(row.kind) || !Number.isFinite(Date.parse(row.created_at))) {
    throw new Error("보관함에 형식을 확인할 수 없는 기록이 있습니다.");
  }
  let card = {};
  if (row.kind === "codex" && row.body) {
    try {
      const parsed = JSON.parse(row.body);
      if (parsed?.schema === "work_card_v1") card = parsed;
    } catch { /* Legacy free-text Codex records remain readable as text. */ }
  }
  return {
    id: row.id, kind: row.kind, title: row.title, project: text(card.project),
    created_at: row.created_at, device: text(row.device), tags: lines(row.tags),
    purpose: text(card.purpose), decisions: lines(card.decisions), outcomes: lines(card.outcomes),
    checks: lines(card.checks), next_steps: lines(card.next_steps), state: text(card.state) || text(row.state),
    source: text(row.source), url: safeUrl(row.url), body: card.schema ? "" : text(row.body), detail: text(row.detail)
  };
}

export async function loadArchive({ onProgress, signal } = {}) {
  const expected = revision;
  const records = [];
  // Only compact work-card bodies are fetched in bulk; other bodies may be large and are read on selection.
  for (const codex of [false, true]) {
    let cursor = "";
    for (;;) {
      const params = new URLSearchParams({
        select: listing + (codex ? withDetails : ""), kind: codex ? "eq.codex" : "neq.codex",
        order: "id.asc", limit: String(pageSize)
      });
      if (cursor) params.set("id", "gt." + cursor);
      const page = await rows(params, expected, signal);
      if (page.length === 0) break;
      for (const row of page) {
        const entry = normalize(row);
        if (entry.id <= cursor) throw new Error("기록 순서가 변경되었습니다. 목록을 다시 불러와 주세요.");
        records.push(entry);
        cursor = entry.id;
      }
      onProgress?.(records.length);
    }
  }
  verifyRevision(expected);
  return sortArchive(records);
}

export function sortArchive(records) {
  return records.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || a.id.localeCompare(b.id));
}

export async function getArchiveState({ signal } = {}) {
  const state = await authenticatedRequest("/rest/v1/rpc/second_brain_archive_state", {
    method: "POST", body: {}, signal
  }, revision);
  if (!/^(0|[1-9]\d{0,18})$/.test(state?.cursor) || !/^[a-f0-9]{64}$/.test(state?.key)) {
    throw new Error("보관함 동기화 정보를 읽을 수 없습니다.");
  }
  return state;
}

export async function getArchiveDelta(after, through, { signal } = {}) {
  const rows = await authenticatedRequest("/rest/v1/rpc/second_brain_archive_delta", {
    method: "POST", body: { after_sequence: after, through_sequence: through }, signal
  }, revision);
  if (!Array.isArray(rows)) throw new Error("변경된 기록을 읽을 수 없습니다.");
  return rows.map(row => ({
    ...row, entry: row.collection === "record" && row.entry ? normalize(row.entry) : row.entry
  }));
}

export async function getDetail(id, kind, { signal } = {}) {
  if (!uuid.test(id) || (kind && (typeof kind !== "string" || kind.length > 100))) throw new Error("기록 주소를 확인해 주세요.");
  const params = new URLSearchParams({ select: listing + withDetails, id: "eq." + id, limit: "1" });
  if (kind) params.set("kind", "eq." + kind);
  const result = await rows(params, revision, signal);
  if (result.length !== 1 || result[0].id !== id || (kind && result[0].kind !== kind)) throw new Error("이 계정에서 해당 기록을 찾을 수 없습니다.");
  return normalize(result[0]);
}

const evidenceTable = "second_brain_perspectives";
const applicationTable = "second_brain_applications";
const evidenceFields = "recordId:record_id,reason,question,kind,updatedAt:updated_at";
const applicationFields = "sourceId:source_id,targetId:target_id,effect,updatedAt:updated_at," +
  "sourceReason:source_reason,sourceQuestion:source_question,sourceKind:source_kind";

function recordId(value) {
  if (typeof value !== "string" || !uuid.test(value)) throw new Error("기록 주소를 확인해 주세요.");
  return value;
}

function perspectiveText(value, max, label, optional = false) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed && !optional) throw new Error(label + " 내용을 입력해 주세요.");
  if (Array.from(trimmed).length > max) throw new Error(label + " 길이는 " + max + "자 이내로 입력해 주세요.");
  return trimmed;
}

function perspectiveUrl(table, params) {
  if (!session) throw new AuthError();
  return "/rest/v1/" + table + "?" + new URLSearchParams({ owner_id: "eq." + session.user.id, ...params });
}

async function perspectivePages(table, select, keys, signal, expected) {
  const items = [];
  let cursor;
  for (;;) {
    const params = { select, limit: String(pageSize), order: keys.map(key => key + ".asc").join(",") };
    if (cursor) {
      if (keys.length === 1) params.record_id = "gt." + recordId(cursor.recordId);
      else {
        const source = recordId(cursor.sourceId);
        params.or = "(source_id.gt." + source + ",and(source_id.eq." + source + ",target_id.gt." + recordId(cursor.targetId) + "))";
      }
    }
    const page = await authenticatedRequest(perspectiveUrl(table, params), { signal }, expected);
    if (!Array.isArray(page)) throw new Error("선별한 기록 목록을 읽을 수 없습니다.");
    if (!page.length) return items;
    items.push(...page);
    cursor = page[page.length - 1];
  }
}

export async function loadPerspectiveData({ signal } = {}) {
  const expected = revision;
  const [evidence, applications] = await Promise.all([
    perspectivePages(evidenceTable, evidenceFields, ["record_id"], signal, expected),
    perspectivePages(applicationTable, applicationFields, ["source_id", "target_id"], signal, expected)
  ]);
  verifyRevision(expected);
  return { evidence, applications };
}

async function savePerspectiveRow(table, select, keys, values) {
  if (!session) throw new AuthError();
  const params = { select, on_conflict: ["owner_id", ...Object.keys(keys)].join(",") };
  const result = await authenticatedRequest(perspectiveUrl(table, params), {
    method: "POST", prefer: "resolution=merge-duplicates,return=representation",
    body: { owner_id: session.user.id, ...keys, ...values }
  }, revision);
  if (!Array.isArray(result) || result.length !== 1) throw new Error("저장 결과를 확인하지 못했습니다. 다시 불러와 주세요.");
  return result[0];
}

export async function savePerspectiveEvidence(id, { reason, question, kind }) {
  if (!["criterion", "counterexample", "observation"].includes(kind)) throw new Error("관점의 종류를 선택해 주세요.");
  return savePerspectiveRow(evidenceTable, evidenceFields, { record_id: recordId(id) }, {
    kind, reason: perspectiveText(reason, 1000, "선별 이유"), question: perspectiveText(question, 300, "질문", true)
  });
}

export async function removePerspectiveEvidence(id) {
  await authenticatedRequest(perspectiveUrl(evidenceTable, { record_id: "eq." + recordId(id) }), { method: "DELETE" }, revision);
}

export async function savePerspectiveApplication(sourceId, targetId, effect) {
  if (sourceId === targetId) throw new Error("적용할 다른 작업을 골라 주세요.");
  return savePerspectiveRow(applicationTable, applicationFields, {
    source_id: recordId(sourceId), target_id: recordId(targetId)
  }, { effect: perspectiveText(effect, 1000, "적용 결과") });
}

export async function removePerspectiveApplication(sourceId, targetId) {
  const params = { source_id: "eq." + recordId(sourceId), target_id: "eq." + recordId(targetId) };
  await authenticatedRequest(perspectiveUrl(applicationTable, params), { method: "DELETE" }, revision);
}

const relationTable = "second_brain_relations";
const relationFields = "id,fromId:from_record,toId:to_record,kind,reason,updatedAt:updated_at";

export async function loadRecordRelations(id, { signal } = {}) {
  const expected = revision;
  const record = recordId(id);
  const links = [];
  let cursor;
  for (;;) {
    const filters = {
      select: relationFields, or: "(from_record.eq." + record + ",to_record.eq." + record + ")",
      order: "id.asc", limit: String(pageSize)
    };
    if (cursor) filters.id = "gt." + cursor;
    const rows = await authenticatedRequest(perspectiveUrl(relationTable, filters), { signal }, expected);
    if (!Array.isArray(rows)) throw new Error("기록의 연결을 읽을 수 없습니다.");
    if (!rows.length) return links;
    const last = recordId(rows.at(-1).id);
    if (cursor && last <= cursor) throw new Error("연결의 순서가 변경됐습니다. 다시 불러와 주세요.");
    links.push(...rows);
    cursor = last;
  }
}

export async function addRecordRelation(fromId, toId, kind, reason) {
  if (fromId === toId) throw new Error("다른 기록을 골라 주세요.");
  if (!["evidence", "counterexample", "follow_up"].includes(kind)) throw new Error("연결 종류를 골라 주세요.");
  const body = {
    from_record: recordId(fromId), to_record: recordId(toId), kind,
    reason: perspectiveText(reason, 500, "연결 이유")
  };
  try {
    return await changeRecordRelation("POST", { select: relationFields }, body);
  } catch (error) {
    if (error.code === "23505") throw new Error("이미 같은 종류로 연결한 기록입니다. 기존 연결을 수정할 수 있어요.");
    throw error;
  }
}

export function updateRecordRelation(row, reason) {
  return modifyExistingRelation("PATCH", row, { reason: perspectiveText(reason, 500, "연결 이유") });
}

export function removeRecordRelation(row) {
  return modifyExistingRelation("DELETE", row);
}

async function modifyExistingRelation(method, row, body) {
  if (!Number.isFinite(Date.parse(row.updatedAt))) throw new Error("연결을 다시 불러와 주세요.");
  return changeRecordRelation(method, {
    select: relationFields, id: "eq." + recordId(row.id), updated_at: "eq." + row.updatedAt
  }, body);
}

async function changeRecordRelation(method, params, body) {
  const rows = await authenticatedRequest(perspectiveUrl(relationTable, params), {
    method, body, prefer: "return=representation"
  }, revision);
  if (Array.isArray(rows) && rows.length === 1) return rows[0];
  if (method !== "POST" && Array.isArray(rows) && !rows.length) {
    const error = new Error("다른 탭이나 기기에서 이 연결이 바뀌었습니다. 연결을 다시 불러와 주세요.");
    error.code = "RELATION_CHANGED";
    throw error;
  }
  throw new Error("연결 변경을 확인할 수 없습니다. 다시 불러와 주세요.");
}

export async function listOntologyGraphs({ signal } = {}) {
  const rows = await authenticatedRequest("/rest/v1/second_brain_ontology_graphs?select=id,title,project&order=project.asc", { signal }, revision);
  if (!Array.isArray(rows)) throw new Error("온톨로지 프로젝트 목록을 읽을 수 없습니다.");
  return rows;
}

export async function loadOntologyGraph(graphId, { signal } = {}) {
  const graph = await authenticatedRequest("/rest/v1/rpc/second_brain_read_ontology", {
    method: "POST", body: { graph: recordId(graphId) }, signal
  }, revision);
  if (graph?.version !== 1 || !Array.isArray(graph.nodes) || !Array.isArray(graph.edges) || !Array.isArray(graph.rules)) {
    throw new Error("온톨로지 프로젝트를 불러올 수 없습니다.");
  }
  return graph;
}

export const codexPageSize = 30;
const codexThreadFields = "id,title,created_at,updated_at";
const codexTurnFields = "id,thread_id,worker_id,prompt,source_id,status,stage,result,failure,evidence_ids,created_at,updated_at";

export async function loadCodexQueue({ signal } = {}) {
  const expected = revision;
  const [devices,threads] = await Promise.all([
    authenticatedRequest("/rest/v1/second_brain_codex_workers?select=id,label,ready,last_seen,chat_protocol&order=label.asc", {signal}, expected),
    loadCodexThreads({signal})
  ]);
  if (!Array.isArray(devices)) throw new Error("Codex 연결 상태를 읽을 수 없습니다.");
  return {devices,threads};
}

function codexBefore(column,row) {
  const value = row[column];
  if (typeof value !== "string" || !/^[-+:.TZ\d]+$/.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new Error("대화의 시점을 확인할 수 없습니다.");
  }
  return "(" + column + ".lt." + value + ",and(" + column + ".eq." + value + ",id.lt." + recordId(row.id) + "))";
}

export function loadCodexThreads({ before, signal } = {}) {
  const params = new URLSearchParams({select:codexThreadFields,order:"updated_at.desc,id.desc",limit:String(codexPageSize)});
  if (before) params.set("or",codexBefore("updated_at",before));
  return codexList("second_brain_codex_threads",params,signal);
}

export async function loadCodexThread(id, { signal } = {}) {
  const params = new URLSearchParams({select:codexThreadFields,id:"eq."+recordId(id),limit:"1"});
  const rows = await codexList("second_brain_codex_threads",params,signal);
  return rows[0] || null;
}

export function loadCodexTurns(thread, { before, latest, signal } = {}) {
  const params = new URLSearchParams({select:codexTurnFields,thread_id:"eq."+recordId(thread),
    order:"created_at.desc,id.desc",limit:latest?"1":String(codexPageSize)});
  if (before) params.set("or",codexBefore("created_at",before));
  return codexList("second_brain_codex_jobs",params,signal);
}

async function codexList(path, params, signal) {
  const values = await authenticatedRequest("/rest/v1/"+path+"?"+params,{signal},revision);
  if (!Array.isArray(values)) throw new Error("Codex 대화를 읽을 수 없습니다.");
  return values;
}

export async function sendCodexJob(device, prompt, source, conversation, submission) {
  try {
    const answer = await authenticatedRequest("/rest/v1/rpc/second_brain_send_codex_chat", {
      method:"POST", body:{
        device:recordId(device),request:perspectiveText(prompt,6000,"요청"),
        source:source?recordId(source):null,conversation:conversation?recordId(conversation):null,
        submission:recordId(submission)
      }
    }, revision);
    return {id:recordId(answer?.id),thread_id:recordId(answer?.thread_id)};
  } catch (error) {
    if (error.status===409) throw new Error("Mac 연결이나 이 대화에서 실행 중인 요청을 확인해 주세요.");
    throw error;
  }
}

export function cancelCodexJob(id) {
  return authenticatedRequest("/rest/v1/rpc/second_brain_cancel_codex",{
    method:"POST",body:{job:recordId(id)}
  },revision);
}
