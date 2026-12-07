const DEBT_TYPES = ['installment', 'loan', 'credit card', 'personal'];
const DEBT_INTEREST_TYPES = ['none', 'flat', 'reducing'];
let debtPaymentTargetId = null;

function debtEscape(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
}

function debtParseDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
}

function debtDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function debtDateForMonth(year, monthIndex, day) {
    const normalizedYear = year + Math.floor(monthIndex / 12);
    const normalizedMonth = ((monthIndex % 12) + 12) % 12;
    if (!Number.isInteger(normalizedYear) || normalizedYear < 100 || normalizedYear > 9999) return null;
    const lastDay = new Date(normalizedYear, normalizedMonth + 1, 0).getDate();
    return new Date(normalizedYear, normalizedMonth, Math.min(day, lastDay));
}

function debtNextDueDate(debt, today = new Date()) {
    const dueDay = Number(debt.dueDay);
    const startDate = debtParseDate(debt.startDate);
    if (!Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31 || !startDate) return null;
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let monthIndex = todayDate.getMonth();
    let year = todayDate.getFullYear();
    for (let attempt = 0; attempt < 1200; attempt++) {
        const dueDate = debtDateForMonth(year, monthIndex, dueDay);
        if (!dueDate) return null;
        if (dueDate >= todayDate && dueDate >= startDate) return dueDate;
        monthIndex++;
        if (monthIndex > 11) {
            monthIndex = 0;
            year++;
        }
    }
    return null;
}

function debtPaymentPrincipal(payment) {
    const storedPrincipal = Number(payment.principalPaid);
    if (Number.isFinite(storedPrincipal)) return storedPrincipal;
    return Number(payment.amount) || 0;
}

function debtGetState(debt) {
    const original = Number(debt.originalAmount) || 0;
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    const principalPaid = payments.reduce((total, payment) => total + debtPaymentPrincipal(payment), 0);
    const balance = Math.max(0, original - principalPaid);
    const paid = Math.min(original, Math.max(0, original - balance));
    const monthlyPayment = Number(debt.monthlyPayment) || 0;
    const rate = debt.interestType === 'reducing' ? Math.max(0, Number(debt.annualRate) || 0) / 1200 : 0;
    let remainingMonths = 0;
    let neverAtPayment = false;

    if (balance > 0) {
        if (debt.interestType === 'reducing' && rate > 0) {
            const monthlyInterest = balance * rate;
            if (monthlyPayment <= monthlyInterest) {
                neverAtPayment = true;
            } else {
                const monthCount = -Math.log(1 - (rate * balance / monthlyPayment)) / Math.log(1 + rate);
                remainingMonths = Number.isFinite(monthCount) ? Math.ceil(monthCount) : null;
            }
        } else {
            remainingMonths = Math.ceil(balance / monthlyPayment);
        }
    }

    return { original, balance, paid, monthlyPayment, remainingMonths, neverAtPayment, monthlyInterest: balance * rate };
}

function debtProjectedPayoffDate(debt, state, today = new Date()) {
    if (state.balance <= 0 || state.neverAtPayment || !Number.isFinite(state.remainingMonths)) return null;
    const nextDue = debtNextDueDate(debt, today);
    if (!nextDue) return null;
    return debtDateForMonth(
        nextDue.getFullYear(),
        nextDue.getMonth() + state.remainingMonths - 1,
        Number(debt.dueDay)
    );
}

function debtFormatDate(date, options = { year: 'numeric', month: 'short', day: 'numeric' }) {
    return date ? date.toLocaleDateString('en-US', options) : 'n/a';
}

function debtTypeLabel(value) {
    return value.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function debtDueUrgency(date, today = new Date()) {
    if (!date) return null;
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dayDifference = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate())) / 86400000);
    if (dayDifference < 0) return 'overdue';
    if (dayDifference <= 3) return 'soon';
    return null;
}

function debtRenderPaymentHistory(debt) {
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    if (!payments.length) return '';
    return `
      <details class="debt-payment-history">
        <summary>Payment history (${payments.length})</summary>
        <div class="debt-payment-history-list">
          ${payments.slice().reverse().map(payment => `
            <div class="debt-payment-history-row">
              <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
              <span class="debt-amount" data-privacy-value>$${formatCurrency(Number(payment.amount) || 0)}</span>
              ${debt.interestType === 'reducing' ? `
                <small data-privacy-value>Interest $${formatCurrency(Number(payment.interestAmount) || 0)} · Principal $${formatCurrency(debtPaymentPrincipal(payment))} · Balance before $${formatCurrency(Number(payment.balanceBeforePayment) || 0)}</small>
              ` : ''}
              <small>${payment.source ? debtEscape(payment.source) : 'No source entered'}</small>
            </div>
          `).join('')}
        </div>
      </details>
    `;
}

async function renderDebts() {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = await getAll(STORE_DEBTS);
    debts.sort((left, right) =>
        String(left.createdAt || '').localeCompare(String(right.createdAt || '')) ||
        Number(left.id) - Number(right.id)
    );
    const today = new Date();
    const activeDebts = debts.map(debt => ({ debt, state: debtGetState(debt) }))
        .filter(item => item.state.balance > 0);
    const totalRemaining = activeDebts.reduce((total, item) => total + item.state.balance, 0);
    const totalMonthly = activeDebts.reduce((total, item) => total + item.state.monthlyPayment, 0);
    const projectedDates = activeDebts.map(item => ({
        ...item,
        date: debtProjectedPayoffDate(item.debt, item.state, today)
    }));
    const debtFreeDate = projectedDates.some(item => item.state.neverAtPayment)
        ? 'n/a'
        : debtFormatDate(projectedDates.filter(item => item.date)
            .reduce((latest, item) => !latest || item.date > latest ? item.date : latest, null),
        { year: 'numeric', month: 'short' });

    document.getElementById('debts-summary-remaining').textContent = `$${formatCurrency(totalRemaining)}`;
    document.getElementById('debts-summary-monthly').textContent = `$${formatCurrency(totalMonthly)}`;
    document.getElementById('debts-summary-count').textContent = String(activeDebts.length);
    document.getElementById('debts-summary-date').textContent = debtFreeDate;

    if (!debts.length) {
        list.innerHTML = `
          <div class="debts-empty-state">
            <i class="fas fa-file-invoice-dollar" aria-hidden="true"></i>
            <h3>No debts yet</h3>
            <p>Add a debt to start tracking your balance and payments.</p>
            <button type="button" class="btn btn-primary" data-debt-action="add"><i class="fas fa-plus"></i> Add debt</button>
          </div>
        `;
        return;
    }

    list.innerHTML = debts.map(debt => {
        const state = debtGetState(debt);
        const isPaid = state.balance <= 0;
        const nextDue = isPaid ? null : debtNextDueDate(debt, today);
        const dueUrgency = debtDueUrgency(nextDue, today);
        const projectedDate = debtProjectedPayoffDate(debt, state, today);
        const percentPaid = state.original ? Math.min(100, Math.max(0, state.paid / state.original * 100)) : 0;
        const interestLabel = debt.interestType === 'reducing'
            ? `Reducing · ${Number(debt.annualRate) || 0}% annual`
            : debt.interestType === 'none' ? 'No interest' : 'Flat';
        const remainingLabel = isPaid
            ? 'Paid off'
            : state.neverAtPayment ? 'Never at this payment' : `${state.remainingMonths} months`;
        const warning = state.neverAtPayment
            ? '<p class="debt-warning" role="status"><i class="fas fa-exclamation-triangle" aria-hidden="true"></i><span>Monthly payment does not cover monthly interest. This debt will never be paid off at this payment.</span></p>'
            : '';
        return `
          <article class="debt-card${isPaid ? ' debt-card--paid' : ''}">
            <div class="debt-card-heading">
              <div class="debt-card-title">
                <h3>${debtEscape(debt.name)}</h3>
                <div class="debt-interest-chips">
                  <span class="debt-interest-chip">${debtEscape(interestLabel)}</span>
                </div>
              </div>
              <div class="debt-card-badges">
                <span class="debt-type-chip">${debtEscape(debtTypeLabel(debt.type))}</span>
                ${isPaid ? '<span class="debt-paid-badge"><i class="fas fa-check-circle" aria-hidden="true"></i> Paid off</span>' : ''}
              </div>
            </div>
            <div class="debt-progress">
              <div class="debt-progress-track" role="progressbar" aria-label="Debt paid" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percentPaid.toFixed(1)}">
                <span style="width: ${percentPaid.toFixed(1)}%"></span>
              </div>
              <div class="debt-progress-labels">
                <span>Paid <strong class="debt-amount" data-privacy-value>$${formatCurrency(state.paid)}</strong> of <strong class="debt-amount" data-privacy-value>$${formatCurrency(state.original)}</strong></span>
                <strong class="debt-progress-percent">${percentPaid.toFixed(0)}%</strong>
              </div>
            </div>
            ${warning}
            <div class="debt-details-grid">
              <div><span>Remaining</span><strong class="debt-amount" data-privacy-value>$${formatCurrency(state.balance)}</strong></div>
              <div><span>Monthly payment</span><strong class="debt-amount" data-privacy-value>$${formatCurrency(state.monthlyPayment)}</strong></div>
              <div><span>Remaining months</span><strong>${remainingLabel}</strong></div>
              <div><span>Projected payoff</span><strong>${isPaid ? 'Paid off' : debtFormatDate(projectedDate, { year: 'numeric', month: 'short' })}</strong></div>
              <div><span>Next due</span><strong class="${dueUrgency ? `debt-due debt-due--${dueUrgency}` : 'debt-due'}">${isPaid ? '—' : dueUrgency ? `<i class="fas ${dueUrgency === 'overdue' ? 'fa-exclamation-circle' : 'fa-clock'}" aria-hidden="true"></i> ${dueUrgency === 'overdue' ? 'Overdue: ' : 'Due soon: '}${debtEscape(debtFormatDate(nextDue))}` : debtEscape(debtFormatDate(nextDue))}</strong></div>
              <div><span>Source</span><strong>${debtEscape(debt.source || '—')}</strong></div>
            </div>
            ${debt.notes ? `<p class="debt-notes">${debtEscape(debt.notes)}</p>` : ''}
            ${debtRenderPaymentHistory(debt)}
            <div class="debt-card-actions">
              ${!isPaid ? `<button class="btn btn-primary debt-record-payment-btn" type="button" data-debt-action="payment" data-debt-id="${debt.id}">Record payment</button>` : ''}
              <button class="btn btn-outline debt-icon-action" type="button" data-debt-action="edit" data-debt-id="${debt.id}" title="Edit debt" aria-label="Edit ${debtEscape(debt.name)}"><i class="fas fa-edit" aria-hidden="true"></i></button>
              ${debt.payments?.length ? `<button class="btn btn-outline debt-icon-action" type="button" data-debt-action="undo" data-debt-id="${debt.id}" title="Undo last payment" aria-label="Undo last payment for ${debtEscape(debt.name)}"><i class="fas fa-undo" aria-hidden="true"></i></button>` : ''}
              <button class="btn btn-danger debt-icon-action debt-delete-btn" type="button" data-debt-action="delete" data-debt-id="${debt.id}" aria-label="Delete ${debtEscape(debt.name)}" title="Delete debt"><i class="fas fa-trash-alt" aria-hidden="true"></i></button>
            </div>
          </article>
        `;
    }).join('');
}

function debtOpenEditModal(debt = null) {
    const modal = document.getElementById('debts-edit-modal');
    const form = document.getElementById('debts-form');
    form.reset();
    document.getElementById('debts-modal-title').textContent = debt ? 'Edit debt' : 'Add debt';
    document.getElementById('debts-id').value = debt ? debt.id : '';
    document.getElementById('debts-name').value = debt?.name || '';
    document.getElementById('debts-type').value = debt?.type || 'installment';
    document.getElementById('debts-interest-type').value = debt?.interestType || 'none';
    document.getElementById('debts-rate').value = debt?.annualRate ?? 0;
    document.getElementById('debts-original').value = debt?.originalAmount ?? '';
    document.getElementById('debts-monthly').value = debt?.monthlyPayment ?? '';
    document.getElementById('debts-due-day').value = debt?.dueDay ?? new Date().getDate();
    document.getElementById('debts-start-date').value = debt?.startDate || debtDateKey(new Date());
    document.getElementById('debts-source').value = debt?.source || '';
    document.getElementById('debts-notes').value = debt?.notes || '';
    debtUpdateInterestFields();
    modal.classList.add('active');
}

function debtUpdateInterestFields() {
    const reducing = document.getElementById('debts-interest-type').value === 'reducing';
    const originalAmountInput = document.getElementById('debts-original');
    document.getElementById('debts-rate-group').hidden = !reducing;
    document.getElementById('debts-rate').required = reducing;
    document.getElementById('debts-original-label').textContent = reducing
        ? 'Original principal ($)'
        : 'Total payable amount ($)';
    originalAmountInput.placeholder = reducing ? 'e.g. 50000' : 'e.g. 12000';
    document.querySelector('.debts-flat-amount-hint').hidden = reducing;
}

function debtCloseModal(id) {
    document.getElementById(id).classList.remove('active');
}

async function debtSave(event) {
    event.preventDefault();
    const idValue = document.getElementById('debts-id').value;
    const name = document.getElementById('debts-name').value.trim();
    const type = document.getElementById('debts-type').value;
    const interestType = document.getElementById('debts-interest-type').value;
    const originalAmount = Number(document.getElementById('debts-original').value);
    const monthlyPayment = Number(document.getElementById('debts-monthly').value);
    const dueDay = Number(document.getElementById('debts-due-day').value);
    const startDate = document.getElementById('debts-start-date').value;
    const annualRate = Number(document.getElementById('debts-rate').value);

    if (!name || !DEBT_TYPES.includes(type) || !DEBT_INTEREST_TYPES.includes(interestType) ||
        !Number.isFinite(originalAmount) || originalAmount <= 0 ||
        !Number.isFinite(monthlyPayment) || monthlyPayment <= 0 ||
        !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31 ||
        !debtParseDate(startDate) ||
        (interestType === 'reducing' && (!Number.isFinite(annualRate) || annualRate < 0))) {
        showToast('Check the debt details. Amounts and monthly payment must be positive, and dates and due day must be valid.', 'error');
        return;
    }

    try {
        const debt = {
            name,
            type,
            interestType,
            annualRate: interestType === 'reducing' ? annualRate : 0,
            originalAmount,
            monthlyPayment,
            dueDay,
            startDate,
            source: document.getElementById('debts-source').value.trim(),
            notes: document.getElementById('debts-notes').value.trim(),
            createdAt: new Date().toISOString(),
            payments: []
        };
        if (idValue) {
            const existing = (await getAll(STORE_DEBTS)).find(item => String(item.id) === idValue);
            if (!existing) throw new Error('The debt could not be found.');
            debt.id = existing.id;
            debt.createdAt = existing.createdAt;
            debt.payments = Array.isArray(existing.payments) ? existing.payments : [];
            await updateRecord(STORE_DEBTS, debt);
        } else {
            await add(STORE_DEBTS, debt);
        }
        debtCloseModal('debts-edit-modal');
        await renderDebts();
        showToast(idValue ? 'Debt updated' : 'Debt added', 'success');
    } catch (error) {
        console.error('Error saving debt:', error);
        showToast(`Could not save debt: ${error.message}`, 'error');
    }
}

async function debtOpenDetail(id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    const state = debtGetState(debt);
    const count = debtPaymentCount(debt);
    const total = state.totalPayments;
    const completed = debt.status === 'completed' || state.balance <= 0;
    const percent = total
        ? Math.min(100, Math.max(0, count / total * 100))
        : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
    const nextDate = debtGetNextPaymentDate(debt);
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    let estimate = null;
    if (!debt.termMonths && state.remainingMonths > 0 && nextDate) {
        estimate = debtAddMonths(nextDate, state.remainingMonths * (Number(debt.frequencyMonths) || 1));
    }
    const completionDate = debt.termMonths && firstDate
        ? debtAddMonths(firstDate, debt.termMonths)
        : estimate;
    const payments = (Array.isArray(debt.payments) ? debt.payments : [])
        .slice()
        .sort((left, right) =>
            String(right.date || '').localeCompare(String(left.date || '')) ||
            String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
        .map(payment => `
            <div class="debt-detail-history-row">
                <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
                <strong>${formatCurrency(debtRoundCents(payment.amount))}</strong>
            </div>
        `).join('');

    document.getElementById('debt-detail-kind').textContent =
        debt.kind === 'subscription' ? 'Subscription' : 'Installment';
    document.getElementById('debt-detail-purpose').textContent =
        debt.purpose || debt.name;
    document.getElementById('debt-detail-provider').textContent =
        debt.provider || 'No provider';
    document.getElementById('debt-detail-content').innerHTML = `
        <div class="debt-card-heading">
            <strong>${formatCurrency(state.monthlyPayment)}</strong>
            <span>${debtEscape(debtFrequencyLabel(debt))}</span>
            <span>${debtEscape(nextDate ? debtDueLabel(debt) : (completed ? 'Completed' : 'No upcoming payment'))}</span>
        </div>
        ${total
            ? `<p>${count} of ${total} payments</p>`
            : `<p>${count} payments made</p>`}
        <div class="debt-detail-summary">
            ${debt.totalPrice !== null
                ? `<div class="debt-detail-summary-item"><span>Purchase price</span><strong>${formatCurrency(debtRoundCents(debt.totalPrice))}</strong></div>`
                : ''}
            <div class="debt-detail-summary-item"><span>Installment</span><strong>${formatCurrency(state.monthlyPayment)}</strong></div>
            <div class="debt-detail-summary-item"><span>Remaining</span><strong>${formatCurrency(state.balance)}</strong></div>
        </div>
        <div class="debt-progress">
            <div class="debt-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(1)}">
                <span style="width:${percent.toFixed(1)}%"></span>
            </div>
            <div class="debt-progress-labels">
                <span>${total ? `${count} of ${total} payments` : `${count} payments made`}</span>
                <strong>${percent.toFixed(0)}%</strong>
            </div>
            <p>${completionDate
                ? `${debt.termMonths ? 'Estimated completion' : 'Estimated completion'}: ${debtFormatDate(completionDate, { year: 'numeric', month: 'short' })}${debt.termMonths ? '' : ' (estimate)'}`
                : 'Estimated completion: n/a'}</p>
        </div>
        <div class="debt-detail-list">
            <div class="debt-detail-row"><span>Next payment date</span><strong>${nextDate ? debtFormatDate(nextDate) : 'n/a'}</strong></div>
            <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div>
            <div class="debt-detail-row"><span>Payment account</span><strong>${debtEscape(debtResolveAccount(debt))}</strong></div>
            <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${debt.reminderDaysBefore} days before` : 'Off'}</strong></div>
            <div class="debt-detail-row"><span>Start date</span><strong>${debtFormatDate(debtParseDate(debt.firstPaymentDate || debt.startDate))}</strong></div>
        </div>
        <h3>Payment history</h3>
        <div class="debt-detail-history">
            ${payments || '<p>No payments yet</p>'}
        </div>
        <div class="debt-detail-actions">
            ${completed ? '' : `<button type="button" class="btn btn-primary" data-debt-detail-action="payment" data-debt-id="${debt.id}">Record payment (${total ? `${count}/${total}` : count})</button>`}
            <button type="button" class="btn btn-outline" data-debt-detail-action="edit" data-debt-id="${debt.id}">Edit</button>
            ${!completed ? `<button type="button" class="btn btn-secondary" data-debt-detail-action="complete" data-debt-id="${debt.id}">Mark as complete</button>` : ''}
            ${count ? `<button type="button" class="btn btn-outline" data-debt-detail-action="undo" data-debt-id="${debt.id}">Undo last payment</button>` : ''}
            <button type="button" class="btn btn-danger" data-debt-detail-action="delete" data-debt-id="${debt.id}">Delete</button>
        </div>
    `;
    document.getElementById('debt-detail-modal').classList.add('active');
}

async function debtOpenPaymentDialog(id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt || debt.status === 'completed') return;
    debtPaymentTargetId = debt.id;
    const nextDate = debtGetNextPaymentDate(debt) || new Date();
    document.getElementById('debt-payment-cycle-date').value = debtDateKey(nextDate);
    document.getElementById('debt-payment-cycle-amount').value =
        debtRoundCents(debt.monthlyPayment).toFixed(2);
    document.getElementById('debt-payment-dialog').classList.add('active');
}

async function debtHandleAction(event) {
    const button = event.target.closest('[data-debt-action], [data-debt-detail-action]');
    if (!button) return;
    const action = button.dataset.debtAction || button.dataset.debtDetailAction;
    if (action === 'add') {
        debtOpenEditModal();
        return;
    }
    const id = button.dataset.debtId;
    if (!id) return;
    if (action === 'detail') {
        await debtOpenDetail(id);
        return;
    }
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) return;
    if (action === 'edit') {
        debtCloseModal('debt-detail-modal');
        debtOpenEditModal(debt);
    } else if (action === 'payment') {
        debtCloseModal('debt-detail-modal');
        await debtOpenPaymentDialog(id);
    } else if (action === 'complete') {
        if (await showConfirm('Mark this debt as complete without recording the remaining payments?')) {
            debt.status = 'completed';
            debt.reminderEnabled = false;
            await updateRecord(STORE_DEBTS, debt);
            debtCloseModal('debt-detail-modal');
            await renderDebts();
            showToast('Debt marked as complete', 'success');
        }
    } else if (action === 'undo') {
        const payments = Array.isArray(debt.payments) ? debt.payments.slice() : [];
        if (!payments.length) return;
        const latest = payments
            .filter(payment => debtParseDate(payment.date))
            .sort((left, right) =>
                String(right.date).localeCompare(String(left.date)) ||
                String(right.createdAt || '').localeCompare(String(left.createdAt || '')))[0] ||
            payments[payments.length - 1];
        if (await showConfirm('Undo the most recent payment?')) {
            debt.payments = payments.filter(payment => payment.id !== latest.id);
            debt.status = 'active';
            await updateRecord(STORE_DEBTS, debt);
            debtCloseModal('debt-detail-modal');
            await renderDebts();
            showToast('Last payment undone', 'success');
        }
    } else if (action === 'delete') {
        if (await showConfirm(`Delete "${debt.purpose || debt.name}" and its payment history?`)) {
            await remove(STORE_DEBTS, debt.id);
            debtCloseModal('debt-detail-modal');
            await renderDebts();
            showToast('Debt deleted', 'success');
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    const kind = document.getElementById('debts-kind');
    const provider = document.getElementById('debts-provider');
    const term = document.getElementById('debts-term-months');
    const endDate = document.getElementById('debts-end-date');
    const firstDate = document.getElementById('debts-start-date-new');
    const purposeContainer = document.querySelector('.debts-purpose-chips');
    const reminderContainer = document.querySelector('.debts-reminder-chips');
    kind?.addEventListener('change', debtUpdateKindFields);
    provider?.addEventListener('change', () => {
        const other = document.getElementById('debts-provider-other');
        other.hidden = provider.value !== 'Other';
        if (!other.hidden) other.focus();
    });
    term?.addEventListener('change', () => debtUpdateEndDateFields('term'));
    endDate?.addEventListener('change', () => debtUpdateEndDateFields('end'));
    firstDate?.addEventListener('change', () => debtUpdateEndDateFields(
        term?.value ? 'term' : 'end'
    ));
    purposeContainer?.addEventListener('click', event => {
        const chip = event.target.closest('[data-debt-purpose]');
        if (!chip) return;
        document.getElementById('debts-purpose').value = chip.dataset.debtPurpose;
    });
    reminderContainer?.addEventListener('click', event => {
        const chip = event.target.closest('[data-reminder-days]');
        if (!chip) return;
        reminderContainer.querySelectorAll('[data-reminder-days]').forEach(item =>
            item.classList.toggle('active', item === chip));
    });
    document.getElementById('debts-list')?.addEventListener('click', debtHandleAction);
    document.getElementById('debts-list')?.addEventListener('keydown', event => {
        if ((event.key === 'Enter' || event.key === ' ') &&
            event.target.matches('[data-debt-action="detail"]')) {
            event.preventDefault();
            debtOpenDetail(event.target.dataset.debtId);
        }
    });
    document.getElementById('debt-detail-modal')?.addEventListener('click', event => {
        if (event.target.id === 'debt-detail-modal') debtCloseModal('debt-detail-modal');
    });
    document.getElementById('debt-detail-close')?.addEventListener('click',
        () => debtCloseModal('debt-detail-modal'));
    document.getElementById('debt-detail-content')?.addEventListener('click', debtHandleAction);
    document.getElementById('debt-payment-cancel')?.addEventListener('click',
        () => debtCloseModal('debt-payment-dialog'));
    document.getElementById('debt-payment-dialog')?.addEventListener('click', event => {
        if (event.target.id === 'debt-payment-dialog') debtCloseModal('debt-payment-dialog');
    });
    document.getElementById('debts-cancel-btn')?.addEventListener('click',
        () => debtCloseModal('debts-edit-modal'));
});

async function debtOpenPayment(id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    debtPaymentTargetId = debt.id;
    document.getElementById('debts-payment-date').value = debtDateKey(new Date());
    document.getElementById('debts-payment-amount').value = Number(debt.monthlyPayment) || '';
    document.getElementById('debts-payment-source').value = debt.source || '';
    document.getElementById('debts-payment-modal').classList.add('active');
}

async function debtRecordPayment(event) {
    event.preventDefault();
    const dateValue = document.getElementById('debts-payment-date').value;
    const amount = Number(document.getElementById('debts-payment-amount').value);
    if (!debtParseDate(dateValue) || !Number.isFinite(amount) || amount <= 0) {
        showToast('Enter a valid payment date and a positive amount.', 'error');
        return;
    }

    try {
        const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(debtPaymentTargetId));
        if (!debt) throw new Error('The debt could not be found.');
        const state = debtGetState(debt);
        if (state.balance <= 0) throw new Error('This debt is already paid off.');
        const interestAmount = debt.interestType === 'reducing' ? state.monthlyInterest : 0;
        const principalPaid = debt.interestType === 'reducing'
            ? amount - interestAmount
            : Math.min(amount, state.balance);
        debt.payments = Array.isArray(debt.payments) ? debt.payments : [];
        debt.payments.push({
            date: dateValue,
            amount,
            source: document.getElementById('debts-payment-source').value.trim(),
            interestAmount,
            principalPaid,
            balanceBeforePayment: state.balance,
            createdAt: new Date().toISOString()
        });
        await updateRecord(STORE_DEBTS, debt);
        debtCloseModal('debts-payment-modal');
        await renderDebts();
        showToast('Payment recorded', 'success');
    } catch (error) {
        console.error('Error recording debt payment:', error);
        showToast(`Could not record payment: ${error.message}`, 'error');
    }
}

async function debtHandleAction(event) {
    const button = event.target.closest('[data-debt-action]');
    if (!button) return;
    const action = button.dataset.debtAction;
    if (action === 'add') {
        debtOpenEditModal();
        return;
    }
    const id = button.dataset.debtId;
    if (!id) return;
    try {
        const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === id);
        if (!debt) throw new Error('The debt could not be found.');
        if (action === 'edit') {
            debtOpenEditModal(debt);
        } else if (action === 'payment') {
            await debtOpenPayment(id);
        } else if (action === 'delete' && await showConfirm(`Delete "${debt.name}" and its payment history?`)) {
            await remove(STORE_DEBTS, debt.id);
            await renderDebts();
            showToast('Debt deleted', 'success');
        } else if (action === 'undo' && Array.isArray(debt.payments) && debt.payments.length) {
            if (!await showConfirm('Undo the most recently recorded payment for this debt?')) return;
            debt.payments.pop();
            await updateRecord(STORE_DEBTS, debt);
            await renderDebts();
            showToast('Last payment undone', 'success');
        }
    } catch (error) {
        console.error('Error updating debt:', error);
        showToast(`Could not update debt: ${error.message}`, 'error');
    }
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('debts-add-btn').addEventListener('click', () => debtOpenEditModal());
    document.getElementById('debts-list').addEventListener('click', debtHandleAction);
    document.getElementById('debts-form').addEventListener('submit', debtSave);
    document.getElementById('debts-payment-form').addEventListener('submit', debtRecordPayment);
    document.getElementById('debts-cancel-btn').addEventListener('click', () => debtCloseModal('debts-edit-modal'));
    document.getElementById('debts-payment-cancel').addEventListener('click', () => debtCloseModal('debts-payment-modal'));
    document.getElementById('debts-interest-type').addEventListener('change', debtUpdateInterestFields);
    ['debts-edit-modal', 'debts-payment-modal'].forEach(id => {
        document.getElementById(id).addEventListener('click', event => {
            if (event.target.id === id) debtCloseModal(id);
        });
    });
});

function debtRoundCents(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 0;
    return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function debtAddMonths(date, months) {
    if (!date) return null;
    const day = date.getDate();
    const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, lastDay));
    return target;
}

function debtPaymentCount(debt) {
    return Array.isArray(debt.payments) ? debt.payments.length : 0;
}

function debtGetState(debt) {
    const original = debtRoundCents(debt.originalAmount);
    const principalPaid = (Array.isArray(debt.payments) ? debt.payments : [])
        .reduce((total, payment) => {
            const storedPrincipal = Number(payment.principalPaid);
            const principal = Number.isFinite(storedPrincipal) && storedPrincipal >= 0
                ? debtRoundCents(storedPrincipal)
                : debtRoundCents(payment.amount);
            return debtRoundCents(total + principal);
        }, 0);
    const balance = debtRoundCents(Math.max(0, original - principalPaid));
    const paid = debtRoundCents(Math.min(original, Math.max(0, original - balance)));
    const monthlyPayment = debtRoundCents(debt.monthlyPayment);
    const totalPayments = debt.termMonths
        ? Math.ceil(debt.termMonths / Math.max(1, Number(debt.frequencyMonths) || 1))
        : null;
    const remainingMonths = balance > 0 && monthlyPayment > 0
        ? Math.ceil(balance / monthlyPayment)
        : 0;
    return { original, principalPaid, balance, paid, monthlyPayment, totalPayments, remainingMonths };
}

function debtGetNextPaymentDate(debt, today = new Date()) {
    if (debt.status === 'completed') return null;
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    if (!firstDate) return null;
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const count = debtPaymentCount(debt);
    let nextDate = debtAddMonths(firstDate, count * frequency);
    if (!nextDate) return null;
    if (debt.termMonths) {
        const endDate = debtAddMonths(firstDate, debt.termMonths);
        if (nextDate > endDate) return null;
    }
    return nextDate;
}

function debtDueLabel(debt, today = new Date()) {
    const date = debtGetNextPaymentDate(debt, today);
    if (!date) return debt.status === 'completed' ? 'Completed' : 'No upcoming payment';
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const difference = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate())) / 86400000);
    if (difference < 0) return `Overdue by ${Math.abs(difference)} days`;
    if (difference === 0) return 'Due today';
    return `Payment due in ${difference} days`;
}

function debtFrequencyLabel(debt) {
    const frequency = Number(debt.frequencyMonths) || 1;
    if (frequency === 1) return 'Every month';
    return `Every ${frequency} months`;
}

function debtResolveCategory(debt) {
    if (debt.categoryId) {
        const category = categories.find(item => String(item.id) === String(debt.categoryId));
        if (category) return category.name;
    }
    return debt.category || 'Debt Repayment';
}

function debtResolveAccount(debt) {
    if (debt.accountId) {
        const account = savingsAccounts.find(item => String(item.id) === String(debt.accountId));
        if (account) return account.name;
    }
    return 'No account';
}

function debtFormatDate(date, options) {
    if (!date) return 'n/a';
    return date.toLocaleDateString(undefined, options || { year: 'numeric', month: 'short', day: 'numeric' });
}

async function renderDebts() {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = await getAll(STORE_DEBTS);
    const today = new Date();
    const active = debts.filter(debt => debt.status !== 'completed');
    const totalRemaining = active.reduce((total, debt) => total + debtGetState(debt).balance, 0);
    const monthlyCommitments = active.reduce((total, debt) => {
        if (debt.kind === 'subscription') return debtRoundCents(total + debtGetState(debt).monthlyPayment);
        const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
        return debtRoundCents(total + (debtGetState(debt).monthlyPayment / frequency));
    }, 0);

    const payoffDates = active.map(debt => {
        const state = debtGetState(debt);
        if (debt.termMonths) {
            const first = debtParseDate(debt.firstPaymentDate || debt.startDate);
            return first ? debtAddMonths(first, debt.termMonths) : null;
        }
        if (state.balance <= 0 || state.monthlyPayment <= 0) return null;
        const next = debtGetNextPaymentDate(debt, today);
        return next ? debtAddMonths(next, state.remainingMonths * (Number(debt.frequencyMonths) || 1)) : null;
    }).filter(Boolean);
    const debtFreeDate = payoffDates.length
        ? debtFormatDate(payoffDates.reduce((latest, date) => date > latest ? date : latest), { year: 'numeric', month: 'short' })
        : 'n/a';

    document.getElementById('debts-summary-remaining').textContent = formatCurrency(totalRemaining);
    document.getElementById('debts-summary-monthly').textContent = formatCurrency(monthlyCommitments);
    document.getElementById('debts-summary-count').textContent = String(active.length);
    document.getElementById('debts-summary-date').textContent = debtFreeDate;

    if (!debts.length) {
        list.innerHTML = `
          <div class="debts-empty-state">
            <i class="fas fa-file-invoice-dollar" aria-hidden="true"></i>
            <h3>No installments or bills yet</h3>
            <p>Add an installment or subscription to start tracking payments.</p>
            <button type="button" class="btn btn-primary" data-debt-action="add"><i class="fas fa-plus"></i> Add debt</button>
          </div>
        `;
        return;
    }

    list.innerHTML = debts.map(debt => {
        const state = debtGetState(debt);
        const completed = debt.status === 'completed' || state.balance <= 0;
        const nextDate = debtGetNextPaymentDate(debt, today);
        const count = debtPaymentCount(debt);
        const total = state.totalPayments;
        const percent = total
            ? Math.min(100, Math.max(0, count / total * 100))
            : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
        const reminder = debt.reminderEnabled && !completed && nextDate
            ? debtDueReminderBadge(nextDate, debt.reminderDaysBefore, today)
            : '';
        return `
          <article class="debt-card${completed ? ' debt-card--paid' : ''}" data-debt-action="detail" data-debt-id="${debt.id}" tabindex="0">
            <div class="debt-card-heading">
              <div>
                <h3>${debtEscape(debt.purpose || debt.name)}</h3>
                <p>${debtEscape(debt.provider || 'No provider')}</p>
              </div>
              <div class="debt-card-badges">
                <span class="debt-type-chip">${debt.kind === 'subscription' ? 'Subscription' : 'Installment'}</span>
                ${completed ? '<span class="debt-paid-badge">Completed</span>' : reminder}
              </div>
            </div>
            <div class="debt-progress">
              <strong>${formatCurrency(state.monthlyPayment)}</strong>
              <span> · ${debtFrequencyLabel(debt)}</span>
              ${nextDate ? `<span> · ${debtEscape(debtDueLabel(debt, today))}</span>` : ''}
              <div class="debt-progress-track" aria-label="Payment progress">
                <span style="width:${percent.toFixed(1)}%"></span>
              </div>
              <div class="debt-progress-labels">
                <span>${total ? `${count} of ${total} payments` : `${count} payments made`}</span>
                <strong>${percent.toFixed(0)}%</strong>
              </div>
            </div>
          </article>
        `;
    }).join('');
}

function debtDueReminderBadge(date, daysBefore, today = new Date()) {
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const difference = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate())) / 86400000);
    if (difference < 0) return '<span class="debt-reminder-badge overdue">Overdue</span>';
    if (difference <= Number(daysBefore)) return '<span class="debt-reminder-badge soon">Due soon</span>';
    return '';
}

function debtPopulateFormLists() {
    const categorySelect = document.getElementById('debts-category');
    if (categorySelect) {
        const selected = categorySelect.value;
        const spendingCategories = Array.isArray(categories)
            ? categories.filter(category => category.type === 'spending')
            : [];
        categorySelect.innerHTML = '<option value="">Debt Repayment</option>' +
            spendingCategories.map(category =>
                `<option value="${String(category.id)}">${debtEscape(category.name)}</option>`
            ).join('');
        if (selected) categorySelect.value = selected;
    }
    const accountSelect = document.getElementById('debts-account');
    if (accountSelect) {
        const selected = accountSelect.value;
        accountSelect.innerHTML = '<option value="">No account</option>' +
            (Array.isArray(savingsAccounts) ? savingsAccounts.map(account =>
                `<option value="${String(account.id)}">${debtEscape(account.name)}</option>`
            ).join('') : '');
        if (selected) accountSelect.value = selected;
    }
}

function debtOpenEditModal(debt = null) {
    const modal = document.getElementById('debts-edit-modal');
    const form = document.getElementById('debts-form');
    if (!modal || !form) return;
    form.reset();
    debtPopulateFormLists();
    document.getElementById('debts-modal-title').textContent = debt ? 'Edit debt' : 'Add debt';
    document.getElementById('debts-id').value = debt ? debt.id : '';
    document.getElementById('debts-kind').value = debt?.kind || 'installment';
    document.getElementById('debts-provider').value = debt?.provider &&
        !['Bank', 'Car dealer', 'Phone carrier', 'Furniture store', 'Friend', 'Rent'].includes(debt.provider)
        ? 'Other'
        : (debt?.provider || '');
    document.getElementById('debts-provider-other').value =
        document.getElementById('debts-provider').value === 'Other' ? (debt?.provider || '') : '';
    document.getElementById('debts-provider-other').hidden =
        document.getElementById('debts-provider').value !== 'Other';
    document.getElementById('debts-purpose').value = debt?.purpose || debt?.name || '';
    document.getElementById('debts-installment-amount').value =
        debt?.monthlyPayment ?? '';
    document.getElementById('debts-frequency-months').value =
        debt?.frequencyMonths ?? 1;
    document.getElementById('debts-term-months').value =
        debt?.termMonths ?? '';
    document.getElementById('debts-down-payment').value =
        debt?.downPayment ?? 0;
    document.getElementById('debts-total-price').value =
        debt?.totalPrice ?? '';
    document.getElementById('debts-start-date-new').value =
        debt?.firstPaymentDate || debt?.startDate || debtDateKey(new Date());
    document.getElementById('debts-category').value =
        debt?.categoryId ? String(debt.categoryId) : '';
    document.getElementById('debts-settlement').value =
        debt?.settlement || 'loan';
    document.getElementById('debts-account').value =
        debt?.accountId ? String(debt.accountId) : '';
    document.getElementById('debts-reminder-enabled').checked =
        debt?.reminderEnabled || false;
    document.querySelectorAll('[data-reminder-days]').forEach(button => {
        button.classList.toggle('active',
            Number(button.dataset.reminderDays) === (debt?.reminderDaysBefore || 7));
    });
    document.getElementById('debts-notes-new').value = debt?.notes || '';
    debtUpdateKindFields();
    if (debt?.termMonths) debtUpdateEndDateFields('term');
    else debtUpdateEndDateFields();
    modal.classList.add('active');
}

function debtUpdateKindFields() {
    const subscription = document.getElementById('debts-kind').value === 'subscription';
    document.querySelectorAll('.debts-installment-only').forEach(element => {
        element.hidden = subscription;
    });
}

function debtUpdateEndDateFields(source = '') {
    const firstInput = document.getElementById('debts-start-date-new');
    const termInput = document.getElementById('debts-term-months');
    const endInput = document.getElementById('debts-end-date');
    const firstDate = debtParseDate(firstInput.value);
    if (!firstDate) return;
    if (source === 'term' && termInput.value) {
        const term = Number(termInput.value);
        if (Number.isInteger(term) && term > 0) {
            const endDate = debtAddMonths(firstDate, term);
            endInput.value = debtDateKey(endDate);
        }
    } else if (source === 'end' && endInput.value) {
        const endDate = debtParseDate(endInput.value);
        if (endDate && endDate > firstDate) {
            const monthDifference = (endDate.getFullYear() - firstDate.getFullYear()) * 12 +
                endDate.getMonth() - firstDate.getMonth();
            termInput.value = String(Math.max(1, monthDifference));
        }
    }
}

async function debtSave(event) {
    event.preventDefault();
    const idValue = document.getElementById('debts-id').value;
    const kind = document.getElementById('debts-kind').value;
    const providerSelect = document.getElementById('debts-provider');
    const provider = providerSelect.value === 'Other'
        ? document.getElementById('debts-provider-other').value.trim()
        : (providerSelect.value || null);
    const purpose = document.getElementById('debts-purpose').value.trim();
    const amount = debtRoundCents(document.getElementById('debts-installment-amount').value);
    const frequency = Number(document.getElementById('debts-frequency-months').value);
    const term = Number(document.getElementById('debts-term-months').value);
    const firstDate = document.getElementById('debts-start-date-new').value;
    const downPayment = debtRoundCents(document.getElementById('debts-down-payment').value);
    const totalPriceValue = document.getElementById('debts-total-price').value;
    const totalPrice = totalPriceValue === '' ? null : debtRoundCents(totalPriceValue);
    const categoryIdValue = document.getElementById('debts-category').value;
    const categoryId = categoryIdValue ? Number(categoryIdValue) : null;
    const accountIdValue = document.getElementById('debts-account').value;
    const accountId = accountIdValue ? Number(accountIdValue) : null;
    const settlement = document.getElementById('debts-settlement').value;
    const reminderEnabled = document.getElementById('debts-reminder-enabled').checked;
    const activeReminder = document.querySelector('[data-reminder-days].active');
    const reminderDaysBefore = activeReminder ? Number(activeReminder.dataset.reminderDays) : 7;
    const notes = document.getElementById('debts-notes-new').value.trim();

    if (!purpose || !Number.isFinite(amount) || amount <= 0 ||
        !Number.isInteger(frequency) || frequency < 1 ||
        !debtParseDate(firstDate) ||
        (kind === 'installment' && (!Number.isInteger(term) || term < 1)) ||
        (totalPrice !== null && (totalPrice < downPayment || totalPrice < 0))) {
        showToast('Check the debt details. Amount, duration, and dates must be valid.', 'error');
        return;
    }
    const first = debtParseDate(firstDate);
    const endDate = kind === 'subscription' ? null : debtAddMonths(first, term);
    if (!endDate && kind === 'installment') {
        showToast('Enter a valid end date or duration.', 'error');
        return;
    }
    if (endDate <= first) {
        showToast('Computed end date must be after the first payment date.', 'error');
        return;
    }

    try {
        let existing = null;
        if (idValue) {
            existing = (await getAll(STORE_DEBTS)).find(item => String(item.id) === idValue);
            if (!existing) throw new Error('The debt could not be found.');
            if (debtPaymentCount(existing) > 0 &&
                (existing.termMonths !== null && Number(existing.termMonths) !== term)) {
                if (!await showConfirm('Totals or duration changed after payments exist. Recalculate and replace the payment history basis?')) {
                    return;
                }
            }
        }
        const category = categoryId
            ? categories.find(item => Number(item.id) === categoryId)
            : null;
        let originalAmount = debtPaymentCount(existing || {}) > 0 && existing
            ? debtRoundCents(existing.originalAmount)
            : 0;
        if (!existing || debtPaymentCount(existing) === 0) {
            if (kind === 'subscription') {
                originalAmount = 0;
            } else if (totalPrice !== null) {
                originalAmount = debtRoundCents(Math.max(0, totalPrice - downPayment));
            } else {
                originalAmount = debtRoundCents(amount * term);
            }
        }
        const debt = {
            ...(existing || {}),
            name: purpose,
            type: settlement === 'credit_card' ? 'credit card' : kind === 'subscription' ? 'personal' : 'installment',
            kind,
            provider,
            purpose,
            interestType: existing?.interestType || 'none',
            annualRate: debtRoundCents(existing?.annualRate || 0),
            originalAmount,
            monthlyPayment: amount,
            dueDay: first.getDate(),
            startDate: firstDate,
            firstPaymentDate: firstDate,
            frequencyMonths: frequency,
            termMonths: kind === 'subscription' ? null : term,
            downPayment: kind === 'subscription' ? 0 : downPayment,
            totalPrice: kind === 'subscription' ? null : totalPrice,
            categoryId,
            category: category?.name || null,
            accountId,
            settlement,
            reminderEnabled,
            reminderDaysBefore,
            status: existing?.status || 'active',
            source: accountId
                ? (Array.isArray(savingsAccounts) ? savingsAccounts.find(account =>
                    Number(account.id) === accountId)?.name || '' : '')
                : '',
            notes,
            createdAt: existing?.createdAt || new Date().toISOString(),
            payments: Array.isArray(existing?.payments) ? existing.payments : []
        };
        if (idValue) {
            debt.id = existing.id;
            await updateRecord(STORE_DEBTS, debt);
        } else {
            await add(STORE_DEBTS, debt);
        }
        debtCloseModal('debts-edit-modal');
        await renderDebts();
        showToast(idValue ? 'Debt updated' : 'Debt added', 'success');
    } catch (error) {
        console.error('Error saving debt:', error);
        showToast(`Could not save debt: ${error.message}`, 'error');
    }
}
