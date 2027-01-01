// ===== Friends without a server of ours: the one who opens the room is its hub, the others connect to him directly (WebRTC). =====
// PeerJS's public broker only puts the machines in touch. The object returned speaks the same language as the room of claude.ai: see attach() in app.js.
(() => {
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', PRE = 'siege-colimacon-', MAXP = 4, TOPICS = ['snap', 'cmd', 'note', 'hi'], CFG = window.CMBROKER || {};
const clean = s => String(s || '').toUpperCase().split('').filter(c => ABC.includes(c)).join('').slice(0, 6);
const oops = fr => Object.assign(new Error(fr), { fr });
const api = window.CMDESK = { code: '', clean, host, join, leave: () => { if (cur) cur.close(''); } };
let cur = null;
const FR = { 'peer-unavailable': 'Aucun salon ouvert avec ce code. Vérifie-le, et que ton ami a toujours le jeu ouvert.', network: 'Pas de connexion au service de mise en relation. Vérifie ta connexion Internet.', 'server-error': 'Le service de mise en relation ne répond pas. Réessaie dans un moment.', full: 'Ce salon est complet (quatre joueurs).', version: 'Vous n’avez pas la même version du jeu. Prenez tous le même fichier.' };
function dial(id) {
  return new Promise((yes, no) => {
    const p = id ? new window.Peer(id, CFG) : new window.Peer(CFG), t = setTimeout(() => { p.destroy(); no(oops(FR.network)); }, 15000);
    p.on('open', () => { clearTimeout(t); yes(p); }); p.on('error', e => { clearTimeout(t); no(Object.assign(oops(FR[e.type] || FR.network), { type: e.type })); });
  });
}
function makeRoom(peer, me) {
  const on = {}, lines = new Map(), pres = new Map(); let peersCb = null, connCb = null, deads = [], endCb = null, over = false;
  const r = { me, lines, pres,
    tell() { if (peersCb) peersCb({ peers: [...pres].map(([id, p]) => ({ kind: 'viewer', peer: id, isMe: id === me, sameTab: id === me, presence: p })) }); },
    hear(from, topic, data) { if (TOPICS.includes(topic) && on[topic]) on[topic]({ peer: from, isMe: false, sameTab: false, data }); },
    onPeers(cb, d) { peersCb = cb; deads.push(d); r.tell(); }, on(t, cb) { on[t] = cb; }, onConnection(cb) { connCb = cb; setTimeout(() => connCb(true), 0); }, onEnd(cb) { endCb = cb; },
    close(why) { if (over) return; over = true; cur = null; api.code = ''; for (const l of lines.values()) l.close(); setTimeout(() => peer.destroy(), 200); deads.forEach(d => d()); if (why && endCb) endCb(why); } };
  // a line that says nothing for ten seconds is gone, whatever the browser believes
  r.beat = setInterval(() => { if (over) { clearInterval(r.beat); return; } const now = Date.now(); for (const [id, l] of [...lines]) { if (l.open) l.send({ t: 'beat' }); if (now - l.heard > 10000) { l.close(); r.gone(id); } } }, 2000);
  return cur = r;
}
async function host(v) {
  let peer = null, code = '';
  for (let i = 0; !peer; i++) { const n = crypto.getRandomValues(new Uint8Array(6)); code = [...n].map(x => ABC[x % ABC.length]).join(''); try { peer = await dial(PRE + code); } catch (e) { if (e.type !== 'unavailable-id' || i > 4) throw e; } }
  const r = makeRoom(peer, 'hub'); api.code = code; r.pres.set('hub', null);
  const all = (m, but) => { for (const [id, l] of r.lines) if (id !== but && l.open) l.send(m); };
  const list = () => { all({ t: 'peers', l: [...r.pres].filter(e => e[1]) }); r.tell(); };
  r.gone = id => { if (r.lines.delete(id) | r.pres.delete(id)) list(); };
  r.presence = async p => { r.pres.set('hub', p); list(); };
  r.emit = async (topic, d) => all({ t: 'msg', f: 'hub', k: topic, d });
  peer.on('connection', l => {
    l.heard = Date.now();
    l.on('open', () => { const why = l.metadata && l.metadata.v !== v ? 'version' : r.lines.size >= MAXP - 1 ? 'full' : ''; if (why) { l.send({ t: 'no', why }); setTimeout(() => l.close(), 500); return; } r.lines.set(l.peer, l); l.send({ t: 'ok', you: l.peer }); list(); });
    l.on('data', m => { l.heard = Date.now(); if (!m || !r.lines.has(l.peer)) return;
      if (m.t === 'pres' && m.p && typeof m.p === 'object') { r.pres.set(l.peer, Object.assign({}, m.p, { b: 0 })); list(); }
      else if (m.t === 'msg' && TOPICS.includes(m.k)) { all({ t: 'msg', f: l.peer, k: m.k, d: m.d }, l.peer); r.hear(l.peer, m.k, m.d); } });
    l.on('close', () => r.gone(l.peer)); l.on('error', () => r.gone(l.peer));
  });
  peer.on('disconnected', () => { setTimeout(() => { if (cur === r && !peer.destroyed && peer.disconnected) peer.reconnect(); }, 3000); });       // the broker is only needed for new friends
  return r;
}
async function join(code, v) {
  const peer = await dial('');
  return new Promise((yes, no) => {
    const l = peer.connect(PRE + code, { reliable: true, serialization: 'json', metadata: { v } }); let r = null; l.heard = Date.now();
    const fail = fr => { clearTimeout(t); if (r) r.close(fr); else { peer.destroy(); no(oops(fr)); } }, t = setTimeout(() => fail('Le salon existe peut-être, mais vos deux connexions n’arrivent pas à se joindre. Réessayez, ou changez qui crée le salon.'), 20000);
    peer.on('error', e => { if (!r) fail(FR[e.type] || FR.network); });
    l.on('data', m => { l.heard = Date.now(); if (!m) return;
      if (m.t === 'no') fail(FR[m.why] || FR.full);
      else if (m.t === 'ok' && !r) { clearTimeout(t); r = makeRoom(peer, l.peer === m.you ? m.you : m.you); r.lines.set('hub', l); api.code = code; r.gone = () => r.close('Le salon a fermé. Tu peux continuer la partie seul.');
        r.presence = async p => { r.pres.set(r.me, p); l.send({ t: 'pres', p }); r.tell(); }; r.emit = async (k, d) => { l.send({ t: 'msg', k, d }); }; yes(r); }
      else if (r && m.t === 'peers' && Array.isArray(m.l)) { const mine = r.pres.get(r.me); r.pres.clear(); for (const e of m.l.slice(0, 8)) if (Array.isArray(e) && typeof e[0] === 'string' && e[1]) r.pres.set(e[0], e[1]); if (mine) r.pres.set(r.me, mine); r.tell(); }
      else if (r && m.t === 'msg') r.hear(m.f, m.k, m.d); });
    l.on('close', () => { if (r) r.gone(); });
  });
}
})();
