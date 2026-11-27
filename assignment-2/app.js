/**
 * LabShaib — Assignment 2 client engine (Vanilla ES6+, Fetch + async/await)
 * All data now lives in the PHP/PDO SQLite backend; the browser only renders API JSON.
 * Author: Muhammad Hammad Butt (CMS: 501399) — SE15B — NUST SEECS — CS344
 */

(function () {
  'use strict';

  // ==========================================================================
  // 1. CLIENT STATE (a cache of the last server responses — never the source of truth)
  // ==========================================================================
  const appState = {
    session: { csrfToken: '', user: null, lab: null },
    equipment: [],
    kpis: null,
    myReservations: [],
    labReservations: [],
    labInventory: [],
    labs: []
  };

  const BRAND_STORAGE_KEY = 'labshaib.brandingPreference'; // non-sensitive UI preference only
  const API_BASE = 'api';

  // ==========================================================================
  // 2. DOM CACHE
  // ==========================================================================
  const $ = (id) => document.getElementById(id);
  const dom = {
    roleRadios: document.querySelectorAll('input[name="app-role-selector"]'),
    viewStudent: $('view-student'),
    viewInstructor: $('view-instructor'),
    viewSuperAdmin: $('view-superadmin'),
    activeUserBadge: $('active-user-badge'),
    globalSearchInput: $('global-search-input'),
    btnDismissAlert: $('btn-dismiss-alert'),
    campusAlertStrip: $('campus-alert-strip'),
    toastRegion: $('toast-region'),

    kpiTotal: $('kpi-total-equipment'),
    kpiAvailable: $('kpi-available-units'),
    kpiActive: $('kpi-active-reservations'),
    kpiUtilization: $('kpi-utilization-rate'),
    catalogueGrid: $('equipment-catalogue-grid'),
    emptyState: $('empty-catalogue-state'),
    loadingState: $('catalogue-loading-state'),
    errorState: $('catalogue-error-state'),
    errorMessage: $('catalogue-error-message'),
    btnRetryCatalogue: $('btn-retry-catalogue'),
    btnResetFilters: $('btn-reset-filters'),
    btnEmptyReset: $('btn-empty-reset'),
    filteredCount: $('filtered-records-count'),
    totalCount: $('total-records-count'),
    studentPassesContainer: $('student-passes-container'),
    studentPassesCount: $('count-student-passes'),
    filterKeyword: $('filter-keyword'),
    filterLab: $('filter-lab'),
    filterStatus: $('filter-status'),
    filterClearance: $('filter-clearance'),

    instructorLabName: $('instructor-lab-name'),
    instructorManagerName: $('instructor-manager-name'),
    headingInstrInventory: $('heading-instr-inventory'),
    kpiInstrTotal: $('kpi-instr-total'),
    kpiInstrActive: $('kpi-instr-active'),
    kpiInstrInLab: $('kpi-instr-inlab'),
    tbodyInstructorEquipment: $('tbody-instructor-equipment'),
    tbodyInstructorReservations: $('tbody-instructor-reservations'),
    instructorLedgerFilter: $('instructor-ledger-filter'),
    btnOpenAddEquipment: $('btn-open-add-equipment'),

    tbodySuperAdminLabs: $('tbody-superadmin-labs'),
    btnOpenAddLab: $('btn-open-add-lab'),
    formBrandingCustomizer: $('form-branding-customizer'),
    inputTenantName: $('input-tenant-name'),
    inputTenantSub: $('input-tenant-sub'),
    inputBrandPrimary: $('input-brand-primary'),
    inputBrandAccent: $('input-brand-accent'),
    hexBrandPrimary: $('hex-brand-primary'),
    hexBrandAccent: $('hex-brand-accent'),
    btnResetBranding: $('btn-reset-branding'),
    displayInstName: $('display-institution-name'),
    displayInstSub: $('display-institution-sub'),

    modalBooking: $('modal-booking'),
    btnCloseBooking: $('btn-close-booking'),
    btnCancelBooking: $('btn-cancel-booking'),
    formReservation: $('form-reservation'),
    bookingEqId: $('booking-equipment-id'),
    bookingEqSummary: $('booking-modal-equipment-summary'),
    bookingLabBadge: $('booking-modal-lab-badge'),
    bookingDate: $('booking-date'),
    bookingStartTime: $('booking-start-time'),
    bookingEndTime: $('booking-end-time'),
    bookingCompliance: $('booking-compliance-check'),
    bookingDurationCalc: $('display-duration-calc'),
    bookingQuotaBadge: $('badge-quota-status'),
    bookingProgressBar: $('quota-progress-bar'),
    bookingConflictAlert: $('booking-conflict-alert'),
    bookingConflictMessage: $('conflict-alert-message'),
    btnSubmitBooking: $('btn-submit-booking'),

    modalPass: $('modal-pass'),
    btnClosePass: $('btn-close-pass'),
    btnDismissPass: $('btn-dismiss-pass'),
    btnPrintVoucher: $('btn-print-voucher'),
    vRefCode: $('voucher-ref-code'),
    vStudentName: $('v-student-name'),
    vCmsId: $('v-cms-id'),
    vEquipmentName: $('v-equipment-name'),
    vAssetTag: $('v-asset-tag'),
    vLabRoom: $('v-lab-room'),
    vLabInCharge: $('v-lab-incharge'),
    vDate: $('v-date'),
    vTimeSlot: $('v-time-slot'),
    vPurpose: $('v-purpose'),
    vTimestamp: $('v-timestamp'),

    modalAddEquipment: $('modal-add-equipment'),
    addEqTitle: $('add-eq-title'),
    eqEditId: $('eq-edit-id'),
    btnCloseAddEq: $('btn-close-add-eq'),
    btnCancelAddEq: $('btn-cancel-add-eq'),
    formAddEquipment: $('form-add-equipment'),

    modalInspection: $('modal-inspection'),
    btnCloseInspection: $('btn-close-inspection'),
    btnCancelInspection: $('btn-cancel-inspection'),
    formInspection: $('form-inspection'),
    inspectionBookingId: $('inspection-booking-id'),
    inspectionSummary: $('inspection-session-summary'),

    modalAddLab: $('modal-add-lab'),
    btnCloseAddLab: $('btn-close-add-lab'),
    btnCancelAddLab: $('btn-cancel-add-lab'),
    formAddLab: $('form-add-lab')
  };

  // ==========================================================================
  // 3. FETCH API CLIENT (async/await, CSRF header, structured errors)
  // ==========================================================================
  class ApiClientError extends Error {
    constructor(status, code, message, fields = {}, details = null) {
      super(message);
      this.status = status;
      this.code = code;
      this.fields = fields;
      this.details = details;
    }
  }

  async function api(path, { method = 'GET', body = null, signal } = {}) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') {
      headers['Content-Type'] = 'application/json';
      headers['X-CSRF-Token'] = appState.session.csrfToken;
    }
    let response;
    try {
      response = await fetch(`${API_BASE}/${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: body ? JSON.stringify(body) : null,
        signal
      });
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      throw new ApiClientError(0, 'NETWORK', 'Cannot reach the LabShaib server. Is `php -S` running?');
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new ApiClientError(response.status, 'BAD_RESPONSE', `Server returned an invalid response (HTTP ${response.status}).`);
    }
    if (!response.ok || !payload.ok) {
      const e = payload.error || {};
      throw new ApiClientError(response.status, e.code || 'ERROR', e.message || 'Request failed.', e.fields || {}, e.details || null);
    }
    return payload.data;
  }

  // ==========================================================================
  // 4. UI HELPERS: toasts, button loading, field errors, escaping
  // ==========================================================================
  function escapeHtml(str) {
    if (str === null || str === undefined || str === '') return '—';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(message, type = 'info') {
    if (!dom.toastRegion) return;
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message; // textContent: never parsed as HTML
    dom.toastRegion.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }

  async function withLoading(button, label, task) {
    const original = button ? button.textContent : '';
    if (button) {
      button.disabled = true;
      button.classList.add('is-loading');
      button.textContent = label;
    }
    try {
      return await task();
    } finally {
      if (button) {
        button.disabled = false;
        button.classList.remove('is-loading');
        button.textContent = original;
      }
    }
  }

  function clearFieldErrors(form) {
    form.querySelectorAll('.field-error').forEach((el) => el.remove());
    form.querySelectorAll('[aria-invalid="true"]').forEach((el) => el.removeAttribute('aria-invalid'));
  }

  /** Maps server-side 422 field errors onto inputs (by name or id). */
  function showFieldErrors(form, fields, idMap = {}) {
    clearFieldErrors(form);
    Object.entries(fields || {}).forEach(([field, message]) => {
      const input = form.querySelector(`[name="${field}"]`) || $(idMap[field] || '');
      if (!input) return;
      input.setAttribute('aria-invalid', 'true');
      const hint = document.createElement('span');
      hint.className = 'field-error';
      hint.setAttribute('role', 'alert');
      hint.textContent = message;
      input.insertAdjacentElement('afterend', hint);
    });
  }

  function reportError(err, fallback = 'Something went wrong.') {
    if (err && err.name === 'AbortError') return;
    toast(err && err.message ? err.message : fallback, 'error');
    if (err && err.status === 401) bootstrapSession();
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  function hours(minutes) {
    return Number((minutes / 60).toFixed(2));
  }

  function formatMinutes(total) {
    const h = Math.floor(total / 60);
    const m = total % 60;
    if (h === 0) return `${m} Minutes`;
    if (m === 0) return `${h} Hour${h > 1 ? 's' : ''}`;
    return `${h} Hour${h > 1 ? 's' : ''} ${m} Minutes`;
  }

  function statusClass(status) {
    if (status === 'Available' || status === 'IN-LAB' || status === 'RETURNED') return 'status-available';
    if (status === 'Reserved' || status === 'CONFIRMED') return 'status-reserved';
    return 'status-maintenance';
  }

  // ==========================================================================
  // 5. STUDENT: CATALOGUE (server-side filtering via prepared LIKE queries)
  // ==========================================================================
  let catalogueController = null;

  function setCatalogueState(state, message = '') {
    dom.loadingState.classList.toggle('hidden', state !== 'loading');
    dom.errorState.classList.toggle('hidden', state !== 'error');
    dom.emptyState.classList.toggle('hidden', state !== 'empty');
    dom.catalogueGrid.classList.toggle('hidden', state !== 'success');
    if (state === 'error') dom.errorMessage.textContent = message;
  }

  async function loadCatalogue() {
    if (catalogueController) catalogueController.abort(); // drop stale responses
    catalogueController = new AbortController();
    const params = new URLSearchParams({
      q: dom.filterKeyword.value.trim(),
      lab: dom.filterLab.value,
      status: dom.filterStatus.value,
      clearance: dom.filterClearance.value
    });
    setCatalogueState('loading');
    try {
      const data = await api(`equipment.php?${params}`, { signal: catalogueController.signal });
      appState.equipment = data.items;
      appState.kpis = data.kpis;
      renderKPIs();
      renderCatalogue();
    } catch (err) {
      if (err.name === 'AbortError') return;
      setCatalogueState('error', err.message);
    }
  }
  const loadCatalogueDebounced = debounce(loadCatalogue, 250);

  function renderKPIs() {
    const k = appState.kpis;
    if (!k) return;
    dom.kpiTotal.textContent = k.totalEquipment;
    dom.kpiAvailable.textContent = k.availableUnits;
    dom.kpiActive.textContent = k.activeBookings;
    dom.kpiUtilization.textContent = `${k.utilization}%`;
  }

  function renderCatalogue() {
    const items = appState.equipment;
    if (dom.filteredCount) dom.filteredCount.textContent = items.length;
    if (dom.totalCount && appState.kpis) dom.totalCount.textContent = appState.kpis.totalEquipment;
    if (items.length === 0) {
      dom.catalogueGrid.innerHTML = '';
      setCatalogueState('empty');
      return;
    }
    setCatalogueState('success');
    dom.catalogueGrid.innerHTML = items.map((item) => {
      const bookable = item.status === 'Available' && item.availableQty > 0;
      return `
        <article class="equipment-card" data-eq-id="${escapeHtml(item.id)}">
          <header class="eq-card-header">
            <div class="eq-card-facility">
              <span class="eq-facility-room">${escapeHtml(item.labName)}</span>
              <span class="eq-asset-code">${escapeHtml(item.tag)}</span>
            </div>
            <span class="status-badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span>
          </header>
          <div class="eq-card-body">
            <h3 class="eq-item-title">${escapeHtml(item.name)}</h3>
            <p class="eq-specs-text">${escapeHtml(item.specs)}</p>
            <div class="eq-meta-pills">
              <span class="meta-pill">
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line></svg>
                Max 4h Quota
              </span>
              <span class="meta-pill ${item.clearance !== 'Open' ? 'meta-pill-clearance' : ''}">
                <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" stroke-width="2" fill="none" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                ${escapeHtml(item.clearance)}
              </span>
              <span class="meta-pill">${escapeHtml(item.category)}</span>
            </div>
          </div>
          <footer class="eq-card-footer">
            <div class="eq-availability-info">
              <span class="eq-stock-count font-tabular">Available: ${Number(item.availableQty)} of ${Number(item.totalQty)}</span>
              <span class="eq-quota-hint">${escapeHtml(item.labRoom)}</span>
            </div>
            <button type="button" class="btn btn-primary btn-sm btn-initiate-booking" data-id="${escapeHtml(item.id)}" ${bookable ? '' : 'disabled aria-disabled="true"'}>
              ${bookable ? 'Reserve Slot' : 'Unavailable'}
            </button>
          </footer>
        </article>`;
    }).join('');
  }

  // ==========================================================================
  // 6. STUDENT: MY PASSES
  // ==========================================================================
  async function loadMyPasses() {
    dom.studentPassesContainer.innerHTML = '<div class="fetch-state-card" style="grid-column: 1 / -1;"><span class="spinner" aria-hidden="true"></span><p>Loading your passes…</p></div>';
    try {
      appState.myReservations = await api('reservations.php');
      renderStudentPasses();
    } catch (err) {
      dom.studentPassesContainer.innerHTML = `<div class="fetch-state-card fetch-state-error" role="alert" style="grid-column: 1 / -1;"><p>${escapeHtml(err.message)}</p></div>`;
    }
  }

  function renderStudentPasses() {
    const passes = appState.myReservations;
    dom.studentPassesCount.textContent = passes.length;
    if (passes.length === 0) {
      dom.studentPassesContainer.innerHTML = `
        <div class="empty-state-card" style="grid-column: 1 / -1; padding: 2rem;">
          <p class="empty-state-desc" style="margin-bottom: 0;">You have no active reservation passes. Select an available equipment item above to book your time slot.</p>
        </div>`;
      return;
    }
    dom.studentPassesContainer.innerHTML = passes.map((p) => `
      <article class="pass-card" data-pass-id="${escapeHtml(p.id)}">
        <div class="pass-card-header">
          <span class="pass-ref-code">${escapeHtml(p.ref)}</span>
          <span class="status-badge ${statusClass(p.status)}">${escapeHtml(p.status)}</span>
        </div>
        <div class="pass-equipment-name">${escapeHtml(p.equipmentName)}</div>
        <div class="pass-time-details">
          <div><strong>Location:</strong> ${escapeHtml(p.labName)} (${escapeHtml(p.labRoom)})</div>
          <div><strong>Session:</strong> ${escapeHtml(p.date)} • ${escapeHtml(p.startTime)} – ${escapeHtml(p.endTime)} (${hours(p.durationMinutes)}h)</div>
          <div><strong>Supervisor:</strong> ${escapeHtml(p.supervisor)}</div>
        </div>
        <div class="pass-actions-row">
          <button type="button" class="btn btn-outline btn-sm btn-view-voucher" data-pass-id="${escapeHtml(p.id)}">View Digital Pass</button>
          <a class="btn btn-outline btn-sm" href="pass.php?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener">Printable (Server)</a>
          ${p.status === 'CONFIRMED'
            ? `<button type="button" class="btn btn-sm btn-cancel-pass text-danger" data-pass-id="${escapeHtml(p.id)}">Cancel Booking</button>`
            : `<span class="badge-scope-pill" style="margin: 0;">${p.status === 'RETURNED' ? 'Returned' : 'Checked In'}</span>`}
        </div>
      </article>`).join('');
  }

  async function cancelReservation(id, button) {
    const res = appState.myReservations.find((r) => String(r.id) === String(id));
    if (!res) return;
    if (!confirm(`Cancel reservation ${res.ref}? The equipment will be released back into the pool.`)) return;
    try {
      await withLoading(button, 'Cancelling…', () => api(`reservations.php?id=${encodeURIComponent(id)}`, { method: 'PATCH', body: { action: 'cancel' } }));
      toast(`Reservation ${res.ref} cancelled.`, 'success');
      await Promise.all([loadMyPasses(), loadCatalogue()]);
    } catch (err) {
      reportError(err);
    }
  }

  // ==========================================================================
  // 7. BOOKING MODAL: live server-side availability check + submission
  // ==========================================================================
  let checkController = null;

  function setBookingAlert(kind, message) {
    dom.bookingConflictAlert.className = `conflict-alert-box ${kind === 'ok' ? 'alert-success' : 'alert-conflict'} mt-3`;
    dom.bookingConflictMessage.textContent = message;
  }

  function updateQuotaMeter(minutes, ok) {
    const pct = Math.min(100, Math.round((minutes / 240) * 100));
    dom.bookingDurationCalc.textContent = minutes > 0 ? formatMinutes(minutes) : '—';
    dom.bookingQuotaBadge.className = `quota-pill ${ok ? 'quota-pass' : 'quota-fail'}`;
    dom.bookingQuotaBadge.textContent = ok ? `Within 4.0h Quota (${hours(minutes)}h)` : 'Quota Exceeded / Conflict';
    dom.bookingProgressBar.style.width = `${ok ? pct : 100}%`;
    dom.bookingProgressBar.style.backgroundColor = ok ? 'var(--brand-accent)' : 'var(--red-600)';
  }

  async function evaluateBookingInputs() {
    const params = new URLSearchParams({
      check: '1',
      equipmentId: dom.bookingEqId.value,
      date: dom.bookingDate.value,
      startTime: dom.bookingStartTime.value,
      endTime: dom.bookingEndTime.value
    });
    if (!dom.bookingDate.value || !dom.bookingStartTime.value || !dom.bookingEndTime.value) {
      setBookingAlert('fail', 'Choose a date, start time and end time.');
      dom.btnSubmitBooking.disabled = true;
      return;
    }
    if (checkController) checkController.abort();
    checkController = new AbortController();
    setBookingAlert('ok', 'Checking availability with the server…');
    dom.btnSubmitBooking.disabled = true;
    try {
      const r = await api(`reservations.php?${params}`, { signal: checkController.signal });
      updateQuotaMeter(r.durationMinutes, r.available);
      if (r.available) {
        setBookingAlert('ok', `Slot is available. The server verified no overlapping bookings on ${dom.bookingDate.value}.`);
        dom.btnSubmitBooking.disabled = false;
      } else {
        showSlotProblem(r.reason, r.suggestion);
      }
    } catch (err) {
      if (err.name === 'AbortError') return;
      updateQuotaMeter(0, false);
      setBookingAlert('fail', err.message);
    }
  }
  const evaluateBookingDebounced = debounce(evaluateBookingInputs, 200);

  function showSlotProblem(reason, suggestion) {
    setBookingAlert('fail', reason);
    dom.btnSubmitBooking.disabled = true;
    if (suggestion) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-outline btn-sm';
      btn.style.marginLeft = '0.5rem';
      btn.textContent = `Use earliest free window ${suggestion.startTime}–${suggestion.endTime}`;
      btn.addEventListener('click', () => {
        dom.bookingStartTime.value = suggestion.startTime;
        dom.bookingEndTime.value = suggestion.endTime;
        evaluateBookingInputs();
      });
      dom.bookingConflictMessage.append(' ', btn);
    }
  }

  function openBookingModal(equipmentId) {
    const item = appState.equipment.find((e) => String(e.id) === String(equipmentId));
    if (!item) return;
    clearFieldErrors(dom.formReservation);
    dom.bookingEqId.value = item.id;
    dom.bookingLabBadge.textContent = `${item.labName} (${item.labRoom})`;
    dom.bookingEqSummary.innerHTML = `
      <strong>${escapeHtml(item.name)}</strong> (${escapeHtml(item.tag)})<br>
      <span style="font-size: 0.78rem; opacity: 0.9;">${escapeHtml(item.specs)} • Open ${escapeHtml(item.labOpen)}–${escapeHtml(item.labClose)}</span>`;
    const today = todayISO();
    dom.bookingDate.min = today;
    if (!dom.bookingDate.value || dom.bookingDate.value < today) dom.bookingDate.value = today;
    dom.modalBooking.showModal();
    evaluateBookingInputs();
  }

  async function handleBookingFormSubmit(e) {
    e.preventDefault();
    const form = dom.formReservation;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const body = {
      equipmentId: Number(dom.bookingEqId.value),
      studentName: form.studentName.value,
      cmsId: form.cmsId.value,
      email: form.email.value,
      department: form.department.value,
      purpose: form.purpose.value,
      supervisor: form.supervisor.value,
      date: dom.bookingDate.value,
      startTime: dom.bookingStartTime.value,
      endTime: dom.bookingEndTime.value,
      compliance: dom.bookingCompliance.checked
    };
    try {
      const created = await withLoading(dom.btnSubmitBooking, 'Reserving…', () => api('reservations.php', { method: 'POST', body }));
      clearFieldErrors(form);
      dom.modalBooking.close();
      toast(`Reservation ${created.ref} confirmed.`, 'success');
      displayVoucherPass(created);
      await Promise.all([loadCatalogue(), loadMyPasses()]);
    } catch (err) {
      if (err.status === 422 && err.fields && Object.keys(err.fields).length) {
        showFieldErrors(form, err.fields, { compliance: 'booking-compliance-check' });
        setBookingAlert('fail', err.message);
      } else if (err.status === 409 || err.status === 422 || err.status === 403) {
        if (err.fields) showFieldErrors(form, err.fields);
        showSlotProblem(err.message, err.details && err.details.suggestion);
      } else {
        reportError(err);
      }
    }
  }

  function displayVoucherPass(res) {
    dom.vRefCode.textContent = res.ref;
    dom.vStudentName.textContent = res.studentName;
    dom.vCmsId.textContent = res.cmsId;
    dom.vEquipmentName.textContent = res.equipmentName;
    dom.vAssetTag.textContent = res.equipmentTag;
    dom.vLabRoom.textContent = `${res.labName} (${res.labRoom})`;
    dom.vLabInCharge.textContent = `${res.labEngineer} (${res.labSchool})`;
    dom.vDate.textContent = res.date;
    dom.vTimeSlot.textContent = `${res.startTime} – ${res.endTime} (${hours(res.durationMinutes)} hrs)`;
    dom.vPurpose.textContent = `${res.purpose} — Sup: ${res.supervisor}`;
    dom.vTimestamp.textContent = `Issued: ${res.createdAt} PKT • Stored in SQLite via PHP PDO`;
    dom.modalPass.showModal();
  }

  // ==========================================================================
  // 8. INSTRUCTOR: scoped inventory CRUD + check-in desk
  // ==========================================================================
  async function loadInstructorPortal() {
    const lab = appState.session.lab;
    if (lab) {
      dom.instructorLabName.textContent = `${lab.name} (${lab.room})`;
      if (dom.headingInstrInventory) dom.headingInstrInventory.textContent = `Laboratory Equipment Inventory (${lab.room})`;
    }
    dom.instructorManagerName.textContent = appState.session.user ? appState.session.user.name : '—';
    dom.tbodyInstructorEquipment.innerHTML = '<tr><td colspan="7" class="text-center" style="padding: 2rem;">Loading inventory…</td></tr>';
    try {
      const data = await api('equipment.php?scope=mine');
      appState.labInventory = data.items;
      renderInstructorInventory();
    } catch (err) {
      dom.tbodyInstructorEquipment.innerHTML = `<tr><td colspan="7" class="text-center text-danger" role="alert" style="padding: 2rem;">${escapeHtml(err.message)}</td></tr>`;
    }
    await loadInstructorLedger();
  }

  function renderInstructorInventory() {
    const items = appState.labInventory;
    dom.kpiInstrTotal.textContent = `${items.length} Items`;
    if (items.length === 0) {
      dom.tbodyInstructorEquipment.innerHTML = '<tr><td colspan="7" class="text-center" style="padding: 2rem;">No equipment in this lab yet. Use “Add Equipment” to register an asset.</td></tr>';
      return;
    }
    dom.tbodyInstructorEquipment.innerHTML = items.map((item) => `
      <tr>
        <td class="font-tabular font-bold">${escapeHtml(item.tag)}</td>
        <td><strong>${escapeHtml(item.name)}</strong></td>
        <td>${escapeHtml(item.category)}</td>
        <td class="font-tabular">${Number(item.availableQty)} / ${Number(item.totalQty)}</td>
        <td><span class="status-badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td>
        <td><span class="meta-pill ${item.clearance !== 'Open' ? 'meta-pill-clearance' : ''}">${escapeHtml(item.clearance)}</span></td>
        <td class="text-right" style="white-space: nowrap;">
          <button type="button" class="btn btn-outline btn-sm btn-toggle-maint" data-id="${escapeHtml(item.id)}">${item.status === 'Maintenance' ? 'Mark Operational' : 'Log Maintenance'}</button>
          <button type="button" class="btn btn-outline btn-sm btn-edit-eq" data-id="${escapeHtml(item.id)}">Edit</button>
          <button type="button" class="btn btn-sm btn-delete-eq text-danger" data-id="${escapeHtml(item.id)}">Retire</button>
        </td>
      </tr>`).join('');
  }

  async function loadInstructorLedger() {
    const cms = dom.instructorLedgerFilter.value.trim();
    try {
      appState.labReservations = await api(`reservations.php${cms ? `?cms=${encodeURIComponent(cms)}` : ''}`);
      renderInstructorLedger();
    } catch (err) {
      dom.tbodyInstructorReservations.innerHTML = `<tr><td colspan="8" class="text-center text-danger" role="alert" style="padding: 2rem;">${escapeHtml(err.message)}</td></tr>`;
    }
  }
  const loadInstructorLedgerDebounced = debounce(loadInstructorLedger, 250);

  function renderInstructorLedger() {
    const list = appState.labReservations;
    dom.kpiInstrActive.textContent = list.filter((r) => r.status === 'CONFIRMED').length;
    dom.kpiInstrInLab.textContent = list.filter((r) => r.status === 'IN-LAB').length;
    if (list.length === 0) {
      dom.tbodyInstructorReservations.innerHTML = '<tr><td colspan="8" class="text-center" style="padding: 2rem; color: var(--color-text-muted);">No student bookings recorded for this laboratory.</td></tr>';
      return;
    }
    dom.tbodyInstructorReservations.innerHTML = list.map((r) => `
      <tr>
        <td class="font-tabular font-bold">${escapeHtml(r.ref)}</td>
        <td class="font-tabular">${escapeHtml(r.cmsId)}</td>
        <td><strong>${escapeHtml(r.studentName)}</strong></td>
        <td>${escapeHtml(r.equipmentName)}</td>
        <td class="font-tabular">${escapeHtml(r.date)} • ${escapeHtml(r.startTime)}–${escapeHtml(r.endTime)}</td>
        <td class="font-tabular">${hours(r.durationMinutes)}h</td>
        <td><span class="status-badge ${statusClass(r.status)}">${escapeHtml(r.status)}</span></td>
        <td class="text-right">
          ${r.status === 'CONFIRMED'
            ? `<button type="button" class="btn btn-secondary btn-sm btn-checkin" data-id="${escapeHtml(r.id)}">Check Out (In-Lab)</button>`
            : r.status === 'IN-LAB'
              ? `<button type="button" class="btn btn-primary btn-sm btn-inspect" data-id="${escapeHtml(r.id)}">Inspect Return</button>`
              : `<span class="badge-scope-pill" style="margin: 0;">${r.status === 'RETURNED' ? `Returned (${escapeHtml(r.returnCondition)})` : 'Cancelled'}</span>`}
        </td>
      </tr>`).join('');
  }

  async function toggleMaintenance(id, button) {
    try {
      const item = await withLoading(button, 'Saving…', () => api(`equipment.php?id=${encodeURIComponent(id)}`, { method: 'PATCH', body: { action: 'toggleMaintenance' } }));
      toast(`${item.tag} is now ${item.status}.`, 'success');
      await loadInstructorPortal();
    } catch (err) {
      reportError(err);
    }
  }

  async function deleteEquipment(id, button) {
    const item = appState.labInventory.find((e) => String(e.id) === String(id));
    if (!item || !confirm(`Retire ${item.tag} (${item.name}) permanently from inventory?`)) return;
    try {
      await withLoading(button, 'Retiring…', () => api(`equipment.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' }));
      toast(`${item.tag} retired from inventory.`, 'success');
      await loadInstructorPortal();
    } catch (err) {
      reportError(err);
    }
  }

  function openEquipmentModal(item = null) {
    const form = dom.formAddEquipment;
    form.reset();
    clearFieldErrors(form);
    dom.eqEditId.value = item ? item.id : '';
    dom.addEqTitle.textContent = item ? `Edit ${item.tag}` : 'Add Equipment to Lab Inventory';
    if (item) {
      $('eq-input-name').value = item.name;
      $('eq-input-tag').value = item.tag;
      $('eq-input-category').value = item.category;
      $('eq-input-qty').value = item.totalQty;
      $('eq-input-clearance').value = item.clearance;
      $('eq-input-specs').value = item.specs;
    }
    dom.modalAddEquipment.showModal();
  }

  async function handleEquipmentSubmit(e) {
    e.preventDefault();
    const form = dom.formAddEquipment;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const editId = dom.eqEditId.value;
    const body = {
      name: $('eq-input-name').value,
      tag: $('eq-input-tag').value,
      category: $('eq-input-category').value,
      totalQty: Number($('eq-input-qty').value),
      clearance: $('eq-input-clearance').value,
      specs: $('eq-input-specs').value
    };
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const saved = await withLoading(submitBtn, 'Saving…', () => api(
        editId ? `equipment.php?id=${encodeURIComponent(editId)}` : 'equipment.php',
        { method: editId ? 'PUT' : 'POST', body }
      ));
      dom.modalAddEquipment.close();
      toast(`${saved.tag} ${editId ? 'updated' : 'added to inventory'}.`, 'success');
      await loadInstructorPortal();
    } catch (err) {
      if (err.fields && Object.keys(err.fields).length) {
        showFieldErrors(form, err.fields, {
          name: 'eq-input-name', tag: 'eq-input-tag', category: 'eq-input-category',
          totalQty: 'eq-input-qty', clearance: 'eq-input-clearance', specs: 'eq-input-specs'
        });
      }
      reportError(err);
    }
  }

  function openInspectionModal(id) {
    const r = appState.labReservations.find((x) => String(x.id) === String(id));
    if (!r) return;
    dom.inspectionBookingId.value = r.id;
    dom.inspectionSummary.innerHTML = `
      <strong>Return of ${escapeHtml(r.equipmentName)}</strong> (${escapeHtml(r.equipmentTag)})<br>
      Student: ${escapeHtml(r.studentName)} (CMS: ${escapeHtml(r.cmsId)}) • Session: ${escapeHtml(r.startTime)}–${escapeHtml(r.endTime)}`;
    dom.formInspection.reset();
    dom.modalInspection.showModal();
  }

  async function handleInspectionSubmit(e) {
    e.preventDefault();
    const form = dom.formInspection;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const body = {
      action: 'return',
      condition: $('inspection-condition-select').value,
      notes: $('inspection-notes').value,
      checklist: ['chk-power-test', 'chk-cables', 'chk-pins'].every((cid) => $(cid).checked)
    };
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      const r = await withLoading(submitBtn, 'Saving…', () => api(`reservations.php?id=${encodeURIComponent(dom.inspectionBookingId.value)}`, { method: 'PATCH', body }));
      dom.modalInspection.close();
      toast(r.returnCondition === 'Damaged'
        ? `${r.equipmentTag} flagged as damaged and moved to Maintenance.`
        : `${r.ref} returned. Unit released back to the pool.`, r.returnCondition === 'Damaged' ? 'error' : 'success');
      await loadInstructorPortal();
    } catch (err) {
      reportError(err);
    }
  }

  async function checkInStudent(id, button) {
    try {
      const r = await withLoading(button, 'Saving…', () => api(`reservations.php?id=${encodeURIComponent(id)}`, { method: 'PATCH', body: { action: 'checkin' } }));
      toast(`${r.ref} checked out to ${r.studentName}.`, 'success');
      await loadInstructorLedger();
    } catch (err) {
      reportError(err);
    }
  }

  // ==========================================================================
  // 9. SUPER ADMIN: labs directory CRUD
  // ==========================================================================
  async function loadLabs() {
    appState.labs = await api('labs.php');
    populateLabFilter();
  }

  function populateLabFilter() {
    const current = dom.filterLab.value || 'ALL';
    dom.filterLab.innerHTML = '<option value="ALL">All Laboratories</option>' + appState.labs
      .map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)} (${escapeHtml(l.room)})</option>`).join('');
    dom.filterLab.value = appState.labs.some((l) => l.id === current) ? current : 'ALL';
  }

  async function loadSuperAdminPortal() {
    dom.tbodySuperAdminLabs.innerHTML = '<tr><td colspan="8" class="text-center" style="padding: 2rem;">Loading laboratories…</td></tr>';
    try {
      await loadLabs();
      renderSuperAdminPortal();
    } catch (err) {
      dom.tbodySuperAdminLabs.innerHTML = `<tr><td colspan="8" class="text-center text-danger" role="alert" style="padding: 2rem;">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function renderSuperAdminPortal() {
    dom.tbodySuperAdminLabs.innerHTML = appState.labs.map((lab) => `
      <tr>
        <td class="font-tabular font-bold">${escapeHtml(lab.id)}</td>
        <td><strong>${escapeHtml(lab.name)}</strong></td>
        <td>${escapeHtml(lab.room)}</td>
        <td>${escapeHtml(lab.school)}</td>
        <td>${escapeHtml(lab.engineer_name)}</td>
        <td class="font-tabular">${Number(lab.capacity)} seats</td>
        <td class="font-tabular">${escapeHtml(lab.open_time)} – ${escapeHtml(lab.close_time)}</td>
        <td class="text-right" style="white-space: nowrap;">
          <span class="meta-pill font-tabular">${Number(lab.asset_count)} Assets (${Number(lab.free_units)}/${Number(lab.total_units)} free)</span>
          ${Number(lab.asset_count) === 0 ? `<button type="button" class="btn btn-sm text-danger btn-delete-lab" data-id="${escapeHtml(lab.id)}">Decommission</button>` : ''}
        </td>
      </tr>`).join('');
  }

  async function handleAddLabSubmit(e) {
    e.preventDefault();
    const form = dom.formAddLab;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const body = {
      id: $('lab-input-code').value.trim().toUpperCase(),
      name: $('lab-input-name').value,
      room: $('lab-input-room').value,
      school: $('lab-input-school').value,
      engineerName: $('lab-input-engineer').value,
      capacity: 30
    };
    const submitBtn = form.querySelector('button[type="submit"]');
    try {
      await withLoading(submitBtn, 'Saving…', () => api('labs.php', { method: 'POST', body }));
      form.reset();
      clearFieldErrors(form);
      dom.modalAddLab.close();
      toast(`${body.id} commissioned.`, 'success');
      await loadSuperAdminPortal();
    } catch (err) {
      if (err.fields) {
        showFieldErrors(form, err.fields, { id: 'lab-input-code', name: 'lab-input-name', room: 'lab-input-room', school: 'lab-input-school', engineerName: 'lab-input-engineer' });
      }
      reportError(err);
    }
  }

  async function deleteLab(id, button) {
    if (!confirm(`Decommission ${id}? This cannot be undone.`)) return;
    try {
      await withLoading(button, 'Removing…', () => api(`labs.php?id=${encodeURIComponent(id)}`, { method: 'DELETE' }));
      toast(`${id} decommissioned.`, 'success');
      await loadSuperAdminPortal();
    } catch (err) {
      reportError(err);
    }
  }

  // ==========================================================================
  // 10. BRANDING (browser storage holds ONLY this non-sensitive UI preference)
  // ==========================================================================
  const DEFAULT_BRAND = { name: 'NUST — SEECS', sub: 'National University of Sciences & Technology', primary: '#002D62', accent: '#0D9488' };

  function applyBranding(b) {
    document.documentElement.style.setProperty('--brand-primary', b.primary);
    document.documentElement.style.setProperty('--brand-accent', b.accent);
    dom.displayInstName.textContent = b.name;
    dom.displayInstSub.textContent = b.sub;
    dom.inputTenantName.value = b.name;
    dom.inputTenantSub.value = b.sub;
    dom.inputBrandPrimary.value = b.primary;
    dom.inputBrandAccent.value = b.accent;
    dom.hexBrandPrimary.textContent = b.primary.toUpperCase();
    dom.hexBrandAccent.textContent = b.accent.toUpperCase();
  }

  function loadBrandPreference() {
    try {
      const saved = JSON.parse(localStorage.getItem(BRAND_STORAGE_KEY) || 'null');
      const hex = /^#[0-9a-fA-F]{6}$/;
      if (saved && hex.test(saved.primary) && hex.test(saved.accent)) {
        applyBranding({ ...DEFAULT_BRAND, ...saved, name: String(saved.name || DEFAULT_BRAND.name).slice(0, 60), sub: String(saved.sub || DEFAULT_BRAND.sub).slice(0, 80) });
      }
    } catch {
      /* storage unavailable — fall back to defaults */
    }
  }

  function handleBrandingSubmit(e) {
    e.preventDefault();
    const b = {
      name: dom.inputTenantName.value.trim() || DEFAULT_BRAND.name,
      sub: dom.inputTenantSub.value.trim() || DEFAULT_BRAND.sub,
      primary: dom.inputBrandPrimary.value,
      accent: dom.inputBrandAccent.value
    };
    applyBranding(b);
    try { localStorage.setItem(BRAND_STORAGE_KEY, JSON.stringify(b)); } catch { /* ignore */ }
    toast('Branding preference saved in this browser.', 'success');
  }

  function resetBranding() {
    document.documentElement.style.removeProperty('--brand-primary');
    document.documentElement.style.removeProperty('--brand-accent');
    applyBranding(DEFAULT_BRAND);
    document.documentElement.style.removeProperty('--brand-primary');
    document.documentElement.style.removeProperty('--brand-accent');
    try { localStorage.removeItem(BRAND_STORAGE_KEY); } catch { /* ignore */ }
  }

  // ==========================================================================
  // 11. SESSION / ROLE SWITCHER (server session is the source of truth)
  // ==========================================================================
  function renderUserBadge() {
    const u = appState.session.user;
    if (!u) return;
    const initials = u.name.replace(/^Engr\.\s*/, '').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
    const sub = u.role === 'student' ? `CMS: ${u.cms_id}` : u.role === 'instructor' ? `Lab In-Charge (${appState.session.lab ? appState.session.lab.id : '—'})` : 'Dean / Super Admin';
    dom.activeUserBadge.innerHTML = `
      <span class="user-avatar-circle" aria-hidden="true">${escapeHtml(initials)}</span>
      <div class="user-meta-text">
        <strong class="user-full-name">${escapeHtml(u.name)}</strong>
        <span class="user-sub-id">${escapeHtml(sub)}</span>
      </div>`;
  }

  async function showRole(role) {
    dom.viewStudent.classList.toggle('hidden', role !== 'student');
    dom.viewInstructor.classList.toggle('hidden', role !== 'instructor');
    dom.viewSuperAdmin.classList.toggle('hidden', role !== 'superadmin');
    const radio = document.querySelector(`input[name="app-role-selector"][value="${role}"]`);
    if (radio) radio.checked = true;
    renderUserBadge();
    if (role === 'student') {
      await Promise.all([loadCatalogue(), loadMyPasses()]);
    } else if (role === 'instructor') {
      await loadInstructorPortal();
    } else {
      await loadSuperAdminPortal();
    }
  }

  async function switchRole(role) {
    const previous = appState.session.user ? appState.session.user.role : 'student';
    try {
      appState.session = await api('session.php', { method: 'POST', body: { role } });
      await showRole(role);
    } catch (err) {
      reportError(err);
      const radio = document.querySelector(`input[name="app-role-selector"][value="${previous}"]`);
      if (radio) radio.checked = true;
    }
  }

  async function bootstrapSession() {
    try {
      appState.session = await api('session.php');
      await loadLabs();
      await showRole(appState.session.user.role);
    } catch (err) {
      setCatalogueState('error', err.message);
      toast(err.message, 'error');
    }
  }

  // ==========================================================================
  // 12. EVENT LISTENERS (event delegation, zero inline handlers)
  // ==========================================================================
  function initEventListeners() {
    dom.roleRadios.forEach((radio) => radio.addEventListener('change', (e) => {
      if (e.target.checked) switchRole(e.target.value);
    }));

    if (dom.btnDismissAlert) dom.btnDismissAlert.addEventListener('click', () => dom.campusAlertStrip.classList.add('hidden'));

    dom.filterKeyword.addEventListener('input', loadCatalogueDebounced);
    [dom.filterLab, dom.filterStatus, dom.filterClearance].forEach((el) => el.addEventListener('change', loadCatalogue));
    if (dom.globalSearchInput) {
      dom.globalSearchInput.addEventListener('input', (e) => {
        dom.filterKeyword.value = e.target.value;
        if (appState.session.user && appState.session.user.role !== 'student') {
          switchRole('student');
        } else {
          loadCatalogueDebounced();
        }
      });
    }
    const resetFilters = () => {
      dom.filterKeyword.value = '';
      if (dom.globalSearchInput) dom.globalSearchInput.value = '';
      dom.filterLab.value = 'ALL';
      dom.filterStatus.value = 'ALL';
      dom.filterClearance.value = 'ALL';
      loadCatalogue();
    };
    dom.btnResetFilters.addEventListener('click', resetFilters);
    dom.btnEmptyReset.addEventListener('click', resetFilters);
    dom.btnRetryCatalogue.addEventListener('click', loadCatalogue);

    // Delegated clicks for dynamically rendered rows/cards
    dom.catalogueGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.btn-initiate-booking');
      if (btn) openBookingModal(btn.dataset.id);
    });
    dom.studentPassesContainer.addEventListener('click', (e) => {
      const view = e.target.closest('.btn-view-voucher');
      if (view) {
        const res = appState.myReservations.find((r) => String(r.id) === view.dataset.passId);
        if (res) displayVoucherPass(res);
      }
      const cancel = e.target.closest('.btn-cancel-pass');
      if (cancel) cancelReservation(cancel.dataset.passId, cancel);
    });
    dom.tbodyInstructorEquipment.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.classList.contains('btn-toggle-maint')) toggleMaintenance(t.dataset.id, t);
      if (t.classList.contains('btn-edit-eq')) openEquipmentModal(appState.labInventory.find((x) => String(x.id) === t.dataset.id));
      if (t.classList.contains('btn-delete-eq')) deleteEquipment(t.dataset.id, t);
    });
    dom.tbodyInstructorReservations.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.classList.contains('btn-checkin')) checkInStudent(t.dataset.id, t);
      if (t.classList.contains('btn-inspect')) openInspectionModal(t.dataset.id);
    });
    dom.tbodySuperAdminLabs.addEventListener('click', (e) => {
      const t = e.target.closest('.btn-delete-lab');
      if (t) deleteLab(t.dataset.id, t);
    });

    // Booking modal
    [dom.bookingDate, dom.bookingStartTime, dom.bookingEndTime].forEach((el) => el.addEventListener('change', evaluateBookingDebounced));
    dom.btnCloseBooking.addEventListener('click', () => dom.modalBooking.close());
    dom.btnCancelBooking.addEventListener('click', () => dom.modalBooking.close());
    dom.formReservation.addEventListener('submit', handleBookingFormSubmit);
    dom.btnClosePass.addEventListener('click', () => dom.modalPass.close());
    dom.btnDismissPass.addEventListener('click', () => dom.modalPass.close());
    dom.btnPrintVoucher.addEventListener('click', () => window.print());

    // Instructor
    dom.instructorLedgerFilter.addEventListener('input', loadInstructorLedgerDebounced);
    dom.btnOpenAddEquipment.addEventListener('click', () => openEquipmentModal());
    dom.btnCloseAddEq.addEventListener('click', () => dom.modalAddEquipment.close());
    dom.btnCancelAddEq.addEventListener('click', () => dom.modalAddEquipment.close());
    dom.formAddEquipment.addEventListener('submit', handleEquipmentSubmit);
    dom.btnCloseInspection.addEventListener('click', () => dom.modalInspection.close());
    dom.btnCancelInspection.addEventListener('click', () => dom.modalInspection.close());
    dom.formInspection.addEventListener('submit', handleInspectionSubmit);

    // Super admin
    dom.btnOpenAddLab.addEventListener('click', () => { clearFieldErrors(dom.formAddLab); dom.modalAddLab.showModal(); });
    dom.btnCloseAddLab.addEventListener('click', () => dom.modalAddLab.close());
    dom.btnCancelAddLab.addEventListener('click', () => dom.modalAddLab.close());
    dom.formAddLab.addEventListener('submit', handleAddLabSubmit);
    dom.inputBrandPrimary.addEventListener('input', (e) => { dom.hexBrandPrimary.textContent = e.target.value.toUpperCase(); });
    dom.inputBrandAccent.addEventListener('input', (e) => { dom.hexBrandAccent.textContent = e.target.value.toUpperCase(); });
    dom.formBrandingCustomizer.addEventListener('submit', handleBrandingSubmit);
    dom.btnResetBranding.addEventListener('click', resetBranding);
  }

  // ==========================================================================
  // 13. BOOTSTRAP
  // ==========================================================================
  document.addEventListener('DOMContentLoaded', () => {
    initEventListeners();
    loadBrandPreference();
    bootstrapSession();
  });
})();
