(() => {
  const audio = document.getElementById('audio-player');

  const state = {
    tracks: [],
    filteredTracks: [],
    playlists: [],
    queue: [],
    queueIndex: -1,
    currentTrack: null,
    shuffle: false,
    repeat: 'off', // 'off' | 'all' | 'one'
    filterMode: 'genre_grouped', // 'genre_grouped' | 'genre' | 'all' | 'artist' | 'folder'
    subFilterValue: '',
    searchQuery: '',
    activeTab: 'library',
    selectedPlaylistId: null,
    sleepEndTime: null,
    sleepAfterTrack: false,
    sleepIntervalId: null,
    isSeeking: false,
    retryCount: 0,
    resumeTimeOnLoad: 0,
    pinToken: localStorage.getItem('playms_pin') || '',
    status: null,
    onlineSource: 'youtube',
    onlineResults: [],
    onlineJobs: [],
    onlinePollTimer: null,
    completedJobIds: new Set(),
    autoRadio: localStorage.getItem('playms_auto_radio') !== '0',
    activeGenre: '',
    genresList: [],
    prefetchedRadioTrack: null,
    prefetchPromise: null,
    playedRadioIds: [],
    ownerName: localStorage.getItem('playms_owner_name') || 'Nguyễn Thanh Tiền',
    favorites: new Set(JSON.parse(localStorage.getItem('playms_favorites') || '[]')),
    recentTrackIds: JSON.parse(localStorage.getItem('playms_recent_ids') || '[]'),
    playCounts: JSON.parse(localStorage.getItem('playms_play_counts') || '{}'),
    savedCloudTracks: JSON.parse(localStorage.getItem('playms_saved_cloud_tracks') || '[]'),
    genreOverrides: JSON.parse(localStorage.getItem('playms_genre_overrides') || '{}'),
    unlocked: false,
    totalTrackCount: 0
  };

  function isCloudMode() {
    return Boolean(state.status?.cloudMode);
  }

  function mergeTracks(serverTracks) {
    const map = new Map();
    for (const t of (serverTracks || [])) {
      const override = state.genreOverrides[t.id];
      map.set(t.id, override ? { ...t, genre: override } : t);
    }
    for (const st of state.savedCloudTracks) {
      if (!map.has(st.id)) {
        const override = state.genreOverrides[st.id];
        map.set(st.id, override ? { ...st, genre: override } : st);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' }));
  }

  // DOM References
  const el = {
    headerTitle: document.getElementById('header-title'),
    headerSubtitle: document.getElementById('header-subtitle'),
    libraryControls: document.getElementById('library-controls'),
    searchInput: document.getElementById('search-input'),
    filterChips: document.getElementById('filter-chips'),
    subfilterChips: document.getElementById('subfilter-chips'),
    trackList: document.getElementById('track-list'),
    btnPlayAll: document.getElementById('btn-play-all'),
    btnShuffleAll: document.getElementById('btn-shuffle-all'),
    btnRescan: document.getElementById('btn-rescan'),
    playlistContainer: document.getElementById('playlist-container'),
    playlistDetail: document.getElementById('playlist-detail'),
    btnNewPlaylist: document.getElementById('btn-new-playlist'),
    secureBanner: document.getElementById('secure-banner'),
    lanUrlList: document.getElementById('lan-url-list'),
    qrContainer: document.getElementById('qr-container'),
    fileUploadInput: document.getElementById('file-upload-input'),
    uploadStatus: document.getElementById('upload-status'),
    dirsList: document.getElementById('dirs-list'),
    newDirInput: document.getElementById('new-dir-input'),
    btnAddDir: document.getElementById('btn-add-dir'),
    pinSettingInput: document.getElementById('pin-setting-input'),
    btnSavePin: document.getElementById('btn-save-pin'),
    tunnelPort: document.getElementById('tunnel-port'),
    miniPlayer: document.getElementById('mini-player'),
    miniProgressFill: document.getElementById('mini-progress-fill'),
    miniCover: document.getElementById('mini-cover'),
    miniTitle: document.getElementById('mini-title'),
    miniArtist: document.getElementById('mini-artist'),
    btnMiniPlay: document.getElementById('btn-mini-play'),
    miniPlayIcon: document.getElementById('mini-play-icon'),
    btnMiniNext: document.getElementById('btn-mini-next'),
    playerSheet: document.getElementById('player-sheet'),
    btnCloseSheet: document.getElementById('btn-close-sheet'),
    btnOpenQueue: document.getElementById('btn-open-queue'),
    sheetCover: document.getElementById('sheet-cover'),
    sheetTitle: document.getElementById('sheet-title'),
    sheetArtist: document.getElementById('sheet-artist'),
    btnSheetAddPl: document.getElementById('btn-sheet-add-pl'),
    seekSlider: document.getElementById('seek-slider'),
    timeCurrent: document.getElementById('time-current'),
    timeDuration: document.getElementById('time-duration'),
    btnShuffle: document.getElementById('btn-shuffle'),
    btnPrev: document.getElementById('btn-prev'),
    btnPlayPause: document.getElementById('btn-play-pause'),
    sheetPlayIcon: document.getElementById('sheet-play-icon'),
    btnNext: document.getElementById('btn-next'),
    btnRepeat: document.getElementById('btn-repeat'),
    repeatOneBadge: document.getElementById('repeat-one-badge'),
    btnSleepTimer: document.getElementById('btn-sleep-timer'),
    sheetSleepLabel: document.getElementById('sheet-sleep-label'),
    btnSleepBadge: document.getElementById('btn-sleep-badge'),
    sleepBadgeText: document.getElementById('sleep-badge-text'),
    playerStatusPill: document.getElementById('player-status-pill'),
    modalOverlay: document.getElementById('modal-overlay'),
    modalTitle: document.getElementById('modal-title'),
    modalBody: document.getElementById('modal-body'),
    btnCloseModal: document.getElementById('btn-close-modal'),
    pinOverlay: document.getElementById('pin-overlay'),
    pinLoginInput: document.getElementById('pin-login-input'),
    pinError: document.getElementById('pin-error'),
    btnPinSubmit: document.getElementById('btn-pin-submit'),
    toast: document.getElementById('toast'),
    onlineSourceChips: document.getElementById('online-source-chips'),
    onlineSearchForm: document.getElementById('online-search-form'),
    onlineSearchInput: document.getElementById('online-search-input'),
    btnOnlineSearch: document.getElementById('btn-online-search'),
    onlineToolsBanner: document.getElementById('online-tools-banner'),
    onlineJobsCard: document.getElementById('online-jobs-card'),
    onlineJobsList: document.getElementById('online-jobs-list'),
    onlineResultsList: document.getElementById('online-results-list'),
    toggleAutoRadio: document.getElementById('toggle-auto-radio'),
    sheetGenreBadge: document.getElementById('sheet-genre-badge'),
    btnSaveRadioTrack: document.getElementById('btn-save-radio-track'),
    btnOwnerAvatar: document.getElementById('btn-owner-avatar'),
    personalGreeting: document.getElementById('personal-greeting'),
    personalTasteSub: document.getElementById('personal-taste-sub'),
    btnMixForTien: document.getElementById('btn-mix-for-tien'),
    btnFavForTien: document.getElementById('btn-fav-for-tien'),
    favCount: document.getElementById('fav-count'),
    btnRecentForTien: document.getElementById('btn-recent-for-tien'),
    playlistsHeading: document.getElementById('playlists-heading'),
    ownerNameInput: document.getElementById('owner-name-input'),
    btnSaveOwner: document.getElementById('btn-save-owner'),
    sheetOwnerLabel: document.getElementById('sheet-owner-label'),
    btnSheetFav: document.getElementById('btn-sheet-fav'),
    publicUrlBox: document.getElementById('public-url-box'),
    cloudStatusBanner: document.getElementById('cloud-status-banner'),
    cardUpload: document.getElementById('card-upload'),
    cardDirs: document.getElementById('card-dirs'),
    cardPin: document.getElementById('card-pin'),
    cardTunnel: document.getElementById('card-tunnel'),
    unlockBanner: document.getElementById('unlock-banner'),
    unlockBannerSub: document.getElementById('unlock-banner-sub'),
    btnOpenUnlock: document.getElementById('btn-open-unlock'),
    btnUnlockHeader: document.getElementById('btn-unlock-header')
  };

  const PLAY_SVG = '<path d="M8 5v14l11-7z"/>';
  const PAUSE_SVG = '<path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/>';

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.add('hidden'), 2600);
  }

  function formatTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    const total = Math.floor(sec);
    const m = Math.floor(total / 60);
    const s = total % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function withPinQuery(url) {
    if (!state.pinToken) return url;
    const sep = url.includes('?') ? '&' : '?';
    return `${url}${sep}pin=${encodeURIComponent(state.pinToken)}`;
  }

  async function apiFetch(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (state.pinToken) {
      headers.Authorization = `Bearer ${state.pinToken}`;
    }
    const res = await fetch(url, { ...options, headers, credentials: 'same-origin' });
    if (res.status === 401) {
      el.pinOverlay.classList.remove('hidden');
      throw new Error('Yêu cầu mã PIN');
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Lỗi HTTP ${res.status}`);
    }
    return data;
  }

  function getInitials(name) {
    const parts = String(name || 'TT').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'TT';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[parts.length - 2][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getShortName(name) {
    const parts = String(name || 'Thanh Tiền').trim().split(/\s+/).filter(Boolean);
    return parts.length >= 2 ? parts.slice(-2).join(' ') : (parts[0] || 'Thanh Tiền');
  }

  function getPersonalGreeting(name) {
    const h = new Date().getHours();
    const shortName = getShortName(name);
    if (h >= 5 && h < 12) return `Chào buổi sáng, ${name} ☀️`;
    if (h >= 12 && h < 18) return `Chào buổi chiều, ${name} 🌤️`;
    if (h >= 18 && h < 22) return `Chào buổi tối, ${name} 🌙`;
    return `Đêm muộn chill nhé, ${shortName} ✨`;
  }

  function getTopGenre() {
    const counts = {};
    for (const t of state.tracks) {
      const g = t.genre || 'Khác';
      const weight = 1 + (state.playCounts[t.id] || 0) * 2 + (state.favorites.has(t.id) ? 3 : 0);
      counts[g] = (counts[g] || 0) + weight;
    }
    const entries = Object.entries(counts).filter(([g]) => g !== 'Khác').sort((a, b) => b[1] - a[1]);
    return entries[0]?.[0] || 'Khác';
  }

  function renderPersonalHero() {
    const name = state.ownerName || 'Nguyễn Thanh Tiền';
    const shortName = getShortName(name);
    const totalPlays = Object.values(state.playCounts).reduce((a, b) => a + b, 0);
    const topGenre = getTopGenre();

    if (el.btnOwnerAvatar) {
      el.btnOwnerAvatar.textContent = getInitials(name);
      el.btnOwnerAvatar.title = `Hồ sơ ${name}`;
    }
    if (el.personalGreeting) {
      el.personalGreeting.textContent = getPersonalGreeting(name);
    }
    if (el.personalTasteSub) {
      el.personalTasteSub.textContent = state.tracks.length > 0
        ? `Gu nổi bật: ${topGenre} · ${totalPlays} lượt nghe · Không quảng cáo`
        : 'Không gian âm nhạc riêng · Ở đây không có quảng cáo';
    }
    if (el.favCount) {
      el.favCount.textContent = String(state.favorites.size);
    }
    if (el.btnMixForTien) {
      el.btnMixForTien.textContent = `✨ Mix riêng cho ${shortName.split(' ').pop()}`;
    }
    if (el.playlistsHeading) {
      el.playlistsHeading.textContent = `Playlist của ${name}`;
    }
    if (el.sheetOwnerLabel) {
      el.sheetOwnerLabel.textContent = `KHÔNG GIAN CỦA ${name.toUpperCase()}`;
    }
    if (el.onlineSearchInput && state.onlineSource !== 'url') {
      el.onlineSearchInput.placeholder = `${shortName} muốn tìm bài hát nào hôm nay?...`;
    }
    if (el.ownerNameInput && document.activeElement !== el.ownerNameInput) {
      el.ownerNameInput.value = name;
    }
    if (state.activeTab === 'library') {
      el.headerTitle.textContent = `Không gian của ${shortName}`;
    }
  }

  function recordTrackPlay(track) {
    if (!track || track.isRadio) return;
    state.recentTrackIds = [track.id, ...state.recentTrackIds.filter((id) => id !== track.id)].slice(0, 20);
    localStorage.setItem('playms_recent_ids', JSON.stringify(state.recentTrackIds));
    state.playCounts[track.id] = (state.playCounts[track.id] || 0) + 1;
    localStorage.setItem('playms_play_counts', JSON.stringify(state.playCounts));
    renderPersonalHero();
  }

  async function toggleTrackFavorite(trackId) {
    if (!trackId) return;
    const wasLiked = state.favorites.has(trackId);
    if (wasLiked) {
      state.favorites.delete(trackId);
    } else {
      state.favorites.add(trackId);
    }
    localStorage.setItem('playms_favorites', JSON.stringify(Array.from(state.favorites)));
    renderPersonalHero();
    updateSheetFavButton();
    if (state.filterMode === 'favorites') {
      applyFilters();
    } else {
      renderTrackList();
    }

    try {
      const res = await apiFetch('/api/favorites/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId })
      });
      if (Array.isArray(res.favorites)) {
        state.favorites = new Set(res.favorites);
        localStorage.setItem('playms_favorites', JSON.stringify(res.favorites));
        renderPersonalHero();
        updateSheetFavButton();
      }
      showToast(res.liked ? 'Đã thêm vào Yêu thích ♥' : 'Đã bỏ khỏi Yêu thích');
    } catch {
      showToast(!wasLiked ? 'Đã thêm vào Yêu thích ♥' : 'Đã bỏ khỏi Yêu thích');
    }
  }

  function updateSheetFavButton() {
    if (!el.btnSheetFav) return;
    const cur = state.currentTrack;
    const show = Boolean(cur && !cur.isRadio);
    el.btnSheetFav.classList.toggle('hidden', !show);
    el.btnSheetFav.classList.toggle('active', Boolean(cur && state.favorites.has(cur.id)));
  }

  function playPersonalMix() {
    if (state.tracks.length === 0) {
      showToast('Chưa có bài hát nào trong thư viện');
      return;
    }
    const topGenre = getTopGenre();
    const favs = state.tracks.filter((t) => state.favorites.has(t.id));
    const sameGenre = state.tracks.filter((t) => !state.favorites.has(t.id) && (t.genre || 'Khác') === topGenre);
    const pool = favs.length >= 3 ? [...favs, ...sameGenre.slice(0, 6)] : [...favs, ...sameGenre];
    const finalPool = pool.length > 0 ? pool : [...state.tracks];
    const rndIdx = Math.floor(Math.random() * finalPool.length);
    startQueue(finalPool, rndIdx, true, topGenre);
    showToast(`Đang phát Mix riêng cho ${getShortName(state.ownerName)} ✨`);
  }

  function openRecentModal() {
    const recentTracks = state.recentTrackIds
      .map((id) => state.tracks.find((t) => t.id === id))
      .filter(Boolean);
    openModal(`Nghe gần đây (${recentTracks.length})`, () => {
      el.modalBody.innerHTML = '';
      if (recentTracks.length === 0) {
        el.modalBody.innerHTML = '<div class="empty-state">Bạn chưa phát bài hát nào gần đây.</div>';
        return;
      }
      recentTracks.forEach((t, idx) => {
        const row = document.createElement('div');
        row.className = `track-item ${t.id === state.currentTrack?.id ? 'playing' : ''}`;
        row.innerHTML = `
          <img class="track-cover" src="${escapeHtml(withPinQuery(t.coverUrl))}" alt="" />
          <div class="track-info">
            <div class="track-title"><span class="track-title-text">${escapeHtml(t.title)}</span></div>
            <div class="track-sub">${escapeHtml(t.artist)} · ${escapeHtml(t.genre || 'Khác')}</div>
          </div>
          <span class="track-duration">${formatTime(t.duration)}</span>
        `;
        row.onclick = () => {
          startQueue(recentTracks, idx, false, t.genre || '');
          closeModal();
        };
        el.modalBody.appendChild(row);
      });
    });
  }

  function openOwnerProfileModal() {
    const name = state.ownerName || 'Nguyễn Thanh Tiền';
    const totalPlays = Object.values(state.playCounts).reduce((a, b) => a + b, 0);
    const topGenre = getTopGenre();
    openModal(`Hồ sơ âm nhạc · ${getShortName(name)}`, () => {
      el.modalBody.innerHTML = `
        <div class="profile-stat-grid">
          <div class="profile-stat-box"><strong>${state.tracks.length}</strong><span>Bài hát trong máy</span></div>
          <div class="profile-stat-box"><strong>${state.favorites.size}</strong><span>Bài hát yêu thích ♥</span></div>
          <div class="profile-stat-box"><strong>${totalPlays}</strong><span>Lượt nghe đã phát</span></div>
          <div class="profile-stat-box"><strong>${escapeHtml(topGenre)}</strong><span>Gu nhạc nổi bật</span></div>
        </div>
        <div class="input-row">
          <input id="modal-owner-name" class="modal-input" type="text" value="${escapeHtml(name)}" placeholder="Tên chủ sở hữu..." />
          <button id="modal-owner-save" class="primary-btn small" type="button">Đổi tên</button>
        </div>
      `;
      document.getElementById('modal-owner-save').onclick = async () => {
        const val = document.getElementById('modal-owner-name').value.trim();
        if (!val) return;
        await saveOwnerName(val);
        closeModal();
      };
    });
  }

  async function saveOwnerName(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    state.ownerName = clean;
    localStorage.setItem('playms_owner_name', clean);
    renderPersonalHero();
    updateDocumentTitle(state.currentTrack, !audio.paused && !audio.ended);
    try {
      await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ownerName: clean })
      });
    } catch {
      // Saved locally even if server hasn't restarted
    }
    showToast(`Đã cập nhật tên: ${clean}`);
  }

  // ==================== iOS MediaSession & Lock Screen ====================
  function updateDocumentTitle(track, playing) {
    if (!track) {
      document.title = `HearFree · ${state.ownerName} — Ở đây không có quảng cáo`;
      return;
    }
    document.title = playing ? `${track.title} — ${track.artist}` : `⏸ ${track.title} — ${track.artist}`;
  }

  function updateMediaSessionMetadata(track) {
    if (!('mediaSession' in navigator) || !track) return;
    try {
      const artworkUrl = new URL(withPinQuery(track.coverUrl), window.location.origin).href;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || track.folder || `HearFree · ${state.ownerName}`,
        artwork: [
          { src: artworkUrl, sizes: '512x512', type: 'image/png' }
        ]
      });
    } catch {
      // Ignore if browser restricts MediaMetadata
    }
  }

  function updateMediaSessionPosition() {
    if (!('mediaSession' in navigator) || typeof navigator.mediaSession.setPositionState !== 'function') {
      return;
    }
    if (!Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const pos = Math.min(audio.duration, Math.max(0, audio.currentTime || 0));
    try {
      navigator.mediaSession.setPositionState({
        duration: audio.duration,
        playbackRate: audio.playbackRate || 1,
        position: pos
      });
    } catch {
      // Guard Safari TypeError on transient states
    }
  }

  function registerMediaSessionHandlers() {
    if (!('mediaSession' in navigator)) return;
    const safeSet = (action, handler) => {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // Unsupported action on current browser
      }
    };
    safeSet('play', () => {
      audio.play().catch(() => { });
    });
    safeSet('pause', () => {
      audio.pause();
    });
    safeSet('previoustrack', () => playPrevious());
    safeSet('nexttrack', () => playNext(true));
    safeSet('seekbackward', (details) => {
      const offset = details?.seekOffset || 10;
      audio.currentTime = Math.max(0, audio.currentTime - offset);
      updateMediaSessionPosition();
    });
    safeSet('seekforward', (details) => {
      const offset = details?.seekOffset || 10;
      if (Number.isFinite(audio.duration)) {
        audio.currentTime = Math.min(audio.duration, audio.currentTime + offset);
        updateMediaSessionPosition();
      }
    });
    safeSet('seekto', (details) => {
      if (details && Number.isFinite(details.seekTime)) {
        audio.currentTime = details.seekTime;
        updateMediaSessionPosition();
      }
    });
  }

  // ==================== Core Audio Playback Engine ====================
  function syncPlayButtons() {
    const playing = !audio.paused && !audio.ended;
    el.miniPlayIcon.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    el.sheetPlayIcon.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    el.playerSheet.classList.toggle('is-playing', playing);
    document.body.classList.toggle('audio-playing', playing);
    updateDocumentTitle(state.currentTrack, playing);
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
      } catch {
        // ignore
      }
    }
  }

  function updateNowPlayingUI(track) {
    if (!track) return;
    const coverSrc = withPinQuery(track.coverUrl);
    el.miniPlayer.classList.remove('hidden');
    el.miniCover.src = coverSrc;
    el.miniTitle.textContent = track.title;
    el.miniArtist.textContent = track.isRadio
      ? `Radio Online · ${track.artist}`
      : `${track.artist} · ${track.genre || 'Khác'}`;

    el.sheetCover.src = coverSrc;
    el.sheetTitle.textContent = track.title;
    el.sheetArtist.textContent = `${track.artist}${track.album ? ' · ' + track.album : ''}`;

    el.sheetGenreBadge.classList.remove('hidden');
    el.sheetGenreBadge.classList.toggle('is-radio', Boolean(track.isRadio));
    el.sheetGenreBadge.textContent = track.isRadio
      ? `Radio Online · ${track.genre || 'Tương tự'}`
      : `Loại: ${track.genre || 'Khác'} ✎`;
    el.btnSaveRadioTrack.classList.toggle('hidden', !track.isRadio);

    el.timeCurrent.textContent = '0:00';
    el.timeDuration.textContent = formatTime(track.duration);
    el.seekSlider.value = '0';
    el.miniProgressFill.style.width = '0%';

    updateSheetFavButton();
    updateMediaSessionMetadata(track);
    renderTrackList();
  }

  function clearPrefetchedRadio() {
    state.prefetchedRadioTrack = null;
    state.prefetchPromise = null;
  }

  async function ensureNextRadioTrackPrepared() {
    if (!state.autoRadio || state.repeat !== 'off') return null;
    if (state.prefetchedRadioTrack) return state.prefetchedRadioTrack;
    if (state.prefetchPromise) return state.prefetchPromise;

    const genre = state.activeGenre || state.currentTrack?.genre || 'Khác';
    const seedTrack = state.currentTrack?.isRadio
      ? state.queue.find((t) => !t.isRadio)
      : state.currentTrack;
    const exclude = Array.from(
      new Set([
        ...state.playedRadioIds,
        ...state.queue.filter((t) => t.videoId).map((t) => t.videoId)
      ])
    );

    state.prefetchPromise = apiFetch('/api/radio/prepare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        genre,
        seedTrackId: seedTrack?.id || '',
        excludeVideoIds: exclude
      })
    })
      .then((res) => {
        state.prefetchedRadioTrack = res.track || null;
        return state.prefetchedRadioTrack;
      })
      .catch((err) => {
        console.warn('[radio] prepare failed:', err.message);
        return null;
      })
      .finally(() => {
        state.prefetchPromise = null;
      });

    return state.prefetchPromise;
  }

  function maybePrefetchNextRadio() {
    if (!state.autoRadio || state.repeat !== 'off') return;
    if (!state.currentTrack || state.queue.length === 0) return;
    if (state.queueIndex >= state.queue.length - 2) {
      ensureNextRadioTrackPrepared();
    }
  }

  function playTrackAtIndex(index, autoPlay = true) {
    if (index < 0 || index >= state.queue.length) return;
    const track = state.queue[index];
    state.queueIndex = index;
    state.currentTrack = track;
    if (track.genre && !state.activeGenre) {
      state.activeGenre = track.genre;
    }
    state.retryCount = 0;
    state.resumeTimeOnLoad = 0;

    updateNowPlayingUI(track);
    const streamUrl = withPinQuery(track.streamUrl);
    audio.src = streamUrl;
    audio.load();

    if (autoPlay) {
      el.playerStatusPill.textContent = track.isRadio ? 'Đang phát Radio Online...' : 'Đang tải...';
      el.playerStatusPill.classList.remove('hidden');
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          console.warn('[audio] play() rejected:', err);
          el.playerStatusPill.classList.add('hidden');
          syncPlayButtons();
        });
      }
      maybePrefetchNextRadio();
      recordTrackPlay(track);
    }
    if (!track.isRadio) {
      localStorage.setItem('playms_last_track_id', track.id);
    }
  }

  function startQueue(tracks, startIndex = 0, forceShuffle = false, genreContext = '') {
    if (!tracks || tracks.length === 0) {
      showToast('Không có bài hát để phát');
      return;
    }
    clearPrefetchedRadio();
    state.playedRadioIds = [];
    state.activeGenre = genreContext || tracks[startIndex]?.genre || '';
    if (forceShuffle) {
      state.shuffle = true;
      updateModeButtons();
    }
    state.queue = [...tracks];
    if (state.shuffle) {
      const picked = state.queue[startIndex];
      const rest = state.queue.filter((_, i) => i !== startIndex);
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [rest[i], rest[j]] = [rest[j], rest[i]];
      }
      state.queue = [picked, ...rest];
      playTrackAtIndex(0, true);
    } else {
      playTrackAtIndex(startIndex, true);
    }
  }

  function getNextIndex(manualTrigger = false) {
    if (state.queue.length === 0) return -1;
    if (!manualTrigger && state.repeat === 'one') {
      return state.queueIndex;
    }
    if (state.queueIndex + 1 < state.queue.length) {
      return state.queueIndex + 1;
    }
    if (state.repeat === 'all') {
      return 0;
    }
    if (manualTrigger && !state.autoRadio) {
      return 0;
    }
    return -1;
  }

  function playNext(manualTrigger = false) {
    const nextIdx = getNextIndex(manualTrigger);
    if (nextIdx !== -1) {
      if (nextIdx === state.queueIndex && state.repeat === 'one' && !manualTrigger) {
        audio.currentTime = 0;
        audio.play().catch(() => { });
        return;
      }
      playTrackAtIndex(nextIdx, true);
      return;
    }

    // Reached end of local/queued genre list -> continue with similar online radio track!
    if (state.autoRadio && state.repeat === 'off') {
      if (state.prefetchedRadioTrack) {
        const radioTrack = state.prefetchedRadioTrack;
        state.prefetchedRadioTrack = null;
        if (radioTrack.videoId) {
          state.playedRadioIds.push(radioTrack.videoId);
        }
        state.queue.push(radioTrack);
        playTrackAtIndex(state.queue.length - 1, true);
        showToast(`Radio cùng loại: ${radioTrack.title}`);
        return;
      }

      // Synchronous fallback wasn't ready yet (e.g. user tapped Next immediately)
      el.playerStatusPill.textContent = `Đang tìm nhạc ${state.activeGenre || 'tương tự'} online...`;
      el.playerStatusPill.classList.remove('hidden');
      showToast(`Đang tìm nhạc ${state.activeGenre || 'tương tự'} online...`);
      ensureNextRadioTrackPrepared().then((radioTrack) => {
        if (!radioTrack) {
          el.playerStatusPill.classList.add('hidden');
          showToast('Chưa tìm được bài tương tự online');
          syncPlayButtons();
          return;
        }
        state.prefetchedRadioTrack = null;
        if (radioTrack.videoId) {
          state.playedRadioIds.push(radioTrack.videoId);
        }
        state.queue.push(radioTrack);
        playTrackAtIndex(state.queue.length - 1, true);
      });
      return;
    }

    syncPlayButtons();
  }

  function playPrevious() {
    if (state.queue.length === 0) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      updateMediaSessionPosition();
      return;
    }
    const prevIdx = state.queueIndex > 0 ? state.queueIndex - 1 : state.queue.length - 1;
    playTrackAtIndex(prevIdx, true);
  }

  function togglePlayPause() {
    if (!state.currentTrack) {
      startQueue(state.filteredTracks.length ? state.filteredTracks : state.tracks, 0);
      return;
    }
    if (audio.paused || audio.ended) {
      audio.play().catch((err) => showToast('Không thể phát: ' + err.message));
    } else {
      audio.pause();
    }
  }

  // Single audio element events — synchronous auto-advance preserves iOS lock-screen session
  audio.addEventListener('ended', () => {
    if (state.sleepAfterTrack) {
      cancelSleepTimer();
      showToast('Đã dừng nhạc theo hẹn giờ');
      syncPlayButtons();
      return;
    }
    playNext(false);
  });

  audio.addEventListener('play', syncPlayButtons);
  audio.addEventListener('playing', () => {
    state.retryCount = 0;
    el.playerStatusPill.classList.add('hidden');
    syncPlayButtons();
    updateMediaSessionPosition();
    maybePrefetchNextRadio();
  });
  audio.addEventListener('pause', syncPlayButtons);
  audio.addEventListener('waiting', () => {
    el.playerStatusPill.textContent = 'Đang đệm...';
    el.playerStatusPill.classList.remove('hidden');
  });
  audio.addEventListener('loadedmetadata', () => {
    if (state.resumeTimeOnLoad > 0 && Number.isFinite(audio.duration)) {
      audio.currentTime = Math.min(state.resumeTimeOnLoad, Math.max(0, audio.duration - 1));
      state.resumeTimeOnLoad = 0;
    }
    el.timeDuration.textContent = formatTime(audio.duration);
    updateMediaSessionPosition();
  });
  audio.addEventListener('timeupdate', () => {
    if (state.isSeeking || !Number.isFinite(audio.duration) || audio.duration <= 0) return;
    const pct = (audio.currentTime / audio.duration) * 100;
    el.seekSlider.value = String(pct);
    el.miniProgressFill.style.width = `${pct}%`;
    el.timeCurrent.textContent = formatTime(audio.currentTime);
    el.timeDuration.textContent = formatTime(audio.duration);
    if (audio.duration - audio.currentTime <= 45) {
      maybePrefetchNextRadio();
    }
  });

  // Network stall / hiccup auto-recovery
  function recoverPlayback() {
    if (!state.currentTrack || audio.paused || state.retryCount >= 3) return;
    state.retryCount += 1;
    state.resumeTimeOnLoad = audio.currentTime || 0;
    setTimeout(() => {
      if (!state.currentTrack) return;
      audio.src = withPinQuery(state.currentTrack.streamUrl);
      audio.load();
      audio.play().catch(() => { });
    }, 1200 * state.retryCount);
  }
  audio.addEventListener('error', recoverPlayback);
  audio.addEventListener('stalled', () => {
    if (!audio.paused && audio.readyState < 2) {
      recoverPlayback();
    }
  });

  // ==================== Sleep Timer ====================
  function cancelSleepTimer() {
    state.sleepEndTime = null;
    state.sleepAfterTrack = false;
    if (state.sleepIntervalId) {
      clearInterval(state.sleepIntervalId);
      state.sleepIntervalId = null;
    }
    el.btnSleepBadge.classList.add('hidden');
    el.sheetSleepLabel.textContent = 'Hẹn giờ tắt';
  }

  function startSleepTimer(minutes) {
    cancelSleepTimer();
    if (minutes === 'track') {
      state.sleepAfterTrack = true;
      el.btnSleepBadge.classList.remove('hidden');
      el.sleepBadgeText.textContent = 'Hết bài';
      el.sheetSleepLabel.textContent = 'Tắt khi hết bài';
      showToast('Sẽ tắt nhạc khi hết bài này');
      return;
    }
    if (!minutes || minutes <= 0) {
      showToast('Đã tắt hẹn giờ');
      return;
    }
    state.sleepEndTime = Date.now() + minutes * 60 * 1000;
    const tick = () => {
      const remMs = state.sleepEndTime - Date.now();
      if (remMs <= 0) {
        audio.pause();
        cancelSleepTimer();
        showToast('Đã tắt nhạc theo hẹn giờ');
        return;
      }
      const text = formatTime(Math.ceil(remMs / 1000));
      el.btnSleepBadge.classList.remove('hidden');
      el.sleepBadgeText.textContent = text;
      el.sheetSleepLabel.textContent = `Tắt sau ${text}`;
    };
    tick();
    state.sleepIntervalId = setInterval(tick, 1000);
    showToast(`Hẹn tắt nhạc sau ${minutes} phút`);
  }

  function openSleepTimerModal() {
    const options = [
      { label: 'Tắt hẹn giờ', value: 0 },
      { label: '15 phút', value: 15 },
      { label: '30 phút', value: 30 },
      { label: '45 phút', value: 45 },
      { label: '60 phút', value: 60 },
      { label: 'Khi hết bài hiện tại', value: 'track' }
    ];
    openModal('Hẹn giờ tắt nhạc', () => {
      el.modalBody.innerHTML = '';
      for (const opt of options) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'modal-option-btn';
        btn.textContent = opt.label;
        btn.addEventListener('click', () => {
          startSleepTimer(opt.value);
          closeModal();
        });
        el.modalBody.appendChild(btn);
      }
    });
  }

  // ==================== Library & Filtering ====================
  function applyFilters() {
    const q = state.searchQuery.trim().toLowerCase();
    state.filteredTracks = state.tracks.filter((t) => {
      if (state.filterMode === 'favorites') {
        if (!state.favorites.has(t.id)) return false;
      } else if (!['all', 'genre_grouped'].includes(state.filterMode) && state.subFilterValue) {
        if ((t[state.filterMode] || '') !== state.subFilterValue) return false;
      }
      if (!q) return true;
      return (
        t.title.toLowerCase().includes(q) ||
        t.artist.toLowerCase().includes(q) ||
        t.album.toLowerCase().includes(q) ||
        t.folder.toLowerCase().includes(q) ||
        (t.genre || '').toLowerCase().includes(q)
      );
    });
    renderTrackList();
  }

  function renderSubFilters() {
    if (state.filterMode === 'all' || state.filterMode === 'genre_grouped' || state.filterMode === 'favorites') {
      el.subfilterChips.classList.add('hidden');
      el.subfilterChips.innerHTML = '';
      state.subFilterValue = '';
      applyFilters();
      return;
    }
    const values = Array.from(new Set(state.tracks.map((t) => t[state.filterMode]).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b, 'vi'));
    if (values.length === 0) {
      el.subfilterChips.classList.add('hidden');
      return;
    }
    if (!values.includes(state.subFilterValue)) {
      state.subFilterValue = values[0];
    }
    el.subfilterChips.classList.remove('hidden');
    el.subfilterChips.innerHTML = values
      .map((val) => `<button class="chip ${val === state.subFilterValue ? 'active' : ''}" data-val="${escapeHtml(val)}" type="button">${escapeHtml(val)}</button>`)
      .join('');
    applyFilters();
  }

  function renderSingleTrackRow(t, idx) {
    const isPlaying = t.id === state.currentTrack?.id;
    const isLiked = state.favorites.has(t.id);
    const genreName = t.genre || 'Khác';
    return `
      <div class="track-item ${isPlaying ? 'playing' : ''}" data-idx="${idx}" data-id="${escapeHtml(t.id)}" data-genre="${escapeHtml(genreName)}">
        <img class="track-cover" src="${escapeHtml(withPinQuery(t.coverUrl))}" alt="" loading="lazy" />
        <div class="track-info">
          <div class="track-title">
            ${isPlaying ? '<span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}
            <span class="track-title-text">${escapeHtml(t.title)}</span>
          </div>
          <div class="track-sub">${escapeHtml(t.artist)} · ${escapeHtml(genreName)}</div>
        </div>
        <span class="track-duration">${formatTime(t.duration)}</span>
        <button class="icon-btn track-fav-btn ${isLiked ? 'active' : ''}" type="button" data-id="${escapeHtml(t.id)}" aria-label="Yêu thích">${isLiked ? '♥' : '♡'}</button>
        <button class="icon-btn btn-track-more" type="button" data-id="${escapeHtml(t.id)}" aria-label="Tùy chọn">···</button>
      </div>
    `;
  }

  function renderTrackList() {
    const genreSet = new Set(state.tracks.map((t) => t.genre || 'Khác'));
    el.headerSubtitle.textContent = `${state.tracks.length} bài hát · ${genreSet.size} loại nhạc · ${state.favorites.size} ♥`;
    if (state.filteredTracks.length === 0) {
      el.trackList.innerHTML = state.filterMode === 'favorites'
        ? '<div class="empty-state">Chưa có bài hát yêu thích nào. Bấm biểu tượng <strong>♡</strong> trên bài hát để lưu vào mục yêu thích của bạn.</div>'
        : '<div class="empty-state">Chưa có bài hát nào phù hợp. Hãy thêm nhạc ở tab <strong>Tải nhạc</strong> hoặc <strong>Kết nối</strong>.</div>';
      return;
    }

    if (state.filterMode === 'genre_grouped') {
      const groups = new Map();
      state.filteredTracks.forEach((t, idx) => {
        const g = t.genre || 'Khác';
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push({ track: t, idx });
      });

      const sortedGroups = Array.from(groups.entries()).sort((a, b) => {
        if (a[0] === 'Khác') return 1;
        if (b[0] === 'Khác') return -1;
        return b[1].length - a[1].length || a[0].localeCompare(b[0], 'vi');
      });

      el.trackList.innerHTML = sortedGroups
        .map(([genreName, items]) => `
          <div class="genre-group-card">
            <div class="genre-group-header">
              <div class="genre-group-title-wrap">
                <h3 class="genre-group-title">${escapeHtml(genreName)}</h3>
                <span class="genre-count-pill">${items.length} bài</span>
              </div>
              <div class="genre-group-actions">
                <button class="primary-btn small btn-genre-play" type="button" data-genre="${escapeHtml(genreName)}">▶ Phát</button>
                <button class="secondary-btn small btn-genre-shuffle" type="button" data-genre="${escapeHtml(genreName)}" title="Ngẫu nhiên loại này">Trộn</button>
              </div>
            </div>
            <div class="track-list">
              ${items.map(({ track, idx }) => renderSingleTrackRow(track, idx, true)).join('')}
            </div>
          </div>
        `)
        .join('');
      return;
    }

    el.trackList.innerHTML = state.filteredTracks
      .map((t, idx) => renderSingleTrackRow(t, idx, true))
      .join('');
  }

  // ==================== Playlists ====================
  function renderPlaylists() {
    if (state.selectedPlaylistId) {
      const pl = state.playlists.find((p) => p.id === state.selectedPlaylistId);
      if (!pl) {
        state.selectedPlaylistId = null;
      } else {
        el.playlistContainer.classList.add('hidden');
        el.playlistDetail.classList.remove('hidden');
        const plTracks = pl.trackIds
          .map((id) => state.tracks.find((t) => t.id === id))
          .filter(Boolean);
        el.playlistDetail.innerHTML = `
          <div class="section-bar">
            <button id="btn-pl-back" class="secondary-btn small" type="button">← Quay lại</button>
            <div style="display:flex;gap:8px;">
              <button id="btn-pl-play" class="primary-btn small" type="button">Phát (${plTracks.length})</button>
              <button id="btn-pl-delete" class="secondary-btn small" type="button">Xóa</button>
            </div>
          </div>
          <h3 style="margin:0 0 12px;">${escapeHtml(pl.name)}</h3>
          <div id="pl-tracks-wrap" class="track-list">
            ${plTracks.length === 0
            ? '<div class="empty-state">Playlist trống. Bấm dấu + cạnh bài hát ở Thư viện để thêm.</div>'
            : plTracks
              .map(
                (t, i) => `
                  <div class="track-item ${t.id === state.currentTrack?.id ? 'playing' : ''}" data-pl-idx="${i}">
                    <img class="track-cover" src="${escapeHtml(withPinQuery(t.coverUrl))}" alt="" />
                    <div class="track-info">
                      <div class="track-title">
                        ${t.id === state.currentTrack?.id ? '<span class="eq-bars" aria-hidden="true"><i></i><i></i><i></i></span>' : ''}
                        <span class="track-title-text">${escapeHtml(t.title)}</span>
                      </div>
                      <div class="track-sub">${escapeHtml(t.artist)}</div>
                    </div>
                    <button class="icon-btn btn-pl-remove" type="button" data-id="${escapeHtml(t.id)}" title="Gỡ khỏi playlist">✕</button>
                  </div>`
              )
              .join('')
          }
          </div>
        `;

        document.getElementById('btn-pl-back').onclick = () => {
          state.selectedPlaylistId = null;
          renderPlaylists();
        };
        document.getElementById('btn-pl-play').onclick = () => startQueue(plTracks, 0);
        document.getElementById('btn-pl-delete').onclick = async () => {
          if (isCloudMode()) {
            state.playlists = state.playlists.filter((p) => p.id !== pl.id);
            localStorage.setItem('playms_playlists', JSON.stringify(state.playlists));
            state.selectedPlaylistId = null;
            renderPlaylists();
            showToast('Đã xóa playlist');
            return;
          }
          await apiFetch(`/api/playlists/${pl.id}`, { method: 'DELETE' });
          state.selectedPlaylistId = null;
          await loadPlaylists();
          showToast('Đã xóa playlist');
        };
        el.playlistDetail.querySelectorAll('.track-item').forEach((row) => {
          row.addEventListener('click', (e) => {
            if (e.target.closest('.btn-pl-remove')) return;
            const idx = Number(row.dataset.plIdx);
            startQueue(plTracks, idx);
          });
        });
        el.playlistDetail.querySelectorAll('.btn-pl-remove').forEach((btn) => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const removeId = btn.dataset.id;
            const updatedIds = pl.trackIds.filter((id) => id !== removeId);
            if (isCloudMode()) {
              pl.trackIds = updatedIds;
              localStorage.setItem('playms_playlists', JSON.stringify(state.playlists));
              renderPlaylists();
              return;
            }
            await apiFetch(`/api/playlists/${pl.id}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ trackIds: updatedIds })
            });
            await loadPlaylists();
          });
        });
        return;
      }
    }

    el.playlistContainer.classList.remove('hidden');
    el.playlistDetail.classList.add('hidden');
    if (state.playlists.length === 0) {
      el.playlistContainer.innerHTML = '<div class="empty-state">Chưa có playlist nào. Bấm "+ Tạo mới" để bắt đầu.</div>';
      return;
    }
    el.playlistContainer.innerHTML = state.playlists
      .map(
        (pl) => `
      <div class="playlist-card" data-id="${escapeHtml(pl.id)}">
        <div>
          <h4>${escapeHtml(pl.name)}</h4>
          <p>${pl.trackIds.length} bài hát</p>
        </div>
        <span>›</span>
      </div>`
      )
      .join('');
    el.playlistContainer.querySelectorAll('.playlist-card').forEach((card) => {
      card.addEventListener('click', () => {
        state.selectedPlaylistId = card.dataset.id;
        renderPlaylists();
      });
    });
  }

  function openAddToPlaylistModal(trackId) {
    if (!trackId) return;
    openModal('Thêm vào Playlist', () => {
      el.modalBody.innerHTML = '';
      if (state.playlists.length === 0) {
        const msg = document.createElement('p');
        msg.className = 'muted';
        msg.textContent = 'Chưa có playlist nào. Hãy tạo playlist mới ở bên dưới.';
        el.modalBody.appendChild(msg);
      }
      for (const pl of state.playlists) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'modal-option-btn';
        const already = pl.trackIds.includes(trackId);
        btn.textContent = `${pl.name} (${pl.trackIds.length} bài)${already ? ' ✓' : ''}`;
        btn.onclick = async () => {
          if (!already) {
            if (isCloudMode()) {
              pl.trackIds = [...pl.trackIds, trackId];
              localStorage.setItem('playms_playlists', JSON.stringify(state.playlists));
              renderPlaylists();
            } else {
              await apiFetch(`/api/playlists/${pl.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ trackIds: [...pl.trackIds, trackId] })
              });
              await loadPlaylists();
            }
          }
          showToast(`Đã thêm vào "${pl.name}"`);
          closeModal();
        };
        el.modalBody.appendChild(btn);
      }
      const createBtn = document.createElement('button');
      createBtn.type = 'button';
      createBtn.className = 'primary-btn full';
      createBtn.textContent = '+ Tạo playlist mới với bài này';
      createBtn.onclick = () => openNewPlaylistModal([trackId]);
      el.modalBody.appendChild(createBtn);
    });
  }

  function openNewPlaylistModal(initialTrackIds = []) {
    openModal('Tạo Playlist mới', () => {
      el.modalBody.innerHTML = `
        <input id="modal-pl-name" class="modal-input" type="text" placeholder="Nhập tên playlist..." />
        <button id="modal-pl-save" class="primary-btn full" type="button">Tạo Playlist</button>
      `;
      const input = document.getElementById('modal-pl-name');
      const saveBtn = document.getElementById('modal-pl-save');
      setTimeout(() => input.focus(), 50);
      saveBtn.onclick = async () => {
        const name = input.value.trim();
        if (!name) return;
        if (isCloudMode()) {
          state.playlists.push({
            id: Math.random().toString(16).slice(2, 10),
            name,
            trackIds: [...initialTrackIds]
          });
          localStorage.setItem('playms_playlists', JSON.stringify(state.playlists));
          renderPlaylists();
          closeModal();
          showToast(`Đã tạo playlist "${name}"`);
          return;
        }
        await apiFetch('/api/playlists', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, trackIds: initialTrackIds })
        });
        await loadPlaylists();
        closeModal();
        showToast(`Đã tạo playlist "${name}"`);
      };
    });
  }

  function openChangeGenreModal(trackId) {
    const track = state.tracks.find((t) => t.id === trackId);
    if (!track) return;
    const allGenres = Array.from(
      new Set([
        ...(state.genresList.length ? state.genresList : [
          'Rap / Hip-Hop',
          'Nhạc Buồn / Tâm Trạng',
          'V-Pop / Nhạc Trẻ',
          'Lo-Fi / Chill',
          'Remix / EDM',
          'Indie / Acoustic',
          'US-UK / Pop',
          'Bolero / Trữ Tình',
          'Khác'
        ]),
        track.genre || 'Khác'
      ])
    );

    openModal(`Đổi loại nhạc`, () => {
      el.modalBody.innerHTML = '';
      const info = document.createElement('p');
      info.className = 'muted small-text';
      info.style.marginTop = '0';
      info.textContent = track.title;
      el.modalBody.appendChild(info);

      for (const g of allGenres) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'modal-option-btn';
        btn.textContent = `${g}${track.genre === g ? ' ✓' : ''}`;
        btn.onclick = async () => {
          await updateTrackGenreRequest(track.id, g);
          closeModal();
        };
        el.modalBody.appendChild(btn);
      }

      const customWrap = document.createElement('div');
      customWrap.className = 'input-row';
      customWrap.style.marginTop = '6px';
      customWrap.innerHTML = `
        <input id="modal-custom-genre" type="text" placeholder="Hoặc nhập tên loại nhạc mới..." />
        <button id="modal-save-genre" class="primary-btn small" type="button">Lưu</button>
      `;
      el.modalBody.appendChild(customWrap);
      document.getElementById('modal-save-genre').onclick = async () => {
        const val = document.getElementById('modal-custom-genre').value.trim();
        if (!val) return;
        await updateTrackGenreRequest(track.id, val);
        closeModal();
      };
    });
  }

  async function updateTrackGenreRequest(trackId, genre) {
    state.genreOverrides[trackId] = genre;
    localStorage.setItem('playms_genre_overrides', JSON.stringify(state.genreOverrides));
    if (isCloudMode()) {
      const savedIdx = state.savedCloudTracks.findIndex((t) => t.id === trackId);
      if (savedIdx !== -1) {
        state.savedCloudTracks[savedIdx] = { ...state.savedCloudTracks[savedIdx], genre };
        localStorage.setItem('playms_saved_cloud_tracks', JSON.stringify(state.savedCloudTracks));
      }
      state.tracks = mergeTracks(state.tracks);
      if (state.currentTrack?.id === trackId) {
        state.currentTrack = { ...state.currentTrack, genre };
        state.activeGenre = genre;
        clearPrefetchedRadio();
        updateNowPlayingUI(state.currentTrack);
      }
      renderSubFilters();
      showToast(`Đã chuyển sang loại "${genre}"`);
      return;
    }
    try {
      const res = await apiFetch(`/api/tracks/${encodeURIComponent(trackId)}/genre`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ genre })
      });
      state.tracks = mergeTracks(res.tracks || state.tracks);
      if (state.currentTrack?.id === trackId && res.track) {
        state.currentTrack = res.track;
        state.activeGenre = res.track.genre;
        clearPrefetchedRadio();
        updateNowPlayingUI(state.currentTrack);
      }
      renderSubFilters();
      showToast(`Đã chuyển sang loại "${genre}"`);
    } catch (err) {
      showToast(err.message);
    }
  }

  function saveTrackToCloudLibrary(item) {
    const cleanId = item.id.replace(/^radio_/, '');
    const saved = {
      id: cleanId,
      videoId: item.videoId || cleanId,
      ext: '.mp3',
      streamUrl: item.streamUrl || item.url,
      coverUrl: item.coverUrl || item.thumbnail || '/icons/default-cover.png?v=2',
      title: item.title,
      artist: item.artist,
      album: item.album || 'HearFree Online',
      folder: 'Online 24/7',
      genre: item.genre || 'Khác',
      duration: item.duration || 0,
      hasCover: true,
      isRadio: false
    };
    state.savedCloudTracks = [saved, ...state.savedCloudTracks.filter((t) => t.id !== saved.id)];
    localStorage.setItem('playms_saved_cloud_tracks', JSON.stringify(state.savedCloudTracks));
    state.tracks = mergeTracks(state.tracks);
    renderSubFilters();
    renderPersonalHero();
    return saved;
  }

  async function saveCurrentRadioTrack() {
    const cur = state.currentTrack;
    if (!cur || !cur.isRadio) return;
    if (isCloudMode()) {
      const saved = saveTrackToCloudLibrary(cur);
      state.queue[state.queueIndex] = saved;
      state.currentTrack = saved;
      updateNowPlayingUI(saved);
      localStorage.setItem('playms_last_track_id', saved.id);
      showToast(`Đã lưu vào thư viện (${saved.genre})!`);
      return;
    }
    if (!cur.videoId) return;
    el.btnSaveRadioTrack.disabled = true;
    el.btnSaveRadioTrack.textContent = 'Đang lưu...';
    try {
      const res = await apiFetch('/api/radio/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoId: cur.videoId, genre: cur.genre })
      });
      if (Array.isArray(res.tracks)) {
        state.tracks = mergeTracks(res.tracks);
        renderSubFilters();
      }
      if (res.track) {
        const saved = { ...res.track, isRadio: false };
        state.queue[state.queueIndex] = saved;
        state.currentTrack = saved;
        updateNowPlayingUI(saved);
        localStorage.setItem('playms_last_track_id', saved.id);
      }
      showToast(`Đã lưu vào thư viện (${cur.genre})!`);
    } catch (err) {
      showToast(err.message);
    } finally {
      el.btnSaveRadioTrack.disabled = false;
      el.btnSaveRadioTrack.textContent = '⬇ Lưu bài này về máy';
    }
  }

  function openQueueModal() {
    openModal(`Danh sách phát (${state.queue.length})`, () => {
      el.modalBody.innerHTML = '';
      if (state.queue.length === 0) {
        el.modalBody.innerHTML = '<div class="empty-state">Danh sách phát đang trống.</div>';
        return;
      }
      state.queue.forEach((t, idx) => {
        const row = document.createElement('div');
        row.className = `track-item ${idx === state.queueIndex ? 'playing' : ''}`;
        row.innerHTML = `
          <img class="track-cover" src="${escapeHtml(withPinQuery(t.coverUrl))}" alt="" />
          <div class="track-info">
            <div class="track-title">
              ${t.isRadio ? '<span class="radio-badge">ONLINE</span>' : ''}
              <span class="track-title-text">${escapeHtml(t.title)}</span>
            </div>
            <div class="track-sub">${escapeHtml(t.artist)}${t.genre ? ` · ${escapeHtml(t.genre)}` : ''}</div>
          </div>
          <span class="track-duration">${formatTime(t.duration)}</span>
        `;
        row.onclick = () => {
          playTrackAtIndex(idx, true);
          closeModal();
        };
        el.modalBody.appendChild(row);
      });
      if (state.autoRadio && state.repeat === 'off') {
        const hint = document.createElement('div');
        hint.className = 'muted small-text';
        hint.style.textAlign = 'center';
        hint.style.padding = '8px 4px';
        hint.textContent = `Hết danh sách → Tự phát tiếp nhạc "${state.activeGenre || 'tương tự'}" online`;
        el.modalBody.appendChild(hint);
      }
    });
  }

  function openModal(title, renderFn) {
    el.modalTitle.textContent = title;
    renderFn();
    el.modalOverlay.classList.remove('hidden');
  }

  function closeModal() {
    el.modalOverlay.classList.add('hidden');
  }

  // ==================== Settings & Connect Tab ====================
  async function renderSettingsTab() {
    try {
      const fresh = await fetch('/api/status', { credentials: 'same-origin' });
      if (fresh.ok) state.status = await fresh.json();
    } catch {
      // keep existing status
    }
    if (!state.status) return;
    el.tunnelPort.textContent = String(state.status.port || 3000);
    const cloud = isCloudMode();
    if (el.cloudStatusBanner) el.cloudStatusBanner.classList.toggle('hidden', !cloud);
    if (el.cardUpload) el.cardUpload.classList.toggle('hidden', cloud);
    if (el.cardDirs) el.cardDirs.classList.toggle('hidden', cloud);
    if (el.cardPin) el.cardPin.classList.toggle('hidden', cloud);
    if (el.cardTunnel) el.cardTunnel.classList.toggle('hidden', cloud);
    if (!window.isSecureContext) {
      el.secureBanner.classList.remove('hidden');
    } else {
      el.secureBanner.classList.add('hidden');
    }

    const publicUrl = state.status.publicUrl || '';
    if (el.publicUrlBox) {
      if (publicUrl) {
        el.publicUrlBox.classList.remove('hidden');
        el.publicUrlBox.innerHTML = `
          <div class="lan-url-pill" style="background:#ecfdf5;border-color:rgba(16,185,129,0.3);">
            <span style="color:#065f46;font-weight:600;">${escapeHtml(publicUrl)}</span>
            <button id="btn-copy-public-url" class="primary-btn small" type="button" style="flex-shrink:0;">Sao chép</button>
          </div>
        `;
        const copyBtn = document.getElementById('btn-copy-public-url');
        if (copyBtn) {
          copyBtn.onclick = () => {
            navigator.clipboard?.writeText(publicUrl).then(() => showToast('Đã sao chép link HTTPS!')).catch(() => { });
          };
        }
      } else {
        el.publicUrlBox.classList.add('hidden');
      }
    }

    const rawUrls = state.status.lanUrls?.length ? state.status.lanUrls : [`${window.location.origin}/hearfree`];
    const urls = rawUrls.map((u) => (u.endsWith('/hearfree') ? u : `${u.replace(/\/+$/, '')}/hearfree`));
    el.lanUrlList.innerHTML = urls
      .map((u) => `<div class="lan-url-pill"><span>${escapeHtml(u)}</span></div>`)
      .join('');

    const qrTarget = publicUrl || urls[0];
    try {
      const qr = await apiFetch(`/api/qrcode?url=${encodeURIComponent(qrTarget)}`);
      const safeSvg = qr.svg.includes('#00000000')
        ? qr.svg.replace(/#ffffff/gi, '#0f172a')
        : qr.svg;
      el.qrContainer.innerHTML = safeSvg;
    } catch {
      el.qrContainer.innerHTML = '';
    }

    try {
      const settings = await apiFetch('/api/settings');
      el.dirsList.innerHTML = settings.musicDirs
        .map(
          (dir, idx) => `
          <div class="dir-row">
            <span>${escapeHtml(dir)}</span>
            ${settings.musicDirs.length > 1
              ? `<button class="icon-btn btn-remove-dir" type="button" data-idx="${idx}" title="Gỡ thư mục">✕</button>`
              : ''
            }
          </div>`
        )
        .join('');

      el.dirsList.querySelectorAll('.btn-remove-dir').forEach((btn) => {
        btn.onclick = async () => {
          const removeIdx = Number(btn.dataset.idx);
          const nextDirs = settings.musicDirs.filter((_, i) => i !== removeIdx);
          await updateServerSettings({ musicDirs: nextDirs });
        };
      });
    } catch {
      // ignore if unauthenticated
    }
  }

  async function updateServerSettings(payload) {
    try {
      const res = await apiFetch('/api/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (Array.isArray(res.tracks)) {
        state.tracks = res.tracks;
        applyFilters();
      }
      await renderSettingsTab();
      showToast(`Đã cập nhật (${res.trackCount} bài hát)`);
    } catch (err) {
      showToast(err.message);
    }
  }

  async function handleFileUpload(files) {
    if (!files || files.length === 0) return;
    let uploaded = 0;
    for (const file of files) {
      el.uploadStatus.textContent = `Đang tải lên (${uploaded + 1}/${files.length}): ${file.name}...`;
      const headers = {
        'X-File-Name': encodeURIComponent(file.name),
        'Content-Type': 'application/octet-stream'
      };
      if (state.pinToken) {
        headers.Authorization = `Bearer ${state.pinToken}`;
      }
      const res = await fetch('/api/upload', {
        method: 'POST',
        headers,
        body: file,
        credentials: 'same-origin'
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        el.uploadStatus.textContent = `Lỗi: ${data.error || res.status}`;
        showToast(data.error || 'Tải lên thất bại');
        return;
      }
      state.tracks = data.tracks || state.tracks;
      uploaded += 1;
    }
    el.uploadStatus.textContent = `Đã tải lên xong ${uploaded} file!`;
    applyFilters();
    showToast(`Đã thêm ${uploaded} bài hát mới`);
  }

  // ==================== Online Search & Download ====================
  function renderOnlineToolsBanner(tools) {
    if (!tools || tools.ready) {
      el.onlineToolsBanner.classList.add('hidden');
      return;
    }
    el.onlineToolsBanner.classList.remove('hidden');
    if (tools.installing) {
      el.onlineToolsBanner.textContent = 'Đang tự động tải công cụ yt-dlp về máy tính lần đầu (khoảng vài giây)...';
    } else if (tools.lastError) {
      el.onlineToolsBanner.textContent = `Chưa sẵn sàng yt-dlp: ${tools.lastError}`;
    } else {
      el.onlineToolsBanner.textContent = 'Công cụ yt-dlp sẽ tự động tải về khi bạn tìm hoặc tải bài đầu tiên.';
    }
  }

  function renderOnlineJobs() {
    if (!state.onlineJobs || state.onlineJobs.length === 0) {
      el.onlineJobsCard.classList.add('hidden');
      el.onlineJobsList.innerHTML = '';
      return;
    }
    el.onlineJobsCard.classList.remove('hidden');
    el.onlineJobsList.innerHTML = state.onlineJobs
      .slice(0, 8)
      .map((job) => {
        const isDone = job.status === 'completed';
        const isFail = job.status === 'failed';
        const pct = isDone ? 100 : Math.max(0, Math.min(100, Number(job.progress) || 0));
        return `
          <div class="job-item">
            <div class="job-item-top">
              <div style="min-width:0;flex:1;">
                <div class="job-title">${escapeHtml(job.title)}</div>
                <div class="job-stage ${isFail ? 'error' : ''}">
                  ${escapeHtml(isFail ? (job.error || 'Tải thất bại') : job.stageText)}${job.speed && job.status === 'downloading' ? ` · ${escapeHtml(job.speed)}` : ''}
                </div>
              </div>
              ${isDone && job.track
            ? `<button class="primary-btn small btn-play-job" type="button" data-track-id="${escapeHtml(job.track.id)}">Phát ngay</button>`
            : `<span class="track-duration">${isFail ? 'Lỗi' : `${pct}%`}</span>`
          }
            </div>
            ${!isFail
            ? `<div class="job-progress-track"><div class="job-progress-bar" style="width:${pct}%"></div></div>`
            : ''
          }
          </div>
        `;
      })
      .join('');
  }

  function playDownloadedTrackById(trackId) {
    const idx = state.tracks.findIndex((t) => t.id === trackId);
    if (idx !== -1) {
      startQueue(state.tracks, idx, false);
    } else {
      loadTracks().then(() => {
        const nextIdx = state.tracks.findIndex((t) => t.id === trackId);
        if (nextIdx !== -1) startQueue(state.tracks, nextIdx, false);
      });
    }
  }

  function ensureOnlinePolling() {
    const hasActive = state.onlineJobs.some((j) => ['queued', 'downloading', 'processing'].includes(j.status));
    if (hasActive && !state.onlinePollTimer) {
      state.onlinePollTimer = setInterval(() => {
        refreshOnlineJobs().catch(() => { });
      }, 1200);
    } else if (!hasActive && state.onlinePollTimer) {
      clearInterval(state.onlinePollTimer);
      state.onlinePollTimer = null;
    }
  }

  async function refreshOnlineJobs() {
    try {
      const data = await apiFetch('/api/online/jobs');
      renderOnlineToolsBanner(data.tools);
      const nextJobs = data.jobs || [];
      let newlyCompleted = false;
      for (const job of nextJobs) {
        if (job.status === 'completed' && !state.completedJobIds.has(job.id)) {
          state.completedJobIds.add(job.id);
          newlyCompleted = true;
        }
      }
      state.onlineJobs = nextJobs;
      renderOnlineJobs();
      ensureOnlinePolling();
      if (newlyCompleted) {
        await loadTracks();
        renderOnlineResults();
        showToast('Đã lưu bài hát mới vào thư viện!');
      }
    } catch {
      // Ignore if older server hasn't restarted yet
    }
  }

  function renderOnlineResults() {
    if (!state.onlineResults || state.onlineResults.length === 0) {
      return;
    }
    el.onlineResultsList.innerHTML = state.onlineResults
      .map((item, idx) => {
        const activeJob = state.onlineJobs.find((j) => j.url === item.url && j.status !== 'failed');
        let actionHtml = '';
        if (item.directPlayable) {
          const alreadySaved = state.tracks.some((t) => t.id === item.id);
          actionHtml = `
            <div style="display:flex;gap:6px;flex-shrink:0;">
              <button class="primary-btn small btn-play-online-direct" type="button" data-idx="${idx}">▶ Nghe</button>
              <button class="secondary-btn small btn-save-online-direct" type="button" data-idx="${idx}" ${alreadySaved ? 'disabled' : ''}>${alreadySaved ? 'Đã lưu' : '+ Lưu'}</button>
            </div>
          `;
        } else {
          actionHtml = `<button class="primary-btn small btn-download-online" type="button" data-idx="${idx}">Tải về</button>`;
          if (activeJob) {
            if (activeJob.status === 'completed' && activeJob.track) {
              actionHtml = `<button class="secondary-btn small btn-play-job" type="button" data-track-id="${escapeHtml(activeJob.track.id)}">Phát</button>`;
            } else if (activeJob.status !== 'completed') {
              actionHtml = `<button class="secondary-btn small" type="button" disabled>${activeJob.progress || 0}%</button>`;
            }
          }
        }
        const thumb = item.thumbnail || '/icons/default-cover.png?v=2';
        return `
          <div class="online-result-card">
            <div class="online-thumb-wrap">
              <img src="${escapeHtml(thumb)}" alt="" loading="lazy" />
              ${item.duration ? `<span class="online-dur-badge">${formatTime(item.duration)}</span>` : ''}
            </div>
            <div class="online-result-info">
              <div class="online-result-title">${escapeHtml(item.title)}</div>
              <div class="online-result-sub">${escapeHtml(item.artist)} · ${escapeHtml(item.extractor)}</div>
            </div>
            ${actionHtml}
          </div>
        `;
      })
      .join('');
  }

  async function performOnlineSearch(e) {
    if (e) e.preventDefault();
    const query = el.onlineSearchInput.value.trim();
    if (!query) {
      showToast('Hãy nhập tên bài hát hoặc dán link');
      return;
    }
    el.btnOnlineSearch.disabled = true;
    el.btnOnlineSearch.textContent = 'Đang tìm...';
    el.onlineResultsList.innerHTML = '<div class="empty-state">Đang tìm kiếm trên nguồn nhạc online...</div>';

    try {
      const data = await apiFetch('/api/online/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, source: state.onlineSource })
      });
      state.onlineResults = data.results || [];
      if (state.onlineResults.length === 0) {
        el.onlineResultsList.innerHTML = '<div class="empty-state">Không tìm thấy kết quả phù hợp.</div>';
      } else {
        renderOnlineResults();
      }
      await refreshOnlineJobs();
    } catch (err) {
      const msg = err.message.includes('404') || err.message.includes('không tồn tại')
        ? 'Server chưa cập nhật API mới. Hãy tắt và mở lại start-server.bat trên máy tính.'
        : err.message;
      el.onlineResultsList.innerHTML = `<div class="empty-state">${escapeHtml(msg)}</div>`;
      showToast(msg);
    } finally {
      el.btnOnlineSearch.disabled = false;
      el.btnOnlineSearch.textContent = 'Tìm';
    }
  }

  function renderUnlockBanner() {
    if (el.btnUnlockHeader) {
      el.btnUnlockHeader.textContent = state.unlocked ? '🔓' : '🔒';
      el.btnUnlockHeader.title = state.unlocked ? 'Đang mở khóa full list (bấm để khóa lại)' : 'Mở khóa toàn bộ danh sách';
    }
    if (!el.unlockBanner) return;
    const lockedWithMore = !state.unlocked && state.totalTrackCount > state.tracks.length;
    el.unlockBanner.classList.toggle('hidden', !lockedWithMore);
    if (lockedWithMore && el.unlockBannerSub) {
      el.unlockBannerSub.textContent = `Đang hiện ${state.tracks.length}/${state.totalTrackCount} bài. Nhập mật khẩu để xem toàn bộ.`;
    }
  }

  function openUnlockModal() {
    if (state.unlocked) {
      openModal('Khóa lại danh sách?', () => {
        el.modalBody.innerHTML = `
          <p class="muted" style="margin-top:0;">Danh sách sẽ ẩn bớt và chỉ hiện 10 bài tượng trưng cho đến khi bạn nhập lại mật khẩu.</p>
          <button id="modal-lock-confirm" class="primary-btn full" type="button">🔒 Khóa lại ngay</button>
        `;
        document.getElementById('modal-lock-confirm').onclick = async () => {
          try {
            const res = await apiFetch('/api/lock', { method: 'POST' });
            state.unlocked = false;
            state.totalTrackCount = res.totalTrackCount ?? state.totalTrackCount;
            state.tracks = mergeTracks(res.tracks || []);
            renderUnlockBanner();
            renderSubFilters();
            renderPersonalHero();
            closeModal();
            showToast('Đã khóa lại danh sách (10 bài tượng trưng)');
          } catch (err) {
            showToast(err.message);
          }
        };
      });
      return;
    }

    openModal('Mở khóa toàn bộ danh sách', () => {
      el.modalBody.innerHTML = `
        <p class="muted" style="margin-top:0;">Nhập mật khẩu để xem và phát toàn bộ kho nhạc (${state.totalTrackCount} bài).</p>
        <input id="modal-unlock-pass" class="modal-input" type="password" inputmode="numeric" placeholder="Nhập mật khẩu..." />
        <div id="modal-unlock-err" class="error-text hidden"></div>
        <button id="modal-unlock-submit" class="primary-btn full" type="button">🔓 Mở khóa</button>
      `;
      const input = document.getElementById('modal-unlock-pass');
      const errEl = document.getElementById('modal-unlock-err');
      const submitBtn = document.getElementById('modal-unlock-submit');
      setTimeout(() => input.focus(), 50);

      const submitUnlock = async () => {
        const pass = input.value.trim();
        if (!pass) return;
        submitBtn.disabled = true;
        try {
          const res = await apiFetch('/api/unlock', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ pass })
          });
          state.unlocked = true;
          state.totalTrackCount = res.totalTrackCount ?? (res.tracks?.length || 0);
          state.tracks = mergeTracks(res.tracks || []);
          renderUnlockBanner();
          renderSubFilters();
          renderPersonalHero();
          closeModal();
          showToast(`Đã mở khóa toàn bộ ${state.tracks.length} bài hát!`);
        } catch (err) {
          errEl.textContent = err.message;
          errEl.classList.remove('hidden');
        } finally {
          submitBtn.disabled = false;
        }
      };

      submitBtn.onclick = submitUnlock;
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') submitUnlock();
      });
    });
  }

  // ==================== Data Loaders & UI Wiring ====================
  async function loadTracks() {
    const data = await apiFetch('/api/tracks');
    state.unlocked = Boolean(data.unlocked);
    state.totalTrackCount = Number.isFinite(data.totalTrackCount) ? data.totalTrackCount : (data.tracks?.length || 0);
    state.tracks = mergeTracks(data.tracks || []);
    renderUnlockBanner();
    renderSubFilters();
  }

  async function loadPlaylists() {
    if (isCloudMode()) {
      state.playlists = JSON.parse(localStorage.getItem('playms_playlists') || '[]');
      renderPlaylists();
      return;
    }
    const data = await apiFetch('/api/playlists');
    state.playlists = data.playlists || [];
    renderPlaylists();
  }

  function updateModeButtons() {
    el.btnShuffle.classList.toggle('active', state.shuffle);
    el.btnRepeat.classList.toggle('active', state.repeat !== 'off');
    el.repeatOneBadge.classList.toggle('hidden', state.repeat !== 'one');
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabName);
    });
    document.querySelectorAll('.tab-view').forEach((view) => {
      view.classList.toggle('active', view.id === `view-${tabName}`);
    });
    el.libraryControls.classList.toggle('hidden', tabName !== 'library');
    const shortName = getShortName(state.ownerName);
    const titles = {
      library: `Không gian của ${shortName}`,
      online: 'Tìm & Tải nhạc',
      playlists: `Playlist của ${shortName}`,
      settings: 'Kết nối iPhone'
    };
    el.headerTitle.textContent = titles[tabName] || 'HearFree';
    if (tabName === 'settings') {
      renderSettingsTab();
    } else if (tabName === 'online') {
      refreshOnlineJobs();
    }
  }

  function bindEvents() {
    document.querySelectorAll('.nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    el.searchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      applyFilters();
    });

    el.filterChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.filterMode = btn.dataset.filter;
      el.filterChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
      renderSubFilters();
    });

    el.subfilterChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.subFilterValue = btn.dataset.val;
      el.subfilterChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
      applyFilters();
    });

    el.trackList.addEventListener('click', (e) => {
      const genrePlayBtn = e.target.closest('.btn-genre-play');
      if (genrePlayBtn) {
        const genreName = genrePlayBtn.dataset.genre;
        const groupTracks = state.filteredTracks.filter((t) => (t.genre || 'Khác') === genreName);
        state.shuffle = false;
        updateModeButtons();
        startQueue(groupTracks, 0, false, genreName);
        return;
      }
      const genreShuffleBtn = e.target.closest('.btn-genre-shuffle');
      if (genreShuffleBtn) {
        const genreName = genreShuffleBtn.dataset.genre;
        const groupTracks = state.filteredTracks.filter((t) => (t.genre || 'Khác') === genreName);
        const rndIdx = Math.floor(Math.random() * Math.max(1, groupTracks.length));
        startQueue(groupTracks, rndIdx, true, genreName);
        return;
      }
      const changeGenreBtn = e.target.closest('.btn-change-genre');
      if (changeGenreBtn) {
        e.stopPropagation();
        openChangeGenreModal(changeGenreBtn.dataset.id);
        return;
      }
      const favBtn = e.target.closest('.track-fav-btn');
      if (favBtn) {
        e.stopPropagation();
        toggleTrackFavorite(favBtn.dataset.id);
        return;
      }
      const moreBtn = e.target.closest('.btn-track-more');
      if (moreBtn) {
        e.stopPropagation();
        const tid = moreBtn.dataset.id;
        openModal('Tùy chọn bài hát', () => {
          el.modalBody.innerHTML = `
            <button id="opt-add-pl" class="modal-option-btn" type="button">+ Thêm vào Playlist</button>
            <button id="opt-change-genre" class="modal-option-btn" type="button">🏷️ Đổi loại nhạc</button>
          `;
          document.getElementById('opt-add-pl').onclick = () => openAddToPlaylistModal(tid);
          document.getElementById('opt-change-genre').onclick = () => openChangeGenreModal(tid);
        });
        return;
      }
      const row = e.target.closest('.track-item');
      if (!row) return;
      const trackId = row.dataset.id;
      const clickedTrack = state.filteredTracks.find((t) => t.id === trackId);
      if (!clickedTrack) return;

      if (state.filterMode === 'genre_grouped' || state.filterMode === 'genre') {
        const genreName = clickedTrack.genre || 'Khác';
        const groupTracks = state.filteredTracks.filter((t) => (t.genre || 'Khác') === genreName);
        const startIdx = Math.max(0, groupTracks.findIndex((t) => t.id === trackId));
        startQueue(groupTracks, startIdx, false, genreName);
      } else {
        const idx = Number(row.dataset.idx);
        startQueue(state.filteredTracks, idx, false, clickedTrack.genre || '');
      }
    });

    el.toggleAutoRadio.checked = state.autoRadio;
    el.toggleAutoRadio.addEventListener('change', () => {
      state.autoRadio = el.toggleAutoRadio.checked;
      localStorage.setItem('playms_auto_radio', state.autoRadio ? '1' : '0');
      if (!state.autoRadio) {
        clearPrefetchedRadio();
        showToast('Đã tắt tự phát nhạc tương tự online');
      } else {
        maybePrefetchNextRadio();
        showToast('Đã bật tự phát nhạc tương tự online');
      }
    });

    el.sheetGenreBadge.addEventListener('click', () => {
      if (state.currentTrack && !state.currentTrack.isRadio) {
        openChangeGenreModal(state.currentTrack.id);
      }
    });
    el.btnSaveRadioTrack.addEventListener('click', saveCurrentRadioTrack);
    el.btnSheetFav.addEventListener('click', () => {
      if (state.currentTrack && !state.currentTrack.isRadio) {
        toggleTrackFavorite(state.currentTrack.id);
      }
    });
    el.btnOwnerAvatar.addEventListener('click', openOwnerProfileModal);
    el.btnMixForTien.addEventListener('click', playPersonalMix);
    el.btnFavForTien.addEventListener('click', () => {
      const favChip = el.filterChips.querySelector('[data-filter="favorites"]');
      if (favChip) {
        state.filterMode = 'favorites';
        el.filterChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === favChip));
        renderSubFilters();
      }
    });
    el.btnRecentForTien.addEventListener('click', openRecentModal);
    el.btnSaveOwner.addEventListener('click', () => saveOwnerName(el.ownerNameInput.value));
    if (el.btnOpenUnlock) el.btnOpenUnlock.addEventListener('click', openUnlockModal);
    if (el.btnUnlockHeader) el.btnUnlockHeader.addEventListener('click', openUnlockModal);

    el.btnPlayAll.addEventListener('click', () => {
      state.shuffle = false;
      updateModeButtons();
      startQueue(state.filteredTracks, 0, false);
    });
    el.btnShuffleAll.addEventListener('click', () => {
      const idx = Math.floor(Math.random() * Math.max(1, state.filteredTracks.length));
      startQueue(state.filteredTracks, idx, true);
    });

    el.btnRescan.addEventListener('click', async () => {
      try {
        const res = await apiFetch('/api/rescan', { method: 'POST' });
        state.tracks = mergeTracks(res.tracks || []);
        renderSubFilters();
        renderPersonalHero();
        showToast(`Đã quét lại: ${state.tracks.length} bài hát`);
      } catch (err) {
        showToast(err.message);
      }
    });

    el.btnNewPlaylist.addEventListener('click', () => openNewPlaylistModal([]));

    // Online Search & Download
    el.onlineSourceChips.addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      state.onlineSource = btn.dataset.source;
      el.onlineSourceChips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === btn));
      el.onlineSearchInput.placeholder =
        state.onlineSource === 'url'
          ? 'Dán link YouTube, SoundCloud, Bandcamp...'
          : 'Nhập tên bài hát, ca sĩ hoặc dán link...';
    });

    el.onlineSearchForm.addEventListener('submit', performOnlineSearch);

    el.onlineResultsList.addEventListener('click', async (e) => {
      const directPlayBtn = e.target.closest('.btn-play-online-direct');
      if (directPlayBtn) {
        const item = state.onlineResults[Number(directPlayBtn.dataset.idx)];
        if (item) {
          startQueue([{ ...item, isRadio: true }], 0, false, item.genre || 'Lo-Fi / Chill');
        }
        return;
      }
      const directSaveBtn = e.target.closest('.btn-save-online-direct');
      if (directSaveBtn) {
        const item = state.onlineResults[Number(directSaveBtn.dataset.idx)];
        if (item) {
          const saved = saveTrackToCloudLibrary(item);
          renderOnlineResults();
          showToast(`Đã lưu "${saved.title}" vào thư viện!`);
        }
        return;
      }
      const playBtn = e.target.closest('.btn-play-job');
      if (playBtn) {
        playDownloadedTrackById(playBtn.dataset.trackId);
        return;
      }
      const dlBtn = e.target.closest('.btn-download-online');
      if (!dlBtn) return;
      const item = state.onlineResults[Number(dlBtn.dataset.idx)];
      if (!item) return;
      dlBtn.disabled = true;
      dlBtn.textContent = 'Đang xếp...';
      try {
        await apiFetch('/api/online/download', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            url: item.url,
            title: item.title,
            artist: item.artist,
            thumbnail: item.thumbnail
          })
        });
        showToast(`Đang tải "${item.title}" về máy`);
        await refreshOnlineJobs();
        renderOnlineResults();
      } catch (err) {
        showToast(err.message);
        dlBtn.disabled = false;
        dlBtn.textContent = 'Tải về';
      }
    });

    el.onlineJobsList.addEventListener('click', (e) => {
      const playBtn = e.target.closest('.btn-play-job');
      if (playBtn) {
        playDownloadedTrackById(playBtn.dataset.trackId);
      }
    });

    // Mini Player & Full-screen Player Sheet
    el.miniPlayer.addEventListener('click', (e) => {
      if (e.target.closest('button')) return;
      el.playerSheet.classList.remove('hidden');
      el.playerSheet.setAttribute('aria-hidden', 'false');
    });
    el.btnCloseSheet.addEventListener('click', () => {
      el.playerSheet.classList.add('hidden');
      el.playerSheet.setAttribute('aria-hidden', 'true');
    });
    el.btnMiniPlay.addEventListener('click', (e) => {
      e.stopPropagation();
      togglePlayPause();
    });
    el.btnMiniNext.addEventListener('click', (e) => {
      e.stopPropagation();
      playNext(true);
    });
    el.btnPlayPause.addEventListener('click', togglePlayPause);
    el.btnNext.addEventListener('click', () => playNext(true));
    el.btnPrev.addEventListener('click', playPrevious);

    el.btnShuffle.addEventListener('click', () => {
      state.shuffle = !state.shuffle;
      updateModeButtons();
      showToast(state.shuffle ? 'Đã bật phát ngẫu nhiên' : 'Đã tắt phát ngẫu nhiên');
    });
    el.btnRepeat.addEventListener('click', () => {
      const order = ['off', 'all', 'one'];
      const next = order[(order.indexOf(state.repeat) + 1) % order.length];
      state.repeat = next;
      updateModeButtons();
      if (next === 'off') {
        maybePrefetchNextRadio();
      }
      const labels = {
        off: state.autoRadio ? 'Hết loại → Phát nhạc tương tự Online' : 'Không lặp',
        all: 'Lặp lại danh sách',
        one: 'Lặp 1 bài'
      };
      showToast(labels[next]);
    });

    el.seekSlider.addEventListener('input', () => {
      state.isSeeking = true;
      if (Number.isFinite(audio.duration)) {
        const previewSec = (Number(el.seekSlider.value) / 100) * audio.duration;
        el.timeCurrent.textContent = formatTime(previewSec);
      }
    });
    el.seekSlider.addEventListener('change', () => {
      if (Number.isFinite(audio.duration)) {
        audio.currentTime = (Number(el.seekSlider.value) / 100) * audio.duration;
        updateMediaSessionPosition();
      }
      state.isSeeking = false;
    });

    el.btnOpenQueue.addEventListener('click', openQueueModal);
    el.btnSheetAddPl.addEventListener('click', () => {
      if (state.currentTrack) openAddToPlaylistModal(state.currentTrack.id);
    });
    el.btnSleepTimer.addEventListener('click', openSleepTimerModal);
    el.btnSleepBadge.addEventListener('click', openSleepTimerModal);

    el.btnCloseModal.addEventListener('click', closeModal);
    el.modalOverlay.addEventListener('click', (e) => {
      if (e.target === el.modalOverlay) closeModal();
    });

    el.fileUploadInput.addEventListener('change', (e) => {
      handleFileUpload(Array.from(e.target.files || []));
      e.target.value = '';
    });

    el.btnAddDir.addEventListener('click', async () => {
      const newDir = el.newDirInput.value.trim();
      if (!newDir) return;
      const settings = await apiFetch('/api/settings');
      await updateServerSettings({ musicDirs: [...settings.musicDirs, newDir] });
      el.newDirInput.value = '';
    });

    el.btnSavePin.addEventListener('click', async () => {
      const pin = el.pinSettingInput.value.trim();
      state.pinToken = pin;
      if (pin) {
        localStorage.setItem('playms_pin', pin);
      } else {
        localStorage.removeItem('playms_pin');
      }
      await updateServerSettings({ accessPin: pin });
    });

    el.btnPinSubmit.addEventListener('click', async () => {
      const pin = el.pinLoginInput.value.trim();
      try {
        await apiFetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin })
        });
        state.pinToken = pin;
        localStorage.setItem('playms_pin', pin);
        el.pinError.classList.add('hidden');
        el.pinOverlay.classList.add('hidden');
        await bootstrapData();
      } catch (err) {
        el.pinError.textContent = err.message;
        el.pinError.classList.remove('hidden');
      }
    });
  }

  async function bootstrapData() {
    await Promise.all([
      loadTracks(),
      loadPlaylists(),
      apiFetch('/api/genres')
        .then((d) => { state.genresList = d.genres || []; })
        .catch(() => { }),
      apiFetch('/api/favorites')
        .then((d) => {
          if (Array.isArray(d.favorites)) {
            state.favorites = new Set(d.favorites);
            localStorage.setItem('playms_favorites', JSON.stringify(d.favorites));
          }
        })
        .catch(() => { })
    ]);
    renderPersonalHero();
    renderTrackList();
    const lastId = localStorage.getItem('playms_last_track_id');
    if (lastId && state.tracks.length > 0 && !state.currentTrack) {
      const lastTrack = state.tracks.find((t) => t.id === lastId);
      if (lastTrack) {
        const genreName = lastTrack.genre || 'Khác';
        const genreQueue = state.tracks.filter((t) => (t.genre || 'Khác') === genreName);
        const startIdx = Math.max(0, genreQueue.findIndex((t) => t.id === lastId));
        state.activeGenre = genreName;
        state.queue = genreQueue;
        playTrackAtIndex(startIdx, false);
      }
    }
  }

  async function init() {
    bindEvents();
    updateModeButtons();
    registerMediaSessionHandlers();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('[sw] registration skipped:', err.message);
      });
    }

    try {
      const res = await fetch('/api/status', { credentials: 'same-origin' });
      state.status = await res.json();
      if (state.status.ownerName) {
        state.ownerName = state.status.ownerName;
        localStorage.setItem('playms_owner_name', state.ownerName);
      }
      renderPersonalHero();
      updateDocumentTitle(state.currentTrack, !audio.paused && !audio.ended);
      if (state.status.authRequired && !state.status.authenticated) {
        el.pinOverlay.classList.remove('hidden');
        return;
      }
      await bootstrapData();
    } catch (err) {
      el.headerSubtitle.textContent = 'Không kết nối được server';
      showToast('Lỗi kết nối tới server');
    }
  }

  init();
})();

