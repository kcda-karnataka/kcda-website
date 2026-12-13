/* KCDA Member Database - district association pages. */
'use strict';

(() => {
  const { sb, esc, rpc, go, flash, alertBox, busy, pager, statusBadge, cleanQ, on } = KCDA;
  const me = () => KCDA.me;
  const PAGE = 20;

  // ------------------------------------------------------------ home
  on('/d', async () => {
    const u = await KCDA.reloadMe();
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">${esc(u.district_name)} district</h1>
    <div class="row g-3 mb-3">
      <div class="col-md-4"><div class="card h-100"><div class="card-body">
        <div class="text-muted small">Update window</div>
        <div class="mt-1">${u.window_open
          ? '<span class="badge bg-success fs-6">Open</span><p class="small mt-2 mb-0">KCDA has opened your update window. You can view, edit and delete your saved members until KCDA closes it.</p>'
          : '<span class="badge bg-secondary fs-6">Closed</span><p class="small mt-2 mb-0">You can add members and work on your drafts. Saved members are with KCDA; to change them, ask KCDA to open your update window.</p>'}</div>
      </div></div></div>
      <div class="col-md-4"><div class="card h-100"><div class="card-body">
        <div class="text-muted small">Drafts (not yet saved)</div><div class="stat">${u.drafts}</div>
        ${u.drafts ? '<a class="btn btn-sm btn-primary mt-1" href="#/d/review">Review drafts (Save &amp; next)</a>' : ''}
      </div></div></div>
      <div class="col-md-4"><div class="card h-100"><div class="card-body">
        <div class="text-muted small">Saved members (sent to KCDA)</div><div class="stat">${u.saved}</div>
      </div></div></div>
    </div>
    <div class="card"><div class="card-body d-flex flex-wrap gap-2">
      <a class="btn btn-primary" href="#/d/new">Add member</a>
      <a class="btn btn-outline-primary" href="#/d/members">My list</a>
      <a class="btn btn-outline-primary" href="#/d/import">Import from Excel / photos ZIP</a>
      <a class="btn btn-outline-secondary" href="files/KCDA_Member_Data_Template.xlsx" download>Download Excel template</a>
    </div></div>`;
  }, 'DISTRICT');

  // ------------------------------------------------------------ list
  on('/d/members', async (_, params) => {
    const q = params.get('q') || '';
    const page = Math.max(1, +params.get('p') || 1);
    const u = me();
    let query = sb.from('members').select('id,name,shop_name,dl_no,taluk,place,photo_path,status', { count: 'exact' })
      .in('status', ['DRAFT', 'VERIFIED'])
      .order('status', { ascending: true }).order('id', { ascending: true })
      .range((page - 1) * PAGE, page * PAGE - 1);
    const cq = cleanQ(q);
    if (cq) query = query.or(`name.ilike.*${cq}*,shop_name.ilike.*${cq}*,dl_no.ilike.*${cq}*,place.ilike.*${cq}*,taluk.ilike.*${cq}*`);
    const { data, count, error } = await query;
    if (error) throw error;
    KCDA.$app().innerHTML = `
    <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
      <h1 class="h4 page-title mb-0">My list</h1>
      <a class="btn btn-sm btn-primary ms-auto" href="#/d/new">Add member</a>
    </div>
    <p class="small text-muted">${u.window_open
      ? 'Your update window is open: drafts and saved members are shown.'
      : 'Drafts are shown. Saved members are with KCDA and appear here only while KCDA opens your update window.'}</p>
    <form class="d-flex gap-2 mb-2" id="sf"><input class="form-control" id="q" placeholder="Search name, shop, DL No., place" value="${esc(q)}">
      <button class="btn btn-outline-primary">Search</button></form>
    <div class="card"><div class="card-body p-0 table-responsive">
      <table class="table table-sm table-hover mb-0">
        <thead class="table-light"><tr><th>Name</th><th>Shop</th><th>DL No.</th><th>Taluk</th><th>Place</th><th>Photo</th><th>Status</th></tr></thead>
        <tbody>${data.length ? data.map((m) => `<tr role="button" data-id="${m.id}">
          <td><a href="#/d/edit/${m.id}">${esc(m.name || '(no name)')}</a></td><td>${esc(m.shop_name)}</td>
          <td class="small-mono">${esc(m.dl_no)}</td><td>${esc(m.taluk)}</td><td>${esc(m.place)}</td>
          <td>${m.photo_path ? 'Yes' : '<span class="text-danger">No</span>'}</td><td>${statusBadge(m.status)}</td></tr>`).join('')
          : '<tr><td colspan="7" class="text-muted p-3">Nothing to show.</td></tr>'}</tbody>
      </table></div></div>
    ${pager(count || 0, page, PAGE, (p) => go(`/d/members?q=${encodeURIComponent(q)}&p=${p}`))}`;
    document.getElementById('sf').onsubmit = (e) => { e.preventDefault(); go('/d/members?q=' + encodeURIComponent(document.getElementById('q').value)); };
  }, 'DISTRICT');

  // ------------------------------------------------------------ add / edit / review
  on('/d/new', async () => {
    const u = me();
    await Member.render({
      member: null, districtName: u.district_name, districtId: u.district_id,
      canEdit: true, canDelete: false, back: '#/d',
      onSaved: (res, act) => {
        flash(res.message);
        go(act === 'draft' ? '/d/members' : '/d/new');
      }
    });
  }, 'DISTRICT');

  async function openMember(id, review) {
    const u = me();
    const { data: m, error } = await sb.from('members').select('*').eq('id', id).maybeSingle();
    if (error) throw error;
    if (!m) {
      KCDA.$app().innerHTML = alertBox('This record is not available. Saved members can be seen only while KCDA has opened your update window.', 'warning')
        + '<a href="#/d/members">Back to my list</a>';
      return;
    }
    if (m.status === 'VERIFIED') rpc('log_member_view', { p_id: m.id }).catch(() => {});
    await Member.render({
      member: m, districtName: u.district_name, districtId: u.district_id,
      canEdit: true, canDelete: true, review, back: review ? '#/d' : '#/d/members',
      title: review ? 'Review drafts' : null,
      onSaved: async (res, act) => {
        if (act === 'next' || act === 'skip' || (review && act === 'draft')) {
          if (act !== 'skip') flash(res.message);
          const nxt = await nextDraft(m.id);
          if (nxt) go('/d/review/' + nxt);
          else { if (act === 'skip') flash('No more drafts after this one.', 'info'); go('/d'); }
          return;
        }
        flash(res.message);
        go('/d/members');
      }
    });
  }

  async function nextDraft(afterId) {
    let { data } = await sb.from('members').select('id').eq('status', 'DRAFT').gt('id', afterId || 0).order('id').limit(1);
    if (data && data.length) return data[0].id;
    if (!afterId) return null;
    ({ data } = await sb.from('members').select('id').eq('status', 'DRAFT').lt('id', afterId).order('id').limit(1));
    return data && data.length ? data[0].id : null;
  }

  on('/d/edit/:id', (id) => openMember(+id, false), 'DISTRICT');
  on('/d/review/:id', (id) => openMember(+id, true), 'DISTRICT');
  on('/d/review', async () => {
    const id = await nextDraft(0);
    if (id) go('/d/review/' + id);
    else { flash('There are no drafts to review.', 'info'); go('/d'); }
  }, 'DISTRICT');

  // ------------------------------------------------------------ import
  // Column positions in the standard template (0 = column A); header on row 4, data from row 6.
  const COLS = { name: 1, shop_name: 2, dl_no: 3, taluk: 5, place: 6, pin: 7, ownership: 8, authorised_partner: 9,
    authorised_person: 10, authorised_by: 11, awards: 12, past_positions: 13, public_office: 14, post_district: 15,
    post_state: 16, post_national: 17, membership_no: 19, joining_date: 20, shop_address: 21, business_type: 22,
    dl_issue_date: 23, gstin: 24, pharmacist_name: 25, pharmacist_reg_no: 26, qualification: 27, membership_status: 28 };
  const DATE_COLS = ['joining_date', 'dl_issue_date'];

  function cellText(ws, r, c, isDate) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (!cell || cell.f) return null;           // formula cells (Sl. No., District) are ignored
    if (isDate && cell.t === 'n') {
      const d = XLSX.SSF.parse_date_code(cell.v);
      if (d) return `${d.y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}`;
    }
    const v = (cell.w ?? String(cell.v ?? '')).trim();
    return v || null;
  }

  function resultHtml(res) {
    return `<div class="alert ${res.ok === false ? 'alert-danger' : 'alert-success'}"><b>${esc(res.title || res.message)}</b>
      ${(res.messages || []).length ? `<ul class="mb-0 mt-2 small">${res.messages.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}</div>`;
  }

  on('/d/import', async () => {
    const u = me();
    KCDA.$app().innerHTML = `
    <h1 class="h4 page-title mb-3">Import members</h1>
    <div class="row g-3">
      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <h2 class="h6">Step 1: Excel file</h2>
        <p class="small">Use the <a href="files/KCDA_Member_Data_Template.xlsx" download>standard KCDA Excel template</a>.
          Enter members from row 6 of the Members sheet. Imported rows become <b>drafts</b>; check each one and click <b>Save &amp; next</b>.</p>
        <input class="form-control mb-2" type="file" id="xl" accept=".xlsx">
        <button class="btn btn-primary" id="xlBtn">Import Excel</button>
        <div id="xlOut" class="mt-3"></div>
      </div></div></div>
      <div class="col-lg-6"><div class="card h-100"><div class="card-body">
        <h2 class="h6">Step 2: Photos (ZIP of JPG files)</h2>
        <p class="small">Name each photo with the Drug License No., writing <b>-</b> in place of <b>/</b>.
          Example: DL No. <span class="small-mono">KA-MYS/20B/1001</span> → <span class="small-mono">KA-MYS-20B-1001.jpg</span>.
          Photos attach to your drafts${u.window_open ? ' and saved members' : ''}.</p>
        <input class="form-control mb-2" type="file" id="zp" accept=".zip">
        <button class="btn btn-primary" id="zpBtn">Import photos</button>
        <div id="zpProg" class="small text-muted mt-2"></div>
        <div id="zpOut" class="mt-3"></div>
      </div></div></div>
    </div>`;

    document.getElementById('xlBtn').onclick = async (e) => {
      const btn = e.target, out = document.getElementById('xlOut');
      const file = document.getElementById('xl').files[0];
      out.innerHTML = '';
      if (!file || !/\.xlsx$/i.test(file.name)) { out.innerHTML = alertBox('Please choose the standard KCDA Excel template (.xlsx).'); return; }
      busy(btn, true, 'Importing…');
      try {
        await KCDA.loadXlsx();
        let wb;
        try { wb = XLSX.read(await file.arrayBuffer(), { type: 'array' }); }
        catch { throw new Error('The file could not be read as an Excel (.xlsx) file.'); }
        const ws = wb.Sheets.Members || wb.Sheets[wb.SheetNames[0]];
        const h1 = cellText(ws, 3, COLS.name) || '', h3 = cellText(ws, 3, COLS.dl_no) || '';
        if (!h1.startsWith('1. Name') || !h3.startsWith('3. Drug License'))
          throw new Error('This is not the standard KCDA template, or its columns were changed. Please download the template again and copy your data into it.');
        const fileDistrict = cellText(ws, 1, 2) || '';
        const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
        const last = Math.min(range.e.r, 5 + 5000);
        const rows = [];
        for (let r = 5; r <= last; r++) {
          const row = { row: r + 1 };
          let any = false;
          for (const [k, c] of Object.entries(COLS)) {
            const v = cellText(ws, r, c, DATE_COLS.includes(k));
            if (v !== null) { row[k] = v; any = true; }
          }
          if (any) rows.push(row);
        }
        const res = await rpc('import_members', { p_file_name: file.name, p_file_district: fileDistrict, p_rows: rows });
        out.innerHTML = resultHtml(res) + (res.created ? '<a class="btn btn-sm btn-primary" href="#/d/review">Review the drafts now</a>' : '');
      } catch (err) { out.innerHTML = alertBox(err.message); } finally { busy(btn, false); }
    };

    document.getElementById('zpBtn').onclick = async (e) => {
      const btn = e.target, out = document.getElementById('zpOut'), prog = document.getElementById('zpProg');
      const file = document.getElementById('zp').files[0];
      out.innerHTML = ''; prog.textContent = '';
      if (!file || !/\.zip$/i.test(file.name)) { out.innerHTML = alertBox('Please choose a ZIP file of JPG photos.'); return; }
      busy(btn, true, 'Importing…');
      try {
        await KCDA.loadZip();
        let zip;
        try { zip = await JSZip.loadAsync(file); } catch { throw new Error('The file could not be read as a ZIP file.'); }
        // Members this district can edit now = exactly the records it can see
        const keys = new Set();
        for (let from = 0; ; from += 1000) {
          const { data, error } = await sb.from('members').select('dl_key').not('dl_key', 'is', null).range(from, from + 999);
          if (error) throw error;
          data.forEach((x) => keys.add(x.dl_key.replace(/\//g, '-')));
          if (data.length < 1000) break;
        }
        const entries = Object.values(zip.files).filter((f) => !f.dir);
        const items = [], msgs = [];
        let i = 0;
        for (const f of entries.slice(0, 5000)) {
          i++;
          const base = f.name.replace(/\\/g, '/').split('/').pop();
          if (f.name.startsWith('__MACOSX/') || base.startsWith('.')) continue;
          if (!/\.jpe?g$/i.test(base)) { msgs.push(`${base}: skipped - not a JPG file.`); continue; }
          const key = base.replace(/\.[^.]+$/, '').trim().toUpperCase().replace(/\s+/g, '');
          if (!keys.has(key)) { msgs.push(`${base}: skipped - no member with this Drug License No. that you can edit now.`); continue; }
          prog.textContent = `Preparing photo ${i} of ${entries.length}…`;
          try {
            const blob = await Member.preparePhoto(new File([await f.async('blob')], base, { type: 'image/jpeg' }));
            const path = await Member.uploadPhoto(u.district_id, blob);
            items.push({ key, file: base, path });
          } catch (err) { msgs.push(`${base}: skipped - ${err.message}`); }
        }
        prog.textContent = 'Attaching photos…';
        let attached = 0;
        for (let s = 0; s < items.length || s === 0; s += 200) {
          const res = await rpc('attach_photos', { p_file_name: file.name, p_items: items.slice(s, s + 200) });
          if (!res.ok) throw new Error(res.message);
          attached += res.attached;
          msgs.push(...(res.messages || []));
          if (!items.length) break;
        }
        prog.textContent = '';
        out.innerHTML = resultHtml({ title: `${attached} photo(s) attached`, messages: msgs });
      } catch (err) { out.innerHTML = alertBox(err.message); prog.textContent = ''; } finally { busy(btn, false); }
    };
  }, 'DISTRICT');
})();
