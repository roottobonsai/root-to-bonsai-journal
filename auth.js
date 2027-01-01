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
    cloudMessage('Your records are still stored on this device until you back them up.');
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


// Cloud backup is deliberately manual in this first safe release.
// It does not automatically overwrite local records or silently merge devices.
async function collectLocalJournal() {
  const [trees, batches, tasks] = await Promise.all([
    all('trees'), all('batches'), all('tasks')
  ]);
  return { trees, batches, tasks };
}
async function getSignedInUser() {
  const { data, error } = await authClient.auth.getUser();
  if (error) throw error;
  if (!data.user) throw new Error('Please log in first.');
  return data.user;
}
byId('cloudBackupButton').addEventListener('click', async () => {
  const button = byId('cloudBackupButton');
  button.disabled = true;
  button.textContent = 'Backing up…';
  try {
    const user = await getSignedInUser();
    const journal = await collectLocalJournal();
    const recordCount = journal.trees.length + journal.batches.length + journal.tasks.length;
    if (!recordCount) throw new Error('There are no local records to back up yet.');
    const payload = {
      app: 'Root to Bonsai – Tree Journal',
      formatVersion: 1,
      backedUpAt: new Date().toISOString(),
      data: journal
    };
    const { error } = await authClient.from(CLOUD_TABLE).upsert({
      user_id: user.id,
      payload,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
    cloudMessage(`Cloud backup complete: ${journal.trees.length} tree(s), ${journal.batches.length} seed batch(es), and ${journal.tasks.length} task(s).`);
  } catch (error) {
    console.error(error);
    cloudMessage('Cloud backup failed: ' + error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'Back up to cloud';
  }
});
byId('cloudRestoreButton').addEventListener('click', async () => {
  const button = byId('cloudRestoreButton');
  button.disabled = true;
  button.textContent = 'Checking cloud…';
  try {
    const user = await getSignedInUser();
    const local = await collectLocalJournal();
    const localCount = local.trees.length + local.batches.length + local.tasks.length;
    if (localCount) {
      throw new Error('This device already has records. To protect them, restore is only allowed on an empty device in this first release. Your current records have not been changed.');
    }
    const { data, error } = await authClient.from(CLOUD_TABLE)
      .select('payload, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) throw error;
    if (!data?.payload?.data) throw new Error('No cloud backup was found for this account.');
    const journal = data.payload.data;
    const trees = Array.isArray(journal.trees) ? journal.trees : [];
    const batches = Array.isArray(journal.batches) ? journal.batches : [];
    const tasks = Array.isArray(journal.tasks) ? journal.tasks : [];
    if (!confirm(`Restore ${trees.length} tree(s), ${batches.length} seed batch(es), and ${tasks.length} task(s) onto this empty device?`)) return;
    for (const item of trees) { await put('trees', item); }
    for (const item of batches) { await put('batches', item); }
    for (const item of tasks) { await put('tasks', item); }
    await renderDashboard();
    cloudMessage(`Restore complete. ${trees.length} tree(s), ${batches.length} seed batch(es), and ${tasks.length} task(s) restored. Please check your records.`);
  } catch (error) {
    console.error(error);
    cloudMessage('Restore not completed: ' + error.message);
  } finally {
    button.disabled = false;
    button.textContent = 'Restore from cloud';
  }
});
