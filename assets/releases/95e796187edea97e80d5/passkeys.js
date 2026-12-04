// Supabase supplies the challenge and verifies the result. Only the browser talks to the authenticator.
export function passkeysSupported() {
  return Boolean(globalThis.isSecureContext && globalThis.PublicKeyCredential &&
    typeof globalThis.navigator?.credentials?.create === "function" &&
    typeof globalThis.navigator?.credentials?.get === "function");
}

function bytes(encoded) {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function base64url(buffer) {
  let binary = "";
  for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

// Older versions of Safari expose WebAuthn but lack the JSON conversion methods.
function publicKeyOptions(options, create) {
  const convert = create ? PublicKeyCredential.parseCreationOptionsFromJSON : PublicKeyCredential.parseRequestOptionsFromJSON;
  if (convert) return convert.call(PublicKeyCredential, options);
  const result = { ...options, challenge: bytes(options.challenge) };
  if (create) result.user = { ...options.user, id: bytes(options.user.id) };
  const descriptors = create ? "excludeCredentials" : "allowCredentials";
  if (options[descriptors]) result[descriptors] = options[descriptors].map(item => ({ ...item, id: bytes(item.id) }));
  return result;
}

function credentialJSON(credential, create) {
  if (typeof credential.toJSON === "function") return credential.toJSON();
  const native = credential.response;
  const response = { clientDataJSON: base64url(native.clientDataJSON) };
  if (create) {
    response.attestationObject = base64url(native.attestationObject);
    if (native.getTransports) response.transports = native.getTransports();
  } else {
    response.authenticatorData = base64url(native.authenticatorData);
    response.signature = base64url(native.signature);
    if (native.userHandle) response.userHandle = base64url(native.userHandle);
  }
  return {
    id: credential.id, rawId: base64url(credential.rawId), type: credential.type,
    authenticatorAttachment: credential.authenticatorAttachment || undefined,
    clientExtensionResults: credential.getClientExtensionResults(), response
  };
}

export async function presentPasskey(challenge, create, signal) {
  if (!passkeysSupported()) throw new Error("이 브라우저에서는 패스키를 사용할 수 없습니다. Safari 또는 Chrome에서 작업 서재를 열어 주세요.");
  if (!challenge?.options?.challenge || typeof challenge.challenge_id !== "string" || !challenge.challenge_id) {
    throw new Error("패스키 요청을 읽지 못했습니다. 다시 시도해 주세요.");
  }
  const publicKey = publicKeyOptions(challenge.options, create);
  if (create) publicKey.authenticatorSelection = { ...publicKey.authenticatorSelection, userVerification: "required" };
  else publicKey.userVerification = "required";
  try {
    const credential = create
      ? await navigator.credentials.create({ publicKey, signal })
      : await navigator.credentials.get({ publicKey, signal });
    if (!credential) throw new Error("패스키를 선택하지 않았습니다.");
    return { challenge_id: challenge.challenge_id, credential: credentialJSON(credential, create) };
  } catch (error) {
    if (error.name === "NotAllowedError") throw new Error(create ? "패스키 등록을 마치지 않았습니다. 다시 시도해 주세요." : "패스키를 선택하지 않았거나 사용할 패스키가 없습니다. 처음이라면 이메일로 로그인해 패스키를 등록해 주세요.");
    if (error.name === "InvalidStateError") throw new Error("이 기기에는 이 계정의 패스키가 이미 등록되어 있습니다.");
    if (error.name === "SecurityError") throw new Error("패스키를 사용할 수 있는 작업 서재 주소에서 다시 시도해 주세요.");
    if (error.name === "NotSupportedError" || error.name === "ConstraintError") throw new Error("이 기기에서 본인 확인을 지원하는 패스키를 선택해 주세요.");
    throw error;
  }
}
