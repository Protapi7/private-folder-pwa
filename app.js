import {
  initVault,
  isLocked,
  hasWebCrypto,
  listItems,
  getVaultCounts,
  addFiles,
  saveNote,
  deleteItem,
  lockFolder,
  verifySecurityPin,
  listTrashBatches,
  restoreTrashBatch,
  deleteTrashBatch,
  emptyRecycleBin,
} from './vault.js';

const PIN_LEN = 6;

const els = {
  lockView: document.getElementById('lockView'),
  resultView: document.getElementById('resultView'),
  vaultView: document.getElementById('vaultView'),

  pinDots: document.getElementById('pinDots'),
  pinError: document.getElementById('pinError'),
  submitPinBtn: document.getElementById('submitPinBtn'),
  lockItemBadge: document.getElementById('lockItemBadge'),
  cryptoBadge: document.getElementById('cryptoBadge'),

  resultIcon: document.getElementById('resultIcon'),
  resultTitle: document.getElementById('resultTitle'),
  resultMessage: document.getElementById('resultMessage'),
  resultPrimaryBtn: document.getElementById('resultPrimaryBtn'),
  resultSecondaryBtn: document.getElementById('resultSecondaryBtn'),

  vaultMeta: document.getElementById('vaultMeta'),
  lockNowBtn: document.getElementById('lockNowBtn'),
  toastBanner: document.getElementById('toastBanner'),

  tabBtns: document.querySelectorAll('.tab-btn'),
  tabFiles: document.getElementById('tabFiles'),
  tabTrash: document.getElementById('tabTrash'),
  tabMenu: document.getElementById('tabMenu'),
  trashBadge: document.getElementById('trashBadge'),

  fileInput: document.getElementById('fileInput'),
  newNoteBtn: document.getElementById('newNoteBtn'),
  searchInput: document.getElementById('searchInput'),
  itemsList: document.getElementById('itemsList'),
  emptyFolderState: document.getElementById('emptyFolderState'),

  trashList: document.getElementById('trashList'),
  emptyTrashBtn: document.getElementById('emptyTrashBtn'),
  emptyTrashState: document.getElementById('emptyTrashState'),

  menuLockBtn: document.getElementById('menuLockBtn'),
  menuTrashBtn: document.getElementById('menuTrashBtn'),
  securityContextNote: document.getElementById('securityContextNote'),

  noteModal: document.getElementById('noteModal'),
  noteModalTitle: document.getElementById('noteModalTitle'),
  noteTitleInput: document.getElementById('noteTitleInput'),
  noteBodyInput: document.getElementById('noteBodyInput'),
  saveNoteBtn: document.getElementById('saveNoteBtn'),

  previewModal: document.getElementById('previewModal'),
  previewTitle: document.getElementById('previewTitle'),
  previewBody: document.getElementById('previewBody'),
  previewDeleteBtn: document.getElementById('previewDeleteBtn'),
  previewDownloadBtn: document.getElementById('previewDownloadBtn'),
};

let enteredPin = '';
let activeTab = 'files';
let editingNoteId = null;
let previewItem = null;
let previewObjectUrl = null;
let isBusy = false;

function showToast(msg) {
  els.toastBanner.textContent = msg;
  els.toastBanner.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => {
    els.toastBanner.classList.add('hidden');
  }, 3200);
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatDate(ts) {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return '';
  }
}

function iconForItem(item) {
  if (item.kind === 'note') return '&#128221;';
  const mime = item.mimeType || '';
  if (mime.startsWith('image/')) return '&#128444;';
  if (mime.startsWith('video/')) return '&#127909;';
  if (mime.startsWith('audio/')) return '&#127925;';
  if (mime.includes('pdf') || mime.startsWith('text/')) return '&#128196;';
  return '&#128230;';
}

function showView(name) {
  els.lockView.classList.toggle('hidden', name !== 'lock');
  els.resultView.classList.toggle('hidden', name !== 'result');
  els.vaultView.classList.toggle('hidden', name !== 'vault');
}

function updatePinDots() {
  const dots = els.pinDots.querySelectorAll('.pin-dot');
  dots.forEach((dot, i) => {
    dot.classList.toggle('filled', i < enteredPin.length);
  });
}

async function enterLockScreen() {
  enteredPin = '';
  els.pinError.textContent = '';
  updatePinDots();
  const counts = await getVaultCounts();
  els.lockItemBadge.textContent =
    counts.itemCount === 0
      ? 'Private folder sealed (empty)'
      : `${counts.itemCount} sealed item${counts.itemCount === 1 ? '' : 's'}`;
  els.cryptoBadge.textContent = hasWebCrypto() ? 'AES-GCM Sealed' : 'Local Lock';
  showView('lock');
}

async function submitPin() {
  if (isBusy) return;
  if (!enteredPin) {
    els.pinError.textContent = 'Enter password first.';
    return;
  }

  isBusy = true;
  els.submitPinBtn.disabled = true;
  try {
    const res = await verifySecurityPin(enteredPin);
    if (res.action === 'fail') {
      enteredPin = '';
      updatePinDots();
      els.pinError.textContent = res.message;
      els.pinDots.classList.remove('shake');
      void els.pinDots.offsetWidth;
      els.pinDots.classList.add('shake');
      return;
    }

    if (res.action === 'unlock') {
      await enterVaultScreen('files', res.message);
      return;
    }

    if (res.action === 'delete') {
      showResultScreen({
        icon: '&#128293;',
        title: 'Permanent Delete Complete',
        message: res.message,
        primaryLabel: 'Open Fresh Private Folder',
        onPrimary: () => enterVaultScreen('files'),
      });
      return;
    }

    if (res.action === 'temp_delete') {
      showResultScreen({
        icon: '&#128465;',
        title: 'Moved to Recycle Bin',
        message: res.message,
        primaryLabel: 'Check Recycle Bin',
        onPrimary: () => enterVaultScreen('trash'),
        secondaryLabel: 'Open Fresh Private Folder',
        onSecondary: () => enterVaultScreen('files'),
      });
    }
  } catch (err) {
    els.pinError.textContent = err?.message || 'Verification failed.';
  } finally {
    isBusy = false;
    els.submitPinBtn.disabled = false;
  }
}

function showResultScreen({
  icon,
  title,
  message,
  primaryLabel,
  onPrimary,
  secondaryLabel,
  onSecondary,
}) {
  els.resultIcon.innerHTML = icon;
  els.resultTitle.textContent = title;
  els.resultMessage.textContent = message;
  els.resultPrimaryBtn.textContent = primaryLabel;
  els.resultPrimaryBtn.onclick = onPrimary;

  if (secondaryLabel && onSecondary) {
    els.resultSecondaryBtn.textContent = secondaryLabel;
    els.resultSecondaryBtn.onclick = onSecondary;
    els.resultSecondaryBtn.classList.remove('hidden');
  } else {
    els.resultSecondaryBtn.classList.add('hidden');
  }

  showView('result');
}

function switchTab(tabName) {
  activeTab = tabName;
  els.tabBtns.forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  els.tabFiles.classList.toggle('hidden', tabName !== 'files');
  els.tabTrash.classList.toggle('hidden', tabName !== 'trash');
  els.tabMenu.classList.toggle('hidden', tabName !== 'menu');
}

async function enterVaultScreen(tab = 'files', toastMsg = '') {
  switchTab(tab);
  showView('vault');
  await renderVault();
  if (toastMsg) showToast(toastMsg);
}

async function renderVault() {
  const [items, trash, counts] = await Promise.all([
    listItems(),
    listTrashBatches(),
    getVaultCounts(),
  ]);

  els.vaultMeta.textContent = `${counts.itemCount} item${counts.itemCount === 1 ? '' : 's'} • ${
    hasWebCrypto() ? 'AES-GCM ready' : 'Local mode'
  }`;

  if (trash.length > 0) {
    els.trashBadge.textContent = String(trash.length);
    els.trashBadge.classList.remove('hidden');
  } else {
    els.trashBadge.classList.add('hidden');
  }

  renderFilesList(items);
  renderTrashList(trash);
}

function renderFilesList(items) {
  const q = (els.searchInput.value || '').trim().toLowerCase();
  const filtered = q
    ? items.filter(
        (it) =>
          (it.name || '').toLowerCase().includes(q) ||
          (it.text || '').toLowerCase().includes(q)
      )
    : items;

  els.itemsList.innerHTML = '';
  els.emptyFolderState.classList.toggle('hidden', items.length > 0);

  if (items.length > 0 && filtered.length === 0) {
    const noMatch = document.createElement('div');
    noMatch.className = 'empty-state';
    noMatch.innerHTML = '<p>No matching files or notes.</p>';
    els.itemsList.appendChild(noMatch);
    return;
  }

  for (const item of filtered) {
    const card = document.createElement('div');
    card.className = 'item-card';

    const main = document.createElement('div');
    main.className = 'item-main';
    main.innerHTML = `
      <div class="item-icon">${iconForItem(item)}</div>
      <div class="item-info">
        <div class="item-title"></div>
        <div class="item-sub"></div>
      </div>
    `;
    main.querySelector('.item-title').textContent = item.name;
    main.querySelector('.item-sub').textContent = `${
      item.kind === 'note' ? 'Note' : formatBytes(item.size)
    } • ${formatDate(item.updatedAt || item.createdAt)}`;
    main.addEventListener('click', () => openItem(item));

    const actions = document.createElement('div');
    actions.className = 'item-actions';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async () => {
      await deleteItem(item.id);
      showToast(`Deleted "${item.name}".`);
      await renderVault();
    });

    actions.appendChild(delBtn);
    card.append(main, actions);
    els.itemsList.appendChild(card);
  }
}

function renderTrashList(batches) {
  els.trashList.innerHTML = '';
  els.emptyTrashState.classList.toggle('hidden', batches.length > 0);
  els.emptyTrashBtn.classList.toggle('hidden', batches.length === 0);

  for (const batch of batches) {
    const card = document.createElement('div');
    card.className = 'trash-card';

    const top = document.createElement('div');
    top.className = 'trash-card-top';
    top.innerHTML = `
      <div>
        <div class="item-title">Private Folder Snapshot</div>
        <div class="item-sub">Moved ${formatDate(batch.deletedAt)} • ${batch.itemCount} item${
      batch.itemCount === 1 ? '' : 's'
    }</div>
      </div>
    `;

    const actions = document.createElement('div');
    actions.className = 'trash-card-actions';

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn btn-primary btn-sm';
    restoreBtn.textContent = 'Restore';
    restoreBtn.addEventListener('click', async () => {
      try {
        const count = await restoreTrashBatch(batch.id);
        showToast(`Restored ${count} item${count === 1 ? '' : 's'} to Private folder.`);
        await renderVault();
      } catch (err) {
        showToast(err?.message || 'Unable to restore snapshot.');
      }
    });

    const purgeBtn = document.createElement('button');
    purgeBtn.type = 'button';
    purgeBtn.className = 'btn btn-danger btn-sm';
    purgeBtn.textContent = 'Delete Permanently';
    purgeBtn.addEventListener('click', async () => {
      await deleteTrashBatch(batch.id);
      showToast('Snapshot permanently deleted from Recycle Bin.');
      await renderVault();
    });

    actions.append(restoreBtn, purgeBtn);
    card.append(top, actions);
    els.trashList.appendChild(card);
  }
}

function openNoteModal(item = null) {
  editingNoteId = item ? item.id : null;
  els.noteModalTitle.textContent = item ? 'Edit Private Note' : 'New Private Note';
  els.noteTitleInput.value = item ? item.name : '';
  els.noteBodyInput.value = item ? item.text || '' : '';
  els.noteModal.classList.remove('hidden');
  els.noteTitleInput.focus();
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  if (id === 'previewModal' && previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
}

function openItem(item) {
  if (item.kind === 'note') {
    openNoteModal(item);
    return;
  }

  previewItem = item;
  els.previewTitle.textContent = item.name;
  els.previewBody.innerHTML = '';

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  const blob = new Blob([item.data], { type: item.mimeType || 'application/octet-stream' });
  previewObjectUrl = URL.createObjectURL(blob);
  const mime = item.mimeType || '';

  if (mime.startsWith('image/')) {
    const img = document.createElement('img');
    img.src = previewObjectUrl;
    img.alt = item.name;
    els.previewBody.appendChild(img);
  } else if (mime.startsWith('video/')) {
    const video = document.createElement('video');
    video.src = previewObjectUrl;
    video.controls = true;
    video.playsInline = true;
    els.previewBody.appendChild(video);
  } else if (mime.startsWith('audio/')) {
    const audio = document.createElement('audio');
    audio.src = previewObjectUrl;
    audio.controls = true;
    audio.style.width = '100%';
    els.previewBody.appendChild(audio);
  } else if (mime.startsWith('text/') || mime === 'application/json') {
    const pre = document.createElement('pre');
    pre.textContent = new TextDecoder().decode(item.data);
    els.previewBody.appendChild(pre);
  } else {
    const info = document.createElement('p');
    info.className = 'muted-text';
    info.textContent = `${item.name} (${formatBytes(item.size)}). Tap Download to save or open on your phone.`;
    els.previewBody.appendChild(info);
  }

  els.previewModal.classList.remove('hidden');
}

async function handleLockAction() {
  if (isBusy) return;
  isBusy = true;
  els.lockNowBtn.disabled = true;
  try {
    await lockFolder();
    await enterLockScreen();
  } finally {
    isBusy = false;
    els.lockNowBtn.disabled = false;
  }
}

function bindEvents() {
  document.querySelectorAll('.key-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isBusy) return;
      els.pinError.textContent = '';
      const key = btn.dataset.key;
      const action = btn.dataset.action;

      if (key !== undefined) {
        if (enteredPin.length < PIN_LEN) {
          enteredPin += key;
          updatePinDots();
          if (enteredPin.length === PIN_LEN) {
            submitPin();
          }
        }
      } else if (action === 'backspace') {
        enteredPin = enteredPin.slice(0, -1);
        updatePinDots();
      } else if (action === 'clear') {
        enteredPin = '';
        updatePinDots();
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (els.lockView.classList.contains('hidden')) return;
    if (/^[0-9]$/.test(e.key)) {
      if (enteredPin.length < PIN_LEN) {
        els.pinError.textContent = '';
        enteredPin += e.key;
        updatePinDots();
        if (enteredPin.length === PIN_LEN) submitPin();
      }
    } else if (e.key === 'Backspace') {
      enteredPin = enteredPin.slice(0, -1);
      updatePinDots();
    } else if (e.key === 'Enter') {
      submitPin();
    } else if (e.key === 'Escape') {
      enteredPin = '';
      updatePinDots();
    }
  });

  els.submitPinBtn.addEventListener('click', submitPin);
  els.lockNowBtn.addEventListener('click', handleLockAction);
  els.menuLockBtn.addEventListener('click', handleLockAction);
  els.menuTrashBtn.addEventListener('click', () => switchTab('trash'));

  els.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  els.fileInput.addEventListener('change', async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    await addFiles(files);
    e.target.value = '';
    showToast(`Added ${files.length} file${files.length === 1 ? '' : 's'} to Private folder.`);
    await renderVault();
  });

  els.newNoteBtn.addEventListener('click', () => openNoteModal(null));
  els.searchInput.addEventListener('input', () => renderVault());

  els.saveNoteBtn.addEventListener('click', async () => {
    const name = els.noteTitleInput.value;
    const text = els.noteBodyInput.value;
    if (!name.trim() && !text.trim()) {
      closeModal('noteModal');
      return;
    }
    await saveNote({ id: editingNoteId, name, text });
    closeModal('noteModal');
    showToast(editingNoteId ? 'Note updated.' : 'Note saved to Private folder.');
    await renderVault();
  });

  els.emptyTrashBtn.addEventListener('click', async () => {
    await emptyRecycleBin();
    showToast('Recycle Bin emptied.');
    await renderVault();
  });

  els.previewDownloadBtn.addEventListener('click', () => {
    if (!previewItem || !previewObjectUrl) return;
    const a = document.createElement('a');
    a.href = previewObjectUrl;
    a.download = previewItem.name || 'private-file';
    document.body.appendChild(a);
    a.click();
    a.remove();
  });

  els.previewDeleteBtn.addEventListener('click', async () => {
    if (!previewItem) return;
    await deleteItem(previewItem.id);
    const name = previewItem.name;
    closeModal('previewModal');
    showToast(`Deleted "${name}".`);
    await renderVault();
  });

  document.querySelectorAll('[data-close]').forEach((el) => {
    el.addEventListener('click', () => closeModal(el.dataset.close));
  });
}

async function bootstrap() {
  bindEvents();

  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  els.securityContextNote.textContent = hasWebCrypto()
    ? 'AES-GCM encryption and offline installation are active in this secure context.'
    : 'Note: Opened over plain HTTP. For full AES-GCM encryption and offline Home Screen installation on Android/iOS, host over HTTPS (or localhost).';

  const state = await initVault();
  if (state.locked || isLocked()) {
    await enterLockScreen();
  } else {
    await enterVaultScreen(
      'files',
      state.justCreated ? 'Private folder created successfully!' : ''
    );
  }
}

bootstrap();
