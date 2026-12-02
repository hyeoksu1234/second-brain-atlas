import { getSession, getMacAuthorization, decideMacAuthorization } from './api.js';
import { MAC_CLIENT_ID } from './config.js';

const callback = 'http://127.0.0.1:47835/oauth/callback';
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const requestId = () => new URL(location.href).searchParams.get('authorization_id');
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
export function listenForMacSetup(app, onLogout) {
  stopListening?.();
  if (!window.BroadcastChannel) return;
  const owner = getSession()?.user.id;
  if (!owner) return;
  const channel = new BroadcastChannel(channelName);
  const timer = setTimeout(() => stopListening?.(), 10 * 60 * 1000);
  stopListening = () => { clearTimeout(timer); channel.close(); stopListening = null; };
  channel.onmessage = ({data}) => {
    if (data?.type !== 'request' || !uuid.test(data.id) || getSession()?.user.id !== owner) return;
    channel.postMessage({type:'received', id:data.id});
    stopListening();
    app.querySelector('dialog[open]')?.close();
    const url = new URL(location.href);
    url.searchParams.set('authorization_id',data.id);
    history.replaceState(null,'',url);
    showMacConsent(app, {onLogout, id:data.id});
  };
}

export function announceMacSetup(status) {
  const id = requestId();
  if (!uuid.test(id) || !window.BroadcastChannel) return;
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

export function showMacConsent(app, {onLogout, id = requestId()}) {
  if (id === null) return false;
  const screen = el('main','auth-screen'); screen.id = 'main-content';
  const card = el('section','mac-consent-card');
  const title = el('h1','auth-title','이 Mac 연결 승인');
  const account = el('p','setup-identity',getSession()?.user.email);
  const info = el('p','modal-description','연결 요청을 확인하는 중입니다.');
  info.setAttribute('role','status');
  const actions = el('div','consent-actions');
  const home = el('a','text-button','작업 서재 열기'); home.href = './';
  const signout = el('button','text-button','계정 변경'); signout.type = 'button';
  signout.addEventListener('click',onLogout);
  const nav = el('div','consent-nav'); nav.append(home,signout);
  card.append(title,account,info,actions,nav); screen.append(card); app.replaceChildren(screen);
  document.title = 'Mac 연결 승인 · 제2의 뇌';
  async function load() {
    try {
      if (!uuid.test(id)) throw new Error('올바른 연결 요청이 아닙니다. 설치 파일을 다시 열어 주세요.');
      const details = await getMacAuthorization(id);
      if (!screen.isConnected) return;
      const previous = details?.redirect_url ? checkedCallback(details.redirect_url) : null;
      if (!previous && (details?.client?.id !== MAC_CLIENT_ID || details.redirect_uri !== callback ||
          details.authorization_id !== id || details.scope !== 'email')) {
        throw new Error('작업 서재의 Mac 설치기에서 보낸 요청인지 확인할 수 없습니다.');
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
          if (!screen.isConnected) return;
          info.textContent = error.message || '요청을 처리하지 못했습니다. 다시 시도해 주세요.';
          yes.disabled = no.disabled = false;
        }
      }
      yes.addEventListener('click',() => decide(true)); no.addEventListener('click',() => decide(false));
      actions.append(yes,no);
    } catch (error) {
      if (screen.isConnected) info.textContent = error.message || '연결 시간이 지났습니다. 설치 파일을 다시 열어 주세요.';
    }
  }
  load();
  return true;
}
