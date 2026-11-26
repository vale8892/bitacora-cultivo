const DB_NAME = 'BitacoraCultivoDB';
const DB_VERSION = 1;
const STORES = ['fumi', 'abono', 'maleza', 'cosecha'];
const LEGACY_STORAGE_KEY = 'bitacora_cultivo_v1';
const AUTH_KEY = 'bitacora_auth_v1';
const SESSION_LOGGED_KEY = 'bitacora_logged';
const SESSION_ROLE_KEY = 'bitacora_role';
const SESSION_USER_KEY = 'bitacora_user';

const ROLES = ['Administrador', 'Trabajador'];

let db = null;
let state = { fumi: [], abono: [], maleza: [], cosecha: [] };
let activeTab = 'fumi';
let activeRole = 'Administrador';
let activeUser = '';
let editingRole = null;
let notifiedTodayKey = '';

const TAB_TITLES = {
  fumi: 'Historial — Plagas y Fumigación',
  abono: 'Historial — Control de Abonado',
  maleza: 'Historial — Herbicidas y Carpido',
  cosecha: 'Historial — Cosecha y Venta'
};

function isAdmin() {
  return activeRole === 'Administrador';
}

function formatBs(value) {
  const num = parseFloat(value) || 0;
  return `Bs ${num.toFixed(2)}`;
}

function formatLb(value) {
  const num = parseFloat(value) || 0;
  const clean = Number.isInteger(num) ? String(num) : num.toFixed(2);
  return `${clean} lb`;
}

function getTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function diffDaysFromToday(dateStr) {
  if (!dateStr) return null;
  const today = new Date(`${getTodayStr()}T00:00:00`);
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  return Math.round((target - today) / 86400000);
}

/* ==================== VENTANAS, GUARDAR, MODIFICAR Y ELIMINAR ==================== */

function setActiveSectionTab(tab) {
  activeTab = tab;

  document.getElementById('tab-fumi').classList.toggle('active', tab === 'fumi');
  document.getElementById('tab-abono').classList.toggle('active', tab === 'abono');
  document.getElementById('tab-maleza').classList.toggle('active', tab === 'maleza');
  document.getElementById('tab-cosecha').classList.toggle('active', tab === 'cosecha');

  document.getElementById('hist-tab-fumi').className = tab === 'fumi' ? '' : 'ghost';
  document.getElementById('hist-tab-abono').className = tab === 'abono' ? 'secondary' : 'ghost';
  document.getElementById('hist-tab-maleza').className = tab === 'maleza' ? 'weed' : 'ghost';
  document.getElementById('hist-tab-cosecha').className = tab === 'cosecha' ? 'harvest' : 'ghost';

  document.getElementById('historial-title').textContent = TAB_TITLES[tab] || 'Historial registrado';
  if (tab === 'cosecha') ensurePickerRows();
  renderTable();
}

function getWindowDefaultSubmitLabel(kind) {
  if (kind === 'fumi') return 'Guardar fumigación';
  if (kind === 'abono') return 'Guardar abonado';
  if (kind === 'maleza') return 'Guardar herbicida / carpido';
  return 'Guardar cosecha y venta';
}

function resetWindowForm(kind) {
  if (kind === 'fumi') {
    document.getElementById('f_edit_id').value = '';
    document.getElementById('f_fecha').value = getTodayStr();
    document.getElementById('f_sector').value = '';
    document.getElementById('f_plaga').value = '';
    document.getElementById('f_incidencia').value = 'Baja';
    document.getElementById('f_producto').value = '';
    document.getElementById('f_dosis').value = '';
    document.getElementById('f_revision').value = '';
    document.getElementById('f_obs').value = '';
    document.getElementById('f_submit_btn').textContent = getWindowDefaultSubmitLabel('fumi');
    document.getElementById('f_cancel_edit').classList.add('hidden');
  } else if (kind === 'abono') {
    document.getElementById('a_edit_id').value = '';
    document.getElementById('a_fecha').value = getTodayStr();
    document.getElementById('a_sector').value = '';
    document.getElementById('a_tipo').value = '';
    document.getElementById('a_dosis').value = '';
    document.getElementById('a_metodo').value = 'Al suelo / base';
    document.getElementById('a_etapa').value = '';
    document.getElementById('a_obs').value = '';
    document.getElementById('a_submit_btn').textContent = getWindowDefaultSubmitLabel('abono');
    document.getElementById('a_cancel_edit').classList.add('hidden');
  } else if (kind === 'maleza') {
    document.getElementById('m_edit_id').value = '';
    document.getElementById('m_fecha').value = getTodayStr();
    document.getElementById('m_sector').value = '';
    document.getElementById('m_labor').value = 'Fumigación con herbicida';
    document.getElementById('m_maleza').value = '';
    document.getElementById('m_herbicida').value = '';
    document.getElementById('m_responsable').value = '';
    document.getElementById('m_obs').value = '';
    document.getElementById('m_submit_btn').textContent = getWindowDefaultSubmitLabel('maleza');
    document.getElementById('m_cancel_edit').classList.add('hidden');
  } else if (kind === 'cosecha') {
    document.getElementById('c_edit_id').value = '';
    document.getElementById('c_fecha').value = getTodayStr();
    document.getElementById('c_sector').value = '';
    document.getElementById('c_cantidad').value = '';
    document.getElementById('c_precio').value = '';
    document.getElementById('c_detalle_venta').value = '';
    document.getElementById('c_obs').value = '';
    document.getElementById('pickers-list').innerHTML = '';
    addPickerRow('', [''], '', '');
    document.getElementById('c_submit_btn').textContent = getWindowDefaultSubmitLabel('cosecha');
    document.getElementById('c_cancel_edit').classList.add('hidden');
  }

  const picker = document.getElementById(`pick_${kind}`);
  if (picker) picker.value = '';
  updateWindowDeleteButtonState(kind);
}

function updateWindowDeleteButtonState(kind) {
  const delBtn = document.getElementById(`win_del_${kind}`);
  if (!delBtn) return;
  const editIdInput = document.getElementById(
    kind === 'fumi' ? 'f_edit_id'
      : kind === 'abono' ? 'a_edit_id'
        : kind === 'maleza' ? 'm_edit_id'
          : 'c_edit_id'
  );
  const picker = document.getElementById(`pick_${kind}`);
  const targetId = (editIdInput && editIdInput.value) || (picker && picker.value) || '';
  const hasTarget = Boolean(targetId && (state[kind] || []).some(x => x.id === targetId));
  delBtn.classList.toggle('hidden', !isAdmin() || !hasTarget);
}

function populateWindowRecordSelector(kind, selectedId = '') {
  const select = document.getElementById(`pick_${kind}`);
  if (!select) return;
  const items = [...(state[kind] || [])].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  const options = ['<option value="">-- Nuevo registro --</option>'].concat(
    items.map(x => {
      const labelMain = kind === 'fumi' ? `${x.plaga || 'Fumigación'} (${x.producto || ''})`
        : kind === 'abono' ? `${x.abonoTipo || 'Abono'} (${x.dosis || ''})`
          : kind === 'maleza' ? `${x.labor || 'Labor'} (${x.maleza || ''})`
            : `${x.cantidad || 'Cosecha'} · Venta ${formatBs(x.precio)} · Neto ${formatBs(getRegistroNeto(x))}`;
      const text = `${x.fecha || '-'} · ${x.sector || '-'} · ${labelMain}`;
      const sel = x.id === selectedId ? ' selected' : '';
      return `<option value="${escapeHtml(x.id)}"${sel}>${escapeHtml(text)}</option>`;
    })
  );

  select.innerHTML = options.join('');
  updateWindowDeleteButtonState(kind);
}

function loadRecordIntoWindow(kind, id) {
  if (!id) {
    resetWindowForm(kind);
    return;
  }
  const item = (state[kind] || []).find(x => x.id === id);
  if (!item) {
    resetWindowForm(kind);
    return;
  }

  if (kind === 'fumi') {
    document.getElementById('f_edit_id').value = item.id;
    document.getElementById('f_fecha').value = item.fecha || getTodayStr();
    document.getElementById('f_sector').value = item.sector || '';
    document.getElementById('f_plaga').value = item.plaga || '';
    document.getElementById('f_incidencia').value = item.incidencia || 'Baja';
    document.getElementById('f_producto').value = item.producto || '';
    document.getElementById('f_dosis').value = item.dosis || '';
    document.getElementById('f_revision').value = item.revision || '';
    document.getElementById('f_obs').value = item.obs || '';
    document.getElementById('f_submit_btn').textContent = 'Guardar cambios';
    document.getElementById('f_cancel_edit').classList.remove('hidden');
  } else if (kind === 'abono') {
    document.getElementById('a_edit_id').value = item.id;
    document.getElementById('a_fecha').value = item.fecha || getTodayStr();
    document.getElementById('a_sector').value = item.sector || '';
    document.getElementById('a_tipo').value = item.abonoTipo || '';
    document.getElementById('a_dosis').value = item.dosis || '';
    document.getElementById('a_metodo').value = item.metodo || 'Al suelo / base';
    document.getElementById('a_etapa').value = item.etapa || '';
    document.getElementById('a_obs').value = item.obs || '';
    document.getElementById('a_submit_btn').textContent = 'Guardar cambios';
    document.getElementById('a_cancel_edit').classList.remove('hidden');
  } else if (kind === 'maleza') {
    document.getElementById('m_edit_id').value = item.id;
    document.getElementById('m_fecha').value = item.fecha || getTodayStr();
    document.getElementById('m_sector').value = item.sector || '';
    document.getElementById('m_labor').value = item.labor || 'Fumigación con herbicida';
    document.getElementById('m_maleza').value = item.maleza || '';
    document.getElementById('m_herbicida').value = item.herbicida || '';
    document.getElementById('m_responsable').value = item.responsable || '';
    document.getElementById('m_obs').value = item.obs || '';
    document.getElementById('m_submit_btn').textContent = 'Guardar cambios';
    document.getElementById('m_cancel_edit').classList.remove('hidden');
  } else if (kind === 'cosecha') {
    document.getElementById('c_edit_id').value = item.id;
    document.getElementById('c_fecha').value = item.fecha || getTodayStr();
    document.getElementById('c_sector').value = item.sector || '';
    document.getElementById('c_cantidad').value = item.cantidad || '';
    document.getElementById('c_precio').value = item.precio ?? '';
    document.getElementById('c_detalle_venta').value = item.detalleVenta || '';
    document.getElementById('c_obs').value = item.obs || '';
    const list = document.getElementById('pickers-list');
    list.innerHTML = '';
    if (Array.isArray(item.cosechadores) && item.cosechadores.length) {
      item.cosechadores.forEach(p => {
        const entries = Array.isArray(p.entregas) && p.entregas.length
          ? p.entregas
          : [parseFloat(p.libras ?? p.cantidad) || ''];
        const tarifaNum = parseFloat(p.precioLibra) || 0;
        const totalLb = entries.reduce((sum, v) => sum + (parseFloat(v) || 0), 0);
        const subNum = parseFloat(p.cancelado) || (totalLb * tarifaNum);
        addPickerRow(p.nombre || '', entries, tarifaNum || '', subNum || '');
      });
    } else {
      addPickerRow('', [''], '', '');
    }
    updatePickerSummary();
    document.getElementById('c_submit_btn').textContent = 'Guardar cambios';
    document.getElementById('c_cancel_edit').classList.remove('hidden');
  }

  const picker = document.getElementById(`pick_${kind}`);
  if (picker) picker.value = item.id;
  updateWindowDeleteButtonState(kind);
}

function focusEditInWindow(kind) {
  const picker = document.getElementById(`pick_${kind}`);
  const items = [...(state[kind] || [])].sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const targetId = (picker && picker.value) || (items[0] && items[0].id) || '';
  if (!targetId) {
    alert('No hay registros guardados para modificar en esta sección.');
    return;
  }
  loadRecordIntoWindow(kind, targetId);
  const firstInput = document.querySelector(`#win-${kind} form input:not([type="hidden"])`);
  if (firstInput) firstInput.focus();
}

async function deleteFromWindow(kind) {
  if (!isAdmin()) {
    alert('Solo el Administrador puede eliminar registros.');
    return;
  }
  const editIdInput = document.getElementById(
    kind === 'fumi' ? 'f_edit_id'
      : kind === 'abono' ? 'a_edit_id'
        : kind === 'maleza' ? 'm_edit_id'
          : 'c_edit_id'
  );
  const picker = document.getElementById(`pick_${kind}`);
  const targetId = (editIdInput && editIdInput.value) || (picker && picker.value) || '';
  if (!targetId) {
    alert('Elige primero un registro guardado para eliminar.');
    return;
  }
  if (!confirm('¿Seguro que deseas eliminar este registro?')) return;
  await removeItem(kind, targetId);
  resetWindowForm(kind);
  populateWindowRecordSelector(kind, '');
}

function openWindow(name, recordIdToEdit = '') {
  if ((name === 'passwords' || name === 'db') && !isAdmin()) {
    alert('Esta ventana está disponible solo para el Administrador.');
    return;
  }

  if (['fumi', 'abono', 'maleza', 'cosecha'].includes(name)) {
    setActiveSectionTab(name);
    populateWindowRecordSelector(name, recordIdToEdit);
    if (recordIdToEdit) {
      loadRecordIntoWindow(name, recordIdToEdit);
    } else {
      resetWindowForm(name);
    }
  }

  const win = document.getElementById(`win-${name}`);
  if (!win) return;
  win.classList.remove('hidden');

  if (name === 'cosecha') updatePickerSummary();
  if (name === 'passwords') renderPasswordsViewer();
  if (name === 'db') renderDbViewer();
}

function closeWindow(name) {
  const win = document.getElementById(`win-${name}`);
  if (win) win.classList.add('hidden');
  if (['fumi', 'abono', 'maleza', 'cosecha'].includes(name)) {
    resetWindowForm(name);
  }
  if (name === 'passwords') {
    editingRole = null;
    closeNewAccountForm();
  }
}

function closeAllWindows() {
  ['fumi', 'abono', 'maleza', 'cosecha', 'passwords', 'db'].forEach(closeWindow);
}

function backdropClose(e, name) {
  if (e.target && e.target.id === `win-${name}`) {
    closeWindow(name);
  }
}

/* ==================== BASE DE DATOS INDEXEDDB ==================== */

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('IndexedDB no soportado en este navegador.'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (e) => {
      const database = e.target.result;
      STORES.forEach(storeName => {
        if (!database.objectStoreNames.contains(storeName)) {
          const store = database.createObjectStore(storeName, { keyPath: 'id' });
          store.createIndex('fecha', 'fecha', { unique: false });
          store.createIndex('sector', 'sector', { unique: false });
        }
      });
    };

    req.onsuccess = (e) => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
}

function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

function dbPutItem(storeName, item) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function dbDeleteItem(storeName, id) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function dbReplaceAll(newState) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite');
    STORES.forEach(storeName => {
      const store = tx.objectStore(storeName);
      store.clear();
      const items = Array.isArray(newState[storeName]) ? newState[storeName] : [];
      items.forEach(item => {
        if (!item.id) item.id = crypto.randomUUID();
        store.put(item);
      });
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function initDatabaseAndLoad() {
  try {
    db = await openDatabase();

    const legacyRaw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw) {
      try {
        const legacy = JSON.parse(legacyRaw);
        const hasLegacyData = STORES.some(k => Array.isArray(legacy[k]) && legacy[k].length > 0);
        if (hasLegacyData) {
          const currentFumi = await dbGetAll('fumi');
          const currentAbono = await dbGetAll('abono');
          const currentMaleza = await dbGetAll('maleza');
          const currentCosecha = await dbGetAll('cosecha');
          const dbEmpty = (currentFumi.length + currentAbono.length + currentMaleza.length + currentCosecha.length) === 0;

          if (dbEmpty) {
            await dbReplaceAll({
              fumi: legacy.fumi || [],
              abono: legacy.abono || [],
              maleza: legacy.maleza || [],
              cosecha: legacy.cosecha || []
            });
          }
        }
      } catch {
        // Ignora si el respaldo anterior estaba corrupto
      }
    }

    await reloadStateFromDB();
  } catch (err) {
    console.error('Error abriendo IndexedDB, usando respaldo local:', err);
    try {
      const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state = {
          fumi: parsed.fumi || [],
          abono: parsed.abono || [],
          maleza: parsed.maleza || [],
          cosecha: parsed.cosecha || []
        };
      }
    } catch {
      state = { fumi: [], abono: [], maleza: [], cosecha: [] };
    }
  }
}

async function reloadStateFromDB() {
  if (!db) return;
  const [fumi, abono, maleza, cosecha] = await Promise.all([
    dbGetAll('fumi'),
    dbGetAll('abono'),
    dbGetAll('maleza'),
    dbGetAll('cosecha')
  ]);
  state = { fumi, abono, maleza, cosecha };
  try {
    localStorage.setItem(LEGACY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // IndexedDB sigue intacto aunque localStorage llegue al límite
  }
}

/* ==================== GESTOR DE CONTRASEÑAS (SOLO ADMINISTRADOR) ==================== */

function openNewAccountForm() {
  if (!isAdmin()) return;
  editingRole = null;
  document.getElementById('new-account-form').classList.remove('hidden');
  document.getElementById('new_acc_user').focus();
  renderPasswordsViewer();
}

function closeNewAccountForm() {
  const form = document.getElementById('new-account-form');
  if (form) {
    form.reset();
    form.classList.add('hidden');
  }
}

function createAccountFromAdmin(e) {
  e.preventDefault();
  if (!isAdmin()) return;

  const role = document.getElementById('new_acc_role').value;
  const user = document.getElementById('new_acc_user').value.trim();
  const pass = document.getElementById('new_acc_pass').value;
  const recovery = document.getElementById('new_acc_recovery').value.trim();

  if (!ROLES.includes(role) || !user || !pass || !recovery) return;

  const store = loadAuthStore();
  store.accounts[role] = {
    role,
    user,
    userLower: user.toLowerCase(),
    passHash: hashText(pass),
    plainPass: pass,
    recoveryHash: hashText(recovery.toLowerCase())
  };
  saveAuthStore(store);

  if (activeRole === role) {
    activeUser = user;
    sessionStorage.setItem(SESSION_USER_KEY, user);
    applyRolePermissions();
  }

  closeNewAccountForm();
  renderPasswordsViewer();
  alert(`Cuenta de ${role} guardada.`);
}

function startEditAccount(role) {
  if (!isAdmin()) return;
  editingRole = role;
  renderPasswordsViewer();
}

function cancelEditAccount() {
  editingRole = null;
  renderPasswordsViewer();
}

function saveEditedAccount(role) {
  if (!isAdmin()) return;

  const userInput = document.getElementById(`edit_user_${role}`);
  const passInput = document.getElementById(`edit_pass_${role}`);
  if (!userInput || !passInput) return;

  const newUser = userInput.value.trim();
  const newPass = passInput.value;

  if (!newUser || !newPass) {
    alert('Completa el usuario y la contraseña antes de guardar.');
    return;
  }

  const store = loadAuthStore();
  const existing = store.accounts[role];
  if (!existing) return;

  store.accounts[role] = {
    ...existing,
    role,
    user: newUser,
    userLower: newUser.toLowerCase(),
    passHash: hashText(newPass),
    plainPass: newPass
  };
  saveAuthStore(store);

  if (activeRole === role) {
    activeUser = newUser;
    sessionStorage.setItem(SESSION_USER_KEY, newUser);
    applyRolePermissions();
  }

  editingRole = null;
  renderPasswordsViewer();
  alert(`Cambios guardados para ${role}.`);
}

function deleteAccountFromAdmin(role) {
  if (!isAdmin()) return;

  if (role === activeRole) {
    alert('No puedes borrar la cuenta con la que tienes sesión iniciada en este momento.');
    return;
  }

  if (!confirm(`¿Seguro que deseas borrar la cuenta de ${role}?`)) return;

  const store = loadAuthStore();
  delete store.accounts[role];
  saveAuthStore(store);

  if (editingRole === role) editingRole = null;
  renderPasswordsViewer();
}

function renderPasswordsViewer() {
  if (!isAdmin()) return;
  const meta = document.getElementById('passwords-meta');
  const wrap = document.getElementById('passwords-table-wrap');
  if (!meta || !wrap) return;

  const store = loadAuthStore();
  const rows = ROLES
    .map(role => store.accounts[role])
    .filter(Boolean);

  meta.textContent = `Cuentas registradas: ${rows.length} · Puedes modificar, guardar o borrar cuentas.`;

  if (!rows.length) {
    wrap.innerHTML = '<div class="empty-cell">No hay cuentas registradas todavía. Usa "+ Nueva cuenta" para crear una.</div>';
    return;
  }

  const bodyHtml = rows.map(acc => {
    const role = acc.role;
    const isEditing = editingRole === role;

    if (isEditing) {
      return `
        <tr>
          <td>${escapeHtml(role)}</td>
          <td>
            <input type="text" id="edit_user_${escapeHtml(role)}" class="inline-input" value="${escapeHtml(acc.user || '')}" />
          </td>
          <td>
            <input type="text" id="edit_pass_${escapeHtml(role)}" class="inline-input" value="${escapeHtml(acc.plainPass || '')}" placeholder="Nueva clave" />
          </td>
          <td>
            <div class="row-actions">
              <button type="button" class="small-btn" onclick="saveEditedAccount('${escapeHtml(role)}')">Guardar</button>
              <button type="button" class="small-btn ghost" onclick="cancelEditAccount()">Cancelar</button>
            </div>
          </td>
        </tr>
      `;
    }

    const passDisplay = acc.plainPass || '(Sin clave visible — usa Modificar para asignar una)';
    return `
      <tr>
        <td>${escapeHtml(role)}</td>
        <td>${escapeHtml(acc.user || '-')}</td>
        <td>${escapeHtml(passDisplay)}</td>
        <td>
          <div class="row-actions">
            <button type="button" class="small-btn secondary" onclick="startEditAccount('${escapeHtml(role)}')">Modificar</button>
            <button type="button" class="danger" onclick="deleteAccountFromAdmin('${escapeHtml(role)}')">Borrar</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');

  wrap.innerHTML = `
    <table>
      <thead>
        <tr>
          <th>Categoría</th>
          <th>Usuario</th>
          <th>Contraseña</th>
          <th>Acción</th>
        </tr>
      </thead>
      <tbody>${bodyHtml}</tbody>
    </table>
  `;
}

/* ==================== VISOR DE DATOS (SOLO DATOS EN TABLAS) ==================== */

function renderSimpleDataTable(title, headers, rows) {
  if (!rows.length) {
    return `
      <div class="db-section">
        <h3>${escapeHtml(title)} (0)</h3>
        <div class="empty-cell">No hay registros guardados en esta sección.</div>
      </div>
    `;
  }

  const headHtml = headers.map(h => `<th>${escapeHtml(h)}</th>`).join('');
  const bodyHtml = rows.map(cells => `
    <tr>${cells.map(c => `<td>${escapeHtml(c)}</td>`).join('')}</tr>
  `).join('');

  return `
    <div class="db-section">
      <h3>${escapeHtml(title)} (${rows.length})</h3>
      <div class="table-wrap">
        <table>
          <thead><tr>${headHtml}</tr></thead>
          <tbody>${bodyHtml}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderDbViewer() {
  if (!isAdmin()) return;
  const meta = document.getElementById('db-meta');
  const container = document.getElementById('db-tables');
  if (!meta || !container) return;

  const total = state.fumi.length + state.abono.length + state.maleza.length + state.cosecha.length;
  meta.textContent = `Total de registros guardados: ${total} · Fumigación: ${state.fumi.length} · Abonado: ${state.abono.length} · Malezas/Carpido: ${state.maleza.length} · Cosecha/Venta: ${state.cosecha.length}`;

  const fumiRows = [...state.fumi]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    .map(x => [
      x.fecha || '-',
      x.sector || '-',
      `${x.plaga || '-'} (${x.incidencia || 'Media'})`,
      x.producto || '-',
      x.dosis || '-',
      x.revision || 'Sin fecha',
      x.obs || '-'
    ]);

  const abonoRows = [...state.abono]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    .map(x => [
      x.fecha || '-',
      x.sector || '-',
      x.abonoTipo || '-',
      x.dosis || '-',
      x.metodo || '-',
      x.etapa || '-',
      x.obs || '-'
    ]);

  const malezaRows = [...state.maleza]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    .map(x => [
      x.fecha || '-',
      x.sector || '-',
      x.labor || '-',
      x.maleza || '-',
      x.herbicida || 'No aplica',
      x.responsable || '-',
      x.obs || '-'
    ]);

  const cosechaRows = [...state.cosecha]
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''))
    .map(x => [
      x.fecha || '-',
      x.sector || '-',
      x.cantidad || '-',
      formatBs(x.precio),
      formatBs(getRegistroCancelado(x)),
      formatBs(getRegistroNeto(x)),
      formatCosechadores(x),
      x.obs || '-'
    ]);

  container.innerHTML = [
    renderSimpleDataTable('Plagas y Fumigación', ['Fecha', 'Sector', 'Plaga / Incidencia', 'Producto', 'Dosis', 'Próx. revisión', 'Notas'], fumiRows),
    renderSimpleDataTable('Control de Abonado', ['Fecha', 'Sector', 'Tipo de abono', 'Dosis', 'Método', 'Etapa', 'Notas'], abonoRows),
    renderSimpleDataTable('Herbicidas y Carpido', ['Fecha', 'Sector', 'Labor', 'Malezas', 'Herbicida', 'Responsable', 'Notas'], malezaRows),
    renderSimpleDataTable('Cosecha y Venta', ['Fecha', 'Sector', 'Cantidad total', 'Venta total', 'Descuento cosechadores', 'Saldo neto', 'Cosechadores', 'Notas'], cosechaRows)
  ].join('');
}

/* ==================== RECORDATORIOS Y ALERTAS ==================== */

function buildFumiReminderText(item) {
  return [
    'Recordatorio de Fumigación',
    `Fecha programada: ${item.revision || item.fecha || '-'}`,
    `Sector: ${item.sector || '-'}`,
    `Plaga/síntoma: ${item.plaga || '-'} (${item.incidencia || 'Media'})`,
    `Producto: ${item.producto || '-'}`,
    `Dosis: ${item.dosis || '-'}`
  ].join('\n');
}

function sendFumiWhatsApp(id) {
  const item = state.fumi.find(x => x.id === id);
  if (!item) return;
  const msg = encodeURIComponent(buildFumiReminderText(item));
  window.open(`https://wa.me/?text=${msg}`, '_blank', 'noopener');
}

async function copyFumiReminder(id) {
  const item = state.fumi.find(x => x.id === id);
  if (!item) return;
  const text = buildFumiReminderText(item);
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
      alert('Recordatorio de fumigación copiado para pegar en tu celular.');
      return;
    }
  } catch {
    // Fallback abajo
  }
  prompt('Copia este recordatorio:', text);
}

async function requestNotifyPermission() {
  if (!('Notification' in window)) {
    alert('Este navegador no soporta notificaciones del sistema. Igual verás los avisos en pantalla y podrás mandarlos por WhatsApp.');
    return;
  }
  if (Notification.permission === 'granted') {
    alert('Las notificaciones del navegador ya están activadas.');
    triggerBrowserAlertsIfNeeded();
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    alert('Listo, te avisaré cuando haya fumigaciones próximas o del día.');
    triggerBrowserAlertsIfNeeded();
  } else {
    alert('Permiso no concedido. Seguirás viendo los avisos en pantalla y el botón de WhatsApp.');
  }
}

function getDueFumigations() {
  return state.fumi
    .filter(x => x.revision)
    .map(x => ({ item: x, days: diffDaysFromToday(x.revision) }))
    .filter(entry => entry.days !== null && entry.days <= 3)
    .sort((a, b) => a.days - b.days);
}

function triggerBrowserAlertsIfNeeded() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const due = getDueFumigations();
  if (!due.length) return;
  const today = getTodayStr();
  const signature = `${today}|${due.map(d => `${d.item.id}:${d.days}`).join(',')}`;
  if (notifiedTodayKey === signature) return;
  notifiedTodayKey = signature;

  const first = due[0];
  const estadoTxt = first.days < 0
    ? `Vencida (${first.item.revision})`
    : first.days === 0
      ? 'Hoy'
      : `En ${first.days} día(s) (${first.item.revision})`;

  new Notification('Próxima Fumigación — Control de Cultivo', {
    body: `${estadoTxt} · Sector: ${first.item.sector} · ${first.item.producto}`
  });
}

function renderFumiAlerts() {
  const banner = document.getElementById('fumi-alerts');
  if (!banner) return;
  const due = getDueFumigations();
  if (!due.length) {
    banner.classList.add('hidden');
    banner.innerHTML = '';
    return;
  }

  const itemsHtml = due.map(({ item, days }) => {
    const labelEstado = days < 0
      ? `Atrasada (${escapeHtml(item.revision)})`
      : days === 0
        ? `Hoy (${escapeHtml(item.revision)})`
        : `En ${days} día(s) (${escapeHtml(item.revision)})`;
    return `<li><strong>${labelEstado}:</strong> ${escapeHtml(item.sector)} — ${escapeHtml(item.producto)} (${escapeHtml(item.dosis)})</li>`;
  }).join('');

  banner.innerHTML = `
    <div>
      <strong>Recordatorio de próxima fumigación</strong>
      <ul class="alert-list">${itemsHtml}</ul>
    </div>
    <div class="row-actions">
      <button type="button" class="small-btn secondary" onclick="sendFumiWhatsApp('${escapeHtml(due[0].item.id)}')">Enviar por WhatsApp</button>
    </div>
  `;
  banner.classList.remove('hidden');
  triggerBrowserAlertsIfNeeded();
}

/* ==================== AUTENTICACIÓN VISUAL POR CATEGORÍA ==================== */

function hashText(text) {
  const str = String(text ?? '');
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x5bd1e995);
    h1 ^= h1 >>> 15;

    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function loadAuthStore() {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return { accounts: {} };
    const parsed = JSON.parse(raw);

    if (parsed && parsed.passHash && !parsed.accounts) {
      const migrated = {
        accounts: {
          Administrador: {
            role: 'Administrador',
            user: parsed.user || 'admin',
            userLower: (parsed.userLower || parsed.user || 'admin').toLowerCase(),
            passHash: parsed.passHash,
            plainPass: parsed.plainPass || '',
            recoveryHash: parsed.recoveryHash || ''
          }
        }
      };
      localStorage.setItem(AUTH_KEY, JSON.stringify(migrated));
      return migrated;
    }

    return {
      accounts: parsed && typeof parsed.accounts === 'object' ? parsed.accounts : {}
    };
  } catch {
    return { accounts: {} };
  }
}

function saveAuthStore(store) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(store));
}

function selectLoginRole(role) {
  if (!ROLES.includes(role)) return;
  document.getElementById('auth_role').value = role;
  document.getElementById('auth_error').classList.add('hidden');
  document.getElementById('auth_ok').classList.add('hidden');

  const adminBtn = document.getElementById('role-btn-admin');
  const workerBtn = document.getElementById('role-btn-worker');
  if (adminBtn && workerBtn) {
    adminBtn.className = role === 'Administrador' ? 'role-option-btn selected-admin' : 'role-option-btn';
    workerBtn.className = role === 'Trabajador' ? 'role-option-btn selected-worker' : 'role-option-btn';
  }

  updateAuthFormForRole();
}

function initAuth() {
  const store = loadAuthStore();
  const isLogged = sessionStorage.getItem(SESSION_LOGGED_KEY) === 'true';
  const savedRole = sessionStorage.getItem(SESSION_ROLE_KEY);
  const savedUser = sessionStorage.getItem(SESSION_USER_KEY) || '';

  if (isLogged && savedRole && ROLES.includes(savedRole) && store.accounts[savedRole]) {
    activeRole = savedRole;
    activeUser = savedUser || store.accounts[savedRole].user;
    showApp();
    return;
  }

  toggleRecovery(false);
  selectLoginRole(document.getElementById('auth_role').value || 'Administrador');
}

function updateAuthFormForRole() {
  const store = loadAuthStore();
  const selectedRole = document.getElementById('auth_role').value;
  const account = store.accounts[selectedRole];
  const hasAnyAccount = Object.keys(store.accounts).length > 0;
  const btnText = document.querySelector('#login-btn span');

  if (!account) {
    document.getElementById('login-title').textContent = `Registrar ${selectedRole}`;
    document.getElementById('login-desc').textContent = `Crea el usuario, contraseña y clave secreta de ${selectedRole}.`;
    if (btnText) btnText.textContent = `Crear y Entrar (${selectedRole})`;
    document.getElementById('recovery-setup-wrap').classList.remove('hidden');
    document.getElementById('auth_recovery').required = true;
    document.getElementById('forgot-link').classList.toggle('hidden', !hasAnyAccount);
  } else {
    document.getElementById('login-title').textContent = `Ingreso — ${selectedRole}`;
    document.getElementById('login-desc').textContent = `Escribe tu usuario y clave de ${selectedRole}.`;
    if (btnText) btnText.textContent = `Entrar como ${selectedRole}`;
    document.getElementById('recovery-setup-wrap').classList.add('hidden');
    document.getElementById('auth_recovery').required = false;
    document.getElementById('forgot-link').classList.remove('hidden');
  }
}

function toggleRecovery(show) {
  document.getElementById('auth_error').classList.add('hidden');
  document.getElementById('auth_ok').classList.add('hidden');
  document.getElementById('rec_error').classList.add('hidden');

  if (show) {
    const currentRole = document.getElementById('auth_role').value;
    if (currentRole && ROLES.includes(currentRole)) {
      document.getElementById('rec_role').value = currentRole;
    }
    document.getElementById('auth-form').classList.add('hidden');
    document.getElementById('recover-form').classList.remove('hidden');
    document.getElementById('login-title').textContent = 'Recuperar Acceso';
    document.getElementById('login-desc').textContent = 'Elige la categoría y escribe tu código secreto para crear una clave nueva.';
  } else {
    document.getElementById('recover-form').classList.add('hidden');
    document.getElementById('auth-form').classList.remove('hidden');
    updateAuthFormForRole();
  }
}

function completeLogin(role, user) {
  activeRole = role;
  activeUser = user;
  sessionStorage.setItem(SESSION_LOGGED_KEY, 'true');
  sessionStorage.setItem(SESSION_ROLE_KEY, role);
  sessionStorage.setItem(SESSION_USER_KEY, user);
  showApp();
}

function handleAuth(e) {
  e.preventDefault();
  const role = document.getElementById('auth_role').value;
  const userInput = document.getElementById('auth_user').value.trim();
  const pass = document.getElementById('auth_pass').value;
  const recovery = document.getElementById('auth_recovery').value.trim();
  const errBox = document.getElementById('auth_error');
  errBox.classList.add('hidden');

  if (!ROLES.includes(role) || !userInput || !pass) return;

  const normalizedUser = userInput.toLowerCase();
  const passHash = hashText(pass);
  const store = loadAuthStore();
  const existing = store.accounts[role];

  if (!existing) {
    if (!recovery) {
      errBox.textContent = `Escribe un número o palabra secreta para ${role}.`;
      errBox.classList.remove('hidden');
      return;
    }
    store.accounts[role] = {
      role,
      user: userInput,
      userLower: normalizedUser,
      passHash,
      plainPass: pass,
      recoveryHash: hashText(recovery.toLowerCase())
    };
    saveAuthStore(store);
    completeLogin(role, userInput);
    return;
  }

  const savedUserLower = (existing.userLower || existing.user || '').toLowerCase();
  const matchesPlain = Boolean(existing.plainPass) && pass === existing.plainPass;
  const matchesHash = passHash === existing.passHash;

  if (normalizedUser === savedUserLower && (matchesPlain || matchesHash)) {
    if (!existing.plainPass) {
      existing.plainPass = pass;
      existing.passHash = passHash;
      saveAuthStore(store);
    }
    completeLogin(role, existing.user);
  } else {
    errBox.textContent = `Usuario o contraseña incorrectos para ${role}. Si lo olvidaste, toca "¿Olvidaste tu contraseña?".`;
    errBox.classList.remove('hidden');
  }
}

function handleRecover(e) {
  e.preventDefault();
  const role = document.getElementById('rec_role').value;
  const code = document.getElementById('rec_code').value.trim().toLowerCase();
  const newUser = document.getElementById('rec_user').value.trim();
  const newPass = document.getElementById('rec_pass').value;
  const errBox = document.getElementById('rec_error');
  errBox.classList.add('hidden');

  if (!ROLES.includes(role) || !newUser || !newPass || !code) return;

  const store = loadAuthStore();
  const targetAccount = store.accounts[role] || store.accounts.Administrador || store.accounts.Trabajador;
  const codeHash = hashText(code);

  const validCode = targetAccount && targetAccount.recoveryHash && codeHash === targetAccount.recoveryHash;

  if (validCode) {
    store.accounts[role] = {
      role,
      user: newUser,
      userLower: newUser.toLowerCase(),
      passHash: hashText(newPass),
      plainPass: newPass,
      recoveryHash: targetAccount.recoveryHash
    };
    saveAuthStore(store);
    document.getElementById('recover-form').reset();
    completeLogin(role, newUser);
  } else {
    errBox.textContent = 'El código secreto no coincide.';
    errBox.classList.remove('hidden');
  }
}

function applyRolePermissions() {
  const admin = isAdmin();
  const badge = document.getElementById('active-role-badge');
  if (badge) {
    badge.textContent = `${admin ? 'Administrador' : 'Trabajador'}${activeUser ? ` · ${activeUser}` : ''}`;
    badge.className = admin ? 'role-badge' : 'role-badge worker';
  }

  document.getElementById('btn-passwords').classList.toggle('hidden', !admin);
  document.getElementById('btn-db-viewer').classList.toggle('hidden', !admin);
  document.getElementById('btn-export').classList.toggle('hidden', !admin);
  document.getElementById('btn-import').classList.toggle('hidden', !admin);

  ['fumi', 'abono', 'maleza', 'cosecha'].forEach(updateWindowDeleteButtonState);

  if (!admin) {
    closeWindow('passwords');
    closeWindow('db');
  }
}

function showApp() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-view').classList.remove('hidden');
  applyRolePermissions();
  setDefaultDates();
  ensurePickerRows();
  renderAll();
}

function logout() {
  closeAllWindows();
  sessionStorage.removeItem(SESSION_LOGGED_KEY);
  sessionStorage.removeItem(SESSION_ROLE_KEY);
  sessionStorage.removeItem(SESSION_USER_KEY);
  document.getElementById('auth_pass').value = '';
  document.getElementById('app-view').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  initAuth();
}

/* ==================== COSECHADORES: VARIAS CANTIDADES (LB), PAGO POR LIBRA Y DESCUENTO ==================== */

function createEntryChipHtml(val = '') {
  return `
    <div class="entry-chip">
      <input type="number" step="0.01" min="0" class="p_entry_lb" placeholder="Ej. 25" value="${escapeHtml(val)}" oninput="recalcPickerCardFromEl(this)" />
      <button type="button" class="danger entry-remove-btn" title="Quitar entrega" onclick="removeEntryChip(this)">✕</button>
    </div>
  `;
}

function addEntryToPicker(btn) {
  const card = btn.closest('.picker-card');
  if (!card) return;
  const entriesGrid = card.querySelector('.picker-entries-grid');
  if (!entriesGrid) return;
  const wrapper = document.createElement('div');
  wrapper.innerHTML = createEntryChipHtml('');
  const chip = wrapper.firstElementChild;
  entriesGrid.appendChild(chip);
  const input = chip.querySelector('input');
  if (input) input.focus();
  recalcPickerCard(card);
}

function removeEntryChip(btn) {
  const chip = btn.closest('.entry-chip');
  const card = btn.closest('.picker-card');
  if (!chip || !card) return;
  const entriesGrid = card.querySelector('.picker-entries-grid');
  chip.remove();
  if (entriesGrid && !entriesGrid.querySelector('.entry-chip')) {
    const wrapper = document.createElement('div');
    wrapper.innerHTML = createEntryChipHtml('');
    entriesGrid.appendChild(wrapper.firstElementChild);
  }
  recalcPickerCard(card);
}

function addPickerRow(nombre = '', entregas = [''], precioLibra = '', cancelado = '') {
  const list = document.getElementById('pickers-list');
  const card = document.createElement('div');
  card.className = 'picker-card';

  const safeEntregas = Array.isArray(entregas) && entregas.length ? entregas : [''];
  const chipsHtml = safeEntregas.map(v => createEntryChipHtml(v)).join('');

  card.innerHTML = `
    <div class="picker-top-grid">
      <label>Cosechador
        <input type="text" class="p_nombre" list="opt-personas" placeholder="Elige o escribe nombre" value="${escapeHtml(nombre)}" oninput="updatePickerSummary()" />
      </label>
      <label>Pago por libra (Bs)
        <input type="number" step="0.01" min="0" class="p_precio_lb" placeholder="Ej. 1.50" value="${escapeHtml(precioLibra)}" oninput="recalcPickerCardFromEl(this)" />
      </label>
      <label>Total a pagar (Bs)
        <input type="number" step="0.01" min="0" class="p_cancelado" placeholder="0.00" value="${escapeHtml(cancelado)}" oninput="updatePickerSummary()" />
      </label>
      <div>
        <button type="button" class="danger" onclick="removePickerRow(this)">Quitar cosechador</button>
      </div>
    </div>

    <div class="picker-entries-box">
      <div class="picker-entries-head">
        <span>Cantidades cosechadas en la jornada (lb) — agrega todas las pesadas que haga:</span>
        <button type="button" class="small-btn secondary" onclick="addEntryToPicker(this)">+ Otra cantidad (lb)</button>
      </div>
      <div class="picker-entries-grid">${chipsHtml}</div>
      <div class="picker-total-badge">Suma cosechador: <span class="p_sum_lb">0 lb</span></div>
    </div>
  `;

  list.appendChild(card);
  recalcPickerCard(card);
}

function recalcPickerCardFromEl(el) {
  const card = el.closest('.picker-card');
  if (card) recalcPickerCard(card);
}

function recalcPickerCard(card) {
  const entryInputs = Array.from(card.querySelectorAll('.p_entry_lb'));
  const totalLb = entryInputs.reduce((acc, inp) => acc + (parseFloat(inp.value) || 0), 0);
  const tarifa = parseFloat(card.querySelector('.p_precio_lb')?.value) || 0;

  const sumBadge = card.querySelector('.p_sum_lb');
  if (sumBadge) sumBadge.textContent = formatLb(totalLb);

  const totalPayInput = card.querySelector('.p_cancelado');
  if (totalPayInput) {
    totalPayInput.value = (totalLb * tarifa).toFixed(2);
  }

  updatePickerSummary();
}

function updatePickerSummary() {
  const summaryEl = document.getElementById('picker-summary');
  if (!summaryEl) return;

  const ventaTotal = parseFloat(document.getElementById('c_precio')?.value) || 0;
  const cards = Array.from(document.querySelectorAll('#pickers-list .picker-card'));

  let totalLibras = 0;
  let totalPagado = 0;
  cards.forEach(card => {
    const lbCard = Array.from(card.querySelectorAll('.p_entry_lb'))
      .reduce((acc, inp) => acc + (parseFloat(inp.value) || 0), 0);
    totalLibras += lbCard;
    totalPagado += parseFloat(card.querySelector('.p_cancelado')?.value) || 0;
  });

  const saldoNeto = ventaTotal - totalPagado;

  summaryEl.innerHTML = `
    <div class="picker-summary-item">
      <span>Total libras cosechadas</span>
      <strong>${formatLb(totalLibras)}</strong>
    </div>
    <div class="picker-summary-item">
      <span>Total pago cosechadores (descuento)</span>
      <strong>-${formatBs(totalPagado)}</strong>
    </div>
    <div class="picker-summary-item net">
      <span>Monto restante (descontando cosechadores)</span>
      <strong>${formatBs(saldoNeto)}</strong>
    </div>
  `;
}

function removePickerRow(btn) {
  const list = document.getElementById('pickers-list');
  const card = btn.closest('.picker-card');
  if (card) card.remove();
  if (!list.querySelector('.picker-card')) addPickerRow('', [''], '', '');
  updatePickerSummary();
}

function ensurePickerRows() {
  const list = document.getElementById('pickers-list');
  if (list && !list.querySelector('.picker-card')) {
    addPickerRow('', [''], '', '');
  }
  updatePickerSummary();
}

function collectPickers() {
  const cards = Array.from(document.querySelectorAll('#pickers-list .picker-card'));
  return cards
    .map(card => {
      const nombre = card.querySelector('.p_nombre')?.value.trim() || '';
      const entregas = Array.from(card.querySelectorAll('.p_entry_lb'))
        .map(inp => inp.value)
        .filter(v => v !== '' && !Number.isNaN(parseFloat(v)))
        .map(v => parseFloat(v));

      const libras = entregas.reduce((acc, n) => acc + (parseFloat(n) || 0), 0);
      const precioLbRaw = card.querySelector('.p_precio_lb')?.value;
      const canceladoRaw = card.querySelector('.p_cancelado')?.value;

      const precioLibra = precioLbRaw === '' ? 0 : (parseFloat(precioLbRaw) || 0);
      const cancelado = canceladoRaw === ''
        ? (libras * precioLibra)
        : (parseFloat(canceladoRaw) || 0);

      const cantidad = libras > 0 ? formatLb(libras) : '';
      return { nombre, entregas, libras, precioLibra, cantidad, cancelado };
    })
    .filter(p => p.nombre || p.entregas.length > 0 || p.precioLibra > 0 || p.cancelado > 0);
}

async function persistRecord(kind, item) {
  if (db) {
    await dbPutItem(kind, item);
    await reloadStateFromDB();
  } else {
    const idx = state[kind].findIndex(x => x.id === item.id);
    if (idx >= 0) state[kind][idx] = item;
    else state[kind].unshift(item);
  }
}

async function saveFumi(e) {
  e.preventDefault();
  const editId = document.getElementById('f_edit_id').value.trim();
  const item = {
    id: editId || crypto.randomUUID(),
    tipo: 'Fumigación',
    fecha: document.getElementById('f_fecha').value,
    sector: document.getElementById('f_sector').value.trim(),
    plaga: document.getElementById('f_plaga').value.trim(),
    incidencia: document.getElementById('f_incidencia').value,
    producto: document.getElementById('f_producto').value.trim(),
    dosis: document.getElementById('f_dosis').value.trim(),
    revision: document.getElementById('f_revision').value,
    obs: document.getElementById('f_obs').value.trim()
  };

  await persistRecord('fumi', item);
  resetWindowForm('fumi');
  closeWindow('fumi');
  renderAll();
}

async function saveAbono(e) {
  e.preventDefault();
  const editId = document.getElementById('a_edit_id').value.trim();
  const item = {
    id: editId || crypto.randomUUID(),
    tipo: 'Abonado',
    fecha: document.getElementById('a_fecha').value,
    sector: document.getElementById('a_sector').value.trim(),
    abonoTipo: document.getElementById('a_tipo').value.trim(),
    dosis: document.getElementById('a_dosis').value.trim(),
    metodo: document.getElementById('a_metodo').value,
    etapa: document.getElementById('a_etapa').value.trim(),
    obs: document.getElementById('a_obs').value.trim()
  };

  await persistRecord('abono', item);
  resetWindowForm('abono');
  closeWindow('abono');
  renderAll();
}

async function saveMaleza(e) {
  e.preventDefault();
  const editId = document.getElementById('m_edit_id').value.trim();
  const item = {
    id: editId || crypto.randomUUID(),
    tipo: 'Herbicida / Carpido',
    fecha: document.getElementById('m_fecha').value,
    sector: document.getElementById('m_sector').value.trim(),
    labor: document.getElementById('m_labor').value,
    maleza: document.getElementById('m_maleza').value.trim(),
    herbicida: document.getElementById('m_herbicida').value.trim(),
    responsable: document.getElementById('m_responsable').value.trim(),
    obs: document.getElementById('m_obs').value.trim()
  };

  await persistRecord('maleza', item);
  resetWindowForm('maleza');
  closeWindow('maleza');
  renderAll();
}

async function saveCosecha(e) {
  e.preventDefault();
  const editId = document.getElementById('c_edit_id').value.trim();
  const cosechadores = collectPickers();
  const totalCancelado = cosechadores.reduce((acc, p) => acc + (parseFloat(p.cancelado) || 0), 0);
  const precioVenta = parseFloat(document.getElementById('c_precio').value) || 0;
  const montoNeto = precioVenta - totalCancelado;

  const item = {
    id: editId || crypto.randomUUID(),
    tipo: 'Cosecha',
    fecha: document.getElementById('c_fecha').value,
    sector: document.getElementById('c_sector').value.trim(),
    cosechadores,
    totalCancelado,
    montoNeto,
    cantidad: document.getElementById('c_cantidad').value.trim(),
    precio: precioVenta,
    detalleVenta: document.getElementById('c_detalle_venta').value.trim(),
    obs: document.getElementById('c_obs').value.trim()
  };

  await persistRecord('cosecha', item);
  resetWindowForm('cosecha');
  closeWindow('cosecha');
  renderAll();
}

async function removeItem(kind, id) {
  if (!isAdmin()) {
    alert('Solo el Administrador puede borrar registros.');
    return;
  }
  if (db) await dbDeleteItem(kind, id);
  await reloadStateFromDB();
  if (!db) state[kind] = state[kind].filter(x => x.id !== id);
  renderAll();
}

function exportData() {
  if (!isAdmin()) {
    alert('Solo el Administrador puede exportar copias de seguridad.');
    return;
  }
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `respaldo-cultivo-${getTodayStr()}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importData(e) {
  if (!isAdmin()) {
    alert('Solo el Administrador puede importar copias de seguridad.');
    e.target.value = '';
    return;
  }
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const data = JSON.parse(reader.result);
      if (Array.isArray(data.fumi) && Array.isArray(data.abono)) {
        const nextState = {
          fumi: data.fumi,
          abono: data.abono,
          maleza: Array.isArray(data.maleza) ? data.maleza : [],
          cosecha: Array.isArray(data.cosecha) ? data.cosecha : []
        };
        if (db) {
          await dbReplaceAll(nextState);
          await reloadStateFromDB();
        } else {
          state = nextState;
        }
        renderAll();
      } else {
        alert('Archivo JSON sin formato válido.');
      }
    } catch {
      alert('No se pudo leer el archivo.');
    }
  };
  reader.readAsText(file);
  e.target.value = '';
}

/* ==================== ESTADÍSTICAS Y TABLA ==================== */

function getRegistroCancelado(x) {
  if (Array.isArray(x.cosechadores) && x.cosechadores.length) {
    return x.cosechadores.reduce((acc, p) => acc + (parseFloat(p.cancelado) || 0), 0);
  }
  return parseFloat(x.totalCancelado) || 0;
}

function getRegistroNeto(x) {
  const venta = parseFloat(x.precio) || 0;
  const pagado = getRegistroCancelado(x);
  return venta - pagado;
}

function formatCosechadores(x) {
  if (Array.isArray(x.cosechadores) && x.cosechadores.length) {
    return x.cosechadores
      .map(p => {
        const quien = p.nombre || 'Sin nombre';
        const hasMultiple = Array.isArray(p.entregas) && p.entregas.length > 1;
        const entregasDet = hasMultiple ? ` [${p.entregas.join(' + ')} lb]` : '';
        const lbNum = parseFloat(p.libras) || 0;
        const cantTxt = lbNum > 0 ? formatLb(lbNum) : (p.cantidad || '');
        const tarifaNum = parseFloat(p.precioLibra) || 0;
        const tarifaTxt = tarifaNum > 0 ? ` a ${formatBs(tarifaNum)}/lb` : '';
        const pagadoMonto = parseFloat(p.cancelado) || 0;
        const pagadoTxt = pagadoMonto > 0 ? ` = ${formatBs(pagadoMonto)}` : '';
        const detalleCant = cantTxt ? ` (${cantTxt}${entregasDet}${tarifaTxt})` : '';
        return `${quien}${detalleCant}${pagadoTxt}`;
      })
      .join(' | ');
  }
  return x.quienes || '-';
}

function renderStats() {
  const admin = isAdmin();
  const sectores = new Set([
    ...state.fumi.map(x => x.sector.toLowerCase()),
    ...state.abono.map(x => x.sector.toLowerCase()),
    ...state.maleza.map(x => x.sector.toLowerCase()),
    ...state.cosecha.map(x => x.sector.toLowerCase())
  ].filter(Boolean));

  const totalVendido = state.cosecha.reduce((acc, x) => acc + (parseFloat(x.precio) || 0), 0);
  const totalCancelado = state.cosecha.reduce((acc, x) => acc + getRegistroCancelado(x), 0);
  const totalNeto = totalVendido - totalCancelado;

  const ventaCards = admin
    ? `
      <div class="stat sale"><div class="stat-top"><strong>${formatBs(totalVendido)}</strong><span>💰</span></div><span class="stat-label">Total vendido</span></div>
      <div class="stat"><div class="stat-top"><strong>${formatBs(totalNeto)}</strong><span>📊</span></div><span class="stat-label">Neto tras descuento</span></div>
    `
    : '';

  document.getElementById('stats').innerHTML = `
    <div class="stat"><div class="stat-top"><strong>${state.fumi.length}</strong><span>🌿</span></div><span class="stat-label">Fumigaciones</span></div>
    <div class="stat"><div class="stat-top"><strong>${state.abono.length}</strong><span>🌱</span></div><span class="stat-label">Abonados</span></div>
    <div class="stat weed"><div class="stat-top"><strong>${state.maleza.length}</strong><span>🌾</span></div><span class="stat-label">Herbicidas / Carpido</span></div>
    <div class="stat"><div class="stat-top"><strong>${state.cosecha.length}</strong><span>🧺</span></div><span class="stat-label">Cosechas</span></div>
    ${ventaCards}
    <div class="stat sale"><div class="stat-top"><strong>${formatBs(totalCancelado)}</strong><span>💵</span></div><span class="stat-label">Pagado cosechadores</span></div>
    <div class="stat"><div class="stat-top"><strong>${sectores.size}</strong><span>📍</span></div><span class="stat-label">Sectores</span></div>
  `;
}

function buildRowsByTab(tab) {
  const admin = isAdmin();

  if (tab === 'fumi') {
    return state.fumi.map(x => ({
      kind: 'fumi',
      id: x.id,
      tipo: `Fumigación (${x.incidencia})`,
      fecha: x.fecha,
      sector: x.sector,
      detalle: `${x.plaga} — ${x.producto}`,
      extra: `${x.dosis}${x.revision ? ` · Próx: ${x.revision}` : ''}`,
      obs: x.obs || '-',
      canShare: Boolean(x.revision)
    }));
  }

  if (tab === 'abono') {
    return state.abono.map(x => ({
      kind: 'abono',
      id: x.id,
      tipo: `Abonado (${x.metodo})`,
      fecha: x.fecha,
      sector: x.sector,
      detalle: `${x.abonoTipo}${x.etapa ? ` · ${x.etapa}` : ''}`,
      extra: x.dosis,
      obs: x.obs || '-',
      canShare: false
    }));
  }

  if (tab === 'maleza') {
    return state.maleza.map(x => ({
      kind: 'maleza',
      id: x.id,
      tipo: `Malezas (${x.labor})`,
      fecha: x.fecha,
      sector: x.sector,
      detalle: `${x.maleza}${x.responsable ? ` · ${x.responsable}` : ''}`,
      extra: x.herbicida || 'Sin herbicida',
      obs: x.obs || '-',
      canShare: false
    }));
  }

  return state.cosecha.map(x => {
    const cancelado = getRegistroCancelado(x);
    const neto = getRegistroNeto(x);
    const cosechadoresTxt = formatCosechadores(x);
    const ventaPart = admin
      ? `Venta: ${formatBs(x.precio)} · Descuento: -${formatBs(cancelado)} · Neto: ${formatBs(neto)}`
      : `Pagado: ${formatBs(cancelado)}`;
    return {
      kind: 'cosecha',
      id: x.id,
      tipo: 'Cosecha y Venta',
      fecha: x.fecha,
      sector: x.sector,
      detalle: `Cosechadores: ${cosechadoresTxt}${x.detalleVenta ? ` · ${x.detalleVenta}` : ''}`,
      extra: `Total: ${x.cantidad} · ${ventaPart}`,
      obs: x.obs || '-',
      canShare: false
    };
  });
}

function renderActionButtons(r) {
  const editBtn = `<button type="button" class="small-btn secondary" onclick="openWindow('${escapeHtml(r.kind)}', '${escapeHtml(r.id)}')">Modificar</button>`;
  const shareBtns = r.canShare
    ? `
      <button type="button" class="small-btn ghost" onclick="sendFumiWhatsApp('${escapeHtml(r.id)}')">WhatsApp</button>
      <button type="button" class="small-btn ghost" onclick="copyFumiReminder('${escapeHtml(r.id)}')">Copiar</button>
    `
    : '';
  const deleteBtn = isAdmin()
    ? `<button type="button" class="danger" onclick="removeItem('${r.kind}', '${r.id}')">Eliminar</button>`
    : '';

  return `
    <div class="row-actions">
      ${editBtn}
      ${shareBtns}
      ${deleteBtn}
    </div>
  `;
}

function renderTable() {
  const q = (document.getElementById('filtro').value || '').toLowerCase().trim();
  const rows = buildRowsByTab(activeTab)
    .filter(r => !q || `${r.tipo} ${r.sector} ${r.detalle} ${r.extra} ${r.obs}`.toLowerCase().includes(q))
    .sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));

  const tbody = document.getElementById('tbody');
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Sin registros en esta sección.</td></tr>';
    return;
  }

  tbody.innerHTML = rows.map(r => `
    <tr>
      <td>${escapeHtml(r.tipo)}</td>
      <td>${escapeHtml(r.fecha)}</td>
      <td>${escapeHtml(r.sector)}</td>
      <td>${escapeHtml(r.detalle)}</td>
      <td>${escapeHtml(r.extra)}</td>
      <td>${escapeHtml(r.obs)}</td>
      <td>${renderActionButtons(r)}</td>
    </tr>
  `).join('');
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function renderAll() {
  renderStats();
  renderFumiAlerts();
  renderTable();
  ['fumi', 'abono', 'maleza', 'cosecha'].forEach(kind => {
    const picker = document.getElementById(`pick_${kind}`);
    const currentVal = picker ? picker.value : '';
    populateWindowRecordSelector(kind, currentVal);
  });
  if (isAdmin()) {
    const dbWin = document.getElementById('win-db');
    if (dbWin && !dbWin.classList.contains('hidden')) {
      renderDbViewer();
    }
    const passWin = document.getElementById('win-passwords');
    if (passWin && !passWin.classList.contains('hidden')) {
      renderPasswordsViewer();
    }
  }
}

function setDefaultDates() {
  const today = getTodayStr();
  const fFecha = document.getElementById('f_fecha');
  const aFecha = document.getElementById('a_fecha');
  const mFecha = document.getElementById('m_fecha');
  const cFecha = document.getElementById('c_fecha');
  if (fFecha && !fFecha.value) fFecha.value = today;
  if (aFecha && !aFecha.value) aFecha.value = today;
  if (mFecha && !mFecha.value) mFecha.value = today;
  if (cFecha && !cFecha.value) cFecha.value = today;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAllWindows();
  }
});

async function bootstrap() {
  await initDatabaseAndLoad();
  initAuth();
}

bootstrap();