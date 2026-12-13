/* KCDA Member Database - member form (shared by districts and KCDA) and photo handling. */
'use strict';

const Member = (() => {
  const { sb, esc, dt, rpc, busy, alertBox, statusBadge } = KCDA;

  const OWNERSHIPS = ['Proprietor', 'Partnership Firm', 'LLP', 'Private Limited Company'];
  const AUTH_BY = ['Partner', 'Director'];
  const BUSINESS = ['Retail', 'Wholesale', 'Retail & Wholesale'];
  const QUALS = ['D.Pharm', 'B.Pharm', 'M.Pharm', 'Pharm.D', 'Other'];
  const MSTATUS = ['Active', 'Inactive', 'Shop closed', 'Deceased'];

  // Member fields in the order of the standard Excel template
  const FIELDS = [
    { k: 'name', l: '1. Name of the chemist', req: 1, max: 100, col: 6 },
    { k: 'shop_name', l: '2. Name of the Medical / Chemist shop', req: 1, max: 150, col: 6 },
    { k: 'dl_no', l: '3. Drug License No.', req: 1, max: 25, col: 6, help: 'Up to 25 letters / digits, - and /' },
    { k: 'taluk', l: '5. Taluk', req: 1, max: 60, col: 6 },
    { k: 'place', l: '6. Place', req: 1, max: 100, col: 6 },
    { k: 'pin', l: '7. PIN code', max: 6, col: 6, mode: 'numeric' },
    { k: 'ownership', l: '8. Ownership', opts: OWNERSHIPS, col: 6 },
    { k: 'authorised_partner', l: 'Name of Authorised Partner', max: 100, col: 6, show: (o) => o === 'Partnership Firm', req: 1 },
    { k: 'authorised_person', l: 'Authorised Person', max: 100, col: 6, show: (o) => o === 'LLP' || o === 'Private Limited Company', req: 1 },
    { k: 'authorised_by', l: 'Authorised by', opts: AUTH_BY, col: 6, show: (o) => o === 'LLP' || o === 'Private Limited Company', req: 1 },
    { sec: '11. Recognition' },
    { k: 'awards', l: 'Awards received', max: 500, area: 1, col: 12 },
    { k: 'past_positions', l: 'Past positions in the Association', max: 500, area: 1, col: 12 },
    { k: 'public_office', l: 'Public office held', max: 500, area: 1, col: 12 },
    { sec: '12. Present post in the Association' },
    { k: 'post_district', l: 'District level', max: 100, col: 4 },
    { k: 'post_state', l: 'State level', max: 100, col: 4 },
    { k: 'post_national', l: 'National level', max: 100, col: 4 },
    { sec: 'Additional details (optional)' },
    { k: 'membership_no', l: 'Membership No.', max: 20, col: 4 },
    { k: 'joining_date', l: 'Date of joining', date: 1, col: 4 },
    { k: 'business_type', l: 'Type of business', opts: BUSINESS, col: 4 },
    { k: 'dl_issue_date', l: 'DL issue date', date: 1, col: 4 },
    { k: 'gstin', l: 'GSTIN', max: 15, col: 4 },
    { k: 'shop_address', l: 'Shop address', max: 250, col: 12 },
    { k: 'pharmacist_name', l: 'Registered Pharmacist', max: 100, col: 4 },
    { k: 'pharmacist_reg_no', l: 'Pharmacist Reg. No.', max: 30, col: 4 },
    { k: 'qualification', l: 'Qualification', opts: QUALS, col: 4 },
    { k: 'membership_status', l: 'Membership status', opts: MSTATUS, col: 4 }
  ];

  // ------------------------------------------------------------ photos
  const MAX_SIDE = 480, QUALITY = 0.8;

  /** Checks that the file is a JPG and shrinks it to at most 480 px (about 30-60 KB). */
  async function preparePhoto(file) {
    if (!file) throw new Error('No photo chosen.');
    if (file.size > 20 * 1024 * 1024) throw new Error('The photo is too large (over 20 MB).');
    const head = new Uint8Array(await file.slice(0, 3).arrayBuffer());
    if (!(head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF)) throw new Error('Please choose a JPG photo.');
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch { throw new Error('This JPG photo could not be read. Please choose another photo.'); }
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale)), h = Math.max(1, Math.round(img.height * scale));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error('Could not prepare the photo.')), 'image/jpeg', QUALITY));
  }

  /** Uploads a prepared photo into the district's folder; returns its path. */
  async function uploadPhoto(districtId, blob) {
    const path = `${districtId}/${crypto.randomUUID()}.jpg`;
    const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
    if (error) throw new Error('Photo upload failed: ' + KCDA.friendly(error));
    return path;
  }

  async function photoUrl(path) {
    if (!path) return null;
    const { data } = await sb.storage.from('photos').createSignedUrl(path, 600);
    return data ? data.signedUrl : null;
  }

  // ------------------------------------------------------------ form
  function fieldHtml(f, m) {
    const v = m[f.k] ?? '';
    const id = 'f_' + f.k;
    const label = `<label class="form-label${f.req ? ' req' : ''}" for="${id}">${esc(f.l)}</label>`;
    let input;
    if (f.opts) {
      input = `<select class="form-select" id="${id}" name="${f.k}"><option value="">—</option>
        ${f.opts.map((o) => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
    } else if (f.area) {
      input = `<textarea class="form-control" id="${id}" name="${f.k}" rows="2" maxlength="${f.max}">${esc(v)}</textarea>`;
    } else if (f.date) {
      input = `<input class="form-control" type="date" id="${id}" name="${f.k}" value="${esc(v)}" max="${new Date().toISOString().slice(0, 10)}">`;
    } else {
      input = `<input class="form-control" id="${id}" name="${f.k}" value="${esc(v)}" maxlength="${f.max}" ${f.mode ? `inputmode="${f.mode}"` : ''}>`;
    }
    return `<div class="col-md-${f.col} mb-3" data-wrap="${f.k}">${label}${input}
      ${f.help ? `<div class="form-text">${esc(f.help)}</div>` : ''}<div class="invalid-feedback" data-err="${f.k}"></div></div>`;
  }

  /**
   * Renders the member form into the page.
   * opts: { member, districtName, districtId, admin, review, canEdit, canDelete, title, onSaved(res, how), back }
   */
  async function render(opts) {
    const m = opts.member || { status: 'DRAFT' };
    const isNew = !m.id;
    const st = m.status;
    let html = '';
    FIELDS.forEach((f, i) => {
      if (f.sec) html += `</div><div class="section-title">${esc(f.sec)}</div><div class="row">`;
      else {
        html += fieldHtml(f, m);
        if (f.k === 'dl_no') html += `<div class="col-md-6 mb-3"><label class="form-label">4. District</label>
          <input class="form-control" value="${esc(opts.districtName)}" disabled></div>`;
      }
    });
    const ro = !opts.canEdit;
    const buttons = [];
    if (opts.canEdit) {
      if (opts.admin) buttons.push(['save', st === 'VERIFIED' ? 'Save changes' : 'Save draft', 'btn-primary']);
      else if (st === 'VERIFIED') buttons.push(['final', 'Save changes', 'btn-primary']);
      else {
        if (opts.review) buttons.push(['next', 'Save & next', 'btn-primary']);
        else buttons.push(['final', 'Save member', 'btn-primary']);
        buttons.push(['draft', 'Save as draft', 'btn-outline-primary']);
        if (opts.review) buttons.push(['skip', 'Skip', 'btn-outline-secondary']);
      }
    }

    KCDA.$app().innerHTML = `
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      <h1 class="h4 page-title mb-0">${esc(opts.title || (isNew ? 'Add member' : (m.name || 'Member record')))}</h1>
      ${isNew ? '' : statusBadge(st)}
      <span class="text-muted small">${esc(opts.districtName)} district</span>
    </div>
    ${st === 'DELETED' ? `<div class="alert alert-secondary">Deleted on ${esc(dt(m.deleted_at))} by ${esc(m.deleted_by)}.
        Reason: ${esc(m.delete_reason)}</div>` : ''}
    ${st === 'DRAFT' && !opts.admin ? '<div class="alert alert-info py-2 small">Drafts can be saved with only some details. '
      + '<b>Save member</b> needs all mandatory fields (*) and the photo; the record then goes to KCDA.</div>' : ''}
    <div id="formMsg"></div>
    <form id="memberForm" novalidate autocomplete="off">
      <div class="row">
        <div class="col-lg-9"><div class="card"><div class="card-body"><div class="row">${html}</div></div></div></div>
        <div class="col-lg-3 mt-3 mt-lg-0"><div class="card"><div class="card-body">
          <label class="form-label req">13. Photograph (JPG)</label>
          <div class="photo-box mb-2" id="photoBox"><span class="text-muted small">No photo</span></div>
          ${ro ? '' : `<input class="form-control form-control-sm" type="file" id="photoFile" accept=".jpg,.jpeg,image/jpeg">
          <div class="form-text">JPG only. It is resized automatically.</div>`}
          <div class="text-danger small mt-1" data-err="photo"></div>
        </div></div></div>
      </div>
      <div class="d-flex flex-wrap gap-2 mt-3">
        ${buttons.map(([a, t, c]) => `<button type="button" class="btn ${c}" data-act="${a}">${esc(t)}</button>`).join('')}
        <a class="btn btn-link" href="${esc(opts.back)}">Back</a>
      </div>
    </form>
    ${opts.canDelete ? `
    <div class="card mt-4" style="max-width:640px"><div class="card-body">
      <h2 class="h6 text-danger">${st === 'DRAFT' ? 'Discard this draft' : 'Delete this member'}</h2>
      <div id="delMsg"></div>
      <label class="form-label small" for="delReason">Reason (required)</label>
      <input class="form-control mb-2" id="delReason" maxlength="250">
      <button class="btn btn-outline-danger btn-sm" id="delBtn">${st === 'DRAFT' ? 'Discard draft' : 'Delete member'}</button>
    </div></div>` : ''}
    ${opts.admin && st === 'DELETED' ? '<button class="btn btn-warning mt-3" id="restoreBtn">Restore this record</button>' : ''}
    ${isNew ? '' : `<p class="text-muted small mt-3">Added ${esc(dt(m.created_at))} by ${esc(m.created_by)}
      ${m.updated_at ? ` · last changed ${esc(dt(m.updated_at))} by ${esc(m.updated_by)}` : ''}</p>`}
    <div id="history"></div>`;

    const form = document.getElementById('memberForm');
    if (ro) form.querySelectorAll('input,select,textarea').forEach((x) => x.disabled = true);

    // show / hide fields that depend on Ownership
    const own = document.getElementById('f_ownership');
    const toggle = () => FIELDS.filter((f) => f.show).forEach((f) =>
      form.querySelector(`[data-wrap="${f.k}"]`).classList.toggle('hidden', !f.show(own.value)));
    own.onchange = toggle; toggle();

    // photo
    let newBlob = null, uploadedPath = null;
    const box = document.getElementById('photoBox');
    if (m.photo_path) photoUrl(m.photo_path).then((u) => { if (u) box.innerHTML = `<img src="${esc(u)}" alt="Photo">`; });
    const pf = document.getElementById('photoFile');
    if (pf) pf.onchange = async () => {
      const err = form.querySelector('[data-err="photo"]');
      err.textContent = '';
      newBlob = null; uploadedPath = null;
      if (!pf.files[0]) return;
      try {
        newBlob = await preparePhoto(pf.files[0]);
        box.innerHTML = `<img src="${URL.createObjectURL(newBlob)}" alt="New photo">`;
      } catch (e) { err.textContent = e.message; pf.value = ''; }
    };

    const collect = () => {
      const p = {};
      FIELDS.filter((f) => f.k).forEach((f) => { p[f.k] = form.elements[f.k].value; });
      return p;
    };
    const showErrors = (errs) => {
      form.querySelectorAll('.is-invalid').forEach((x) => x.classList.remove('is-invalid'));
      form.querySelectorAll('[data-err]').forEach((x) => x.textContent = '');
      Object.entries(errs || {}).forEach(([k, msg]) => {
        const el = form.querySelector(`[data-err="${k}"]`);
        if (el) el.textContent = msg;
        const inp = form.elements[k];
        if (inp) inp.classList.add('is-invalid');
      });
    };

    form.querySelectorAll('button[data-act]').forEach((btn) => btn.onclick = async () => {
      const act = btn.dataset.act;
      const msg = document.getElementById('formMsg');
      msg.innerHTML = '';
      if (act === 'skip') return opts.onSaved({ id: m.id }, 'skip');
      const final = act === 'final' || act === 'next' || (act === 'save' && st === 'VERIFIED');
      busy(btn, true, 'Saving…');
      try {
        const p = collect();
        if (newBlob && !uploadedPath) uploadedPath = await uploadPhoto(opts.districtId, newBlob);
        if (uploadedPath) p.photo_path = uploadedPath;
        const res = await rpc('save_member', { p_id: m.id || null, p, p_final: final });
        if (!res.ok) {
          showErrors(res.errors);
          msg.innerHTML = alertBox(res.errors && res.errors._ ? res.errors._ : res.message);
          window.scrollTo({ top: 0, behavior: 'smooth' });
          return;
        }
        opts.onSaved(res, act);
      } catch (e) {
        msg.innerHTML = alertBox(e.message);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } finally { busy(btn, false); }
    });

    const del = document.getElementById('delBtn');
    if (del) del.onclick = async () => {
      const reason = document.getElementById('delReason').value.trim();
      const out = document.getElementById('delMsg');
      if (!reason) { out.innerHTML = alertBox('Please enter the reason.'); return; }
      if (!confirm(st === 'DRAFT' ? 'Discard this draft?' : 'Delete this member? KCDA can restore it later.')) return;
      busy(del, true);
      try {
        const res = await rpc('delete_member', { p_id: m.id, p_reason: reason });
        if (!res.ok) { out.innerHTML = alertBox(res.message); return; }
        opts.onSaved(res, 'delete');
      } catch (e) { out.innerHTML = alertBox(e.message); } finally { busy(del, false); }
    };
    const rest = document.getElementById('restoreBtn');
    if (rest) rest.onclick = async () => {
      busy(rest, true);
      try {
        const res = await rpc('restore_member', { p_id: m.id });
        if (!res.ok) { document.getElementById('formMsg').innerHTML = alertBox(res.message); return; }
        opts.onSaved(res, 'restore');
      } catch (e) { document.getElementById('formMsg').innerHTML = alertBox(e.message); } finally { busy(rest, false); }
    };
  }

  return { FIELDS, OWNERSHIPS, render, preparePhoto, uploadPhoto, photoUrl };
})();
