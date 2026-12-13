/* KCDA Member Database - core: Supabase client, helpers, sign-in, registration, routing. */
'use strict';

const KCDA = (() => {
  const cfg = window.KCDA_CONFIG || {};
  const sb = window.supabase.createClient(cfg.url, cfg.anonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });

  const $app = () => document.getElementById('app');
  let me = null;                     // result of whoami()
  const routes = {};                 // '/path' -> {fn, role}

  // ------------------------------------------------------------ helpers
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const dt = (ts) => ts ? new Date(ts).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  }) : '';
  const dmy = (d) => d ? d.split('-').reverse().join('-') : '';

  const STATUS = { DRAFT: 'Draft', VERIFIED: 'Saved member', DELETED: 'Deleted' };
  const STATUS_BADGE = { DRAFT: 'bg-warning text-dark', VERIFIED: 'bg-success', DELETED: 'bg-secondary' };
  const statusBadge = (s) => `<span class="badge ${STATUS_BADGE[s] || 'bg-light text-dark'}">${esc(STATUS[s] || s)}</span>`;

  function go(path) {
    if (location.hash === '#' + path) route(); else location.hash = '#' + path;
  }
  function flash(msg, kind = 'success') {
    sessionStorage.setItem('kcda-flash', JSON.stringify({ msg, kind }));
  }
  function showFlash() {
    const f = sessionStorage.getItem('kcda-flash');
    const box = document.getElementById('flash');
    box.innerHTML = '';
    if (!f) return;
    sessionStorage.removeItem('kcda-flash');
    const { msg, kind } = JSON.parse(f);
    box.innerHTML = `<div class="alert alert-${esc(kind)} alert-dismissible">${esc(msg)}
      <button type="button" class="btn-close" onclick="this.parentNode.remove()"></button></div>`;
  }
  function alertBox(msg, kind = 'danger') {
    return msg ? `<div class="alert alert-${kind}">${esc(msg)}</div>` : '';
  }
  // Supabase rpc wrapper: returns data, or throws an Error with a readable message
  async function rpc(name, args) {
    const { data, error } = await sb.rpc(name, args || {});
    if (error) throw new Error(friendly(error));
    return data;
  }
  function friendly(err) {
    const m = (err && (err.message || err.error_description)) || String(err);
    if (/Failed to fetch|NetworkError|Load failed/i.test(m))
      return 'Cannot reach the server. Check your internet connection and try again. '
           + '(If this continues, KCDA may need to restore the database in Supabase.)';
    if (/JWT expired|invalid JWT/i.test(m)) return 'Your session has expired. Please sign in again.';
    return m;
  }
  function busy(btn, on, text) {
    if (!btn) return;
    if (on) { btn.dataset.label = btn.innerHTML; btn.disabled = true; btn.innerHTML = esc(text || 'Please wait…'); }
    else { btn.disabled = false; if (btn.dataset.label) btn.innerHTML = btn.dataset.label; }
  }
  const scripts = {};
  function loadScript(url) {
    if (!scripts[url]) scripts[url] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = url; s.onload = res; s.onerror = () => rej(new Error('Could not load ' + url));
      document.head.appendChild(s);
    });
    return scripts[url];
  }
  const loadXlsx = () => loadScript('https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js');
  const loadZip = () => loadScript('https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js');

  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }
  // "Search" text safe for a PostgREST or() filter
  const cleanQ = (q) => (q || '').replace(/[,()%*\\:"]/g, ' ').trim();

  function pager(total, page, size, onGo) {
    const pages = Math.max(1, Math.ceil(total / size));
    const id = 'pg' + Math.random().toString(36).slice(2);
    setTimeout(() => {
      const el = document.getElementById(id);
      if (el) el.querySelectorAll('button[data-p]').forEach((b) => b.onclick = () => onGo(+b.dataset.p));
    });
    return `<div id="${id}" class="d-flex align-items-center gap-2 mt-2 small">
      <span class="text-muted">${total} record(s)</span>
      ${pages > 1 ? `<button class="btn btn-sm btn-outline-secondary" data-p="${page - 1}" ${page <= 1 ? 'disabled' : ''}>‹ Previous</button>
      <span>Page ${page} of ${pages}</span>
      <button class="btn btn-sm btn-outline-secondary" data-p="${page + 1}" ${page >= pages ? 'disabled' : ''}>Next ›</button>` : ''}
    </div>`;
  }

  // ------------------------------------------------------------ nav
  function renderNav() {
    const links = document.getElementById('navLinks');
    const user = document.getElementById('navUser');
    const items = !me || me.status !== 'ACTIVE' ? [] : me.role === 'ADMIN'
      ? [['#/a', 'Districts'], ['#/a/approvals', 'Approvals'], ['#/a/members', 'Members'], ['#/a/logs', 'Logs'], ['#/a/admins', 'KCDA admins']]
      : [['#/d', 'Home'], ['#/d/members', 'My list'], ['#/d/new', 'Add member'], ['#/d/import', 'Import']];
    links.innerHTML = items.map(([h, t]) =>
      `<li class="nav-item"><a class="nav-link${location.hash === h ? ' active' : ''}" href="${h}">${esc(t)}</a></li>`).join('');
    user.innerHTML = me ? `<span class="navbar-text small text-white-50">${esc(me.role === 'ADMIN' ? me.full_name : me.district_name)}</span>
      <a class="btn btn-sm btn-outline-light" href="#/password">Change password</a>
      <button class="btn btn-sm btn-light" id="signOut">Sign out</button>` : '';
    const so = document.getElementById('signOut');
    if (so) so.onclick = signOut;
  }

  async function signOut() {
    await sb.auth.signOut();
    me = null;
    go('/login');
  }

  async function loadMe() {
    me = await rpc('whoami');
    return me;
  }

  // ------------------------------------------------------------ public pages
  function viewLogin() {
    $app().innerHTML = `
    <div class="card auth-card"><div class="card-body p-4">
      <h1 class="h4 page-title mb-3">Sign in</h1>
      <div id="loginMsg"></div>
      <form id="loginForm" novalidate>
        <div class="mb-3"><label class="form-label" for="email">Email ID</label>
          <input class="form-control" type="email" id="email" autocomplete="username" required></div>
        <div class="mb-3"><label class="form-label" for="password">Password</label>
          <input class="form-control" type="password" id="password" autocomplete="current-password" required></div>
        <button class="btn btn-primary w-100" id="loginBtn">Sign in</button>
      </form>
      <hr>
      <p class="small mb-1">New district association or KCDA office-bearer? <a href="#/register">Register here</a>.</p>
      <p class="small text-muted mb-0">Forgot your password? Contact the KCDA office: a KCDA admin will give you a temporary password.</p>
    </div></div>`;
    document.getElementById('loginForm').onsubmit = async (e) => {
      e.preventDefault();
      const btn = document.getElementById('loginBtn');
      const msg = document.getElementById('loginMsg');
      msg.innerHTML = '';
      busy(btn, true, 'Signing in…');
      try {
        const { error } = await sb.auth.signInWithPassword({
          email: document.getElementById('email').value.trim(),
          password: document.getElementById('password').value
        });
        if (error) throw new Error(/invalid login/i.test(error.message) ? 'Wrong email ID or password.' : friendly(error));
        await loadMe();
        const block = statusBlock(me);
        if (block) { await sb.auth.signOut(); me = null; throw new Error(block); }
        go('/');
      } catch (err) {
        msg.innerHTML = alertBox(err.message);
      } finally { busy(btn, false); }
    };
  }

  function statusBlock(p) {
    if (!p) return 'This login has no KCDA account. Please register first.';
    if (p.status === 'PENDING') return 'Your registration is waiting for approval by KCDA. You can sign in after the State Secretary approves it.';
    if (p.status === 'REJECTED') return 'Your registration was not approved. Please contact the KCDA office.';
    if (p.status === 'DISABLED') return 'This login has been disabled by KCDA. Please contact the KCDA office.';
    return null;
  }

  async function viewRegister() {
    $app().innerHTML = '<p class="text-muted">Loading…</p>';
    let districts = [];
    try { districts = await rpc('registration_districts'); } catch (err) {
      $app().innerHTML = alertBox(err.message); return;
    }
    $app().innerHTML = `
    <div class="card auth-card" style="max-width:640px"><div class="card-body p-4">
      <h1 class="h4 page-title mb-1">Register</h1>
      <p class="small text-muted">Each district association has one login. KCDA checks every registration before it can be used.</p>
      <div id="regMsg"></div>
      <form id="regForm" novalidate>
        <div class="mb-3">
          <div class="form-check form-check-inline"><input class="form-check-input" type="radio" name="atype" id="atD" value="DISTRICT" checked>
            <label class="form-check-label" for="atD">District association</label></div>
          <div class="form-check form-check-inline"><input class="form-check-input" type="radio" name="atype" id="atA" value="ADMIN">
            <label class="form-check-label" for="atA">KCDA office-bearer</label></div>
        </div>
        <div class="row">
          <div class="col-md-6 mb-3" id="distBox"><label class="form-label req" for="district">District</label>
            <select class="form-select" id="district"><option value="">Choose…</option>
              ${districts.map((d) => `<option value="${d.id}" ${d.taken ? 'disabled' : ''}>${esc(d.name)}${d.taken ? ' (login exists)' : ''}</option>`).join('')}
            </select></div>
          <div class="col-md-6 mb-3" id="desgDBox"><label class="form-label" for="desgD">Your designation</label>
            <input class="form-control" id="desgD" maxlength="60" placeholder="e.g. District Secretary"></div>
          <div class="col-md-6 mb-3 hidden" id="desgABox"><label class="form-label req" for="desgA">Designation in KCDA</label>
            <select class="form-select" id="desgA">${['State Secretary', 'President', 'Treasurer', 'Other office-bearer'].map((x) => `<option>${x}</option>`).join('')}</select></div>
          <div class="col-md-6 mb-3"><label class="form-label req" for="fullName">Your name</label>
            <input class="form-control" id="fullName" maxlength="100"></div>
          <div class="col-md-6 mb-3"><label class="form-label req" for="phone">Mobile number</label>
            <input class="form-control" id="phone" maxlength="15" inputmode="tel"></div>
          <div class="col-md-12 mb-3"><label class="form-label req" for="remail">Email ID (used to sign in)</label>
            <input class="form-control" type="email" id="remail" autocomplete="username"></div>
          <div class="col-md-6 mb-3"><label class="form-label req" for="pw1">Password</label>
            <input class="form-control" type="password" id="pw1" autocomplete="new-password">
            <div class="form-text">At least 8 characters, with letters and digits.</div></div>
          <div class="col-md-6 mb-3"><label class="form-label req" for="pw2">Password again</label>
            <input class="form-control" type="password" id="pw2" autocomplete="new-password"></div>
        </div>
        <button class="btn btn-primary" id="regBtn">Register</button>
        <a class="btn btn-link" href="#/login">Back to sign in</a>
      </form>
    </div></div>`;
    const setType = () => {
      const admin = document.getElementById('atA').checked;
      document.getElementById('distBox').classList.toggle('hidden', admin);
      document.getElementById('desgDBox').classList.toggle('hidden', admin);
      document.getElementById('desgABox').classList.toggle('hidden', !admin);
    };
    document.getElementById('atD').onchange = setType;
    document.getElementById('atA').onchange = setType;
    document.getElementById('regForm').onsubmit = async (e) => {
      e.preventDefault();
      const v = (id) => document.getElementById(id).value.trim();
      const admin = document.getElementById('atA').checked;
      const msg = document.getElementById('regMsg');
      const problems = [];
      if (!admin && !v('district')) problems.push('Choose your district.');
      if (!v('fullName')) problems.push('Enter your name.');
      if (!/^[0-9+ -]{10,15}$/.test(v('phone'))) problems.push('Enter a valid mobile number.');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v('remail'))) problems.push('Enter a valid email ID.');
      const pw = document.getElementById('pw1').value;
      if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) problems.push('The password needs at least 8 characters, with letters and digits.');
      if (pw !== document.getElementById('pw2').value) problems.push('The two passwords are not the same.');
      if (problems.length) { msg.innerHTML = `<div class="alert alert-danger"><ul class="mb-0">${problems.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>`; return; }
      const btn = document.getElementById('regBtn');
      busy(btn, true, 'Registering…');
      try {
        const { data, error } = await sb.auth.signUp({
          email: v('remail'), password: pw,
          options: { data: {
            account_type: admin ? 'ADMIN' : 'DISTRICT',
            district_id: admin ? '' : v('district'),
            designation: admin ? v('desgA') : v('desgD'),
            full_name: v('fullName'), phone: v('phone')
          } }
        });
        if (error) {
          if (/already registered|already exists/i.test(error.message)) throw new Error('This email ID is already registered. Sign in, or contact KCDA.');
          if (/database error/i.test(error.message)) throw new Error('Registration could not be saved. Check the district and try again.');
          throw new Error(friendly(error));
        }
        // Supabase returns a user with no identities when the email is already in use
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
          throw new Error('This email ID is already registered. Sign in, or contact KCDA.');
        const needsEmail = !data.session;
        if (data.session) await sb.auth.signOut();
        sessionStorage.setItem('kcda-reg', needsEmail ? 'email' : 'ok');
        go('/registered');
      } catch (err) {
        msg.innerHTML = alertBox(err.message);
      } finally { busy(btn, false); }
    };
  }

  function viewRegistered() {
    const email = sessionStorage.getItem('kcda-reg') === 'email';
    $app().innerHTML = `
    <div class="card auth-card"><div class="card-body p-4">
      <h1 class="h4 page-title">Registration received</h1>
      ${email ? '<p>Please open the confirmation email we sent and click the link in it.</p>' : ''}
      <p>KCDA will check your details, usually by phone, and approve your login. After that you can sign in.</p>
      <a class="btn btn-primary" href="#/login">Back to sign in</a>
    </div></div>`;
  }

  function viewPassword() {
    const forced = me && me.must_change_password;
    $app().innerHTML = `
    <div class="card auth-card"><div class="card-body p-4">
      <h1 class="h4 page-title">Change password</h1>
      ${forced ? '<div class="alert alert-warning">You signed in with a temporary password. Please choose your own password now.</div>' : ''}
      <div id="pwMsg"></div>
      <form id="pwForm" novalidate>
        <div class="mb-3"><label class="form-label" for="np1">New password</label>
          <input class="form-control" type="password" id="np1" autocomplete="new-password">
          <div class="form-text">At least 8 characters, with letters and digits.</div></div>
        <div class="mb-3"><label class="form-label" for="np2">New password again</label>
          <input class="form-control" type="password" id="np2" autocomplete="new-password"></div>
        <button class="btn btn-primary" id="pwBtn">Change password</button>
        ${forced ? '' : '<a class="btn btn-link" href="#/">Cancel</a>'}
      </form>
    </div></div>`;
    document.getElementById('pwForm').onsubmit = async (e) => {
      e.preventDefault();
      const msg = document.getElementById('pwMsg');
      const pw = document.getElementById('np1').value;
      if (pw.length < 8 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) { msg.innerHTML = alertBox('The password needs at least 8 characters, with letters and digits.'); return; }
      if (pw !== document.getElementById('np2').value) { msg.innerHTML = alertBox('The two passwords are not the same.'); return; }
      const btn = document.getElementById('pwBtn');
      busy(btn, true);
      try {
        const { error } = await sb.auth.updateUser({ password: pw });
        if (error) throw new Error(/different from the old/i.test(error.message) ? 'Choose a password different from the old one.' : friendly(error));
        await rpc('password_changed');
        me.must_change_password = false;
        flash('Your password has been changed.');
        go('/');
      } catch (err) { msg.innerHTML = alertBox(err.message); } finally { busy(btn, false); }
    };
  }

  // ------------------------------------------------------------ router
  function on(path, fn, role) { routes[path] = { fn, role }; }

  on('/login', viewLogin, 'public');
  on('/register', viewRegister, 'public');
  on('/registered', viewRegistered, 'public');
  on('/password', viewPassword, 'any');

  async function route() {
    const hash = location.hash.replace(/^#/, '') || '/';
    const [path, query] = hash.split('?');
    const params = new URLSearchParams(query || '');
    document.getElementById('navMenu').classList.remove('show');
    window.scrollTo(0, 0);
    try {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) {
        me = null;
        renderNav();
        const r = routes[path];
        if (r && r.role === 'public') { showFlash(); return r.fn(params); }
        return go('/login');
      }
      if (!me) await loadMe();
      const block = statusBlock(me);
      if (block) { await sb.auth.signOut(); me = null; flash(block, 'warning'); return go('/login'); }
      renderNav();
      showFlash();
      if (me.must_change_password && path !== '/password') return go('/password');
      const home = me.role === 'ADMIN' ? '/a' : '/d';
      if (path === '/' || routes[path]?.role === 'public') return go(home);
      // match exact or with an id: /d/edit/12
      let r = routes[path], arg = null;
      if (!r) {
        const i = path.lastIndexOf('/');
        r = routes[path.slice(0, i) + '/:id'];
        arg = path.slice(i + 1);
      }
      if (!r) return go(home);
      if (r.role !== 'any' && r.role !== me.role) return go(home);
      await r.fn(arg, params);
    } catch (err) {
      $app().innerHTML = alertBox(friendly(err));
    }
  }

  function start() {
    if (!cfg.url || /YOUR-PROJECT/.test(cfg.url)) {
      $app().innerHTML = alertBox('The website is not connected to the database yet (config.js).', 'warning');
      return;
    }
    document.getElementById('navToggle').onclick = () => document.getElementById('navMenu').classList.toggle('show');
    window.addEventListener('hashchange', route);
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') me = null; });
    route();
  }

  return {
    sb, esc, dt, dmy, go, flash, alertBox, rpc, friendly, busy, loadXlsx, loadZip, download, cleanQ,
    pager, statusBadge, STATUS, on, start, route,
    get me() { return me; }, reloadMe: loadMe, $app
  };
})();
