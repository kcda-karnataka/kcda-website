/* KCDA Member Database - KCDA (admin) pages. */
'use strict';

(() => {
  const { sb, esc, dt, dmy, rpc, go, flash, alertBox, busy, pager, statusBadge, cleanQ, on, STATUS } = KCDA;
  const PAGE = 25;

  async function showTempPassword(userId, email) {
    if (!confirm(`Reset the password of ${email}? A temporary password will be shown once.`)) return;
    const res = await rpc('admin_reset_password', { p_user: userId });
    if (!res.ok) { alert(res.message); return; }
    KCDA.$app().insertAdjacentHTML('afterbegin', `<div class="alert alert-warning">
      Temporary password for <b>${esc(res.email)}</b>: <span class="pw-box">${esc(res.password)}</span><br>
      <span class="small">Give it to them by phone. They must choose their own password when they sign in. It is not shown again.</span></div>`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function decide(userId, action, label) {
    if (!confirm(`${label}?`)) return false;
    const res = await rpc('decide_account', { p_user: userId, p_action: action });
    flash(res.message, res.ok ? 'success' : 'danger');
    return true;
  }

  // ------------------------------------------------------------ districts dashboard
  on('/a', async () => {
    const rows = await rpc('admin_summary');
    const t = rows.reduce((a, r) => ({ d: a.d + r.drafts, s: a.s + r.saved, x: a.x + r.deleted, p: a.p + r.pending }), { d: 0, s: 0, x: 0, p: 0 });
    KCDA.$app().innerHTML = `
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      <h1 class="h4 page-title mb-0">Districts</h1>
      ${t.p ? `<a class="btn btn-sm btn-warning" href="#/a/approvals">${t.p} registration(s) waiting for approval</a>` : ''}
      <button class="btn btn-sm btn-outline-primary ms-auto" id="expAll">Export all members to Excel</button>
    </div>
    <div class="row g-3 mb-3">
      <div class="col-6 col-md-3"><div class="card"><div class="card-body"><div class="small text-muted">Saved members</div><div class="stat">${t.s}</div></div></div></div>
      <div class="col-6 col-md-3"><div class="card"><div class="card-body"><div class="small text-muted">Drafts with districts</div><div class="stat">${t.d}</div></div></div></div>
      <div class="col-6 col-md-3"><div class="card"><div class="card-body"><div class="small text-muted">Districts with a login</div><div class="stat">${rows.filter((r) => r.login_status === 'ACTIVE').length} / ${rows.length}</div></div></div></div>
      <div class="col-6 col-md-3"><div class="card"><div class="card-body"><div class="small text-muted">Windows open now</div><div class="stat">${rows.filter((r) => r.window_open).length}</div></div></div></div>
    </div>
    <div class="card"><div class="card-body p-0 table-responsive">
      <table class="table table-sm mb-0">
        <thead class="table-light"><tr><th>District</th><th>Login</th><th class="text-end">Drafts</th><th class="text-end">Saved</th>
          <th class="text-end">Deleted</th><th>Update window</th><th></th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><a href="#/a/members?d=${r.id}">${esc(r.name)}</a></td>
          <td class="small">${r.login_email ? `${esc(r.login_email)}${r.login_status !== 'ACTIVE' ? ' <span class="badge bg-secondary">Disabled</span>' : ''}`
              : '<span class="text-muted">No login yet</span>'}${r.pending ? ` <a class="badge bg-warning text-dark" href="#/a/approvals">${r.pending} pending</a>` : ''}</td>
          <td class="text-end">${r.drafts}</td><td class="text-end">${r.saved}</td><td class="text-end">${r.deleted}</td>
          <td>${r.window_open ? '<span class="badge bg-success">Open</span>' : '<span class="badge bg-secondary">Closed</span>'}
              <span class="small text-muted">${r.window_changed_at ? esc(dt(r.window_changed_at)) : ''}</span></td>
          <td class="text-end text-nowrap">
            <button class="btn btn-sm ${r.window_open ? 'btn-outline-danger' : 'btn-outline-success'}" data-win="${r.id}" data-open="${r.window_open ? 0 : 1}" data-name="${esc(r.name)}">
              ${r.window_open ? 'Close window' : 'Open window'}</button>
            ${r.login_user ? `<button class="btn btn-sm btn-outline-secondary" data-reset="${r.login_user}" data-email="${esc(r.login_email)}">Reset password</button>` : ''}
          </td></tr>`).join('')}
        </tbody>
        <tfoot class="table-light"><tr><th>Total</th><th></th><th class="text-end">${t.d}</th><th class="text-end">${t.s}</th><th class="text-end">${t.x}</th><th colspan="2"></th></tr></tfoot>
      </table></div></div>
    <p class="small text-muted mt-2">Open a district's window to let it view, edit and delete its saved members. It stays open until you close it.</p>`;

    KCDA.$app().querySelectorAll('[data-win]').forEach((b) => b.onclick = async () => {
      const open = b.dataset.open === '1';
      if (!confirm(`${open ? 'Open' : 'Close'} the update window for ${b.dataset.name}?`)) return;
      busy(b, true);
      const res = await rpc('set_window', { p_district: +b.dataset.win, p_open: open });
      flash(res.message, res.ok ? 'success' : 'danger');
      KCDA.route();
    });
    KCDA.$app().querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => showTempPassword(b.dataset.reset, b.dataset.email).catch((e) => alert(e.message)));
    document.getElementById('expAll').onclick = (e) => exportExcel(e.target, null, 'ACTIVE');
  }, 'ADMIN');

  // ------------------------------------------------------------ approvals / accounts
  on('/a/approvals', async () => {
    const { data, error } = await sb.from('profiles').select('*, districts(name)').order('created_at', { ascending: false });
    if (error) throw error;
    const pending = data.filter((p) => p.status === 'PENDING');
    const districtLogins = data.filter((p) => p.role === 'DISTRICT' && p.status !== 'PENDING');
    const who = (p) => `${esc(p.full_name)}<div class="small text-muted">${esc(p.designation || '')}</div>`;
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">Approvals</h1>
    <p class="small text-muted">Check each registration (for example by phone) before approving. Each district can have only one working login.</p>
    <div class="card mb-4"><div class="card-body p-0 table-responsive">
      <table class="table table-sm mb-0">
        <thead class="table-light"><tr><th>Registered</th><th>For</th><th>Name</th><th>Mobile</th><th>Email ID</th><th></th></tr></thead>
        <tbody>${pending.length ? pending.map((p) => `<tr>
          <td class="small">${esc(dt(p.created_at))}</td>
          <td>${p.role === 'ADMIN' ? '<span class="badge bg-primary">KCDA office-bearer</span>' : esc(p.districts?.name)}</td>
          <td>${who(p)}</td><td>${esc(p.phone)}</td><td>${esc(p.email)}</td>
          <td class="text-end text-nowrap"><button class="btn btn-sm btn-success" data-act="APPROVE" data-u="${p.id}" data-l="Approve ${esc(p.email)}">Approve</button>
            <button class="btn btn-sm btn-outline-danger" data-act="REJECT" data-u="${p.id}" data-l="Reject ${esc(p.email)}">Reject</button></td></tr>`).join('')
          : '<tr><td colspan="6" class="text-muted p-3">No registrations waiting.</td></tr>'}</tbody>
      </table></div></div>
    <h2 class="h6">District logins</h2>
    <div class="card"><div class="card-body p-0 table-responsive">
      <table class="table table-sm mb-0">
        <thead class="table-light"><tr><th>District</th><th>Name</th><th>Mobile</th><th>Email ID</th><th>Status</th><th></th></tr></thead>
        <tbody>${districtLogins.map((p) => `<tr>
          <td>${esc(p.districts?.name)}</td><td>${who(p)}</td><td>${esc(p.phone)}</td><td>${esc(p.email)}</td>
          <td>${esc({ ACTIVE: 'Active', DISABLED: 'Disabled', REJECTED: 'Rejected' }[p.status])}</td>
          <td class="text-end text-nowrap">
            ${p.status === 'ACTIVE' ? `<button class="btn btn-sm btn-outline-danger" data-act="DISABLE" data-u="${p.id}" data-l="Disable ${esc(p.email)}">Disable</button>
              <button class="btn btn-sm btn-outline-secondary" data-reset="${p.id}" data-email="${esc(p.email)}">Reset password</button>`
              : `<button class="btn btn-sm btn-outline-success" data-act="ENABLE" data-u="${p.id}" data-l="Enable ${esc(p.email)}">Enable</button>`}
          </td></tr>`).join('') || '<tr><td colspan="6" class="text-muted p-3">None yet.</td></tr>'}</tbody>
      </table></div></div>`;
    bindAccountButtons();
  }, 'ADMIN');

  function bindAccountButtons() {
    KCDA.$app().querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
      try { if (await decide(b.dataset.u, b.dataset.act, b.dataset.l)) KCDA.route(); } catch (e) { alert(e.message); }
    });
    KCDA.$app().querySelectorAll('[data-reset]').forEach((b) => b.onclick = () => showTempPassword(b.dataset.reset, b.dataset.email).catch((e) => alert(e.message)));
  }

  on('/a/admins', async () => {
    const { data, error } = await sb.from('profiles').select('*').eq('role', 'ADMIN').neq('status', 'PENDING').order('created_at');
    if (error) throw error;
    const myId = KCDA.me.id;
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">KCDA admins</h1>
    <p class="small text-muted">State Secretary, President and Treasurer, as decided by the KCDA Board. Admins see all districts' data.</p>
    <div class="card mb-3"><div class="card-body p-0 table-responsive">
      <table class="table table-sm mb-0">
        <thead class="table-light"><tr><th>Name</th><th>Designation</th><th>Email ID</th><th>Mobile</th><th>Status</th><th></th></tr></thead>
        <tbody>${data.map((a) => `<tr><td>${esc(a.full_name)}</td><td>${esc(a.designation)}</td><td>${esc(a.email)}</td><td>${esc(a.phone)}</td>
          <td>${esc({ ACTIVE: 'Active', DISABLED: 'Disabled', REJECTED: 'Rejected' }[a.status])}</td>
          <td class="text-end text-nowrap">${a.id === myId ? '<span class="small text-muted">You</span>' : a.status === 'ACTIVE'
            ? `<button class="btn btn-sm btn-outline-danger" data-act="DISABLE" data-u="${a.id}" data-l="Disable admin ${esc(a.email)}">Disable</button>
               <button class="btn btn-sm btn-outline-secondary" data-reset="${a.id}" data-email="${esc(a.email)}">Reset password</button>`
            : `<button class="btn btn-sm btn-outline-success" data-act="ENABLE" data-u="${a.id}" data-l="Enable admin ${esc(a.email)}">Enable</button>`}</td></tr>`).join('')}
        </tbody></table></div></div>
    <div class="card" style="max-width:640px"><div class="card-body small">
      <h2 class="h6">Adding an admin</h2>
      Ask the person to open the website, click <b>Register</b> and choose <b>KCDA office-bearer</b>.
      Their registration then appears under <a href="#/a/approvals">Approvals</a>; approve it after checking with them.
    </div></div>`;
    bindAccountButtons();
  }, 'ADMIN');

  // ------------------------------------------------------------ members
  async function districtsList() {
    const { data } = await sb.from('districts').select('id,name').order('name');
    return data || [];
  }

  function applyFilters(query, d, s, q) {
    if (d) query = query.eq('district_id', d);
    if (s === 'ACTIVE') query = query.in('status', ['DRAFT', 'VERIFIED']);
    else if (s && s !== 'ALL') query = query.eq('status', s);
    const cq = cleanQ(q);
    if (cq) query = query.or(`name.ilike.*${cq}*,shop_name.ilike.*${cq}*,dl_no.ilike.*${cq}*,place.ilike.*${cq}*,taluk.ilike.*${cq}*`);
    return query;
  }

  on('/a/members', async (_, params) => {
    const d = params.get('d') || '', s = params.get('s') || 'VERIFIED', q = params.get('q') || '';
    const page = Math.max(1, +params.get('p') || 1);
    const districts = await districtsList();
    let query = sb.from('members').select('id,name,shop_name,dl_no,taluk,place,photo_path,status,district_id,districts(name)', { count: 'exact' })
      .order('district_id').order('name').order('id').range((page - 1) * PAGE, page * PAGE - 1);
    const { data, count, error } = await applyFilters(query, d, s, q);
    if (error) throw error;
    const link = (p) => `/a/members?d=${d}&s=${s}&q=${encodeURIComponent(q)}&p=${p}`;
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">Members</h1>
    <form class="row g-2 mb-2" id="ff">
      <div class="col-md-3"><select class="form-select" id="fd"><option value="">All districts</option>
        ${districts.map((x) => `<option value="${x.id}" ${String(x.id) === d ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>
      <div class="col-md-3"><select class="form-select" id="fs">
        ${[['VERIFIED', 'Saved members'], ['DRAFT', 'Drafts'], ['ACTIVE', 'Saved + drafts'], ['DELETED', 'Deleted'], ['ALL', 'All records']]
          .map(([v, t]) => `<option value="${v}" ${v === s ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      <div class="col-md-4"><input class="form-control" id="fq" placeholder="Search name, shop, DL No., place" value="${esc(q)}"></div>
      <div class="col-md-2"><button class="btn btn-outline-primary w-100">Show</button></div>
    </form>
    <div class="d-flex gap-2 mb-2">
      <button class="btn btn-sm btn-outline-primary" id="exp">Export these to Excel</button>
      ${d ? '<button class="btn btn-sm btn-outline-primary" id="expPh">Download photos of this district (ZIP)</button>' : ''}
      <span class="small text-muted align-self-center" id="expMsg"></span>
    </div>
    <div class="card"><div class="card-body p-0 table-responsive">
      <table class="table table-sm table-hover mb-0">
        <thead class="table-light"><tr><th>District</th><th>Name</th><th>Shop</th><th>DL No.</th><th>Taluk</th><th>Place</th><th>Photo</th><th>Status</th></tr></thead>
        <tbody>${data.length ? data.map((m) => `<tr>
          <td>${esc(m.districts?.name)}</td><td><a href="#/a/member/${m.id}">${esc(m.name || '(no name)')}</a></td><td>${esc(m.shop_name)}</td>
          <td class="small-mono">${esc(m.dl_no)}</td><td>${esc(m.taluk)}</td><td>${esc(m.place)}</td>
          <td>${m.photo_path ? 'Yes' : '<span class="text-danger">No</span>'}</td><td>${statusBadge(m.status)}</td></tr>`).join('')
          : '<tr><td colspan="8" class="text-muted p-3">Nothing to show.</td></tr>'}</tbody>
      </table></div></div>
    ${pager(count || 0, page, PAGE, (p) => go(link(p)))}`;
    document.getElementById('ff').onsubmit = (e) => {
      e.preventDefault();
      go(`/a/members?d=${document.getElementById('fd').value}&s=${document.getElementById('fs').value}&q=${encodeURIComponent(document.getElementById('fq').value)}`);
    };
    document.getElementById('exp').onclick = (e) => exportExcel(e.target, d, s, q);
    const ph = document.getElementById('expPh');
    if (ph) ph.onclick = (e) => exportPhotos(e.target, d, districts.find((x) => String(x.id) === d)?.name || 'district');
  }, 'ADMIN');

  on('/a/member/:id', async (id) => {
    const { data: m, error } = await sb.from('members').select('*, districts(name)').eq('id', +id).maybeSingle();
    if (error) throw error;
    if (!m) { KCDA.$app().innerHTML = alertBox('Record not found.'); return; }
    if (m.status !== 'DRAFT') rpc('log_member_view', { p_id: m.id }).catch(() => {});
    await Member.render({
      member: m, districtName: m.districts?.name, districtId: m.district_id, admin: true,
      canEdit: m.status !== 'DELETED', canDelete: m.status !== 'DELETED', back: '#/a/members?d=' + m.district_id,
      onSaved: (res) => { flash(res.message, res.ok === false ? 'danger' : 'success'); KCDA.route(); }
    });
    const { data: h } = await sb.from('audit_log').select('*').eq('member_id', m.id).order('at', { ascending: false }).limit(100);
    document.getElementById('history').innerHTML = `<h2 class="h6 mt-4">History</h2>
      <div class="card"><div class="card-body p-0 table-responsive"><table class="table table-sm mb-0">
      <thead class="table-light"><tr><th>When</th><th>By</th><th>Action</th><th>Details</th></tr></thead>
      <tbody>${(h || []).map((x) => `<tr><td class="text-nowrap small">${esc(dt(x.at))}</td><td class="small">${esc(x.actor_email)}</td>
        <td>${esc(x.action)}</td><td class="small">${esc(x.details)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }, 'ADMIN');

  // ------------------------------------------------------------ export
  const HEAD = ['Sl. No.', 'Name', 'Name of the Medical / Chemist Shop', 'Drug License No.', 'District', 'Taluk', 'Place',
    'PIN', 'Ownership', 'Authorised Partner', 'Authorised Person', 'Authorised by', 'Awards', 'Past positions',
    'Public office', 'Present post - District', 'Present post - State', 'Present post - National', 'Photo',
    'Membership No.', 'Date of joining', 'Shop address', 'Type of business', 'DL issue date', 'GSTIN',
    'Registered Pharmacist', 'Pharmacist Reg. No.', 'Qualification', 'Membership status', 'Record status',
    'Delete reason', 'Last updated'];

  async function fetchAll(d, s, q, cols) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const query = sb.from('members').select(cols).order('district_id').order('name').order('id').range(from, from + 999);
      const { data, error } = await applyFilters(query, d, s, q);
      if (error) throw error;
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }

  async function exportExcel(btn, d, s, q) {
    busy(btn, true, 'Preparing…');
    try {
      await KCDA.loadXlsx();
      const list = await fetchAll(d, s, q, '*, districts(name)');
      const rows = list.map((m, i) => [i + 1, m.name, m.shop_name, m.dl_no, m.districts?.name, m.taluk, m.place, m.pin,
        m.ownership, m.authorised_partner, m.authorised_person, m.authorised_by, m.awards, m.past_positions, m.public_office,
        m.post_district, m.post_state, m.post_national, m.photo_path ? 'Yes' : 'No', m.membership_no, dmy(m.joining_date),
        m.shop_address, m.business_type, dmy(m.dl_issue_date), m.gstin, m.pharmacist_name, m.pharmacist_reg_no,
        m.qualification, m.membership_status, STATUS[m.status], m.delete_reason,
        dt(m.updated_at || m.created_at).split(',')[0]]);
      const ws = XLSX.utils.aoa_to_sheet([HEAD, ...rows]);
      ws['!cols'] = HEAD.map((h, i) => ({ wch: [6, 24, 30, 22][i] || 16 }));
      ws['!freeze'] = { xSplit: 0, ySplit: 1 };
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Members');
      const scope = d ? (list[0]?.districts?.name || 'District') : 'All districts';
      XLSX.writeFile(wb, `KCDA_Members_${scope.replace(/[^A-Za-z0-9]+/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`);
      rpc('log_export', { p_scope: scope, p_count: list.length, p_what: 'Excel' }).catch(() => {});
    } catch (e) { alert(e.message); } finally { busy(btn, false); }
  }

  async function exportPhotos(btn, d, name) {
    const msg = document.getElementById('expMsg');
    busy(btn, true, 'Preparing…');
    try {
      await KCDA.loadZip();
      const list = (await fetchAll(d, 'ACTIVE', '', 'dl_key,photo_path')).filter((m) => m.photo_path && m.dl_key);
      const zip = new JSZip();
      for (let i = 0; i < list.length; i += 100) {
        const part = list.slice(i, i + 100);
        const { data, error } = await sb.storage.from('photos').createSignedUrls(part.map((m) => m.photo_path), 600);
        if (error) throw error;
        for (let j = 0; j < part.length; j++) {
          msg.textContent = `Photo ${i + j + 1} of ${list.length}…`;
          if (!data[j]?.signedUrl) continue;
          const r = await fetch(data[j].signedUrl);
          if (r.ok) zip.file(part[j].dl_key.replace(/\//g, '-') + '.jpg', await r.blob());
        }
      }
      msg.textContent = 'Making ZIP…';
      KCDA.download(await zip.generateAsync({ type: 'blob' }), `KCDA_Photos_${name.replace(/[^A-Za-z0-9]+/g, '_')}.zip`);
      rpc('log_export', { p_scope: name, p_count: list.length, p_what: 'Photos ZIP' }).catch(() => {});
      msg.textContent = '';
    } catch (e) { alert(e.message); msg.textContent = ''; } finally { busy(btn, false); }
  }

  // ------------------------------------------------------------ logs
  on('/a/logs', async (_, params) => {
    const a = params.get('a') || '', q = params.get('q') || '';
    const page = Math.max(1, +params.get('p') || 1);
    let query = sb.from('audit_log').select('*', { count: 'exact' }).order('at', { ascending: false }).range((page - 1) * 50, page * 50 - 1);
    if (a) query = query.eq('action', a);
    const cq = cleanQ(q);
    if (cq) query = query.or(`actor_email.ilike.*${cq}*,district_name.ilike.*${cq}*,member_label.ilike.*${cq}*,details.ilike.*${cq}*`);
    const { data, count, error } = await query;
    if (error) throw error;
    const actions = ['ADD', 'EDIT', 'DELETE', 'RESTORE', 'VIEW', 'IMPORT', 'IMPORT_PHOTOS', 'EXPORT', 'WINDOW_OPEN', 'WINDOW_CLOSE',
      'REGISTER', 'ACCOUNT_APPROVE', 'ACCOUNT_REJECT', 'ACCOUNT_DISABLE', 'ACCOUNT_ENABLE', 'RESET_PASSWORD', 'PASSWORD_CHANGED', 'DENIED'];
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">Logs</h1>
    <form class="row g-2 mb-2" id="lf">
      <div class="col-md-3"><select class="form-select" id="la"><option value="">All actions</option>
        ${actions.map((x) => `<option ${x === a ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
      <div class="col-md-6"><input class="form-control" id="lq" placeholder="Search email, district, member, details" value="${esc(q)}"></div>
      <div class="col-md-3"><button class="btn btn-outline-primary w-100">Show</button></div>
    </form>
    <div class="card"><div class="card-body p-0 table-responsive">
      <table class="table table-sm mb-0">
        <thead class="table-light"><tr><th>When</th><th>By</th><th>Action</th><th>District</th><th>Member</th><th>Details</th></tr></thead>
        <tbody>${data.map((x) => `<tr class="${x.action === 'DENIED' ? 'table-danger' : ''}">
          <td class="text-nowrap small">${esc(dt(x.at))}</td><td class="small">${esc(x.actor_email)}</td><td>${esc(x.action)}</td>
          <td>${esc(x.district_name)}</td><td class="small">${x.member_id ? `<a href="#/a/member/${x.member_id}">${esc(x.member_label)}</a>` : ''}</td>
          <td class="small">${esc(x.details)}</td></tr>`).join('') || '<tr><td colspan="6" class="text-muted p-3">No entries.</td></tr>'}</tbody>
      </table></div></div>
    ${pager(count || 0, page, 50, (p) => go(`/a/logs?a=${a}&q=${encodeURIComponent(q)}&p=${p}`))}`;
    document.getElementById('lf').onsubmit = (e) => {
      e.preventDefault();
      go(`/a/logs?a=${document.getElementById('la').value}&q=${encodeURIComponent(document.getElementById('lq').value)}`);
    };
  }, 'ADMIN');
})();
