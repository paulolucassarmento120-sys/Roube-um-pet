/* Salas online casuais para Roube Ninho 3D. Só usa a chave publicável do Supabase. */
(() => {
  const SUPABASE_URL = 'https://gqoljiwxvuduwocmugcl.supabase.co';
  const SUPABASE_PUBLIC_KEY = 'sb_publishable_fDMCtsqotIwNofD8zsZljQ_7d0KZ5nD';
  const NAME_KEY = 'roube-ninho-online-name';
  const $mp = (id) => document.getElementById(id);
  const db = window.supabase?.createClient(SUPABASE_URL, SUPABASE_PUBLIC_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    realtime: { params: { eventsPerSecond: 20 } },
  });

  let roomChannel = null;
  let roomCode = '';
  let userId = '';
  let displayName = '';
  let hostUserId = '';
  let seat = 0;
  let heartbeatTimer = null;
  let sendTimer = null;
  let baseTimer = null;
  let roomPeople = [];
  let globalRankChannel = null;
  let globalRankTimer = null;
  let globalRankStartPromise = null;
  let pendingGlobalRank = null;
  let sendingGlobalRank = false;
  let sentGlobalRank = '';
  let globalPlayers = [];
  const remotes = new Map();
  let lastPoseAt = 0;
  window.roubePetMultiplayer = {
    sendEgg(payload) {
      if (!roomChannel || !payload || typeof payload !== 'object') return false;
      roomChannel.send({ type: 'broadcast', event: 'egg', payload: { ...payload, sender: userId } });
      return true;
    },
    sendWorld(payload) {
      if (!roomChannel || !payload || typeof payload !== 'object') return false;
      roomChannel.send({ type: 'broadcast', event: 'world', payload: { ...payload, sender: userId } });
      return true;
    },
    sendBase(payload) {
      if (!roomChannel || !payload || typeof payload !== 'object') return false;
      roomChannel.send({ type: 'broadcast', event: 'base', payload: { ...payload, sender: userId } });
      return true;
    },
    sendTrade(payload) {
      if (!roomChannel || !payload || typeof payload !== 'object') return false;
      roomChannel.send({ type: 'broadcast', event: 'trade', payload: { ...payload, sender: userId } });
      return true;
    },
    sendRank(payload) {
      if (!roomChannel || !payload || typeof payload !== 'object') return false;
      roomChannel.send({ type: 'broadcast', event: 'rank', payload: { ...payload, sender: userId } });
      return true;
    },
    startGlobalRank() { return startGlobalRank(); },
    sendGlobalRank(payload) { return queueGlobalRank(payload); },
    hasGlobalRank() { return !!globalRankChannel; },
    getIdentityId() { return userId; },
    getRankName() { return currentRankName(); },
    getUserId() { return roomChannel ? userId : ''; },
    getDisplayName() { return roomChannel ? displayName : ''; },
    getSeat() { return roomChannel ? seat : 0; },
    getPeople() { return roomPeople.slice(); },
    isConnected() { return !!roomChannel; },
    isWorldAuthority() { return !!roomChannel && !!userId && userId === hostUserId; },
  };

  const inputName = $mp('mp-name');
  const inputCode = $mp('mp-code');
  const statusEl = $mp('mp-status');
  const membersEl = $mp('mp-members');
  const codeButton = $mp('mp-copy');
  const badge = $mp('mp-badge');
  const badgeText = $mp('mp-badge-text');

  try { inputName.value = localStorage.getItem(NAME_KEY) || ''; } catch (_) {}

  function setStatus(text, error = false) {
    statusEl.textContent = text;
    statusEl.dataset.error = error ? 'true' : 'false';
  }

  function cleanName() {
    const value = inputName.value.trim().slice(0, 20);
    if (value.length < 2) throw new Error('Digite um nome com pelo menos 2 caracteres.');
    displayName = value;
    try { localStorage.setItem(NAME_KEY, value); } catch (_) {}
    if (globalRankChannel) window.dispatchEvent(new CustomEvent('roube-pet-global-rank-tick'));
    return value;
  }

  function friendlyError(error) {
    const message = String(error?.message || error || 'Erro ao conectar.');
    if (message.includes('ROOM_FULL')) return 'Essa sala está cheia (máximo de 6 pessoas).';
    if (message.includes('ROOM_NOT_FOUND')) return 'Sala não encontrada ou expirada. Confira o código.';
    if (message.includes('ROOM_CODE_INVALID')) return 'O código precisa ter 6 caracteres válidos.';
    if (message.includes('DISPLAY_NAME_INVALID')) return 'Use um nome de 2 a 20 caracteres.';
    if (message.includes('anonymous')) return 'Não foi possível criar o acesso anônimo. Tente novamente.';
    if (message.includes('Failed to fetch')) return 'Sem conexão com o Supabase. Confira sua internet.';
    return message.replace(/^Error:\s*/, '');
  }

  async function ensureUser() {
    if (!db) throw new Error('O serviço de salas não carregou. Jogue solo ou tente recarregar.');
    const { data: { session } = {}, error } = await db.auth.getSession();
    if (error) throw error;
    if (session?.user) {
      userId = session.user.id;
      return userId;
    }
    const result = await db.auth.signInAnonymously();
    if (result.error) throw result.error;
    userId = result.data.user.id;
    return userId;
  }

  function currentRankName() {
    const typed = String(inputName.value || '').trim().slice(0, 20);
    if (typed.length >= 2) { displayName = typed; return typed; }
    if (displayName.length >= 2) return displayName.slice(0, 20);
    return userId ? `Jogador-${userId.slice(0, 6)}` : 'Jogador';
  }

  function updateGlobalPlayers() {
    if (!globalRankChannel) return;
    const state = globalRankChannel.presenceState();
    const players = [];
    for (const [id, entries] of Object.entries(state)) {
      const p = Array.isArray(entries) ? entries[entries.length - 1] : null;
      if (!p || typeof id !== 'string') continue;
      const name = String(p.display_name || '').trim().slice(0, 20);
      const coins = Number(p.coins), rate = Number(p.rate);
      if (name.length < 2 || !Number.isFinite(coins) || coins < 0 || !Number.isFinite(rate) || rate < 0) continue;
      players.push({ id, name, coins: Math.min(coins, 1e18), rate: Math.min(rate, 1e18) });
    }
    globalPlayers = [...new Map(players.map((p) => [p.id, p])).values()];
    window.dispatchEvent(new CustomEvent('roube-pet-global-ranks', { detail: { players: globalPlayers, userId } }));
  }

  async function flushGlobalRank() {
    if (sendingGlobalRank || !globalRankChannel || !pendingGlobalRank) return;
    const payload = pendingGlobalRank;
    pendingGlobalRank = null;
    const key = JSON.stringify(payload);
    if (key === sentGlobalRank) return;
    sendingGlobalRank = true;
    try {
      const result = await globalRankChannel.track(payload);
      if (result === 'error' || result?.error) throw (result.error || new Error('Falha ao atualizar o ranking global.'));
      sentGlobalRank = key;
    } catch (error) {
      console.warn('Ranking global temporariamente indisponível:', error);
    } finally {
      sendingGlobalRank = false;
      if (pendingGlobalRank && JSON.stringify(pendingGlobalRank) !== sentGlobalRank) flushGlobalRank();
    }
  }

  function queueGlobalRank(payload) {
    if (!globalRankChannel || !payload || typeof payload !== 'object') return false;
    const coins = Number(payload.coins), rate = Number(payload.rate);
    const name = String(payload.name || currentRankName()).trim().slice(0, 20);
    if (name.length < 2 || !Number.isFinite(coins) || !Number.isFinite(rate)) return false;
    pendingGlobalRank = {
      user_id: userId,
      display_name: name,
      coins: Math.min(1e18, Math.max(0, coins)),
      rate: Math.min(1e18, Math.max(0, rate)),
    };
    flushGlobalRank();
    return true;
  }

  async function startGlobalRank() {
    if (globalRankChannel) return true;
    if (globalRankStartPromise) return globalRankStartPromise;
    globalRankStartPromise = (async () => {
      let channel = null;
      try {
        await ensureUser();
        displayName = currentRankName();
        channel = db.channel('roube-pet:global-rank', {
          config: { private: true, presence: { key: userId }, broadcast: { self: false, ack: false } },
        });
        const onPresence = () => updateGlobalPlayers();
        channel.on('presence', { event: 'sync' }, onPresence);
        channel.on('presence', { event: 'join' }, onPresence);
        channel.on('presence', { event: 'leave' }, onPresence);
        await new Promise((resolve, reject) => {
          let settled = false;
          const timeout = setTimeout(() => {
            if (!settled) { settled = true; reject(new Error('Tempo esgotado ao conectar ao ranking global.')); }
          }, 12000);
          channel.subscribe(async (state) => {
            if (state === 'SUBSCRIBED' && !settled) {
              try {
                const tracked = await channel.track({ user_id: userId, display_name: currentRankName(), coins: 0, rate: 0 });
                if (tracked === 'error' || tracked?.error) throw (tracked.error || new Error('Falha ao publicar presença global.'));
                globalRankChannel = channel;
                settled = true;
                clearTimeout(timeout);
                resolve();
              } catch (error) {
                settled = true;
                clearTimeout(timeout);
                reject(error);
              }
            } else if ((state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') && !settled) {
              settled = true;
              clearTimeout(timeout);
              reject(new Error('Não foi possível conectar ao ranking global.'));
            }
          });
        });
        updateGlobalPlayers();
        if (globalRankTimer) clearInterval(globalRankTimer);
        globalRankTimer = setInterval(() => window.dispatchEvent(new CustomEvent('roube-pet-global-rank-tick')), 5000);
        window.dispatchEvent(new CustomEvent('roube-pet-global-rank-tick'));
        return true;
      } catch (error) {
        if (channel) { try { await db.removeChannel(channel); } catch (_) {} }
        console.warn('Não foi possível iniciar o ranking global:', error);
        return false;
      }
    })();
    try { return await globalRankStartPromise; }
    finally { globalRankStartPromise = null; }
  }

  function colorFor(id) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619) >>> 0;
    const palette = [0xd9416b, 0x3b82f6, 0x22c55e, 0xf97316, 0xa855f7, 0x14b8a6];
    return palette[h % palette.length];
  }

  function updatePeople() {
    if (!roomChannel) return;
    const state = roomChannel.presenceState();
    const people = Object.values(state).flat().map((p) => ({ id: p.user_id, name: p.display_name, seat: Number.isInteger(p.seat) ? p.seat : null })).filter((p) => p.id);
    const unique = new Map(people.map((p) => [p.id, p]));
    roomPeople = [...unique.values()];
    window.dispatchEvent(new CustomEvent('roube-pet-roster', { detail: { people: roomPeople, seat, userId } }));
    const presentIds = new Set(roomPeople.map((p) => p.id));
    if (!presentIds.has(hostUserId) && presentIds.size) hostUserId = [...presentIds].sort()[0];
    for (const id of remotes.keys()) if (!presentIds.has(id)) removeRemote(id);
    const list = roomPeople.map((p) => p.id === userId ? `${p.name} (você)` : p.name).join(' · ');
    membersEl.textContent = list || 'Conectando participantes…';
    badgeText.textContent = `Sala ${roomCode} · ${Math.max(1, roomPeople.length)}/6`;
    badge.hidden = false;
  }

  function avatarFor(payload) {
    let remote = remotes.get(payload.id);
    if (remote) {
      remote.name = payload.name || remote.name;
      remote.lastSeen = performance.now();
      remote.target.set(payload.x || 0, 0, payload.z || 0);
      remote.face = Number.isFinite(payload.face) ? payload.face : 0;
      remote.group.userData.roomPose = { x: remote.target.x, z: remote.target.z, face: remote.face };
      remote.carry.visible = !!payload.carry;
      if (payload.carry) {
        remote.carry.material.color.setHex(payload.carry.k === 3 ? 0xc23cff : 0xffc531);
      }
      return;
    }
    const color = colorFor(payload.id);
    const group = new THREE.Group();
    box(group, color, 1.25, 2.25, .9, 0, 2.05, 0);
    box(group, 0xffd9b0, 1.05, 1.05, .9, 0, 3.75, .03);
    eyes(group, .11, 3.78, .53);
    box(group, color, 1.18, .35, 1.02, 0, 4.43, 0);
    const tag = label(group, String(payload.name || 'Visitante').slice(0, 20), 5.35, '#ffffff', 5);
    tag.position.y = 5.35;
    const carry = ball(group, 0xffc531, .38, .9, 3.05, .18);
    carry.visible = !!payload.carry;
    scene.add(group);
    remote = {
      group,
      carry,
      target: new THREE.Vector3(payload.x || 0, 0, payload.z || 0),
      face: payload.face || 0,
      lastSeen: performance.now(),
    };
    group.position.copy(remote.target);
    group.rotation.y = remote.face;
    remotes.set(payload.id, remote);
  }

  function removeRemote(id) {
    const remote = remotes.get(id);
    if (!remote) return;
    scene.remove(remote.group);
    remote.group.traverse((o) => {
      if (o.geometry && o.geometry !== geo.b && o.geometry !== geo.s) o.geometry.dispose?.();
      if (o.isSprite && o.material) { o.material.map?.dispose?.(); o.material.dispose?.(); }
    });
    remotes.delete(id);
  }

  function smoothAvatars() {
    const now = performance.now();
    for (const [id, remote] of remotes) {
      if (now - remote.lastSeen > 12000) { removeRemote(id); continue; }
      remote.group.position.lerp(remote.target, .24);
      const delta = Math.atan2(Math.sin(remote.face - remote.group.rotation.y), Math.cos(remote.face - remote.group.rotation.y));
      remote.group.rotation.y += delta * .24;
    }
    requestAnimationFrame(smoothAvatars);
  }
  requestAnimationFrame(smoothAvatars);

  async function openRoom(code) {
    const topic = `roube-pet:room:${code}`;
    const channel = db.channel(topic, {
      config: { private: true, presence: { key: userId }, broadcast: { self: false, ack: false } },
    });
    channel.on('broadcast', { event: 'pose' }, ({ payload }) => {
      if (!payload || payload.id === userId || !Number.isFinite(payload.x) || !Number.isFinite(payload.z)) return;
      avatarFor(payload);
    });
    channel.on('broadcast', { event: 'egg' }, ({ payload }) => {
      if (!payload || payload.sender === userId || (payload.to && payload.to !== userId)) return;
      window.dispatchEvent(new CustomEvent('roube-pet-egg', { detail: payload }));
    });
    channel.on('broadcast', { event: 'world' }, ({ payload }) => {
      if (!payload || payload.sender === userId || (payload.to && payload.to !== userId)) return;
      window.dispatchEvent(new CustomEvent('roube-pet-world', { detail: payload }));
    });
    channel.on('broadcast', { event: 'base' }, ({ payload }) => {
      if (!payload || payload.sender === userId || (payload.to && payload.to !== userId)) return;
      window.dispatchEvent(new CustomEvent('roube-pet-base', { detail: payload }));
    });
    channel.on('broadcast', { event: 'trade' }, ({ payload }) => {
      if (!payload || payload.sender === userId || (payload.to && payload.to !== userId)) return;
      window.dispatchEvent(new CustomEvent('roube-pet-trade', { detail: payload }));
    });
    channel.on('broadcast', { event: 'rank' }, ({ payload }) => {
      if (!payload || payload.sender === userId || (payload.to && payload.to !== userId)) return;
      window.dispatchEvent(new CustomEvent('roube-pet-rank', { detail: payload }));
    });
    channel.on('presence', { event: 'sync' }, updatePeople);
    channel.on('presence', { event: 'join' }, updatePeople);
    channel.on('presence', { event: 'leave' }, updatePeople);

    try { await new Promise((resolve, reject) => {
      let settled = false;
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('O Supabase demorou para responder. Tente novamente.'));
      }, 12000);
      channel.subscribe(async (state) => {
        if (state === 'SUBSCRIBED' && !settled) {
          try {
            const tracked = await channel.track({ user_id: userId, display_name: displayName, seat });
            if (tracked === 'error' || tracked?.error) throw (tracked.error || new Error('Falha ao publicar presença.'));
            roomChannel = channel;
            settled = true;
            clearTimeout(timeout);
            resolve();
          } catch (error) {
            settled = true;
            clearTimeout(timeout);
            reject(error);
          }
        } else if ((state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') && !settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error('Não foi possível entrar na sala privada. Verifique a conexão e tente novamente.'));
        }
      });
    }); } catch (error) {
      try { await db.removeChannel(channel); } catch (_) {}
      throw error;
    }

    updatePeople();
    window.roubePetMultiplayer.sendEgg({ action: 'snapshot_request' });
    window.roubePetMultiplayer.sendWorld({ action: 'request' });
    window.roubePetMultiplayer.sendBase({ action: 'request' });
    heartbeatTimer = setInterval(async () => {
      if (roomCode) await db.rpc('roube_pet_touch_room', { p_room_code: roomCode });
    }, 30000);
    sendTimer = setInterval(() => {
      if (!roomChannel || !run || !me) return;
      const now = performance.now();
      if (now - lastPoseAt < 85) return;
      lastPoseAt = now;
      const carried = me.carry?.it;
      roomChannel.send({
        type: 'broadcast', event: 'pose',
        payload: {
          id: userId, name: displayName,
          x: Math.round(me.x * 100) / 100,
          z: Math.round(me.z * 100) / 100,
          face: Math.round(me.face * 1000) / 1000,
          carry: carried ? { z: carried.z, k: carried.k } : null,
        },
      });
    }, 70);
    baseTimer = setInterval(() => window.dispatchEvent(new CustomEvent('roube-pet-base-tick')), 2500);
  }

  async function enter(mode) {
    if (roomChannel) return;
    let name;
    try { name = cleanName(); }
    catch (error) { setStatus(friendlyError(error), true); return; }
    const createButton = $mp('mp-create');
    const joinButton = $mp('mp-join');
    createButton.disabled = joinButton.disabled = true;
    setStatus('Conectando à sala…');
    try {
      await ensureUser();
      let result;
      if (mode === 'create') {
        result = await db.rpc('roube_pet_create_room', { p_display_name: name });
      } else {
        const code = inputCode.value.trim().toUpperCase();
        result = await db.rpc('roube_pet_join_room', { p_room_code: code, p_display_name: name });
      }
      if (result.error) throw result.error;
      const details = Array.isArray(result.data) ? result.data[0] : result.data;
      if (!details?.room_code) throw new Error('Não foi possível obter os dados da sala.');
      roomCode = details.room_code;
      hostUserId = details.host_user_id;
      if (!Number.isInteger(details.seat) || details.seat < 0 || details.seat > 5) throw new Error('A sala retornou um assento inválido. Tente novamente.');
      seat = details.seat;
      inputCode.value = roomCode;
      await openRoom(roomCode);
      codeButton.hidden = false;
      $mp('mp-leave').hidden = false;
      createButton.hidden = joinButton.hidden = true;
      $mp('mp-leave-live').hidden = false;
      setStatus('Sala conectada. Compartilhe o código e depois toque em Jogar.');
      updatePeople();
    } catch (error) {
      if (roomCode) { try { await db.rpc('roube_pet_leave_room', { p_room_code: roomCode }); } catch (_) {} }
      if (roomChannel) { try { await db.removeChannel(roomChannel); } catch (_) {} roomChannel = null; }
      roomCode = '';
      hostUserId = '';
      setStatus(friendlyError(error), true);
    } finally {
      createButton.disabled = joinButton.disabled = false;
    }
  }

  async function leaveRoom() {
    const oldCode = roomCode;
    roomCode = '';
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    if (sendTimer) clearInterval(sendTimer);
    if (baseTimer) clearInterval(baseTimer);
    heartbeatTimer = sendTimer = baseTimer = null;
    if (roomChannel) {
      try { await db.rpc('roube_pet_leave_room', { p_room_code: oldCode }); } catch (_) {}
      try { await db.removeChannel(roomChannel); } catch (_) {}
    }
    roomChannel = null;
    for (const id of remotes.keys()) removeRemote(id);
    roomPeople = [];
    window.dispatchEvent(new CustomEvent('roube-pet-roster', { detail: { people: [], seat, userId } }));
    codeButton.hidden = true;
    $mp('mp-leave').hidden = true;
    $mp('mp-leave-live').hidden = true;
    $mp('mp-create').hidden = false;
    $mp('mp-join').hidden = false;
    badge.hidden = true;
    membersEl.textContent = '';
    setStatus('Você saiu da sala.');
  }

  $mp('mp-create').addEventListener('click', () => enter('create'));
  $mp('mp-join').addEventListener('click', () => enter('join'));
  $mp('mp-leave').addEventListener('click', leaveRoom);
  $mp('mp-leave-live').addEventListener('click', leaveRoom);
  inputName.addEventListener('input', () => {
    const value = inputName.value.trim().slice(0, 20);
    if (value.length >= 2) { displayName = value; try { localStorage.setItem(NAME_KEY, value); } catch (_) {} }
    if (globalRankChannel) window.dispatchEvent(new CustomEvent('roube-pet-global-rank-tick'));
  });
  codeButton.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(roomCode);
      setStatus('Código copiado: ' + roomCode);
    } catch (_) {
      inputCode.focus(); inputCode.select();
      setStatus('Copie o código exibido no campo.');
    }
  });
  inputCode.addEventListener('input', () => { inputCode.value = inputCode.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 6); });
  inputName.addEventListener('keydown', (event) => { if (event.key === 'Enter') $mp('mp-create').click(); });
  inputCode.addEventListener('keydown', (event) => { if (event.key === 'Enter') $mp('mp-join').click(); });

  document.querySelector('#play').addEventListener('click', () => {
    if (roomChannel) setStatus('Jogando na sala ' + roomCode + '. Avatares, eventos e dia/noite sincronizados.');
    void startGlobalRank();
  });

  window.addEventListener('pagehide', () => {
    if (roomCode && db) db.rpc('roube_pet_leave_room', { p_room_code: roomCode });
    if (globalRankTimer) clearInterval(globalRankTimer);
    if (globalRankChannel && db) db.removeChannel(globalRankChannel);
  });
})();
