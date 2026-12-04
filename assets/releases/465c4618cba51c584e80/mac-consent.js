import { getSession, getMacAuthorization, decideMacAuthorization, isMacAuthorizationId } from './api.js';
import { MAC_CLIENT_ID } from './config.js';

const callback = 'http://127.0.0.1:47835/oauth/callback';
function requestId() {
  const url = new URL(location.href);
  const ids = url.searchParams.getAll('authorization_id');
  if (ids.length === 1) return ids[0];
  if (ids.length || url.pathname.endsWith('/mac-connect.html')) return '';
  return null;
}
const channelName = 'second-brain-atlas.mac-consent.v1';
let stopListening = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text) node.textContent = text;
  return node;
}

function checkedCallback(value) {
  const url = new URL(value);
  if (url.origin + url.pathname !== callback || url.username || url.password || url.hash ||
      url.searchParams.getAll('state').length !== 1 ||
      !/^[A-Za-z0-9_-]{32,128}$/.test(url.searchParams.get('state')) ||
      !(url.searchParams.has('code') !== url.searchParams.has('error'))) {
    throw new Error('이 Mac의 연결 주소를 확인하지 못했습니다. 설치 파일을 다시 열어 주세요.');
  }
  return url;
}

// After a download the signed-in tab may receive the public authorization ID from the native flow.
// No account information, tokens, authorization codes, or approval decisions travel between tabs.
export function listenForMacSetup(app, handlers) {
  stopListening?.();
  if (!window.BroadcastChannel) return;
  const owner = getSession()?.user.id;
  if (!owner) return;
  const channel = new BroadcastChannel(channelName);
  const timer = setTimeout(() => stopListening?.(), 10 * 60 * 1000);
  stopListening = () => { clearTimeout(timer); channel.close(); stopListening = null; };
  channel.onmessage = ({data}) => {
    if (data?.type !== 'request' || !isMacAuthorizationId(data.id) || getSession()?.user.id !== owner) return;
    channel.postMessage({type:'received', id:data.id});
    stopListening();
    app.querySelector('dialog[open]')?.close();
    const url = new URL(location.href);
    url.searchParams.set('authorization_id',data.id);
    history.replaceState(null,'',url);
    showMacConsent(app, {...handlers, id:data.id});
  };
}

export function announceMacSetup(status) {
  const id = requestId();
  if (!isMacAuthorizationId(id) || !window.BroadcastChannel) return;
  const channel = new BroadcastChannel(channelName);
  channel.onmessage = ({data}) => {
    if (data?.type !== 'received' || data.id !== id) return;
    status.textContent = '설치 파일을 받은 작업 서재 탭에서 ‘이 Mac 연결 승인’을 눌러 주세요. 이 창에서 다시 로그인해도 됩니다.';
    status.hidden = false;
    channel.close();
  };
  channel.postMessage({type:'request',id});
  setTimeout(() => channel.close(), 5000);
}

export function showMacConsent(app, {onLogout, onWorkspace, id = requestId()}) {
  if (id === null) return false;
  const screen = el('main','auth-screen'); screen.id = 'main-content';
  const card = el('section','mac-consent-card');
  const title = el('h1','auth-title','이 Mac 연결 승인');
  const account = el('p','setup-identity',getSession()?.user.email);
  const info = el('p','modal-description','연결 요청을 확인하는 중입니다.');
  info.setAttribute('role','status');
  const actions = el('div','consent-actions');
  const home = el('button','text-button','작업 서재로 돌아가기'); home.type = 'button';
  home.addEventListener('click',() => {
    history.replaceState(null,'',new URL('./',location.href));
    onWorkspace();
  });
  const signout = el('button','text-button','계정 변경'); signout.type = 'button';
  signout.addEventListener('click',onLogout);
  const nav = el('div','consent-nav'); nav.append(home,signout);
  card.append(title,account,info,actions,nav); screen.append(card); app.replaceChildren(screen);
  document.title = 'Mac 연결 승인 · 제2의 뇌';
  function recover(reason) {
    title.textContent = 'Mac 연결을 다시 시작해 주세요';
    info.textContent = reason;
    const steps = el('ol','setup-steps');
    steps.append(el('li','','설치 터미널에서 아직 승인을 기다린다면 Control+C를 눌러 중단하세요.'),
      el('li','','같은 ‘이 맥 연결.command’를 다시 열고, 새로 열린 페이지에서 연결을 승인하세요.'));
    actions.replaceChildren(steps);
  }
  function failed(error) {
    if (!screen.isConnected) return;
    if ([400,404,409,410,422].includes(error.status)) {
      recover('이 요청은 만료되었거나 이미 처리됐습니다.');
      return;
    }
    info.textContent = error.message || '연결 요청을 불러오지 못했습니다.';
    const retry = el('button','secondary-button setup-action','다시 확인'); retry.type = 'button';
    retry.addEventListener('click', load, {once:true});
    actions.replaceChildren(retry);
  }
  async function load() {
    actions.replaceChildren();
    if (!isMacAuthorizationId(id)) {
      recover('이 주소에는 설치기가 보낸 연결 번호가 없거나 번호가 손상됐습니다.');
      return;
    }
    try {
      const details = await getMacAuthorization(id);
      if (!screen.isConnected) return;
      const previous = details?.redirect_url ? checkedCallback(details.redirect_url) : null;
      if (!previous && (details?.client?.id !== MAC_CLIENT_ID || details.redirect_uri !== callback ||
          details.authorization_id !== id || details.scope !== 'email')) {
        recover('작업 서재의 Mac 설치기에서 보낸 요청인지 확인할 수 없습니다.');
        return;
      }
      info.textContent = '방금 연결 파일을 연 Mac이 이 계정의 기록을 내려받고, 그 Mac의 이전 Codex 작업과 새 작업을 요약 카드로 동기화하도록 허용합니다.';
      const yes = el('button','primary-button setup-action','이 Mac 연결 승인');
      const no = el('button','secondary-button setup-action','취소');
      async function decide(allow) {
        yes.disabled = no.disabled = true;
        try {
          let url;
          if (previous) {
            url = new URL(previous);
            if (!allow) {
              const state = url.searchParams.get('state');
              url.search = new URLSearchParams({error:'access_denied',state});
            }
          } else {
            const result = await decideMacAuthorization(id,allow);
            url = checkedCallback(result?.redirect_url);
          }
          if (screen.isConnected) location.replace(url.href);
        } catch (error) {
          failed(error);
        }
      }
      yes.addEventListener('click',() => decide(true)); no.addEventListener('click',() => decide(false));
      actions.append(yes,no);
    } catch (error) {
      failed(error);
    }
  }
  load();
  return true;
}
