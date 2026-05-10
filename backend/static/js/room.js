'use strict';

// ---- WebSocket ----
const wsProtocol = location.protocol === 'https:' ? 'wss' : 'ws';
const ws = new WebSocket(`${wsProtocol}://${location.host}/ws/room/${ROOM_ID}/`);

// ---- State ----
let localStream = null;
let screenStream = null;
let peerConnections = {};
let isMicMuted = false;
let isCamOff = false;
let isSharingScreen = false;
let activePanel = 'chat';
let wbTool = 'pen';
let wbDrawing = false;
let wbLastX = 0, wbLastY = 0;
let wbColor = '#1e1b2e';
let wbSize = 5;

const ICE_SERVERS = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };

// ---- WebSocket Events ----
ws.onopen = () => setStatus('Connected', true);
ws.onclose = () => setStatus('Disconnected', false);
ws.onerror = () => setStatus('Error', false);

ws.onmessage = (e) => {
  const data = JSON.parse(e.data);
  const handlers = {
    chat_message: handleChatMessage,
    user_joined: handleUserJoined,
    user_left: handleUserLeft,
    webrtc_offer: handleOffer,
    webrtc_answer: handleAnswer,
    webrtc_ice_candidate: handleIceCandidate,
    whiteboard_draw: handleWhiteboardDraw,
    whiteboard_clear: handleWhiteboardClear,
    screen_share_update: handleScreenShareUpdate,
    file_shared: handleFileShared,
    call_signal: handleCallSignal,
  };
  if (handlers[data.type]) handlers[data.type](data);
};

function sendWS(data) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data));
}

function setStatus(text, ok) {
  const el = document.getElementById('connection-status');
  el.textContent = text;
  el.className = 'room-topbar-status' + (ok ? ' connected' : '');
}

// ---- Panel switching ----
document.getElementById('btn-call').addEventListener('click', () => togglePanel('video'));
document.getElementById('btn-whiteboard').addEventListener('click', () => togglePanel('whiteboard'));
document.getElementById('btn-screen').addEventListener('click', toggleScreenShare);
document.getElementById('btn-files').addEventListener('click', () => document.getElementById('file-input').click());

function togglePanel(name) {
  const panels = { chat: 'panel-chat', video: 'panel-video', whiteboard: 'panel-whiteboard' };
  const btns = { video: 'btn-call', whiteboard: 'btn-whiteboard' };

  if (activePanel === name) {
    document.getElementById(panels[name]).classList.add('hidden');
    document.getElementById(panels['chat']).classList.remove('hidden');
    if (btns[name]) document.getElementById(btns[name]).classList.remove('active');
    activePanel = 'chat';
    if (name === 'video') stopLocalStream();
    return;
  }

  Object.values(panels).forEach(id => document.getElementById(id).classList.add('hidden'));
  document.getElementById(panels[name]).classList.remove('hidden');
  Object.values(btns).forEach(id => document.getElementById(id).classList.remove('active'));
  if (btns[name]) document.getElementById(btns[name]).classList.add('active');
  activePanel = name;

  if (name === 'video') startVideoCall();
}

// ---- CHAT ----
document.getElementById('send-btn').addEventListener('click', sendMessage);
document.getElementById('chat-input').addEventListener('keypress', e => { if (e.key === 'Enter') sendMessage(); });

function sendMessage() {
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;
  sendWS({ type: 'chat_message', content: text });
  appendMessage({ content: text, username: CURRENT_USER.username, initials: CURRENT_USER.initials, color: CURRENT_USER.color, sender_id: CURRENT_USER.id, timestamp: now(), message_type: 'text' });
  input.value = '';
}

function handleChatMessage(data) {
  if (data.sender_id !== CURRENT_USER.id) appendMessage(data);
}

function appendMessage(msg) {
  const container = document.getElementById('chat-messages');
  const isOwn = msg.sender_id === CURRENT_USER.id;
  const div = document.createElement('div');
  div.className = `msg${isOwn ? ' msg-own' : ''}`;

  let content = '';
  if (!isOwn) content += `<div class="msg-avatar" style="background:${msg.color}">${msg.initials}</div>`;

  let body = '';
  if (!isOwn) body += `<div class="msg-name">${esc(msg.username)}</div>`;

  if (msg.message_type === 'file' || msg.file_url) {
    body += `<div class="msg-file"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg><a href="${msg.file_url}" target="_blank">${esc(msg.file_name || msg.content)}</a></div>`;
  } else {
    body += `<div class="msg-text">${esc(msg.content)}</div>`;
  }
  body += `<div class="msg-time">${msg.timestamp || now()}</div>`;
  content += `<div class="msg-body">${body}</div>`;
  div.innerHTML = content;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

// ---- FILE UPLOAD ----
document.getElementById('attach-btn').addEventListener('click', () => document.getElementById('file-input').click());
document.getElementById('file-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const formData = new FormData();
  formData.append('file', file);
  try {
    const res = await fetch(UPLOAD_URL, { method: 'POST', headers: { 'X-CSRFToken': CSRF_TOKEN }, body: formData });
    const data = await res.json();
    if (data.success) {
      appendMessage({ ...data, message_type: 'file', sender_id: CURRENT_USER.id });
      sendWS({ type: 'file_share', file_name: data.file_name, file_url: data.file_url, file_size: data.file_size, timestamp: now() });
    }
  } catch (err) { console.error('Upload failed', err); }
  e.target.value = '';
});

function handleFileShared(data) {
  appendMessage({ ...data, message_type: 'file', sender_id: data.sender_id });
}

// ---- USER EVENTS ----
function handleUserJoined(data) {
  if (data.user_id === CURRENT_USER.id) return;
  addParticipant(data);
  appendSystemMsg(`${data.username} joined the room`);
  if (activePanel === 'video') createOffer(data.user_id);
}

function handleUserLeft(data) {
  removeParticipant(data.user_id);
  appendSystemMsg(`${data.username} left the room`);
  if (peerConnections[data.user_id]) {
    peerConnections[data.user_id].close();
    delete peerConnections[data.user_id];
    const el = document.getElementById(`remote-video-${data.user_id}`);
    if (el) el.parentElement.remove();
  }
}

function addParticipant(data) {
  const list = document.getElementById('participants-list');
  if (document.getElementById(`participant-${data.user_id}`)) return;
  const div = document.createElement('div');
  div.className = 'sb-participant';
  div.id = `participant-${data.user_id}`;
  div.innerHTML = `<div class="avatar-sm" style="background:${data.color}">${data.initials}</div><span>${esc(data.username)}</span><span class="online-dot" id="dot-${data.user_id}"></span>`;
  list.appendChild(div);
}

function removeParticipant(userId) {
  const el = document.getElementById(`participant-${userId}`);
  if (el) el.remove();
}

function appendSystemMsg(text) {
  const container = document.getElementById('chat-messages');
  const div = document.createElement('div');
  div.style.cssText = 'text-align:center;font-size:11px;color:#aaa;padding:4px 0';
  div.textContent = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

// ---- VIDEO / WebRTC ----
async function startVideoCall() {
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    document.getElementById('local-video').srcObject = localStream;
    sendWS({ type: 'call_request' });
  } catch (err) {
    console.error('Media error:', err);
    appendSystemMsg('Could not access camera/microphone');
  }
}

function stopLocalStream() {
  if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
  Object.values(peerConnections).forEach(pc => pc.close());
  peerConnections = {};
  document.getElementById('video-grid').querySelectorAll('.remote-video-wrap').forEach(el => el.remove());
  sendWS({ type: 'call_ended' });
}

async function createOffer(userId) {
  const pc = createPeerConnection(userId);
  if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  sendWS({ type: 'webrtc_offer', offer: offer, target_user: userId });
}

async function handleOffer(data) {
  if (!localStream) return;
  const pc = createPeerConnection(data.sender_id);
  if (localStream) localStream.getTracks().forEach(t => pc.addTrack(t, localStream));
  await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  sendWS({ type: 'webrtc_answer', answer: answer, target_user: data.sender_id });
}

async function handleAnswer(data) {
  const pc = peerConnections[data.sender_id];
  if (pc) await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
}

async function handleIceCandidate(data) {
  const pc = peerConnections[data.sender_id];
  if (pc && data.candidate) await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
}

function createPeerConnection(userId) {
  if (peerConnections[userId]) return peerConnections[userId];
  const pc = new RTCPeerConnection(ICE_SERVERS);
  peerConnections[userId] = pc;

  pc.onicecandidate = (e) => {
    if (e.candidate) sendWS({ type: 'webrtc_ice_candidate', candidate: e.candidate, target_user: userId });
  };

  pc.ontrack = (e) => {
    let wrap = document.getElementById(`remote-video-${userId}`);
    if (!wrap) {
      wrap = document.createElement('div');
      wrap.className = 'remote-video-wrap';
      const video = document.createElement('video');
      video.id = `remote-video-${userId}`;
      video.autoplay = true; video.playsinline = true;
      const label = document.createElement('div');
      label.className = 'video-label';
      label.textContent = 'Remote User';
      wrap.appendChild(video); wrap.appendChild(label);
      document.getElementById('video-grid').appendChild(wrap);
    }
    document.getElementById(`remote-video-${userId}`).srcObject = e.streams[0];
  };

  return pc;
}

// Video controls
document.getElementById('btn-mic').addEventListener('click', () => {
  if (!localStream) return;
  isMicMuted = !isMicMuted;
  localStream.getAudioTracks().forEach(t => t.enabled = !isMicMuted);
  document.getElementById('btn-mic').classList.toggle('muted', isMicMuted);
});

document.getElementById('btn-cam').addEventListener('click', () => {
  if (!localStream) return;
  isCamOff = !isCamOff;
  localStream.getVideoTracks().forEach(t => t.enabled = !isCamOff);
  document.getElementById('btn-cam').classList.toggle('muted', isCamOff);
});

document.getElementById('btn-endcall').addEventListener('click', () => {
  togglePanel('video');
});

// ---- SCREEN SHARE ----
document.getElementById('btn-share-screen-call').addEventListener('click', toggleScreenShare);

async function toggleScreenShare() {
  if (!isSharingScreen) {
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = screenStream.getVideoTracks()[0];
      Object.values(peerConnections).forEach(pc => {
        const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
        if (sender) sender.replaceTrack(screenTrack);
      });
      document.getElementById('local-video').srcObject = screenStream;
      screenTrack.onended = () => { isSharingScreen = false; stopScreenShare(); };
      isSharingScreen = true;
      document.getElementById('btn-screen').classList.add('active');
      document.getElementById('btn-share-screen-call').classList.add('muted');
      sendWS({ type: 'screen_share_start' });
    } catch (err) { console.error('Screen share error', err); }
  } else {
    stopScreenShare();
  }
}

function stopScreenShare() {
  if (screenStream) { screenStream.getTracks().forEach(t => t.stop()); screenStream = null; }
  if (localStream) {
    const videoTrack = localStream.getVideoTracks()[0];
    Object.values(peerConnections).forEach(pc => {
      const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender && videoTrack) sender.replaceTrack(videoTrack);
    });
    document.getElementById('local-video').srcObject = localStream;
  }
  isSharingScreen = false;
  document.getElementById('btn-screen').classList.remove('active');
  document.getElementById('btn-share-screen-call').classList.remove('muted');
  sendWS({ type: 'screen_share_stop' });
}

function handleScreenShareUpdate(data) {
  appendSystemMsg(`${data.username} ${data.action === 'screen_share_start' ? 'started' : 'stopped'} screen sharing`);
}

// ---- CALL SIGNALS ----
function handleCallSignal(data) {
  if (data.signal_type === 'call_request' && data.sender_id !== CURRENT_USER.id) {
    document.getElementById('call-avatar').textContent = data.initials || data.username[0].toUpperCase();
    document.getElementById('call-avatar').style.background = data.color || '#6c63ff';
    document.getElementById('call-from').textContent = data.username;
    document.getElementById('call-overlay').classList.remove('hidden');
  }
  if (data.signal_type === 'call_ended') {
    document.getElementById('call-overlay').classList.add('hidden');
  }
}

document.getElementById('call-accept').addEventListener('click', () => {
  document.getElementById('call-overlay').classList.add('hidden');
  sendWS({ type: 'call_accepted' });
  togglePanel('video');
});

document.getElementById('call-reject').addEventListener('click', () => {
  document.getElementById('call-overlay').classList.add('hidden');
  sendWS({ type: 'call_rejected' });
});

// ---- WHITEBOARD ----
const canvas = document.getElementById('whiteboard');
const ctx = canvas.getContext('2d');
let wbHistory = [];

function resizeCanvas() {
  const panel = document.getElementById('panel-whiteboard');
  canvas.width = panel.clientWidth || 800;
  canvas.height = (panel.clientHeight - 56) || 500;
  redrawHistory();
}

document.getElementById('panel-whiteboard').addEventListener('transitionend', resizeCanvas);
window.addEventListener('resize', resizeCanvas);
setTimeout(resizeCanvas, 100);

function redrawHistory() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  wbHistory.forEach(cmd => drawCommand(cmd));
}

function drawCommand(cmd) {
  ctx.strokeStyle = cmd.color;
  ctx.lineWidth = cmd.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (cmd.tool === 'pen' || cmd.tool === 'eraser') {
    ctx.globalCompositeOperation = cmd.tool === 'eraser' ? 'destination-out' : 'source-over';
    ctx.beginPath();
    ctx.moveTo(cmd.x0, cmd.y0);
    ctx.lineTo(cmd.x1, cmd.y1);
    ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  } else if (cmd.tool === 'line') {
    ctx.beginPath(); ctx.moveTo(cmd.x0, cmd.y0); ctx.lineTo(cmd.x1, cmd.y1); ctx.stroke();
  } else if (cmd.tool === 'rect') {
    ctx.strokeRect(cmd.x0, cmd.y0, cmd.x1 - cmd.x0, cmd.y1 - cmd.y0);
  } else if (cmd.tool === 'circle') {
    const r = Math.sqrt(Math.pow(cmd.x1-cmd.x0,2)+Math.pow(cmd.y1-cmd.y0,2));
    ctx.beginPath(); ctx.arc(cmd.x0, cmd.y0, r, 0, Math.PI*2); ctx.stroke();
  }
}

function getCanvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  const src = e.touches ? e.touches[0] : e;
  return { x: (src.clientX - rect.left) * (canvas.width / rect.width), y: (src.clientY - rect.top) * (canvas.height / rect.height) };
}

canvas.addEventListener('mousedown', (e) => { wbDrawing = true; const p = getCanvasPos(e); wbLastX = p.x; wbLastY = p.y; });
canvas.addEventListener('touchstart', (e) => { e.preventDefault(); wbDrawing = true; const p = getCanvasPos(e); wbLastX = p.x; wbLastY = p.y; }, { passive: false });

canvas.addEventListener('mousemove', wbMove);
canvas.addEventListener('touchmove', (e) => { e.preventDefault(); wbMove(e); }, { passive: false });

function wbMove(e) {
  if (!wbDrawing) return;
  const p = getCanvasPos(e);
  const cmd = { tool: wbTool, x0: wbLastX, y0: wbLastY, x1: p.x, y1: p.y, color: wbTool === 'eraser' ? '#fff' : wbColor, size: wbTool === 'eraser' ? wbSize * 4 : wbSize };
  if (wbTool === 'pen' || wbTool === 'eraser') {
    drawCommand(cmd);
    wbHistory.push(cmd);
    sendWS({ type: 'whiteboard_draw', draw_data: cmd });
    wbLastX = p.x; wbLastY = p.y;
  }
}

canvas.addEventListener('mouseup', wbEnd);
canvas.addEventListener('mouseleave', wbEnd);
canvas.addEventListener('touchend', wbEnd);

function wbEnd(e) {
  if (!wbDrawing) return;
  wbDrawing = false;
  if (wbTool !== 'pen' && wbTool !== 'eraser') {
    const p = getCanvasPos(e);
    const cmd = { tool: wbTool, x0: wbLastX, y0: wbLastY, x1: p.x, y1: p.y, color: wbColor, size: wbSize };
    drawCommand(cmd);
    wbHistory.push(cmd);
    sendWS({ type: 'whiteboard_draw', draw_data: cmd });
  }
}

function handleWhiteboardDraw(data) {
  if (data.sender_id === CURRENT_USER.id) return;
  drawCommand(data.draw_data);
  wbHistory.push(data.draw_data);
}

document.getElementById('wb-clear').addEventListener('click', () => {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  wbHistory = [];
  sendWS({ type: 'whiteboard_clear' });
});

function handleWhiteboardClear() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  wbHistory = [];
}

document.querySelectorAll('.wb-tool').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.wb-tool').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    wbTool = btn.id.replace('wb-', '');
    canvas.style.cursor = wbTool === 'eraser' ? 'cell' : 'crosshair';
  });
});

document.getElementById('wb-color').addEventListener('input', e => wbColor = e.target.value);
document.getElementById('wb-size').addEventListener('change', e => wbSize = parseInt(e.target.value));

// ---- UTILS ----
function esc(str) {
  if (!str) return '';
  return str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function now() {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

// Scroll chat to bottom on load
window.addEventListener('load', () => {
  const c = document.getElementById('chat-messages');
  c.scrollTop = c.scrollHeight;
});
