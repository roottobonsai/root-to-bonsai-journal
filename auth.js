/* Supabase email/password authentication for Root to Bonsai.
   The publishable key is designed for browser use. Never put a secret/service-role key here. */
const SUPABASE_URL = 'https://epckzjifcvyduxajkxbc.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_3K1NmK0oMFi97sJOgIzaEA_qO_w0cDp';

const authClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const byId = id => document.getElementById(id);
const accountModal = byId('accountModal');
function showAccount() { accountModal.classList.add('open'); accountModal.setAttribute('aria-hidden','false'); }
function hideAccount() { accountModal.classList.remove('open'); accountModal.setAttribute('aria-hidden','true'); }
byId('accountButton').addEventListener('click', showAccount);
byId('closeAccount').addEventListener('click', hideAccount);
accountModal.addEventListener('click', e => { if (e.target === accountModal) hideAccount(); });
function message(text) { byId('accountStatus').textContent = text; }
function cloudMessage(text) { byId('cloudStatus').textContent = text; }
const CLOUD_TABLE = 'user_journals';

// Shared helpers used by both manual backup/restore and automatic sync.
async function getSignedInUser() {
  const { data, error } = await authClient.auth.getSession();
  if (error) throw error;
  if (!data?.session?.user) throw new Error('Please log in before syncing.');
  return data.session.user;
}
async function collectLocalJournal() {
  if (window.journalReady) await window.journalReady;
  if (!db) throw new Error('The on-device journal is not ready yet.');
  const readStore = store => new Promise((resolve, reject) => {
    const request = db.transaction(store, 'readonly').objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Could not read ' + store + '.'));
  });
  const [trees, batches, tasks] = await Promise.all([readStore('trees'), readStore('batches'), readStore('tasks')]);
  return { trees, batches, tasks };
}
function emailValue() { return byId('authEmail').value.trim(); }
function passwordValue() { return byId('authPassword').value; }
function setBusy(button, busy, label) { button.disabled = busy; if (busy) button.dataset.oldLabel = button.textContent; button.textContent = busy ? label : (button.dataset.oldLabel || button.textContent); }
async function refreshAccount() {
  const { data: { session }, error } = await authClient.auth.getSession();
  if (error) message('Could not check login status: ' + error.message);
  const signedIn = !!session?.user;
  byId('authFormArea').hidden = signedIn;
  byId('signedInArea').hidden = !signedIn;
  if (signedIn) {
    byId('signedInEmail').textContent = 'Logged in as ' + (session.user.email || 'your account');
    message('Your account is active. Your existing tree records are still stored on this device.');
    byId('accountButton').textContent = 'My account';
    cloudMessage('Automatic sync is enabled when you are online. Changes are saved on this device first.');
  } else {
    message('Sign in or create an account. Your tree records remain safely stored on this device for now.');
    byId('accountButton').textContent = 'Account';
    cloudMessage('Log in to back up or restore your journal.');
  }
}
byId('signUpButton').addEventListener('click', async () => {
  const email = emailValue(), password = passwordValue();
  if (!email || !password) return message('Please enter your email address and a password.');
  if (password.length < 8) return message('Please use a password with at least 8 characters.');
  const button = byId('signUpButton'); setBusy(button,true,'Creating…');
  try {
    const { data, error } = await authClient.auth.signUp({ email, password, options: { emailRedirectTo: window.location.origin + window.location.pathname } });
    if (error) throw error;
    if (data.session) message('Your account has been created and you are logged in.');
    else message('Account request received. Check your email and tap the confirmation link to activate your account.');
    await refreshAccount();
  } catch (e) { message('Could not create account: ' + e.message); }
  finally { setBusy(button,false,'Create account'); }
});
byId('signInButton').addEventListener('click', async () => {
  const email = emailValue(), password = passwordValue();
  if (!email || !password) return message('Please enter your email address and password.');
  const button = byId('signInButton'); setBusy(button,true,'Logging in…');
  try {
    const { error } = await authClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    await refreshAccount();
  } catch (e) { message('Could not log in: ' + e.message); }
  finally { setBusy(button,false,'Log in'); }
});
byId('resetPasswordButton').addEventListener('click', async () => {
  const email = emailValue();
  if (!email) return message('Enter your email address first, then tap Forgot password.');
  try {
    const { error } = await authClient.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname });
    if (error) throw error;
    message('If that email belongs to an account, a password reset link will be sent. Check your inbox.');
  } catch (e) { message('Could not send reset email: ' + e.message); }
});
byId('signOutButton').addEventListener('click', async () => {
  const { error } = await authClient.auth.signOut();
  if (error) return message('Could not log out: ' + error.message);
  await refreshAccount();
});
authClient.auth.onAuthStateChange(() => { refreshAccount(); });
refreshAccount();



// Root to Bonsai v0.4: guarded automatic snapshot synchronisation.
// This remains a single-user, multi-device journal. It uses optimistic conflict
// detection: a device never overwrites a cloud snapshot it has not seen.
const SYNC_META_KEY = 'rtb-sync-meta-v1';
let syncTimer = null;
let syncRunning = false;
let syncAgain = false;
let localDirty = false;
let lastCloudAt = null;
let lastLocalChangeAt = 0;
let firstSyncReady = false;

function readSyncMeta() {
  try { return JSON.parse(localStorage.getItem(SYNC_META_KEY) || '{}'); }
  catch { return {}; }
}
function writeSyncMeta(meta) {
  localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
}
function setSyncState(label) {
  const el = byId('syncState');
  if (el) el.textContent = label;
}
async function readJournal() {
  return await collectLocalJournal();
}
async function replaceLocalJournal(journal) {
  // Called only after a remote version is confirmed safe to apply.
  const stores = ['trees', 'batches', 'tasks'];
  await new Promise((resolve, reject) => {
    const tx = db.transaction(stores, 'readwrite');
    for (const store of stores) tx.objectStore(store).clear();
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Could not prepare local restore.'));
  });
  for (const item of (journal.trees || [])) await put('trees', item);
  for (const item of (journal.batches || [])) await put('batches', item);
  for (const item of (journal.tasks || [])) await put('tasks', item);
}
async function fetchCloudSnapshot(user) {
  const { data, error } = await authClient.from(CLOUD_TABLE)
    .select('payload, updated_at').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  return data || null;
}
async function uploadCloudSnapshot(user, journal, expectedCloudAt) {
  // Re-read immediately before upload. If another device changed the cloud
  // since this device last saw it, refuse to overwrite.
  const current = await fetchCloudSnapshot(user);
  const currentAt = current?.updated_at || null;
  if (currentAt !== expectedCloudAt) {
    const conflict = new Error('Another device has updated the cloud journal. This device has not overwritten it. Use “Check cloud” to review and load the newer version before making more changes.');
    conflict.code = 'RTB_CONFLICT';
    throw conflict;
  }
  const payload = {
    app: 'Root to Bonsai – Tree Journal',
    formatVersion: 1,
    backedUpAt: new Date().toISOString(),
    data: journal
  };
  const { data, error } = await authClient.from(CLOUD_TABLE).upsert({
    user_id: user.id,
    payload,
    updated_at: new Date().toISOString()
  }, { onConflict: 'user_id' }).select('updated_at').single();
  if (error) throw error;
  return data.updated_at;
}
async function syncOnce() {
  if (window.journalReady) await window.journalReady;
  if (!navigator.onLine) { setSyncState('● Offline · saved on device'); return; }
  const user = await getSignedInUser();
  const cloud = await fetchCloudSnapshot(user);
  const cloudAt = cloud?.updated_at || null;
  const meta = readSyncMeta();
  if (meta.pending === true) localDirty = true;

  // New device / first run: never guess whether local or cloud should win.
  if (!firstSyncReady) {
    if (!meta.initialized) {
      if (cloud && localDirty) {
        setSyncState('● Choose sync direction in Account');
        cloudMessage('A cloud journal exists and this device has local changes. To protect both, use “Check cloud” in Account before syncing.');
        return;
      }
      if (cloud && !localDirty) {
        const local = await readJournal();
        const localCount = local.trees.length + local.batches.length + local.tasks.length;
        if (localCount > 0) {
          setSyncState('● Check cloud before syncing');
          cloudMessage('This device already has local records. To protect them, automatic sync is paused until you use “Check cloud” and confirm which copy to keep.');
          return;
        }
        const journal = cloud.payload?.data;
        if (!journal) throw new Error('The cloud backup format could not be read.');
        await replaceLocalJournal(journal);
        lastCloudAt = cloudAt;
        writeSyncMeta({ initialized: true, lastCloudAt, pending: false });
        firstSyncReady = true;
        localDirty = false;
        await refreshJournalViews();
        setSyncState('● Synced');
        cloudMessage('Cloud journal loaded on this device.');
        return;
      }
      // No cloud row yet: create the first snapshot from the local device.
      lastCloudAt = null;
      firstSyncReady = true;
      await pushLocalSnapshot(user, null);
      return;
    }
    lastCloudAt = meta.lastCloudAt || null;
    firstSyncReady = true;
  }

  if (localDirty) {
    const newAt = await uploadCloudSnapshot(user, await readJournal(), lastCloudAt);
    lastCloudAt = newAt;
    localDirty = false;
    writeSyncMeta({ initialized: true, lastCloudAt, pending: false });
    setSyncState('● Synced');
    cloudMessage('All changes are synced to your cloud journal.');
    return;
  }

  if (cloudAt && cloudAt !== lastCloudAt) {
    const journal = cloud.payload?.data;
    if (!journal) throw new Error('The cloud backup format could not be read.');
    await replaceLocalJournal(journal);
    lastCloudAt = cloudAt;
    writeSyncMeta({ initialized: true, lastCloudAt, pending: false });
    await refreshJournalViews();
  }
  setSyncState(cloudAt ? '● Synced' : '● Saved on device');
}
async function pushLocalSnapshot(user, expectedAt) {
  const newAt = await uploadCloudSnapshot(user, await readJournal(), expectedAt);
  lastCloudAt = newAt;
  localDirty = false;
  writeSyncMeta({ initialized: true, lastCloudAt, pending: false });
  setSyncState('● Synced');
  cloudMessage('Cloud sync complete. Your trees, photos, propagation batches and planner tasks are included.');
}
async function refreshJournalViews() {
  await renderDashboard();
  if (typeof activeTree !== 'undefined' && activeTree !== null) {
    const trees = await all('trees');
    if (trees.some(t => t.id === activeTree)) await openProfile(activeTree);
  }
  const active = document.querySelector('.view.active')?.id;
  if (active === 'trees') await renderTrees();
  if (active === 'propagation') await renderBatches();
  if (active === 'planner') await renderTasks();
}
async function runSync() {
  if (syncRunning) { syncAgain = true; return; }
  syncRunning = true;
  try {
    do {
      syncAgain = false;
      await syncOnce();
    } while (syncAgain);
  } catch (error) {
    console.error('Root to Bonsai sync:', error);
    if (error.code === 'RTB_CONFLICT') {
      setSyncState('● Sync needs attention');
      cloudMessage(error.message);
    } else {
      setSyncState(navigator.onLine ? '● Sync pending' : '● Offline · saved on device');
      cloudMessage('Sync pending: ' + error.message);
    }
  } finally {
    syncRunning = false;
  }
}
function scheduleSync() {
  localDirty = true;
  lastLocalChangeAt = Date.now();
  const meta = readSyncMeta();
  writeSyncMeta({ ...meta, pending: true });
  setSyncState(navigator.onLine ? '● Changes waiting to sync' : '● Offline · saved on device');
  if (!navigator.onLine) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(runSync, 1400);
}
window.addEventListener('rtb-journal-changed', scheduleSync);
window.addEventListener('online', () => {
  setSyncState('● Online · checking cloud…');
  setTimeout(runSync, 700);
});
window.addEventListener('offline', () => setSyncState('● Offline · saved on device'));
// Check for changes made on another device when this app is reopened or resumed.
window.addEventListener('focus', () => { if (navigator.onLine) runSync(); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && navigator.onLine) runSync();
});
// A light polling check keeps two open devices reasonably up to date.
setInterval(() => {
  if (navigator.onLine && document.visibilityState === 'visible') runSync();
}, 20000);

async function manualCheckCloud() {
  if (!navigator.onLine) { cloudMessage('You are offline. Your records remain saved on this device.'); return; }
  const user = await getSignedInUser();
  const cloud = await fetchCloudSnapshot(user);
  if (!cloud) {
    if (!confirm('No cloud journal exists yet. Upload this device’s journal to create it?')) return;
    firstSyncReady = true;
    await pushLocalSnapshot(user, null);
    return;
  }
  if (localDirty) {
    if (!confirm('This device has unsynced changes. The cloud also has a saved journal. Download a local JSON backup before choosing which version to keep. No data will be overwritten now.')) return;
    cloudMessage('No changes were overwritten. Export a local backup, then choose which device should supply the latest journal.');
    return;
  }
  if (!confirm('Load the latest cloud journal onto this device? This replaces the current local copy with the cloud snapshot.')) return;
  await replaceLocalJournal(cloud.payload.data);
  lastCloudAt = cloud.updated_at;
  firstSyncReady = true;
  localDirty = false;
  writeSyncMeta({ initialized: true, lastCloudAt, pending: false });
  await refreshJournalViews();
  setSyncState('● Synced');
  cloudMessage('Latest cloud journal loaded successfully.');
}
byId('cloudBackupButton').textContent = 'Sync now';
byId('cloudBackupButton').addEventListener('click', async () => {
  const button = byId('cloudBackupButton');
  button.disabled = true;
  try {
    if (!firstSyncReady && !readSyncMeta().initialized) {
      const user = await getSignedInUser();
      const cloud = await fetchCloudSnapshot(user);
      if (cloud && !localDirty) {
        await manualCheckCloud();
      } else if (cloud && localDirty) {
        await manualCheckCloud();
      } else {
        firstSyncReady = true;
        await pushLocalSnapshot(user, null);
      }
    } else {
      await runSync();
    }
  } catch (error) {
    cloudMessage('Sync failed: ' + error.message);
  } finally { button.disabled = false; }
});
byId('cloudRestoreButton').textContent = 'Check cloud';
byId('cloudRestoreButton').addEventListener('click', async () => {
  const button = byId('cloudRestoreButton');
  button.disabled = true;
  try { await manualCheckCloud(); }
  catch (error) { cloudMessage('Cloud check failed: ' + error.message); }
  finally { button.disabled = false; }
});

// Login state: start syncing after authentication is established.
authClient.auth.onAuthStateChange((event, session) => {
  if (session?.user) {
    setTimeout(() => runSync(), 500);
  } else {
    firstSyncReady = false;
    localDirty = false;
    setSyncState('● Saved on device');
  }
});
setTimeout(async () => {
  try {
    if (window.journalReady) await window.journalReady;
    const { data } = await authClient.auth.getSession();
    if (data?.session?.user) runSync();
  } catch (error) {
    console.error('Root to Bonsai startup sync:', error);
  }
}, 900);
