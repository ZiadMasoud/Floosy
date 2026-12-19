const DEBT_TYPES = ['installment', 'loan', 'credit card', 'personal'];
const DEBT_INTEREST_TYPES = ['none', 'flat', 'reducing'];
let debtPaymentTargetId = null;
let debtPaymentInFlight = false;
let debtPaymentReturnToDetail = false;

function debtEscape(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
}

function debtGetState(debt) {
    const original = debtRoundCents(debt.originalAmount);
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    const principalPaid = payments.reduce((total, payment) => {
        const storedPrincipal = Number(payment.principalPaid);
        const principal = Number.isFinite(storedPrincipal) && storedPrincipal >= 0
            ? debtRoundCents(storedPrincipal)
            : debtRoundCents(payment.amount);
        return debtRoundCents(total + principal);
    }, 0);
    const balance = debt.status === 'completed'
        ? 0
        : debtRoundCents(Math.max(0, original - principalPaid));
    const paid = debtRoundCents(Math.min(original, Math.max(0, original - balance)));
    const monthlyPayment = debtRoundCents(debt.monthlyPayment);
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const totalPayments = debt.termMonths === null || debt.termMonths === undefined
        ? null
        : debtGetPaymentCountForTerm(debt.termMonths, frequency);
    const monthlyRate = debt.interestType === 'reducing'
        ? Math.max(0, Number(debt.annualRate) || 0) / 1200
        : 0;
    const periodRate = Math.pow(1 + monthlyRate, frequency) - 1;
    let remainingPayments = null;
    let neverAtPayment = false;
    if (balance > 0 && monthlyPayment > 0) {
        if (periodRate > 0) {
            if (monthlyPayment <= balance * periodRate) {
                neverAtPayment = true;
            } else {
                const periods = -Math.log(1 - (periodRate * balance / monthlyPayment)) /
                    Math.log(1 + periodRate);
                remainingPayments = Number.isFinite(periods) ? Math.ceil(periods) : null;
            }
        } else {
            remainingPayments = Math.ceil(balance / monthlyPayment);
        }
    }
    return {
        original,
        principalPaid,
        balance,
        paid,
        monthlyPayment,
        totalPayments,
        remainingPayments,
        remainingMonths: remainingPayments === null ? null : remainingPayments * frequency,
        neverAtPayment,
        monthlyInterest: balance * monthlyRate,
        scheduledComplete: totalPayments !== null && debtPaymentCount(debt) >= totalPayments
    };
}

function debtGetNextPaymentDate(debt) {
    if (debt.status === 'completed') return null;
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    if (!firstDate) return null;
    const state = debtGetState(debt);
    if (debt.kind !== 'subscription' && state.balance <= 0) return null;
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const paymentCount = debtPaymentCount(debt);
    if (state.totalPayments !== null && paymentCount >= state.totalPayments) return null;
    if (debt.termMonths !== null && debt.termMonths !== undefined && state.totalPayments === null) return null;
    return debtAddMonths(firstDate, paymentCount * frequency);
}

function debtUpdateKindFields() {
    const kind = document.getElementById('debts-kind');
    if (!kind) return;
    const subscription = kind.value === 'subscription';
    document.querySelectorAll('.debts-installment-only').forEach(element => {
        element.hidden = subscription;
    });
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.classList.toggle('active', button.dataset.debtKind === kind.value);
    });
}

function debtUpdateEndDateFields(source = '') {
    const firstInput = document.getElementById('debts-start-date-new');
    const termInput = document.getElementById('debts-term-months');
    const frequencyInput = document.getElementById('debts-frequency-months');
    const endInput = document.getElementById('debts-end-date');
    if (!firstInput || !termInput || !frequencyInput || !endInput) return;
    const firstDate = debtParseDate(firstInput.value);
    const frequency = Number(frequencyInput.value);
    if (!firstDate || !Number.isInteger(frequency) || frequency < 1) return;
    debtDurationSource = source || (termInput.value ? 'term' : 'end');
    if (debtDurationSource === 'end' && endInput.value) {
        const schedule = debtScheduleFromEndDate(firstInput.value, endInput.value, frequency);
        if (!schedule) return;
        termInput.value = String(schedule.termMonths);
        endInput.value = schedule.endDate;
        return;
    }
    const totalPayments = debtGetPaymentCountForTerm(termInput.value, frequency);
    if (!totalPayments) {
        endInput.value = '';
        return;
    }
    endInput.value = debtDateKey(debtAddMonths(firstDate, (totalPayments - 1) * frequency));
}

function debtUpdateNewInterestFields() {
    const interestType = document.getElementById('debts-interest-type-new');
    const rateGroup = document.getElementById('debts-rate-group-new');
    const rateInput = document.getElementById('debts-rate-new');
    if (!interestType || !rateGroup || !rateInput) return;
    const reducing = interestType.value === 'reducing';
    rateGroup.hidden = !reducing;
    rateInput.required = reducing;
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
    const provider = debt?.provider || '';
    const knownProviders = ['Bank', 'Car dealer', 'Phone carrier', 'Furniture store', 'Friend', 'Rent'];
    const providerSelect = document.getElementById('debts-provider');
    providerSelect.value = provider && !knownProviders.includes(provider) ? 'Other' : provider;
    document.getElementById('debts-provider-other').value = providerSelect.value === 'Other' ? provider : '';
    document.getElementById('debts-provider-other').hidden = providerSelect.value !== 'Other';
    document.getElementById('debts-purpose').value = debt?.purpose || debt?.name || '';
    document.getElementById('debts-installment-amount').value = debt?.monthlyPayment ?? '';
    document.getElementById('debts-frequency-months').value = debt?.frequencyMonths ?? 1;
    document.getElementById('debts-term-months').value = debt?.termMonths ?? '';
    document.getElementById('debts-down-payment').value = debt?.downPayment ?? 0;
    document.getElementById('debts-total-price').value = debt?.totalPrice ?? '';
    document.getElementById('debts-start-date-new').value =
        debt?.firstPaymentDate || debt?.startDate || debtDateKey(new Date());
    document.getElementById('debts-category').value = debt?.categoryId ? String(debt.categoryId) : '';
    document.getElementById('debts-settlement').value = debt?.settlement || 'loan';
    document.getElementById('debts-account').value = debt?.accountId ? String(debt.accountId) : '';
    document.getElementById('debts-reminder-enabled').checked = Boolean(debt?.reminderEnabled);
    document.querySelectorAll('[data-reminder-days]').forEach(button => {
        button.classList.toggle('active',
            Number(button.dataset.reminderDays) === (debt?.reminderDaysBefore || 7));
    });
    document.getElementById('debts-notes-new').value = debt?.notes || '';
    document.getElementById('debts-interest-type-new').value = debt?.interestType || 'none';
    document.getElementById('debts-rate-new').value = debt?.annualRate ?? 0;
    const hasPayments = debtPaymentCount(debt || {}) > 0;
    document.getElementById('debts-term-months').disabled = hasPayments;
    document.getElementById('debts-end-date').disabled = hasPayments;
    debtDurationSource = 'term';
    debtUpdateKindFields();
    debtUpdateNewInterestFields();
    if (debt?.termMonths) debtUpdateEndDateFields('term');
    else document.getElementById('debts-end-date').value = '';
    modal.classList.add('active');
}

async function debtSave(event) {
    event.preventDefault();
    const idValue = document.getElementById('debts-id').value;
    const kind = document.getElementById('debts-kind').value;
    const providerSelect = document.getElementById('debts-provider');
    const provider = providerSelect.value === 'Other'
        ? document.getElementById('debts-provider-other').value.trim() || null
        : providerSelect.value || null;
    const purpose = document.getElementById('debts-purpose').value.trim();
    const installmentAmount = debtRoundCents(document.getElementById('debts-installment-amount').value);
    const frequency = Number(document.getElementById('debts-frequency-months').value);
    const firstDateValue = document.getElementById('debts-start-date-new').value;
    const downPaymentInput = debtRoundCents(document.getElementById('debts-down-payment').value);
    const totalPriceText = document.getElementById('debts-total-price').value;
    const totalPriceInput = totalPriceText === '' ? null : debtRoundCents(totalPriceText);
    const categoryValue = document.getElementById('debts-category').value;
    const categoryId = categoryValue && Number.isFinite(Number(categoryValue)) ? Number(categoryValue) : null;
    const accountValue = document.getElementById('debts-account').value;
    const accountId = accountValue && Number.isFinite(Number(accountValue)) ? Number(accountValue) : null;
    const settlement = document.getElementById('debts-settlement').value;
    const interestType = document.getElementById('debts-interest-type-new').value;
    const annualRate = debtRoundCents(document.getElementById('debts-rate-new').value);
    const reminderEnabled = document.getElementById('debts-reminder-enabled').checked;
    const activeReminder = document.querySelector('[data-reminder-days].active');
    const reminderDaysBefore = activeReminder ? Number(activeReminder.dataset.reminderDays) : 7;
    const notes = document.getElementById('debts-notes-new').value.trim();
    if (!purpose || !Number.isFinite(installmentAmount) || installmentAmount <= 0 ||
        !Number.isInteger(frequency) || frequency < 1 || !debtParseDate(firstDateValue) ||
        !DEBT_INTEREST_TYPES.includes(interestType) ||
        (interestType === 'reducing' && (!Number.isFinite(annualRate) || annualRate < 0))) {
        showToast('Check the debt details. Amount, frequency, interest, and date must be valid.', 'error');
        return;
    }
    if (kind === 'installment' && interestType === 'reducing' && totalPriceInput === null) {
        showToast('Total price is required for reducing interest.', 'error');
        return;
    }
    const downPayment = kind === 'subscription' ? 0 : downPaymentInput;
    const totalPrice = kind === 'subscription' ? null : totalPriceInput;
    if (totalPrice !== null && (totalPrice < downPayment || totalPrice < 0)) {
        showToast('Total price must be at least the down payment.', 'error');
        return;
    }
    try {
        let existing = null;
        if (idValue) {
            existing = (await getAll(STORE_DEBTS)).find(item => String(item.id) === idValue);
            if (!existing) throw new Error('The debt could not be found.');
        }
        if (existing && debtPaymentCount(existing) > 0 && existing.kind !== kind) {
            showToast('Debt kind cannot change after payments have been recorded.', 'error');
            return;
        }
        const firstDate = debtParseDate(firstDateValue);
        let termMonths = null;
        let totalPayments = null;
        let lastPaymentDate = null;
        if (kind === 'installment') {
            if (existing && debtPaymentCount(existing) > 0) {
                termMonths = existing.termMonths;
            } else if (debtDurationSource === 'end') {
                const schedule = debtScheduleFromEndDate(
                    firstDateValue,
                    document.getElementById('debts-end-date').value,
                    frequency
                );
                if (!schedule) {
                    showToast('Enter an end date on or after the first payment date.', 'error');
                    return;
                }
                termMonths = schedule.termMonths;
                totalPayments = schedule.totalPayments;
                lastPaymentDate = debtParseDate(schedule.endDate);
                document.getElementById('debts-term-months').value = String(termMonths);
                document.getElementById('debts-end-date').value = schedule.endDate;
            } else {
                termMonths = Number(document.getElementById('debts-term-months').value);
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                if (!totalPayments) {
                    showToast('Duration must be a positive whole multiple of the payment frequency.', 'error');
                    return;
                }
                lastPaymentDate = debtAddMonths(firstDate, (totalPayments - 1) * frequency);
                document.getElementById('debts-end-date').value = debtDateKey(lastPaymentDate);
            }
            if (termMonths !== null && termMonths !== undefined && totalPayments === null) {
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                lastPaymentDate = totalPayments
                    ? debtAddMonths(firstDate, (totalPayments - 1) * frequency)
                    : null;
            }
            if (termMonths !== null && termMonths !== undefined &&
                (!totalPayments || !lastPaymentDate || lastPaymentDate < firstDate)) {
                showToast('The last payment date must be on or after the first payment date.', 'error');
                return;
            }
        }
        const category = categoryId === null
            ? null
            : (categories || []).find(item => Number(item.id) === categoryId) || null;
        let originalAmount;
        if (existing && debtPaymentCount(existing) > 0) {
            originalAmount = debtRoundCents(existing.originalAmount);
            termMonths = existing.termMonths;
        } else if (kind === 'subscription') {
            originalAmount = 0;
        } else if (interestType === 'reducing') {
            originalAmount = debtRoundCents(totalPrice - downPayment);
        } else {
            originalAmount = debtRoundCents(installmentAmount * totalPayments);
        }
        const debt = {
            ...(existing || {}),
            name: purpose,
            type: settlement === 'credit_card' ? 'credit card' : kind === 'subscription' ? 'personal' : 'installment',
            kind,
            provider,
            purpose,
            interestType,
            annualRate: interestType === 'reducing' ? annualRate : 0,
            originalAmount,
            monthlyPayment: installmentAmount,
            dueDay: firstDate.getDate(),
            startDate: firstDateValue,
            firstPaymentDate: firstDateValue,
            frequencyMonths: frequency,
            termMonths,
            downPayment,
            totalPrice,
            categoryId,
            category: category ? category.name : null,
            accountId,
            settlement,
            reminderEnabled,
            reminderDaysBefore,
            status: existing?.status || 'active',
            source: accountId === null
                ? ''
                : ((Array.isArray(savingsAccounts) ? savingsAccounts : [])
                    .find(account => Number(account.id) === accountId)?.name || ''),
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

async function renderDebts() {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = await getAll(STORE_DEBTS);
    const states = debts.map(debt => ({ debt, state: debtGetState(debt) }));
    const active = states.filter(item => !debtIsComplete(item.debt, item.state));
    const totalRemaining = active.reduce((sum, item) => debtRoundCents(sum + item.state.balance), 0);
    const monthlyCommitments = active.reduce((sum, item) => {
        const frequency = Math.max(1, Number(item.debt.frequencyMonths) || 1);
        return debtRoundCents(sum + item.state.monthlyPayment / frequency);
    }, 0);
    const payoffDates = active.map(item => {
        if (item.debt.termMonths !== null && item.debt.termMonths !== undefined) {
            return debtGetLastPaymentDate(item.debt);
        }
        const nextDate = debtGetNextPaymentDate(item.debt);
        return nextDate && item.state.remainingPayments
            ? debtAddMonths(nextDate, (item.state.remainingPayments - 1) *
                (Number(item.debt.frequencyMonths) || 1))
            : null;
    }).filter(Boolean);
    const debtFreeDate = payoffDates.length
        ? debtFormatDate(payoffDates.reduce((latest, date) => date > latest ? date : latest),
            { year: 'numeric', month: 'short' })
        : 'n/a';
    const summaryRemaining = document.getElementById('debts-summary-remaining');
    const summaryMonthly = document.getElementById('debts-summary-monthly');
    const summaryCount = document.getElementById('debts-summary-count');
    const summaryDate = document.getElementById('debts-summary-date');
    if (summaryRemaining) summaryRemaining.textContent = debtCurrency(totalRemaining);
    if (summaryMonthly) summaryMonthly.textContent = debtCurrency(monthlyCommitments);
    if (summaryCount) summaryCount.textContent = String(active.length);
    if (summaryDate) summaryDate.textContent = debtFreeDate;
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
        const completed = debtIsComplete(debt, state);
        const nextDate = completed ? null : debtGetNextPaymentDate(debt);
        const count = debtPaymentCount(debt);
        const total = state.totalPayments;
        const percent = total
            ? Math.min(100, Math.max(0, count / total * 100))
            : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
        const reminder = debt.reminderEnabled && !completed && nextDate
            ? debtDueReminderBadge(nextDate, debt.reminderDaysBefore)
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
              <strong>${debtCurrency(state.monthlyPayment)}</strong>
              <span> · ${debtFrequencyLabel(debt)}</span>
              ${nextDate ? `<span> · ${debtEscape(debtDueLabel(debt))}</span>` : ''}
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

async function debtOpenDetail(id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    const state = debtGetState(debt);
    const count = debtPaymentCount(debt);
    const total = state.totalPayments;
    const completed = debtIsComplete(debt, state);
    const nextDate = completed ? null : debtGetNextPaymentDate(debt);
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    const percent = total
        ? Math.min(100, Math.max(0, count / total * 100))
        : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
    const completionDate = debt.termMonths !== null && debt.termMonths !== undefined
        ? debtGetLastPaymentDate(debt)
        : (nextDate && state.remainingPayments
            ? debtAddMonths(nextDate, (state.remainingPayments - 1) *
                (Number(debt.frequencyMonths) || 1))
            : null);
    const payments = (Array.isArray(debt.payments) ? debt.payments : [])
        .slice()
        .sort((left, right) =>
            String(right.date || '').localeCompare(String(left.date || '')) ||
            String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
        .map(payment => `
            <div class="debt-detail-history-row">
                <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
                <strong>${debtCurrency(payment.amount)}</strong>
            </div>
        `).join('');
    const financingCost = debt.totalPrice === null || debt.totalPrice === undefined
        ? null
        : debtRoundCents(Number(debt.totalPrice) - Number(debt.downPayment || 0) - state.original);
    const financingCostRow = financingCost !== null && financingCost !== 0
        ? `<div class="debt-detail-summary-item"><span>Financing cost</span><strong>${financingCost < 0 ? '-' : ''}${debtCurrency(Math.abs(financingCost))}</strong></div>`
        : '';
    document.getElementById('debt-detail-kind').textContent =
        debt.kind === 'subscription' ? 'Subscription' : 'Installment';
    document.getElementById('debt-detail-purpose').textContent = debt.purpose || debt.name;
    document.getElementById('debt-detail-provider').textContent = debt.provider || '';
    document.getElementById('debt-detail-content').innerHTML = `
        <div class="debt-card-heading">
            <strong>${debtCurrency(state.monthlyPayment)}</strong>
            <span>${debtEscape(debtFrequencyLabel(debt))}</span>
            <span>${debtEscape(nextDate ? debtDueLabel(debt) : (completed ? 'Completed' : 'No upcoming payment'))}</span>
        </div>
        ${total ? `<p>${count} of ${total} payments</p>` : `<p>${count} payments made</p>`}
        <div class="debt-detail-summary">
            ${debt.totalPrice !== null && debt.totalPrice !== undefined
                ? `<div class="debt-detail-summary-item"><span>Purchase price</span><strong>${debtCurrency(debt.totalPrice)}</strong></div>`
                : ''}
            <div class="debt-detail-summary-item"><span>Installment</span><strong>${debtCurrency(state.monthlyPayment)}</strong></div>
            <div class="debt-detail-summary-item"><span>Remaining</span><strong>${debtCurrency(state.balance)}</strong></div>
            ${financingCostRow}
        </div>
        <div class="debt-progress">
            <div class="debt-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(1)}">
                <span style="width:${percent.toFixed(1)}%"></span>
            </div>
            <div class="debt-progress-labels">
                <span>${total ? `${count} of ${total} payments` : `${count} payments made`}</span>
                <strong>${percent.toFixed(0)}%</strong>
            </div>
            ${completionDate
                ? `<p>Estimated completion${total ? '' : ' (estimate)'}: ${debtFormatDate(completionDate, { year: 'numeric', month: 'short' })}</p>`
                : ''}
        </div>
        <div class="debt-detail-list">
            <div class="debt-detail-row"><span>Next payment date</span><strong>${nextDate ? debtFormatDate(nextDate) : 'n/a'}</strong></div>
            <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div>
            <div class="debt-detail-row"><span>Payment account</span><strong>${debtEscape(debtResolveAccount(debt))}</strong></div>
            <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${debt.reminderDaysBefore} days before` : 'Off'}</strong></div>
            <div class="debt-detail-row"><span>Start date</span><strong>${firstDate ? debtFormatDate(firstDate) : 'n/a'}</strong></div>
        </div>
        <h3>Payment history</h3>
        <div class="debt-detail-history">${payments || '<p>No payments yet</p>'}</div>
        <div class="debt-detail-actions">
            ${completed ? '' : `<button type="button" class="btn btn-primary" data-debt-detail-action="payment" data-debt-id="${debt.id}">Record payment (${total ? `${count}/${total}` : count})</button>`}
            <button type="button" class="btn btn-outline" data-debt-detail-action="edit" data-debt-id="${debt.id}">Edit</button>
            ${completed ? '' : `<button type="button" class="btn btn-secondary" data-debt-detail-action="complete" data-debt-id="${debt.id}">Mark as complete</button>`}
            ${count ? `<button type="button" class="btn btn-outline" data-debt-detail-action="undo" data-debt-id="${debt.id}">Undo last payment</button>` : ''}
            <button type="button" class="btn btn-danger" data-debt-detail-action="delete" data-debt-id="${debt.id}">Delete</button>
        </div>
    `;
    document.getElementById('debt-detail-modal').classList.add('active');
}

// End-of-file schedule-aware debt UI overrides.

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

let debtDurationSource = 'term';

function debtGetPaymentCountForTerm(termMonths, frequencyMonths) {
    const term = Number(termMonths);
    const frequency = Number(frequencyMonths);
    if (!Number.isInteger(term) || term < 1 ||
        !Number.isInteger(frequency) || frequency < 1 ||
        term % frequency !== 0) {
        return null;
    }
    return term / frequency;
}

function debtScheduleFromEndDate(firstDateValue, enteredEndDateValue, frequencyMonths) {
    const firstDate = debtParseDate(firstDateValue);
    const enteredEndDate = debtParseDate(enteredEndDateValue);
    const frequency = Number(frequencyMonths);
    if (!firstDate || !enteredEndDate || enteredEndDate < firstDate ||
        !Number.isInteger(frequency) || frequency < 1) {
        return null;
    }
    const monthsDiff = (enteredEndDate.getFullYear() - firstDate.getFullYear()) * 12 +
        enteredEndDate.getMonth() - firstDate.getMonth();
    const totalPayments = Math.floor(monthsDiff / frequency) + 1;
    const termMonths = totalPayments * frequency;
    const lastPaymentDate = debtAddMonths(firstDate, (totalPayments - 1) * frequency);
    return {
        totalPayments,
        termMonths,
        endDate: debtDateKey(lastPaymentDate)
    };
}

function debtGetLastPaymentDate(debt) {
    if (debt.termMonths === null || debt.termMonths === undefined) return null;
    const frequency = Number(debt.frequencyMonths) || 1;
    const totalPayments = debtGetPaymentCountForTerm(debt.termMonths, frequency);
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    return totalPayments && firstDate
        ? debtAddMonths(firstDate, (totalPayments - 1) * frequency)
        : null;
}

function debtIsComplete(debt, state = debtGetState(debt)) {
    return debt.status === 'completed' ||
        (state.totalPayments !== null && debtPaymentCount(debt) >= state.totalPayments) ||
        (debt.kind !== 'subscription' && state.balance <= 0);
}

function debtGetState(debt) {
    const original = debtRoundCents(debt.originalAmount);
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    const principalPaid = payments.reduce((total, payment) => {
        const storedPrincipal = Number(payment.principalPaid);
        const principal = Number.isFinite(storedPrincipal) && storedPrincipal >= 0
            ? debtRoundCents(storedPrincipal)
            : debtRoundCents(payment.amount);
        return debtRoundCents(total + principal);
    }, 0);
    const balance = debt.status === 'completed'
        ? 0
        : debtRoundCents(Math.max(0, original - principalPaid));
    const paid = debtRoundCents(Math.min(original, Math.max(0, original - balance)));
    const monthlyPayment = debtRoundCents(debt.monthlyPayment);
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const totalPayments = debt.termMonths === null || debt.termMonths === undefined
        ? null
        : debtGetPaymentCountForTerm(debt.termMonths, frequency);
    const rate = debt.interestType === 'reducing'
        ? Math.max(0, Number(debt.annualRate) || 0) / 1200
        : 0;
    const periodRate = Math.pow(1 + rate, frequency) - 1;
    let remainingPayments = null;
    let neverAtPayment = false;
    if (balance > 0 && monthlyPayment > 0) {
        if (periodRate > 0) {
            if (monthlyPayment <= balance * periodRate) {
                neverAtPayment = true;
            } else {
                const periods = -Math.log(1 - (periodRate * balance / monthlyPayment)) /
                    Math.log(1 + periodRate);
                remainingPayments = Number.isFinite(periods) ? Math.ceil(periods) : null;
            }
        } else {
            remainingPayments = Math.ceil(balance / monthlyPayment);
        }
    }
    return {
        original,
        principalPaid,
        balance,
        paid,
        monthlyPayment,
        totalPayments,
        remainingPayments,
        remainingMonths: remainingPayments === null ? null : remainingPayments * frequency,
        neverAtPayment,
        monthlyInterest: balance * rate,
        scheduledComplete: totalPayments !== null && debtPaymentCount(debt) >= totalPayments
    };
}

function debtGetNextPaymentDate(debt) {
    if (debt.status === 'completed') return null;
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    if (!firstDate) return null;
    const state = debtGetState(debt);
    if (debt.kind !== 'subscription' && state.balance <= 0) return null;
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const paymentCount = debtPaymentCount(debt);
    if (state.totalPayments !== null && paymentCount >= state.totalPayments) return null;
    if (debt.termMonths !== null && debt.termMonths !== undefined && state.totalPayments === null) return null;
    return debtAddMonths(firstDate, paymentCount * frequency);
}

function debtCurrency(amount) {
    return `$${formatCurrency(debtRoundCents(amount))}`;
}

function debtUpdateEndDateFields(source = '') {
    const firstInput = document.getElementById('debts-start-date-new');
    const termInput = document.getElementById('debts-term-months');
    const frequencyInput = document.getElementById('debts-frequency-months');
    const endInput = document.getElementById('debts-end-date');
    if (!firstInput || !termInput || !frequencyInput || !endInput) return;
    const firstDate = debtParseDate(firstInput.value);
    const frequency = Number(frequencyInput.value);
    if (!firstDate || !Number.isInteger(frequency) || frequency < 1) return;

    debtDurationSource = source || (termInput.value ? 'term' : 'end');
    if (debtDurationSource === 'end' && endInput.value) {
        const schedule = debtScheduleFromEndDate(firstInput.value, endInput.value, frequency);
        if (!schedule) return;
        termInput.value = String(schedule.termMonths);
        endInput.value = schedule.endDate;
        return;
    }

    const term = Number(termInput.value);
    const totalPayments = debtGetPaymentCountForTerm(term, frequency);
    if (!totalPayments) {
        endInput.value = '';
        return;
    }
    const lastDate = debtAddMonths(firstDate, (totalPayments - 1) * frequency);
    endInput.value = debtDateKey(lastDate);
}

function debtUpdateKindFields() {
    const kind = document.getElementById('debts-kind');
    if (!kind) return;
    const subscription = kind.value === 'subscription';
    document.querySelectorAll('.debts-installment-only').forEach(element => {
        element.hidden = subscription;
    });
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.classList.toggle('active', button.dataset.debtKind === kind.value);
    });
}

function debtUpdateNewInterestFields() {
    const interestType = document.getElementById('debts-interest-type-new');
    const rateGroup = document.getElementById('debts-rate-group-new');
    const rateInput = document.getElementById('debts-rate-new');
    if (!interestType || !rateGroup || !rateInput) return;
    const reducing = interestType.value === 'reducing';
    rateGroup.hidden = !reducing;
    rateInput.required = reducing;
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
    const provider = debt?.provider || '';
    const knownProviders = ['Bank', 'Car dealer', 'Phone carrier', 'Furniture store', 'Friend', 'Rent'];
    const providerSelect = document.getElementById('debts-provider');
    providerSelect.value = provider && !knownProviders.includes(provider) ? 'Other' : provider;
    document.getElementById('debts-provider-other').value = providerSelect.value === 'Other' ? provider : '';
    document.getElementById('debts-provider-other').hidden = providerSelect.value !== 'Other';
    document.getElementById('debts-purpose').value = debt?.purpose || debt?.name || '';
    document.getElementById('debts-installment-amount').value = debt?.monthlyPayment ?? '';
    document.getElementById('debts-frequency-months').value = debt?.frequencyMonths ?? 1;
    document.getElementById('debts-term-months').value = debt?.termMonths ?? '';
    document.getElementById('debts-down-payment').value = debt?.downPayment ?? 0;
    document.getElementById('debts-total-price').value = debt?.totalPrice ?? '';
    document.getElementById('debts-start-date-new').value =
        debt?.firstPaymentDate || debt?.startDate || debtDateKey(new Date());
    document.getElementById('debts-category').value = debt?.categoryId ? String(debt.categoryId) : '';
    document.getElementById('debts-settlement').value = debt?.settlement || 'loan';
    document.getElementById('debts-account').value = debt?.accountId ? String(debt.accountId) : '';
    document.getElementById('debts-reminder-enabled').checked = Boolean(debt?.reminderEnabled);
    document.querySelectorAll('[data-reminder-days]').forEach(button => {
        button.classList.toggle('active',
            Number(button.dataset.reminderDays) === (debt?.reminderDaysBefore || 7));
    });
    document.getElementById('debts-notes-new').value = debt?.notes || '';
    document.getElementById('debts-interest-type-new').value = debt?.interestType || 'none';
    document.getElementById('debts-rate-new').value = debt?.annualRate ?? 0;
    const hasPayments = debtPaymentCount(debt || {}) > 0;
    document.getElementById('debts-term-months').disabled = hasPayments;
    document.getElementById('debts-end-date').disabled = hasPayments;
    debtDurationSource = 'term';
    debtUpdateKindFields();
    debtUpdateNewInterestFields();
    if (debt?.termMonths) debtUpdateEndDateFields('term');
    else document.getElementById('debts-end-date').value = '';
    modal.classList.add('active');
}

async function debtSave(event) {
    event.preventDefault();
    const idValue = document.getElementById('debts-id').value;
    const kind = document.getElementById('debts-kind').value;
    const providerSelect = document.getElementById('debts-provider');
    const provider = providerSelect.value === 'Other'
        ? document.getElementById('debts-provider-other').value.trim() || null
        : providerSelect.value || null;
    const purpose = document.getElementById('debts-purpose').value.trim();
    const installmentAmount = debtRoundCents(document.getElementById('debts-installment-amount').value);
    const frequency = Number(document.getElementById('debts-frequency-months').value);
    const firstDateValue = document.getElementById('debts-start-date-new').value;
    const downPaymentInput = debtRoundCents(document.getElementById('debts-down-payment').value);
    const totalPriceText = document.getElementById('debts-total-price').value;
    const totalPriceInput = totalPriceText === '' ? null : debtRoundCents(totalPriceText);
    const categoryValue = document.getElementById('debts-category').value;
    const categoryId = categoryValue && Number.isFinite(Number(categoryValue))
        ? Number(categoryValue)
        : null;
    const accountValue = document.getElementById('debts-account').value;
    const accountId = accountValue && Number.isFinite(Number(accountValue))
        ? Number(accountValue)
        : null;
    const settlement = document.getElementById('debts-settlement').value;
    const interestType = document.getElementById('debts-interest-type-new').value;
    const annualRate = debtRoundCents(document.getElementById('debts-rate-new').value);
    const reminderEnabled = document.getElementById('debts-reminder-enabled').checked;
    const activeReminder = document.querySelector('[data-reminder-days].active');
    const reminderDaysBefore = activeReminder ? Number(activeReminder.dataset.reminderDays) : 7;
    const notes = document.getElementById('debts-notes-new').value.trim();

    if (!purpose || !Number.isFinite(installmentAmount) || installmentAmount <= 0 ||
        !Number.isInteger(frequency) || frequency < 1 || !debtParseDate(firstDateValue) ||
        !DEBT_INTEREST_TYPES.includes(interestType) ||
        (interestType === 'reducing' && (!Number.isFinite(annualRate) || annualRate < 0))) {
        showToast('Check the debt details. Amount, frequency, interest, and date must be valid.', 'error');
        return;
    }
    if (kind === 'installment' && interestType === 'reducing' && totalPriceInput === null) {
        showToast('Total price is required for reducing interest.', 'error');
        return;
    }
    const downPayment = kind === 'subscription' ? 0 : downPaymentInput;
    const totalPrice = kind === 'subscription' ? null : totalPriceInput;
    if (totalPrice !== null && (totalPrice < downPayment || totalPrice < 0)) {
        showToast('Total price must be at least the down payment.', 'error');
        return;
    }

    let existing = null;
    try {
        if (idValue) {
            existing = (await getAll(STORE_DEBTS)).find(item => String(item.id) === idValue);
            if (!existing) throw new Error('The debt could not be found.');
        }
        if (existing && debtPaymentCount(existing) > 0 && existing.kind !== kind) {
            showToast('Debt kind cannot change after payments have been recorded.', 'error');
            return;
        }

        const firstDate = debtParseDate(firstDateValue);
        let termMonths = null;
        let totalPayments = null;
        let lastPaymentDate = null;
        if (kind === 'installment') {
            if (existing && debtPaymentCount(existing) > 0) {
                termMonths = existing.termMonths;
            } else if (debtDurationSource === 'end') {
                const schedule = debtScheduleFromEndDate(
                    firstDateValue,
                    document.getElementById('debts-end-date').value,
                    frequency
                );
                if (!schedule) {
                    showToast('Enter an end date on or after the first payment date.', 'error');
                    return;
                }
                termMonths = schedule.termMonths;
                totalPayments = schedule.totalPayments;
                lastPaymentDate = debtParseDate(schedule.endDate);
                document.getElementById('debts-term-months').value = String(termMonths);
                document.getElementById('debts-end-date').value = schedule.endDate;
            } else {
                termMonths = Number(document.getElementById('debts-term-months').value);
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                if (!totalPayments) {
                    showToast('Duration must be a positive whole multiple of the payment frequency.', 'error');
                    return;
                }
                lastPaymentDate = debtAddMonths(firstDate, (totalPayments - 1) * frequency);
                document.getElementById('debts-end-date').value = debtDateKey(lastPaymentDate);
            }
            if (termMonths === null || termMonths === undefined) {
                totalPayments = null;
            } else if (totalPayments === null) {
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
            }
            if (termMonths !== null && (!totalPayments || !lastPaymentDate)) {
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                lastPaymentDate = totalPayments
                    ? debtAddMonths(firstDate, (totalPayments - 1) * frequency)
                    : null;
            }
            if (termMonths !== null && (!totalPayments || !lastPaymentDate || lastPaymentDate < firstDate)) {
                showToast('The last payment date must be on or after the first payment date.', 'error');
                return;
            }
        }

        const category = categoryId === null
            ? null
            : (categories || []).find(item => Number(item.id) === categoryId) || null;
        let originalAmount;
        if (existing && debtPaymentCount(existing) > 0) {
            originalAmount = debtRoundCents(existing.originalAmount);
            termMonths = existing.termMonths;
        } else if (kind === 'subscription') {
            originalAmount = 0;
        } else if (interestType === 'reducing') {
            originalAmount = debtRoundCents(totalPrice - downPayment);
        } else {
            originalAmount = debtRoundCents(installmentAmount * totalPayments);
        }

        const debt = {
            ...(existing || {}),
            name: purpose,
            type: settlement === 'credit_card' ? 'credit card' : kind === 'subscription' ? 'personal' : 'installment',
            kind,
            provider,
            purpose,
            interestType,
            annualRate: interestType === 'reducing' ? annualRate : 0,
            originalAmount,
            monthlyPayment: installmentAmount,
            dueDay: firstDate.getDate(),
            startDate: firstDateValue,
            firstPaymentDate: firstDateValue,
            frequencyMonths: frequency,
            termMonths,
            downPayment,
            totalPrice,
            categoryId,
            category: category ? category.name : null,
            accountId,
            settlement,
            reminderEnabled,
            reminderDaysBefore,
            status: existing?.status || 'active',
            source: accountId === null
                ? ''
                : ((Array.isArray(savingsAccounts) ? savingsAccounts : [])
                    .find(account => Number(account.id) === accountId)?.name || ''),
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

async function renderDebts() {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = await getAll(STORE_DEBTS);
    const states = debts.map(debt => ({ debt, state: debtGetState(debt) }));
    const active = states.filter(item => !debtIsComplete(item.debt, item.state));
    const totalRemaining = active.reduce((sum, item) => debtRoundCents(sum + item.state.balance), 0);
    const monthlyCommitments = active.reduce((sum, item) => {
        const frequency = Math.max(1, Number(item.debt.frequencyMonths) || 1);
        return debtRoundCents(sum + item.state.monthlyPayment / frequency);
    }, 0);
    const payoffDates = active.map(item => {
        if (item.debt.termMonths !== null && item.debt.termMonths !== undefined) {
            return debtGetLastPaymentDate(item.debt);
        }
        const nextDate = debtGetNextPaymentDate(item.debt);
        return nextDate && item.state.remainingPayments
            ? debtAddMonths(nextDate, (item.state.remainingPayments - 1) *
                (Number(item.debt.frequencyMonths) || 1))
            : null;
    }).filter(Boolean);
    const debtFreeDate = payoffDates.length
        ? debtFormatDate(payoffDates.reduce((latest, date) => date > latest ? date : latest),
            { year: 'numeric', month: 'short' })
        : 'n/a';

    const summaryRemaining = document.getElementById('debts-summary-remaining');
    const summaryMonthly = document.getElementById('debts-summary-monthly');
    const summaryCount = document.getElementById('debts-summary-count');
    const summaryDate = document.getElementById('debts-summary-date');
    if (summaryRemaining) summaryRemaining.textContent = debtCurrency(totalRemaining);
    if (summaryMonthly) summaryMonthly.textContent = debtCurrency(monthlyCommitments);
    if (summaryCount) summaryCount.textContent = String(active.length);
    if (summaryDate) summaryDate.textContent = debtFreeDate;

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
        const completed = debtIsComplete(debt, state);
        const nextDate = completed ? null : debtGetNextPaymentDate(debt);
        const count = debtPaymentCount(debt);
        const total = state.totalPayments;
        const percent = total
            ? Math.min(100, Math.max(0, count / total * 100))
            : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
        const reminder = debt.reminderEnabled && !completed && nextDate
            ? debtDueReminderBadge(nextDate, debt.reminderDaysBefore)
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
              <strong>${debtCurrency(state.monthlyPayment)}</strong>
              <span> · ${debtFrequencyLabel(debt)}</span>
              ${nextDate ? `<span> · ${debtEscape(debtDueLabel(debt))}</span>` : ''}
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

async function debtOpenDetail(id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    const state = debtGetState(debt);
    const count = debtPaymentCount(debt);
    const total = state.totalPayments;
    const completed = debtIsComplete(debt, state);
    const nextDate = completed ? null : debtGetNextPaymentDate(debt);
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    const percent = total
        ? Math.min(100, Math.max(0, count / total * 100))
        : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
    const completionDate = debt.termMonths !== null && debt.termMonths !== undefined
        ? debtGetLastPaymentDate(debt)
        : (nextDate && state.remainingPayments
            ? debtAddMonths(nextDate, (state.remainingPayments - 1) *
                (Number(debt.frequencyMonths) || 1))
            : null);
    const payments = (Array.isArray(debt.payments) ? debt.payments : [])
        .slice()
        .sort((left, right) =>
            String(right.date || '').localeCompare(String(left.date || '')) ||
            String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
        .map(payment => `
            <div class="debt-detail-history-row">
                <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
                <strong>${debtCurrency(payment.amount)}</strong>
            </div>
        `).join('');
    const financingCost = debt.totalPrice === null || debt.totalPrice === undefined
        ? null
        : debtRoundCents(Number(debt.totalPrice) - Number(debt.downPayment || 0) - state.original);
    const financingCostRow = financingCost !== null && financingCost !== 0
        ? `<div class="debt-detail-summary-item"><span>Financing cost</span><strong>${financingCost < 0 ? '-' : ''}${debtCurrency(Math.abs(financingCost))}</strong></div>`
        : '';

    document.getElementById('debt-detail-kind').textContent =
        debt.kind === 'subscription' ? 'Subscription' : 'Installment';
    document.getElementById('debt-detail-purpose').textContent = debt.purpose || debt.name;
    document.getElementById('debt-detail-provider').textContent = debt.provider || 'No provider';
    document.getElementById('debt-detail-content').innerHTML = `
        <div class="debt-card-heading">
            <strong>${debtCurrency(state.monthlyPayment)}</strong>
            <span>${debtEscape(debtFrequencyLabel(debt))}</span>
            <span>${debtEscape(nextDate ? debtDueLabel(debt) : (completed ? 'Completed' : 'No upcoming payment'))}</span>
        </div>
        ${total ? `<p>${count} of ${total} payments</p>` : `<p>${count} payments made</p>`}
        <div class="debt-detail-summary">
            ${debt.totalPrice !== null && debt.totalPrice !== undefined
                ? `<div class="debt-detail-summary-item"><span>Purchase price</span><strong>${debtCurrency(debt.totalPrice)}</strong></div>`
                : ''}
            <div class="debt-detail-summary-item"><span>Installment</span><strong>${debtCurrency(state.monthlyPayment)}</strong></div>
            <div class="debt-detail-summary-item"><span>Remaining</span><strong>${debtCurrency(state.balance)}</strong></div>
            ${financingCostRow}
        </div>
        <div class="debt-progress">
            <div class="debt-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(1)}">
                <span style="width:${percent.toFixed(1)}%"></span>
            </div>
            <div class="debt-progress-labels">
                <span>${total ? `${count} of ${total} payments` : `${count} payments made`}</span>
                <strong>${percent.toFixed(0)}%</strong>
            </div>
            ${completionDate
                ? `<p>Estimated completion${total ? '' : ' (estimate)'}: ${debtFormatDate(completionDate, { year: 'numeric', month: 'short' })}</p>`
                : ''}
        </div>
        <div class="debt-detail-list">
            <div class="debt-detail-row"><span>Next payment date</span><strong>${nextDate ? debtFormatDate(nextDate) : 'n/a'}</strong></div>
            <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div>
            <div class="debt-detail-row"><span>Payment account</span><strong>${debtEscape(debtResolveAccount(debt))}</strong></div>
            <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${debt.reminderDaysBefore} days before` : 'Off'}</strong></div>
            <div class="debt-detail-row"><span>Start date</span><strong>${firstDate ? debtFormatDate(firstDate) : 'n/a'}</strong></div>
        </div>
        <h3>Payment history</h3>
        <div class="debt-detail-history">${payments || '<p>No payments yet</p>'}</div>
        <div class="debt-detail-actions">
            ${completed ? '' : `<button type="button" class="btn btn-primary" data-debt-detail-action="payment" data-debt-id="${debt.id}">Record payment (${total ? `${count}/${total}` : count})</button>`}
            <button type="button" class="btn btn-outline" data-debt-detail-action="edit" data-debt-id="${debt.id}">Edit</button>
            ${completed ? '' : `<button type="button" class="btn btn-secondary" data-debt-detail-action="complete" data-debt-id="${debt.id}">Mark as complete</button>`}
            ${count ? `<button type="button" class="btn btn-outline" data-debt-detail-action="undo" data-debt-id="${debt.id}">Undo last payment</button>` : ''}
            <button type="button" class="btn btn-danger" data-debt-detail-action="delete" data-debt-id="${debt.id}">Delete</button>
        </div>
    `;
    document.getElementById('debt-detail-modal').classList.add('active');
}

document.addEventListener('DOMContentLoaded', () => {
    const kindSelect = document.getElementById('debts-kind');
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.addEventListener('click', () => {
            kindSelect.value = button.dataset.debtKind;
            kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
        });
    });
    document.getElementById('debts-interest-type-new')
        ?.addEventListener('change', debtUpdateNewInterestFields);
    document.getElementById('debts-frequency-months')
        ?.addEventListener('change', () => debtUpdateEndDateFields('term'));
});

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
    document.getElementById('debt-payment-cycle-date').value = debtDateKey(new Date());
    document.getElementById('debt-payment-cycle-amount').value =
        debtRoundCents(debt.monthlyPayment).toFixed(2);
    const paymentCount = debtPaymentCount(debt) + 1;
    const totalPayments = debtGetState(debt).totalPayments;
    document.getElementById('debt-payment-installment-label').textContent = totalPayments
        ? `Payment ${paymentCount}/${totalPayments}`
        : `Payment ${paymentCount}`;
    document.getElementById('debt-payment-log').disabled = false;
    document.getElementById('debt-payment-only').disabled = false;
    document.getElementById('debt-payment-dialog').classList.add('active');
}

function debtGetRemainingCents(debt) {
    const originalCents = Math.round(debtRoundCents(debt.originalAmount) * 100);
    const principalPaidCents = (Array.isArray(debt.payments) ? debt.payments : [])
        .reduce((total, payment) => {
            const principal = Number(payment.principalPaid);
            const principalCents = Number.isFinite(principal) && principal >= 0
                ? Math.round(debtRoundCents(principal) * 100)
                : Math.round(debtRoundCents(payment.amount) * 100);
            return total + Math.max(0, principalCents);
        }, 0);
    return debt.status === 'completed' ? 0 : Math.max(0, originalCents - principalPaidCents);
}

function debtPaymentCompletion(debt) {
    if (debt.kind === 'subscription') return;
    const count = debtPaymentCount(debt);
    const total = debt.termMonths === null || debt.termMonths === undefined
        ? null
        : debtGetPaymentCountForTerm(debt.termMonths, Number(debt.frequencyMonths) || 1);
    if (debtGetRemainingCents(debt) === 0 || (total !== null && count >= total)) {
        debt.status = 'completed';
    }
}

async function debtWritePayment(logExpense) {
    if (debtPaymentInFlight) return;
    debtPaymentInFlight = true;
    const logButton = document.getElementById('debt-payment-log');
    const markButton = document.getElementById('debt-payment-only');
    logButton.disabled = true;
    markButton.disabled = true;
    const returnToDetail = debtPaymentReturnToDetail;
    const debtId = debtPaymentTargetId;
    try {
        const date = document.getElementById('debt-payment-cycle-date').value;
        const enteredAmount = Number(document.getElementById('debt-payment-cycle-amount').value);
        if (!debtParseDate(date) || !Number.isFinite(enteredAmount) || enteredAmount <= 0) {
            throw new Error('Enter a valid payment date and a positive amount.');
        }
        if (typeof crypto === 'undefined' || typeof crypto.randomUUID !== 'function') {
            throw new Error('Secure payment IDs are unavailable in this browser.');
        }
        const paymentId = crypto.randomUUID();
        if (!db) await initDB();

        const transaction = db.transaction(
            logExpense
                ? [STORE_DEBTS, STORE_RECORDS, STORE_SAVINGS_TRANSACTIONS]
                : [STORE_DEBTS],
            'readwrite'
        );
        await new Promise((resolve, reject) => {
            let failure = null;
            let result = null;
            const debtStore = transaction.objectStore(STORE_DEBTS);
            transaction.oncomplete = () => resolve(result);
            transaction.onerror = () => {
                failure = failure || transaction.error || new Error('Payment transaction failed.');
            };
            transaction.onabort = () => reject(failure || transaction.error || new Error('Payment transaction was aborted.'));

            const abortWith = error => {
                failure = error;
                transaction.abort();
            };
            const debtKey = typeof debtId === 'string' && debtId.trim() !== '' &&
                Number.isFinite(Number(debtId))
                ? Number(debtId)
                : debtId;
            const debtRequest = debtStore.get(debtKey);
            debtRequest.onsuccess = () => {
                const debt = debtRequest.result;
                if (!debt) {
                    abortWith(new Error('The debt could not be found.'));
                    return;
                }
                const subscription = debt.kind === 'subscription';
                const remainingCents = debtGetRemainingCents(debt);
                if (debt.status === 'completed' || (!subscription && remainingCents <= 0)) {
                    abortWith(new Error('This debt is already complete.'));
                    return;
                }

                const amountEnteredCents = Math.round(debtRoundCents(enteredAmount) * 100);
                let interestCents = 0;
                if (!subscription && debt.interestType === 'reducing') {
                    const annualRate = Math.max(0, Number(debt.annualRate) || 0);
                    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
                    const periodRate = Math.pow(1 + annualRate / 1200, frequency) - 1;
                    interestCents = Math.max(0, Math.round(remainingCents * periodRate));
                    if (amountEnteredCents < interestCents) {
                        abortWith(new Error('Payment must cover at least the interest due.'));
                        return;
                    }
                }

                const amountCapCents = subscription
                    ? Number.MAX_SAFE_INTEGER
                    : remainingCents + interestCents;
                const amountCents = Math.min(amountEnteredCents, amountCapCents);
                const principalCents = subscription
                    ? amountCents
                    : debt.interestType === 'reducing'
                        ? Math.min(remainingCents, Math.max(0, amountCents - interestCents))
                        : Math.min(remainingCents, amountCents);
                const payments = Array.isArray(debt.payments) ? debt.payments : [];
                const payment = {
                    id: paymentId,
                    date,
                    amount: debtRoundCents(amountCents / 100),
                    interestAmount: debtRoundCents(interestCents / 100),
                    principalPaid: debtRoundCents(principalCents / 100),
                    installmentNumber: payments.length + 1,
                    loggedTransactionId: null,
                    createdAt: new Date().toISOString()
                };
                const savePayment = recordId => {
                    payment.loggedTransactionId = recordId ?? null;
                    debt.payments = [...payments, payment];
                    debtPaymentCompletion(debt);
                    debtStore.put(debt);
                    result = { debtId: debt.id, recordId: recordId ?? null };
                };

                if (!logExpense) {
                    savePayment(null);
                    return;
                }

                const category = typeof debt.category === 'string' && debt.category.trim()
                    ? debt.category.trim()
                    : 'Debt Repayment';
                const record = {
                    formatType: 'single',
                    type: 'spending',
                    date,
                    timestamp: Date.now(),
                    item: debt.purpose || debt.name || category,
                    category,
                    person: '',
                    amount: payment.amount,
                    quantity: '1',
                    notes: `Debt payment: ${debt.purpose || debt.name || category}`,
                    savingsAccountId: debt.accountId ?? null,
                    savingsBeneficiary: '',
                    isSavingsTransfer: false,
                    savingsTransactionType: null,
                    debtId: debt.id,
                    paymentId: payment.id,
                    managedByDebt: true
                };
                const recordsStore = transaction.objectStore(STORE_RECORDS);
                const recordRequest = recordsStore.add(record);
                recordRequest.onsuccess = () => {
                    const recordId = recordRequest.result;
                    savePayment(recordId);
                    if (debt.accountId !== null && debt.accountId !== undefined) {
                        transaction.objectStore(STORE_SAVINGS_TRANSACTIONS).add({
                            accountId: Number(debt.accountId),
                            type: 'withdrawal',
                            amount: payment.amount,
                            date,
                            item: record.item,
                            person: '',
                            notes: `Spending: ${category}${record.item !== category ? ` - ${record.item}` : ''}`,
                            linkedRecordId: recordId
                        });
                    }
                };
            };
        });

        debtPaymentReturnToDetail = false;
        debtCloseModal('debt-payment-dialog');
        try {
            await debtRefreshAfterWrite(returnToDetail, debtId);
        } catch (error) {
            console.error('Payment saved but the debt view could not refresh:', error);
            showToast(`Payment saved, but the view could not refresh: ${error.message}`, 'error');
            return;
        }
        showToast('Payment recorded', 'success');
    } catch (error) {
        console.error('Error recording debt payment:', error);
        showToast(`Could not record payment: ${error.message}`, 'error');
    } finally {
        debtPaymentInFlight = false;
        logButton.disabled = false;
        markButton.disabled = false;
    }
}

async function debtUndoLatestPayment(debtId) {
    if (!db) await initDB();
    const transaction = db.transaction(
        [STORE_DEBTS, STORE_RECORDS, STORE_SAVINGS_TRANSACTIONS],
        'readwrite'
    );
    await new Promise((resolve, reject) => {
        let failure = null;
        transaction.oncomplete = resolve;
        transaction.onerror = () => {
            failure = failure || transaction.error || new Error('Undo transaction failed.');
        };
        transaction.onabort = () => reject(failure || transaction.error || new Error('Undo transaction was aborted.'));
        const abortWith = error => {
            failure = error;
            transaction.abort();
        };
        const debtStore = transaction.objectStore(STORE_DEBTS);
        const debtKey = typeof debtId === 'string' && debtId.trim() !== '' &&
            Number.isFinite(Number(debtId))
            ? Number(debtId)
            : debtId;
        const debtRequest = debtStore.get(debtKey);
        debtRequest.onsuccess = () => {
            const debt = debtRequest.result;
            if (!debt || !Array.isArray(debt.payments) || !debt.payments.length) {
                abortWith(new Error('There is no payment to undo.'));
                return;
            }
            const payments = debt.payments.slice().sort((left, right) => {
                const leftDate = debtParseDate(left.date);
                const rightDate = debtParseDate(right.date);
                if (leftDate && rightDate) {
                    const dateOrder = leftDate - rightDate;
                    if (dateOrder) return dateOrder;
                } else if (leftDate) {
                    return -1;
                } else if (rightDate) {
                    return 1;
                }
                const installmentOrder = (Number(left.installmentNumber) || 0) -
                    (Number(right.installmentNumber) || 0);
                if (installmentOrder) return installmentOrder;
                return String(left.createdAt || '').localeCompare(String(right.createdAt || ''));
            });
            const latest = payments[payments.length - 1];
            debt.payments = debt.payments.filter(payment => payment.id !== latest.id);
            const remainingCents = debtGetRemainingCents({ ...debt, status: 'active' });
            const count = debtPaymentCount(debt);
            const total = debt.termMonths === null || debt.termMonths === undefined
                ? null
                : debtGetPaymentCountForTerm(debt.termMonths, Number(debt.frequencyMonths) || 1);
            debt.status = debt.kind === 'subscription' || remainingCents > 0 ||
                (total !== null && count < total)
                ? 'active'
                : 'completed';
            debtStore.put(debt);

            if (latest.loggedTransactionId !== null && latest.loggedTransactionId !== undefined) {
                const recordId = latest.loggedTransactionId;
                transaction.objectStore(STORE_RECORDS).delete(recordId);
                const savingsRequest = transaction.objectStore(STORE_SAVINGS_TRANSACTIONS).getAll();
                savingsRequest.onsuccess = () => {
                    savingsRequest.result
                        .filter(item => Number(item.linkedRecordId) === Number(recordId))
                        .forEach(item => transaction.objectStore(STORE_SAVINGS_TRANSACTIONS).delete(item.id));
                };
            }
        };
    });
}

async function debtRefreshAfterWrite(returnToDetail, debtId) {
    await refreshData();
    await renderDebts();
    if (returnToDetail) await debtOpenDetail(debtId);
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
    if (action === 'undo') {
        if (!await showConfirm('Undo the most recent payment?')) return;
        try {
            await debtUndoLatestPayment(id);
            await debtRefreshAfterWrite(true, id);
            showToast('Last payment undone', 'success');
        } catch (error) {
            console.error('Error undoing debt payment:', error);
            showToast(`Could not undo payment: ${error.message}`, 'error');
        }
        return;
    }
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
        debtPaymentReturnToDetail = Boolean(button.dataset.debtDetailAction);
        debtCloseModal('debt-detail-modal');
        await debtOpenPaymentDialog(id);
    } else if (action === 'complete') {
        if (await showConfirm('Mark this debt as complete without recording the remaining payments?')) {
            debt.status = 'completed';
            // debt.reminderEnabled = false;
            await updateRecord(STORE_DEBTS, debt);
            debtCloseModal('debt-detail-modal');
            await debtRefreshAfterWrite(Boolean(button.dataset.debtDetailAction), id);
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
            await refreshData();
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
    document.getElementById('debt-payment-log')?.addEventListener('click',
        () => debtWritePayment(true));
    document.getElementById('debt-payment-only')?.addEventListener('click',
        () => debtWritePayment(false));
    document.getElementById('debt-payment-cancel')?.addEventListener('click',
        () => debtCloseModal('debt-payment-dialog'));
    document.getElementById('debt-payment-cancel')?.addEventListener('click',
        () => { debtPaymentReturnToDetail = false; });
    document.getElementById('debt-payment-dialog')?.addEventListener('click', event => {
        if (event.target.id === 'debt-payment-dialog') {
            debtPaymentReturnToDetail = false;
            debtCloseModal('debt-payment-dialog');
        }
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

// async function debtHandleAction(event) {
//     const button = event.target.closest('[data-debt-action]');
//     if (!button) return;
//     const action = button.dataset.debtAction;
//     if (action === 'add') {
//         debtOpenEditModal();
//         return;
//     }
//     const id = button.dataset.debtId;
//     if (!id) return;
//     try {
//         const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === id);
//         if (!debt) throw new Error('The debt could not be found.');
//         if (action === 'edit') {
//             debtOpenEditModal(debt);
//         } else if (action === 'payment') {
//             await debtOpenPayment(id);
//         } else if (action === 'delete' && await showConfirm(`Delete "${debt.name}" and its payment history?`)) {
//             await remove(STORE_DEBTS, debt.id);
//             await renderDebts();
//             showToast('Debt deleted', 'success');
//         } else if (action === 'undo' && Array.isArray(debt.payments) && debt.payments.length) {
//             if (!await showConfirm('Undo the most recently recorded payment for this debt?')) return;
//             debt.payments.pop();
//             await updateRecord(STORE_DEBTS, debt);
//             await renderDebts();
//             showToast('Last payment undone', 'success');
//         }
//     } catch (error) {
//         console.error('Error updating debt:', error);
//         showToast(`Could not update debt: ${error.message}`, 'error');
//     }
// }

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('debts-add-btn').addEventListener('click', () => debtOpenEditModal());
    // document.getElementById('debts-list').addEventListener('click', debtHandleAction);
    document.getElementById('debts-form').addEventListener('submit', debtSave);
    // document.getElementById('debts-payment-form').addEventListener('submit', debtRecordPayment);
    // document.getElementById('debts-cancel-btn').addEventListener('click', () => debtCloseModal('debts-edit-modal'));
    // document.getElementById('debts-payment-cancel').addEventListener('click', () => debtCloseModal('debts-payment-modal'));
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

debtGetState = function (debt) {
    const original = debtRoundCents(debt.originalAmount);
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    const principalPaid = payments.reduce((total, payment) => {
        const storedPrincipal = Number(payment.principalPaid);
        const principal = Number.isFinite(storedPrincipal) && storedPrincipal >= 0
            ? debtRoundCents(storedPrincipal)
            : debtRoundCents(payment.amount);
        return debtRoundCents(total + principal);
    }, 0);
    const balance = debt.status === 'completed'
        ? 0
        : debtRoundCents(Math.max(0, original - principalPaid));
    const paid = debtRoundCents(Math.min(original, Math.max(0, original - balance)));
    const monthlyPayment = debtRoundCents(debt.monthlyPayment);
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const totalPayments = debt.termMonths === null || debt.termMonths === undefined
        ? null
        : debtGetPaymentCountForTerm(debt.termMonths, frequency);
    const rate = debt.interestType === 'reducing'
        ? Math.max(0, Number(debt.annualRate) || 0) / 1200
        : 0;
    const periodRate = Math.pow(1 + rate, frequency) - 1;
    let remainingPayments = null;
    let neverAtPayment = false;
    if (balance > 0 && monthlyPayment > 0) {
        if (periodRate > 0) {
            if (monthlyPayment <= balance * periodRate) {
                neverAtPayment = true;
            } else {
                const periods = -Math.log(1 - (periodRate * balance / monthlyPayment)) /
                    Math.log(1 + periodRate);
                remainingPayments = Number.isFinite(periods) ? Math.ceil(periods) : null;
            }
        } else {
            remainingPayments = Math.ceil(balance / monthlyPayment);
        }
    }
    return {
        original,
        principalPaid,
        balance,
        paid,
        monthlyPayment,
        totalPayments,
        remainingPayments,
        remainingMonths: remainingPayments === null ? null : remainingPayments * frequency,
        neverAtPayment,
        monthlyInterest: balance * rate,
        scheduledComplete: totalPayments !== null && debtPaymentCount(debt) >= totalPayments
    };
};

debtGetNextPaymentDate = function (debt) {
    if (debt.status === 'completed') return null;
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    if (!firstDate) return null;
    const state = debtGetState(debt);
    if (debt.kind !== 'subscription' && state.balance <= 0) return null;
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const paymentCount = debtPaymentCount(debt);
    if (state.totalPayments !== null && paymentCount >= state.totalPayments) return null;
    if (debt.termMonths !== null && debt.termMonths !== undefined && state.totalPayments === null) return null;
    return debtAddMonths(firstDate, paymentCount * frequency);
};

debtUpdateKindFields = function () {
    const kind = document.getElementById('debts-kind');
    if (!kind) return;
    const subscription = kind.value === 'subscription';
    document.querySelectorAll('.debts-installment-only').forEach(element => {
        element.hidden = subscription;
    });
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.classList.toggle('active', button.dataset.debtKind === kind.value);
    });
};

debtUpdateEndDateFields = function (source = '') {
    const firstInput = document.getElementById('debts-start-date-new');
    const termInput = document.getElementById('debts-term-months');
    const frequencyInput = document.getElementById('debts-frequency-months');
    const endInput = document.getElementById('debts-end-date');
    if (!firstInput || !termInput || !frequencyInput || !endInput) return;
    const firstDate = debtParseDate(firstInput.value);
    const frequency = Number(frequencyInput.value);
    if (!firstDate || !Number.isInteger(frequency) || frequency < 1) return;
    debtDurationSource = source || (termInput.value ? 'term' : 'end');
    if (debtDurationSource === 'end' && endInput.value) {
        const schedule = debtScheduleFromEndDate(firstInput.value, endInput.value, frequency);
        if (!schedule) return;
        termInput.value = String(schedule.termMonths);
        endInput.value = schedule.endDate;
        return;
    }
    const totalPayments = debtGetPaymentCountForTerm(termInput.value, frequency);
    if (!totalPayments) {
        endInput.value = '';
        return;
    }
    endInput.value = debtDateKey(debtAddMonths(firstDate, (totalPayments - 1) * frequency));
};

debtOpenEditModal = function (debt = null) {
    const modal = document.getElementById('debts-edit-modal');
    const form = document.getElementById('debts-form');
    if (!modal || !form) return;
    form.reset();
    debtPopulateFormLists();
    document.getElementById('debts-modal-title').textContent = debt ? 'Edit debt' : 'Add debt';
    document.getElementById('debts-id').value = debt ? debt.id : '';
    document.getElementById('debts-kind').value = debt?.kind || 'installment';
    const provider = debt?.provider || '';
    const knownProviders = ['Bank', 'Car dealer', 'Phone carrier', 'Furniture store', 'Friend', 'Rent'];
    const providerSelect = document.getElementById('debts-provider');
    providerSelect.value = provider && !knownProviders.includes(provider) ? 'Other' : provider;
    document.getElementById('debts-provider-other').value = providerSelect.value === 'Other' ? provider : '';
    document.getElementById('debts-provider-other').hidden = providerSelect.value !== 'Other';
    document.getElementById('debts-purpose').value = debt?.purpose || debt?.name || '';
    document.getElementById('debts-installment-amount').value = debt?.monthlyPayment ?? '';
    document.getElementById('debts-frequency-months').value = debt?.frequencyMonths ?? 1;
    document.getElementById('debts-term-months').value = debt?.termMonths ?? '';
    document.getElementById('debts-down-payment').value = debt?.downPayment ?? 0;
    document.getElementById('debts-total-price').value = debt?.totalPrice ?? '';
    document.getElementById('debts-start-date-new').value =
        debt?.firstPaymentDate || debt?.startDate || debtDateKey(new Date());
    document.getElementById('debts-category').value = debt?.categoryId ? String(debt.categoryId) : '';
    document.getElementById('debts-settlement').value = debt?.settlement || 'loan';
    document.getElementById('debts-account').value = debt?.accountId ? String(debt.accountId) : '';
    document.getElementById('debts-reminder-enabled').checked = Boolean(debt?.reminderEnabled);
    document.querySelectorAll('[data-reminder-days]').forEach(button => {
        button.classList.toggle('active',
            Number(button.dataset.reminderDays) === (debt?.reminderDaysBefore || 7));
    });
    document.getElementById('debts-notes-new').value = debt?.notes || '';
    document.getElementById('debts-interest-type-new').value = debt?.interestType || 'none';
    document.getElementById('debts-rate-new').value = debt?.annualRate ?? 0;
    const hasPayments = debtPaymentCount(debt || {}) > 0;
    document.getElementById('debts-term-months').disabled = hasPayments;
    document.getElementById('debts-end-date').disabled = hasPayments;
    debtDurationSource = 'term';
    debtUpdateKindFields();
    debtUpdateNewInterestFields();
    if (debt?.termMonths) debtUpdateEndDateFields('term');
    else document.getElementById('debts-end-date').value = '';
    modal.classList.add('active');
};

debtSave = async function (event) {
    event.preventDefault();
    const idValue = document.getElementById('debts-id').value;
    const kind = document.getElementById('debts-kind').value;
    const providerSelect = document.getElementById('debts-provider');
    const provider = providerSelect.value === 'Other'
        ? document.getElementById('debts-provider-other').value.trim() || null
        : providerSelect.value || null;
    const purpose = document.getElementById('debts-purpose').value.trim();
    const installmentAmount = debtRoundCents(document.getElementById('debts-installment-amount').value);
    const frequency = Number(document.getElementById('debts-frequency-months').value);
    const firstDateValue = document.getElementById('debts-start-date-new').value;
    const downPaymentInput = debtRoundCents(document.getElementById('debts-down-payment').value);
    const totalPriceText = document.getElementById('debts-total-price').value;
    const totalPriceInput = totalPriceText === '' ? null : debtRoundCents(totalPriceText);
    const categoryValue = document.getElementById('debts-category').value;
    const categoryId = categoryValue && Number.isFinite(Number(categoryValue)) ? Number(categoryValue) : null;
    const accountValue = document.getElementById('debts-account').value;
    const accountId = accountValue && Number.isFinite(Number(accountValue)) ? Number(accountValue) : null;
    const settlement = document.getElementById('debts-settlement').value;
    const interestType = document.getElementById('debts-interest-type-new').value;
    const annualRate = debtRoundCents(document.getElementById('debts-rate-new').value);
    const reminderEnabled = document.getElementById('debts-reminder-enabled').checked;
    const activeReminder = document.querySelector('[data-reminder-days].active');
    const reminderDaysBefore = activeReminder ? Number(activeReminder.dataset.reminderDays) : 7;
    const notes = document.getElementById('debts-notes-new').value.trim();
    if (!purpose || !Number.isFinite(installmentAmount) || installmentAmount <= 0 ||
        !Number.isInteger(frequency) || frequency < 1 || !debtParseDate(firstDateValue) ||
        !DEBT_INTEREST_TYPES.includes(interestType) ||
        (interestType === 'reducing' && (!Number.isFinite(annualRate) || annualRate < 0))) {
        showToast('Check the debt details. Amount, frequency, interest, and date must be valid.', 'error');
        return;
    }
    if (kind === 'installment' && interestType === 'reducing' && totalPriceInput === null) {
        showToast('Total price is required for reducing interest.', 'error');
        return;
    }
    const downPayment = kind === 'subscription' ? 0 : downPaymentInput;
    const totalPrice = kind === 'subscription' ? null : totalPriceInput;
    if (totalPrice !== null && (totalPrice < downPayment || totalPrice < 0)) {
        showToast('Total price must be at least the down payment.', 'error');
        return;
    }
    try {
        let existing = null;
        if (idValue) {
            existing = (await getAll(STORE_DEBTS)).find(item => String(item.id) === idValue);
            if (!existing) throw new Error('The debt could not be found.');
        }
        if (existing && debtPaymentCount(existing) > 0 && existing.kind !== kind) {
            showToast('Debt kind cannot change after payments have been recorded.', 'error');
            return;
        }
        const firstDate = debtParseDate(firstDateValue);
        let termMonths = null;
        let totalPayments = null;
        let lastPaymentDate = null;
        if (kind === 'installment') {
            if (existing && debtPaymentCount(existing) > 0) {
                termMonths = existing.termMonths;
            } else if (debtDurationSource === 'end') {
                const schedule = debtScheduleFromEndDate(
                    firstDateValue,
                    document.getElementById('debts-end-date').value,
                    frequency
                );
                if (!schedule) {
                    showToast('Enter an end date on or after the first payment date.', 'error');
                    return;
                }
                termMonths = schedule.termMonths;
                totalPayments = schedule.totalPayments;
                lastPaymentDate = debtParseDate(schedule.endDate);
                document.getElementById('debts-term-months').value = String(termMonths);
                document.getElementById('debts-end-date').value = schedule.endDate;
            } else {
                termMonths = Number(document.getElementById('debts-term-months').value);
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                if (!totalPayments) {
                    showToast('Duration must be a positive whole multiple of the payment frequency.', 'error');
                    return;
                }
                lastPaymentDate = debtAddMonths(firstDate, (totalPayments - 1) * frequency);
                document.getElementById('debts-end-date').value = debtDateKey(lastPaymentDate);
            }
            if (termMonths !== null && termMonths !== undefined && totalPayments === null) {
                totalPayments = debtGetPaymentCountForTerm(termMonths, frequency);
                lastPaymentDate = totalPayments
                    ? debtAddMonths(firstDate, (totalPayments - 1) * frequency)
                    : null;
            }
            if (termMonths !== null && termMonths !== undefined &&
                (!totalPayments || !lastPaymentDate || lastPaymentDate < firstDate)) {
                showToast('The last payment date must be on or after the first payment date.', 'error');
                return;
            }
        }
        const category = categoryId === null
            ? null
            : (categories || []).find(item => Number(item.id) === categoryId) || null;
        let originalAmount;
        if (existing && debtPaymentCount(existing) > 0) {
            originalAmount = debtRoundCents(existing.originalAmount);
            termMonths = existing.termMonths;
        } else if (kind === 'subscription') {
            originalAmount = 0;
        } else if (interestType === 'reducing') {
            originalAmount = debtRoundCents(totalPrice - downPayment);
        } else {
            originalAmount = debtRoundCents(installmentAmount * totalPayments);
        }
        const debt = {
            ...(existing || {}),
            name: purpose,
            type: settlement === 'credit_card' ? 'credit card' : kind === 'subscription' ? 'personal' : 'installment',
            kind,
            provider,
            purpose,
            interestType,
            annualRate: interestType === 'reducing' ? annualRate : 0,
            originalAmount,
            monthlyPayment: installmentAmount,
            dueDay: firstDate.getDate(),
            startDate: firstDateValue,
            firstPaymentDate: firstDateValue,
            frequencyMonths: frequency,
            termMonths,
            downPayment,
            totalPrice,
            categoryId,
            category: category ? category.name : null,
            accountId,
            settlement,
            reminderEnabled,
            reminderDaysBefore,
            status: existing?.status || 'active',
            source: accountId === null
                ? ''
                : ((Array.isArray(savingsAccounts) ? savingsAccounts : [])
                    .find(account => Number(account.id) === accountId)?.name || ''),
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
};

renderDebts = async function () {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = await getAll(STORE_DEBTS);
    const states = debts.map(debt => ({ debt, state: debtGetState(debt) }));
    const active = states.filter(item => !debtIsComplete(item.debt, item.state));
    const totalRemaining = active.reduce((sum, item) => debtRoundCents(sum + item.state.balance), 0);
    const monthlyCommitments = active.reduce((sum, item) => {
        const frequency = Math.max(1, Number(item.debt.frequencyMonths) || 1);
        return debtRoundCents(sum + item.state.monthlyPayment / frequency);
    }, 0);
    const payoffDates = active.map(item => {
        if (item.debt.termMonths !== null && item.debt.termMonths !== undefined) {
            return debtGetLastPaymentDate(item.debt);
        }
        const nextDate = debtGetNextPaymentDate(item.debt);
        return nextDate && item.state.remainingPayments
            ? debtAddMonths(nextDate, (item.state.remainingPayments - 1) *
                (Number(item.debt.frequencyMonths) || 1))
            : null;
    }).filter(Boolean);
    const debtFreeDate = payoffDates.length
        ? debtFormatDate(payoffDates.reduce((latest, date) => date > latest ? date : latest),
            { year: 'numeric', month: 'short' })
        : 'n/a';
    const summaryRemaining = document.getElementById('debts-summary-remaining');
    const summaryMonthly = document.getElementById('debts-summary-monthly');
    const summaryCount = document.getElementById('debts-summary-count');
    const summaryDate = document.getElementById('debts-summary-date');
    if (summaryRemaining) summaryRemaining.textContent = debtCurrency(totalRemaining);
    if (summaryMonthly) summaryMonthly.textContent = debtCurrency(monthlyCommitments);
    if (summaryCount) summaryCount.textContent = String(active.length);
    if (summaryDate) summaryDate.textContent = debtFreeDate;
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
        const completed = debtIsComplete(debt, state);
        const nextDate = completed ? null : debtGetNextPaymentDate(debt);
        const count = debtPaymentCount(debt);
        const total = state.totalPayments;
        const percent = total
            ? Math.min(100, Math.max(0, count / total * 100))
            : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
        const reminder = debt.reminderEnabled && !completed && nextDate
            ? debtDueReminderBadge(nextDate, debt.reminderDaysBefore)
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
              <strong>${debtCurrency(state.monthlyPayment)}</strong>
              <span> · ${debtFrequencyLabel(debt)}</span>
              ${nextDate ? `<span> · ${debtEscape(debtDueLabel(debt))}</span>` : ''}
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
};

debtOpenDetail = async function (id) {
    const debt = (await getAll(STORE_DEBTS)).find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    const state = debtGetState(debt);
    const count = debtPaymentCount(debt);
    const total = state.totalPayments;
    const completed = debtIsComplete(debt, state);
    const nextDate = completed ? null : debtGetNextPaymentDate(debt);
    const firstDate = debtParseDate(debt.firstPaymentDate || debt.startDate);
    const percent = total
        ? Math.min(100, Math.max(0, count / total * 100))
        : (state.original > 0 ? Math.min(100, state.paid / state.original * 100) : 0);
    const completionDate = debt.termMonths !== null && debt.termMonths !== undefined
        ? debtGetLastPaymentDate(debt)
        : (nextDate && state.remainingPayments
            ? debtAddMonths(nextDate, (state.remainingPayments - 1) *
                (Number(debt.frequencyMonths) || 1))
            : null);
    const payments = (Array.isArray(debt.payments) ? debt.payments : [])
        .slice()
        .sort((left, right) =>
            String(right.date || '').localeCompare(String(left.date || '')) ||
            String(right.createdAt || '').localeCompare(String(left.createdAt || '')))
        .map(payment => `
            <div class="debt-detail-history-row">
                <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
                <strong>${debtCurrency(payment.amount)}</strong>
            </div>
        `).join('');
    const financingCost = debt.totalPrice === null || debt.totalPrice === undefined
        ? null
        : debtRoundCents(Number(debt.totalPrice) - Number(debt.downPayment || 0) - state.original);
    const financingCostRow = financingCost !== null && financingCost !== 0
        ? `<div class="debt-detail-summary-item"><span>Financing cost</span><strong>${financingCost < 0 ? '-' : ''}${debtCurrency(Math.abs(financingCost))}</strong></div>`
        : '';
    document.getElementById('debt-detail-kind').textContent =
        debt.kind === 'subscription' ? 'Subscription' : 'Installment';
    document.getElementById('debt-detail-purpose').textContent = debt.purpose || debt.name;
    document.getElementById('debt-detail-provider').textContent = debt.provider || 'No provider';
    document.getElementById('debt-detail-content').innerHTML = `
        <div class="debt-card-heading">
            <strong>${debtCurrency(state.monthlyPayment)}</strong>
            <span>${debtEscape(debtFrequencyLabel(debt))}</span>
            <span>${debtEscape(nextDate ? debtDueLabel(debt) : (completed ? 'Completed' : 'No upcoming payment'))}</span>
        </div>
        ${total ? `<p>${count} of ${total} payments</p>` : `<p>${count} payments made</p>`}
        <div class="debt-detail-summary">
            ${debt.totalPrice !== null && debt.totalPrice !== undefined
                ? `<div class="debt-detail-summary-item"><span>Purchase price</span><strong>${debtCurrency(debt.totalPrice)}</strong></div>`
                : ''}
            <div class="debt-detail-summary-item"><span>Installment</span><strong>${debtCurrency(state.monthlyPayment)}</strong></div>
            <div class="debt-detail-summary-item"><span>Remaining</span><strong>${debtCurrency(state.balance)}</strong></div>
            ${financingCostRow}
        </div>
        <div class="debt-progress">
            <div class="debt-progress-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(1)}">
                <span style="width:${percent.toFixed(1)}%"></span>
            </div>
            <div class="debt-progress-labels">
                <span>${total ? `${count} of ${total} payments` : `${count} payments made`}</span>
                <strong>${percent.toFixed(0)}%</strong>
            </div>
            ${completionDate
                ? `<p>Estimated completion${total ? '' : ' (estimate)'}: ${debtFormatDate(completionDate, { year: 'numeric', month: 'short' })}</p>`
                : ''}
        </div>
        <div class="debt-detail-list">
            <div class="debt-detail-row"><span>Next payment date</span><strong>${nextDate ? debtFormatDate(nextDate) : 'n/a'}</strong></div>
            <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div>
            <div class="debt-detail-row"><span>Payment account</span><strong>${debtEscape(debtResolveAccount(debt))}</strong></div>
            <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${debt.reminderDaysBefore} days before` : 'Off'}</strong></div>
            <div class="debt-detail-row"><span>Start date</span><strong>${firstDate ? debtFormatDate(firstDate) : 'n/a'}</strong></div>
        </div>
        <h3>Payment history</h3>
        <div class="debt-detail-history">${payments || '<p>No payments yet</p>'}</div>
        <div class="debt-detail-actions">
            ${completed ? '' : `<button type="button" class="btn btn-primary" data-debt-detail-action="payment" data-debt-id="${debt.id}">Record payment (${total ? `${count}/${total}` : count})</button>`}
            <button type="button" class="btn btn-outline" data-debt-detail-action="edit" data-debt-id="${debt.id}">Edit</button>
            ${completed ? '' : `<button type="button" class="btn btn-secondary" data-debt-detail-action="complete" data-debt-id="${debt.id}">Mark as complete</button>`}
            ${count ? `<button type="button" class="btn btn-outline" data-debt-detail-action="undo" data-debt-id="${debt.id}">Undo last payment</button>` : ''}
            <button type="button" class="btn btn-danger" data-debt-detail-action="delete" data-debt-id="${debt.id}">Delete</button>
        </div>
    `;
    document.getElementById('debt-detail-modal').classList.add('active');
};

document.addEventListener('DOMContentLoaded', () => {
    [
        'debts-name',
        'debts-type',
        'debts-interest-type',
        'debts-rate',
        'debts-original',
        'debts-monthly',
        'debts-due-day',
        'debts-start-date',
        'debts-source',
        'debts-notes'
    ].forEach(id => {
        const field = document.getElementById(id);
        if (field) field.disabled = true;
    });
    const purposeLabel = document.querySelector('.debts-new-form-body label[for="debts-name"]');
    if (purposeLabel) purposeLabel.htmlFor = 'debts-purpose';
});

const debtGetScheduledState = debtGetState;
debtGetState = function (debt) {
    const state = debtGetScheduledState(debt);
    if (debt.status === 'completed' ||
        (state.totalPayments !== null && debtPaymentCount(debt) >= state.totalPayments)) {
        state.balance = 0;
        state.paid = state.original;
        state.scheduledComplete = true;
    }
    return state;
};

function debtNormalize(debt) {
    const normalized = {
        ...debt,
        kind: debt.kind ?? 'installment',
        frequencyMonths: debt.frequencyMonths ?? 1,
        reminderEnabled: debt.reminderEnabled ?? false
    };
    if (normalized.status === undefined || normalized.status === null) {
        const state = debtGetState(normalized);
        const remaining = normalized.kind === 'subscription'
            ? debtRoundCents(normalized.monthlyPayment)
            : state.balance;
        normalized.status = remaining > 0 ? 'active' : 'completed';
    }
    return normalized;
}

function debtInterestLabel(debt) {
    if (debt.interestType === 'reducing') {
        return `Reducing ${Number(debt.annualRate) || 0}%`;
    }
    return debt.interestType === 'flat' ? 'Flat' : 'No interest';
}

function debtCardProgress(debt, state, count) {
    if (debt.kind === 'subscription') {
        return { percent: 0, label: `${count} payments made`, showBar: false };
    }
    if (state.totalPayments !== null) {
        const percent = Math.min(100, Math.max(0, count / state.totalPayments * 100));
        return { percent, label: `Paid ${count} of ${state.totalPayments}`, showBar: true };
    }
    const percent = state.original > 0
        ? Math.min(100, Math.max(0, state.paid / state.original * 100))
        : 0;
    return {
        percent,
        label: `Paid ${debtCurrency(state.paid)} of ${debtCurrency(state.original)}`,
        showBar: true
    };
}

async function debtRecordPlannedPayment(debtId, date, savingsAccountId = null, plannedAmount = null) {
    if (!debtParseDate(date)) throw new Error('The planned payment date is invalid.');
    if (!db) await initDB();
    const paymentId = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const transaction = db.transaction(
        [STORE_DEBTS, STORE_RECORDS, STORE_SAVINGS_TRANSACTIONS],
        'readwrite'
    );
    return new Promise((resolve, reject) => {
        let failure = null;
        let result = null;
        const debtStore = transaction.objectStore(STORE_DEBTS);
        transaction.oncomplete = () => resolve(result);
        transaction.onerror = () => {
            reject(failure || transaction.error || new Error('Could not record the planned debt payment.'));
        };
        transaction.onabort = () => {
            reject(failure || transaction.error || new Error('Planned debt payment was cancelled.'));
        };
        const abortWith = error => {
            failure = error;
            transaction.abort();
        };
        const debtKey = typeof debtId === 'string' && Number.isFinite(Number(debtId))
            ? Number(debtId)
            : debtId;
        const debtRequest = debtStore.get(debtKey);
        debtRequest.onerror = () => abortWith(debtRequest.error || new Error('Could not load the debt.'));
        debtRequest.onsuccess = () => {
            const debt = debtRequest.result;
            if (!debt) {
                abortWith(new Error('The debt could not be found.'));
                return;
            }
            const normalized = debtNormalize(debt);
            const subscription = normalized.kind === 'subscription';
            const state = debtGetState(normalized);
            if (normalized.status !== 'active' || (!subscription && state.balance <= 0)) {
                abortWith(new Error('This debt is already complete.'));
                return;
            }

            const enteredAmount = Number(plannedAmount) > 0
                ? Number(plannedAmount)
                : Number(normalized.monthlyPayment);
            if (!Number.isFinite(enteredAmount) || enteredAmount <= 0) {
                abortWith(new Error('The planned payment amount must be greater than zero.'));
                return;
            }
            const amountEnteredCents = Math.round(debtRoundCents(enteredAmount) * 100);
            const remainingCents = Math.round(state.balance * 100);
            let interestCents = 0;
            if (!subscription && normalized.interestType === 'reducing') {
                const frequency = Math.max(1, Number(normalized.frequencyMonths) || 1);
                const periodRate = Math.pow(1 + Math.max(0, Number(normalized.annualRate) || 0) / 1200, frequency) - 1;
                interestCents = Math.max(0, Math.round(remainingCents * periodRate));
                if (amountEnteredCents < interestCents) {
                    abortWith(new Error('Payment must cover at least the interest due.'));
                    return;
                }
            }
            const amountCents = subscription
                ? amountEnteredCents
                : Math.min(amountEnteredCents, remainingCents + interestCents);
            const principalCents = subscription
                ? amountCents
                : normalized.interestType === 'reducing'
                    ? Math.min(remainingCents, Math.max(0, amountCents - interestCents))
                    : Math.min(remainingCents, amountCents);
            const payments = Array.isArray(normalized.payments) ? normalized.payments : [];
            const payment = {
                id: paymentId,
                date,
                amount: debtRoundCents(amountCents / 100),
                interestAmount: debtRoundCents(interestCents / 100),
                principalPaid: debtRoundCents(principalCents / 100),
                installmentNumber: payments.length + 1,
                loggedTransactionId: null,
                createdAt: new Date().toISOString()
            };
            const category = debtResolveCategory(normalized);
            const item = normalized.purpose || normalized.name || category;
            const accountId = savingsAccountId ? Number(savingsAccountId) : null;
            const record = {
                formatType: 'single',
                type: 'spending',
                date,
                timestamp: Date.now(),
                item,
                category,
                person: '',
                amount: payment.amount,
                quantity: '1',
                notes: `Debt payment: ${item}`,
                savingsAccountId: accountId,
                savingsBeneficiary: '',
                isSavingsTransfer: false,
                savingsTransactionType: null,
                debtId: normalized.id,
                paymentId,
                managedByDebt: true
            };
            const recordRequest = transaction.objectStore(STORE_RECORDS).add(record);
            recordRequest.onerror = () => abortWith(recordRequest.error || new Error('Could not save the transaction.'));
            recordRequest.onsuccess = () => {
                const recordId = recordRequest.result;
                payment.loggedTransactionId = recordId;
                normalized.payments = [...payments, payment];
                normalized.plannedCompletions = {
                    ...(normalized.plannedCompletions || {}),
                    [date]: paymentId
                };
                debtPaymentCompletion(normalized);
                debtStore.put(normalized);
                if (accountId !== null) {
                    transaction.objectStore(STORE_SAVINGS_TRANSACTIONS).add({
                        accountId,
                        type: 'withdrawal',
                        amount: payment.amount,
                        date,
                        item,
                        person: '',
                        category,
                        notes: `Spending: ${category}${item !== category ? ` - ${item}` : ''}`,
                        linkedRecordId: recordId,
                        debtId: normalized.id,
                        paymentId,
                        managedByDebt: true
                    });
                }
                result = { paymentId, recordId };
            };
        };
    });
}

async function debtUndoPlannedPayment(debtId, paymentId) {
    if (!db) await initDB();
    const transaction = db.transaction(
        [STORE_DEBTS, STORE_RECORDS, STORE_SAVINGS_TRANSACTIONS],
        'readwrite'
    );
    return new Promise((resolve, reject) => {
        let failure = null;
        const debtStore = transaction.objectStore(STORE_DEBTS);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => {
            reject(failure || transaction.error || new Error('Could not undo the planned debt payment.'));
        };
        transaction.onabort = () => {
            reject(failure || transaction.error || new Error('Undoing the planned debt payment was cancelled.'));
        };
        const abortWith = error => {
            failure = error;
            transaction.abort();
        };
        const debtKey = typeof debtId === 'string' && Number.isFinite(Number(debtId))
            ? Number(debtId)
            : debtId;
        const debtRequest = debtStore.get(debtKey);
        debtRequest.onerror = () => abortWith(debtRequest.error || new Error('Could not load the debt.'));
        debtRequest.onsuccess = () => {
            const debt = debtRequest.result;
            const payments = Array.isArray(debt?.payments) ? debt.payments : [];
            const payment = payments.find(item => String(item.id) === String(paymentId));
            if (!debt || !payment || !debt.plannedCompletions?.[payment.date]) {
                abortWith(new Error('The planned debt payment could not be found.'));
                return;
            }
            debt.payments = payments.filter(item => String(item.id) !== String(paymentId));
            debt.plannedCompletions = { ...(debt.plannedCompletions || {}) };
            delete debt.plannedCompletions[payment.date];
            if (debt.status === 'completed') debt.status = 'active';
            debtStore.put(debt);
            if (payment.loggedTransactionId !== null && payment.loggedTransactionId !== undefined) {
                transaction.objectStore(STORE_RECORDS).delete(payment.loggedTransactionId);
            }
            const savingsStore = transaction.objectStore(STORE_SAVINGS_TRANSACTIONS);
            const savingsRequest = savingsStore.getAll();
            savingsRequest.onerror = () => abortWith(savingsRequest.error || new Error('Could not load linked savings entries.'));
            savingsRequest.onsuccess = () => {
                savingsRequest.result
                    .filter(item => String(item.paymentId) === String(paymentId) ||
                        (payment.loggedTransactionId !== null &&
                            Number(item.linkedRecordId) === Number(payment.loggedTransactionId)))
                    .forEach(item => savingsStore.delete(item.id));
            };
        };
    });
}

function debtCardLastPaymentDate(debt, state, nextDate) {
    if (debt.kind === 'subscription') return null;
    if (debt.termMonths !== null && debt.termMonths !== undefined) {
        return debtGetLastPaymentDate(debt);
    }
    const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
    const remainingPayments = state.balance > 0 && state.monthlyPayment > 0
        ? Math.ceil(state.balance / state.monthlyPayment)
        : 0;
    return nextDate && remainingPayments
        ? debtAddMonths(nextDate, (remainingPayments - 1) * frequency)
        : null;
}

function debtRenderHistory(debt) {
    const payments = (Array.isArray(debt.payments) ? debt.payments : [])
        .slice()
        .sort((left, right) =>
            String(right.date || '').localeCompare(String(left.date || '')) ||
            String(right.createdAt || '').localeCompare(String(left.createdAt || '')));
    return `
      <details class="debt-payment-history">
        <summary>Payment history</summary>
        <div class="debt-payment-history-list">
          ${payments.length ? payments.map(payment => `
            <div class="debt-payment-history-row">
              <span>${debtEscape(debtFormatDate(debtParseDate(payment.date)))}</span>
              <strong class="debt-amount" data-privacy-value>${debtCurrency(payment.amount)}</strong>
              ${payment.interestAmount
                ? `<small>Interest ${debtCurrency(payment.interestAmount)} · Principal ${debtCurrency(payment.principalPaid)}</small>`
                : ''}
            </div>
          `).join('') : '<p>No payments yet</p>'}
          ${payments.length
            ? `<button type="button" class="btn-icon" data-debt-action="undo" data-debt-id="${debtEscape(debt.id)}" title="Undo last payment" aria-label="Undo last payment"><i class="fas fa-undo" aria-hidden="true"></i></button>`
            : ''}
        </div>
      </details>
    `;
}

renderDebts = async function () {
    const list = document.getElementById('debts-list');
    if (!list) return;
    const debts = (await getAll(STORE_DEBTS)).map(debtNormalize);
    const states = debts.map(debt => ({ debt, state: debtGetState(debt) }));
    const active = states.filter(({ debt }) => debt.status === 'active');
    const totalRemaining = active.reduce(
        (sum, item) => debtRoundCents(sum + item.state.balance), 0);
    const monthlyCommitments = active.reduce((sum, item) => {
        const frequency = Math.max(1, Number(item.debt.frequencyMonths) || 1);
        return debtRoundCents(sum + item.state.monthlyPayment / frequency);
    }, 0);
    const payoffDates = active.map(({ debt, state }) => {
        const nextDate = debtGetNextPaymentDate(debt);
        return debtCardLastPaymentDate(debt, state, nextDate);
    }).filter(Boolean);
    const latestPayoff = payoffDates.reduce(
        (latest, date) => !latest || date > latest ? date : latest, null);
    const summaryRemaining = document.getElementById('debts-summary-remaining');
    const summaryMonthly = document.getElementById('debts-summary-monthly');
    const summaryCount = document.getElementById('debts-summary-count');
    const summaryDate = document.getElementById('debts-summary-date');
    if (summaryRemaining) summaryRemaining.textContent = debtCurrency(totalRemaining);
    if (summaryMonthly) summaryMonthly.textContent = debtCurrency(monthlyCommitments);
    if (summaryCount) summaryCount.textContent = String(active.length);
    // if (summaryDate) summaryDate.textContent = latestPayoff
    //     ? debtFormatDate(latestPayoff, { year: 'numeric', month: 'short' })
    //     : 'n/a';
    if (summaryDate) {
        summaryDate.textContent = latestPayoff
            ? debtFormatDate(latestPayoff, { year: 'numeric', month: 'short' })
            : 'n/a';
        const latestPayoffIsEstimate = latestPayoff && active.some(({ debt, state }) => {
            const candidate = debtCardLastPaymentDate(
                debt,
                state,
                debtGetNextPaymentDate(debt)
            );
            return candidate &&
                candidate.getTime() === latestPayoff.getTime() &&
                (debt.termMonths === null || debt.termMonths === undefined);
        });
        if (latestPayoffIsEstimate) {
            const estimateLabel = document.createElement('small');
            estimateLabel.className = 'debt-summary-estimate';
            estimateLabel.textContent = '(estimate)';
            summaryDate.appendChild(estimateLabel);
        }
    }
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
        const completed = debtIsComplete(debt, state);
        const nextDate = completed ? null : debtGetNextPaymentDate(debt);
        const count = debtPaymentCount(debt);
        const progress = debtCardProgress(debt, state, count);
        // const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
        const lastPaymentDate = debtCardLastPaymentDate(debt, state, nextDate);
        const reminder = debt.reminderEnabled && !completed && nextDate
            ? debtDueReminderBadge(nextDate, debt.reminderDaysBefore)
            : '';
        const paymentValue = state.totalPayments === null
            ? `${count} made`
            : `${count} of ${state.totalPayments}`;
        const lastPaymentValue = lastPaymentDate
            ? `${debt.termMonths === null || debt.termMonths === undefined ? 'Est. ' : ''}${debtEscape(debtFormatDate(lastPaymentDate))}`
            : '—';
        const accountName = debtResolveAccount(debt);
        return `
          <article class="debt-card${completed ? ' debt-card--paid' : ''}">
            <div class="debt-card-heading" data-debt-action="detail" data-debt-id="${debtEscape(debt.id)}" tabindex="0">
              <div class="debt-card-title">
                <h3>${debtEscape(debt.purpose || debt.name)}</h3>
                <!--
                <div class="debt-interest-chips">
                  <span class="debt-interest-chip">${debtEscape(debtInterestLabel(debt))}</span>
                </div>
                -->
              </div>
              <div class="debt-card-badges">
                <span class="debt-type-chip">${debt.kind === 'subscription' ? 'Subscription' : 'Installment'}</span>
                <span class="debt-interest-chip">${debtEscape(debtInterestLabel(debt))}</span>
                ${reminder}
              </div>
            </div>
            <div class="debt-progress">
              ${progress.showBar ? `
                <div class="debt-progress-track" role="progressbar" aria-label="Payment progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.percent.toFixed(0)}">
                  <span style="width:${progress.percent.toFixed(0)}%"></span>
                </div>
              ` : ''}
              <div class="debt-progress-labels">
                <span>${progress.label}</span>
                ${progress.showBar ? `<strong class="debt-progress-percent">${progress.percent.toFixed(0)}%</strong>` : ''}
              </div>
            </div>
            <div class="debt-details-grid">
              <div><span>Remaining</span><strong class="debt-amount" data-privacy-value>${debtCurrency(state.balance)}</strong></div>
              <div><span>Installment</span><strong class="debt-amount" data-privacy-value>${debtCurrency(state.monthlyPayment)}<small>${debtEscape(debtFrequencyLabel(debt))}</small></strong></div>
              <div><span>Payments</span><strong>${paymentValue}</strong></div>
              <div><span>Last payment</span><strong>${lastPaymentValue}</strong></div>
              <div><span>Next due</span><strong>${nextDate ? debtEscape(debtFormatDate(nextDate)) : '—'}</strong></div>
              <div><span>Account</span><strong>${debtEscape(accountName === 'No account' ? '—' : accountName)}</strong></div>
            </div>
            ${debt.notes ? `<p class="debt-notes">${debtEscape(debt.notes)}</p>` : ''}
            ${debtRenderHistory(debt)}
            <!--
            <div class="debt-card-actions">
              ${completed ? '' : `<button class="btn btn-primary debt-record-payment-btn" type="button" data-debt-action="payment" data-debt-id="${debtEscape(debt.id)}"><i class="fas fa-money-bill-wave" aria-hidden="true"></i> Record payment</button>`}
              <button class="btn-icon edit-btn" type="button" data-debt-action="edit" data-debt-id="${debtEscape(debt.id)}" title="Edit debt" aria-label="Edit debt"><i class="fas fa-edit" aria-hidden="true"></i></button>
              <button class="btn-icon delete-btn" type="button" data-debt-action="delete" data-debt-id="${debtEscape(debt.id)}" title="Delete debt" aria-label="Delete debt"><i class="fas fa-trash-alt" aria-hidden="true"></i></button>
            </div>
            -->
            <!--
            <div class="debt-card-actions">
              ${completed ? '' : `<button class="btn btn-primary debt-record-payment-btn" type="button" data-debt-action="payment" data-debt-id="${debtEscape(debt.id)}"><i class="fas fa-money-bill-wave" aria-hidden="true"></i> Record payment</button>`}
              <div class="debt-card-icon-actions">
                <button class="btn btn-outline debt-icon-action edit-btn" type="button" data-debt-action="edit" data-debt-id="${debtEscape(debt.id)}" title="Edit debt" aria-label="Edit debt"><i class="fas fa-edit" aria-hidden="true"></i></button>
                <button class="btn btn-danger debt-icon-action debt-delete-btn delete-btn" type="button" data-debt-action="delete" data-debt-id="${debtEscape(debt.id)}" title="Delete debt" aria-label="Delete debt"><i class="fas fa-trash-alt" aria-hidden="true"></i></button>
              </div>
            </div>
            -->
            <div class="debt-card-actions debt-actions">
              ${completed ? '' : `<button class="btn btn-primary debt-action-primary" type="button" data-debt-action="payment" data-debt-id="${debtEscape(debt.id)}"><i class="fas fa-money-bill-wave fa-fw" aria-hidden="true"></i><span>Record payment</span></button>`}
              <div class="debt-card-icon-actions debt-actions-secondary">
                <button class="btn btn-outline debt-icon-action debt-action-button edit-btn" type="button" data-debt-action="edit" data-debt-id="${debtEscape(debt.id)}" title="Edit debt" aria-label="Edit debt"><i class="fas fa-edit fa-fw" aria-hidden="true"></i><span class="debt-action-label">Edit</span></button>
                <button class="btn btn-danger debt-icon-action debt-delete-btn debt-action-button delete-btn" type="button" data-debt-action="delete" data-debt-id="${debtEscape(debt.id)}" title="Delete debt" aria-label="Delete debt"><i class="fas fa-trash-alt fa-fw" aria-hidden="true"></i><span class="debt-action-label">Delete</span></button>
              </div>
            </div>
          </article>
        `;
    }).join('');
};

debtOpenDetail = async function (id) {
    const debt = (await getAll(STORE_DEBTS))
        .map(debtNormalize)
        .find(item => String(item.id) === String(id));
    if (!debt) {
        showToast('This debt could not be found.', 'error');
        return;
    }
    const state = debtGetState(debt);
    const count = debtPaymentCount(debt);
    const completed = debtIsComplete(debt, state);
    const nextDate = completed ? null : debtGetNextPaymentDate(debt);
    const progress = debtCardProgress(debt, state, count);
    const lastPaymentDate = debtCardLastPaymentDate(debt, state, nextDate);
    document.getElementById('debt-detail-kind').textContent =
        debt.kind === 'subscription' ? 'Subscription' : 'Installment';
    document.getElementById('debt-detail-purpose').textContent = debt.purpose || debt.name;
    document.getElementById('debt-detail-provider').textContent = debt.provider || 'No provider';
    const content = document.getElementById('debt-detail-content');
    content.classList.add('debt-card');
    content.innerHTML = `
      <div class="debt-interest-chips"><span class="debt-interest-chip">${debtEscape(debtInterestLabel(debt))}</span></div>
      <div class="debt-progress">
        ${progress.showBar ? `
          <div class="debt-progress-track" role="progressbar" aria-label="Payment progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.percent.toFixed(0)}">
            <span style="width:${progress.percent.toFixed(0)}%"></span>
          </div>
        ` : ''}
        <div class="debt-progress-labels">
          <span>${progress.label}</span>
          ${progress.showBar ? `<strong class="debt-progress-percent">${progress.percent.toFixed(0)}%</strong>` : ''}
        </div>
      </div>
      <div class="debt-details-grid">
        <div><span>Remaining</span><strong>${debtCurrency(state.balance)}</strong></div>
        <div><span>Installment</span><strong>${debtCurrency(state.monthlyPayment)}<small>${debtEscape(debtFrequencyLabel(debt))}</small></strong></div>
        <div><span>Payments</span><strong>${state.totalPayments === null ? `${count} made` : `${count} of ${state.totalPayments}`}</strong></div>
        <div><span>Last payment</span><strong>${lastPaymentDate ? `${debt.termMonths === null || debt.termMonths === undefined ? 'Est. ' : ''}${debtEscape(debtFormatDate(lastPaymentDate))}` : '—'}</strong></div>
        <div><span>Next due</span><strong>${nextDate ? debtEscape(debtFormatDate(nextDate)) : '—'}</strong></div>
        <div><span>Account</span><strong>${debtEscape(debtResolveAccount(debt) === 'No account' ? '—' : debtResolveAccount(debt))}</strong></div>
        ${debt.totalPrice !== null && debt.totalPrice !== undefined
        ? `<div><span>Purchase price / Total price</span><strong>${debtCurrency(debt.totalPrice)}</strong></div>`
        : ''}
      </div>
      <div class="debt-detail-extra-grid">
        ${debt.downPayment ? `<div class="debt-detail-row"><span>Down payment</span><strong>${debtCurrency(debt.downPayment)}</strong></div>` : ''}
        <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div>
        <div class="debt-detail-row"><span>Start date</span><strong>${debtEscape(debtFormatDate(debtParseDate(debt.firstPaymentDate || debt.startDate)))}</strong></div>
        <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${Number(debt.reminderDaysBefore) || 0} days before` : 'Off'}</strong></div>
      </div>
      <!-- ${debt.totalPrice !== null && debt.totalPrice !== undefined
        ? `<div class="debt-detail-row"><span>Total price</span><strong>${debtCurrency(debt.totalPrice)}</strong></div>`
        : ''} -->
      <!-- ${debt.downPayment ? `<div class="debt-detail-row"><span>Down payment</span><strong>${debtCurrency(debt.downPayment)}</strong></div>` : ''} -->
      <!-- <div class="debt-detail-row"><span>Category</span><strong>${debtEscape(debtResolveCategory(debt))}</strong></div> -->
      <!-- <div class="debt-detail-row"><span>Start date</span><strong>${debtEscape(debtFormatDate(debtParseDate(debt.firstPaymentDate || debt.startDate)))}</strong></div> -->
      <!-- <div class="debt-detail-row"><span>Reminder</span><strong>${debt.reminderEnabled ? `${Number(debt.reminderDaysBefore) || 0} days before` : 'Off'}</strong></div> -->
      ${debt.notes ? `<p class="debt-notes">${debtEscape(debt.notes)}</p>` : ''}
      ${debtRenderHistory(debt)}
      <!--
      <div class="debt-detail-actions">
        ${completed ? '' : `<button type="button" class="btn btn-primary" data-debt-detail-action="payment" data-debt-id="${debtEscape(debt.id)}">Record payment</button>`}
        <button type="button" class="btn btn-outline" data-debt-detail-action="edit" data-debt-id="${debtEscape(debt.id)}">Edit</button>
        ${completed ? '' : `<button type="button" class="btn btn-secondary" data-debt-detail-action="complete" data-debt-id="${debtEscape(debt.id)}">Mark as complete</button>`}
        <button type="button" class="btn btn-danger" data-debt-detail-action="delete" data-debt-id="${debtEscape(debt.id)}">Delete</button>
      </div>
      -->
      <div class="debt-detail-actions debt-actions">
        ${completed ? '' : `<button type="button" class="btn btn-primary debt-action-primary" data-debt-detail-action="payment" data-debt-id="${debtEscape(debt.id)}"><i class="fas fa-money-bill-wave fa-fw" aria-hidden="true"></i><span>Record payment</span></button>`}
        <div class="debt-actions-secondary">
          <button type="button" class="btn btn-outline debt-action-button" data-debt-detail-action="edit" data-debt-id="${debtEscape(debt.id)}" aria-label="Edit debt"><i class="fas fa-edit fa-fw" aria-hidden="true"></i><span class="debt-action-label">Edit</span></button>
          <button type="button" class="btn btn-danger debt-action-button debt-delete-btn" data-debt-detail-action="delete" data-debt-id="${debtEscape(debt.id)}" aria-label="Delete debt"><i class="fas fa-trash-alt fa-fw" aria-hidden="true"></i><span class="debt-action-label">Delete</span></button>
        </div>
        ${completed ? '' : `<button type="button" class="btn btn-text debt-action-complete" data-debt-detail-action="complete" data-debt-id="${debtEscape(debt.id)}">Mark as complete</button>`}
      </div>
    `;
    document.getElementById('debt-detail-modal').classList.add('active');
};

debtOpenPaymentDialog = async function (id) {
    const debt = (await getAll(STORE_DEBTS))
        .map(debtNormalize)
        .find(item => String(item.id) === String(id));
    if (!debt || debt.status === 'completed') return;
    debtPaymentTargetId = debt.id;
    document.getElementById('debt-payment-cycle-date').value = debtDateKey(new Date());
    document.getElementById('debt-payment-cycle-amount').value =
        debtRoundCents(debt.monthlyPayment).toFixed(2);
    const paymentNumber = debtPaymentCount(debt) + 1;
    const totalPayments = debtGetState(debt).totalPayments;
    document.getElementById('debt-payment-installment-label').textContent = totalPayments
        ? `Installment ${paymentNumber}/${totalPayments}`
        : `Payment ${paymentNumber}`;
    document.getElementById('debt-payment-log').disabled = false;
    document.getElementById('debt-payment-only').disabled = false;
    document.getElementById('debt-payment-dialog').classList.add('active');
};

debtDueReminderBadge = function (date, daysBefore, today = new Date()) {
    const todayDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const difference = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
        Date.UTC(todayDate.getFullYear(), todayDate.getMonth(), todayDate.getDate())) / 86400000);
    if (difference < 0) {
        return '<span class="debt-type-chip debt-due--overdue">Overdue</span>';
    }
    if (difference <= Number(daysBefore)) {
        return '<span class="debt-type-chip debt-due--soon">Due soon</span>';
    }
    return '';
};

function debtMoveHistoryUndo(root, actionsSelector, deleteSelector) {
    // const undoButton = root.querySelector('.debt-payment-history [data-debt-action="undo"]');
    // const actions = root.querySelector(actionsSelector);
    const undoButton = root?.querySelector('.debt-payment-history [data-debt-action="undo"]');
    const actions = root?.querySelector(actionsSelector);
    if (!undoButton || !actions) return;
    undoButton.className = 'btn btn-outline btn-icon debt-icon-action';
    undoButton.classList.add('debt-action-button');
    const icon = undoButton.querySelector('i');
    if (icon) icon.classList.add('fa-fw');
    if (!undoButton.querySelector('.debt-action-label')) {
        const label = document.createElement('span');
        label.className = 'debt-action-label';
        label.textContent = 'Undo';
        undoButton.appendChild(label);
    }
    const deleteButton = actions.querySelector(deleteSelector);
    actions.insertBefore(undoButton, deleteButton || null);
}

const debtRenderDebtsBeforeActionLayout = renderDebts;
renderDebts = async function () {
    await debtRenderDebtsBeforeActionLayout();
    document.querySelectorAll('#debts-list .debt-card').forEach(card => {
        const editButton = card.querySelector('.debt-card-actions [data-debt-action="edit"]');
        const deleteButton = card.querySelector('.debt-card-actions [data-debt-action="delete"]');
        // if (editButton) editButton.className = 'btn btn-outline debt-icon-action';
        if (editButton) editButton.classList.add('debt-action-button');
        if (deleteButton) {
            // deleteButton.className = 'btn btn-danger debt-icon-action debt-delete-btn';
            deleteButton.classList.add('debt-action-button');
        }
        // debtMoveHistoryUndo(
        //     card,
        //     '.debt-card-actions',
        //     '[data-debt-action="delete"]'
        // );
        debtMoveHistoryUndo(
            card,
            '.debt-actions-secondary',
            '[data-debt-action="delete"]'
        );
    });
};

const debtOpenDetailBeforeActionLayout = debtOpenDetail;
debtOpenDetail = async function (id) {
    await debtOpenDetailBeforeActionLayout(id);
    // debtMoveHistoryUndo(
    //     document.getElementById('debt-detail-content'),
    //     '.debt-detail-actions',
    //     '[data-debt-detail-action="delete"]'
    // );
    const detailContent = document.getElementById('debt-detail-content');
    if (detailContent) debtMoveHistoryUndo(
        detailContent,
        '.debt-actions-secondary',
        '[data-debt-detail-action="delete"]'
    );
};

const debtUpdateKindFieldsOriginal = debtUpdateKindFields;
debtUpdateKindFields = function () {
    debtUpdateKindFieldsOriginal();
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.classList.add('btn');
        button.classList.toggle('btn-primary', button.classList.contains('active'));
        button.classList.toggle('btn-secondary', !button.classList.contains('active'));
    });
};

const debtOpenEditModalOriginalForTheme = debtOpenEditModal;
debtOpenEditModal = function (debt = null) {
    debtOpenEditModalOriginalForTheme(debt);
    document.querySelectorAll('[data-reminder-days]').forEach(button => {
        button.classList.toggle('btn-primary', button.classList.contains('active'));
        button.classList.toggle('btn-outline', !button.classList.contains('active'));
    });
};

document.addEventListener('DOMContentLoaded', () => {
    const formBody = document.querySelector('.debts-new-form-body');
    const kindSelect = document.getElementById('debts-kind');
    // formBody?.classList.add('record-form-body');
    const firstFormRow = formBody?.querySelector(':scope > .form-row');
    if (firstFormRow) firstFormRow.hidden = true;
    const installmentWrapper = formBody?.querySelector('.debts-installment-only');
    installmentWrapper?.classList.remove('debts-installment-only');
    installmentWrapper?.setAttribute('hidden', '');
    const formGroup = id => document.getElementById(id)?.closest('.form-group');
    const providerGroup = formGroup('debts-provider');
    const purposeGroup = formGroup('debts-purpose');
    const amountGroup = formGroup('debts-installment-amount');
    const frequencyGroup = formGroup('debts-frequency-months');
    const termGroup = formGroup('debts-term-months');
    const endDateGroup = formGroup('debts-end-date');
    const firstDateGroup = formGroup('debts-start-date-new');
    const downPaymentGroup = formGroup('debts-down-payment');
    const totalPriceGroup = formGroup('debts-total-price');
    const categoryGroup = formGroup('debts-category');
    const settlementGroup = formGroup('debts-settlement');
    const interestGroup = formGroup('debts-interest-type-new');
    const rateGroup = document.getElementById('debts-rate-group-new');
    const accountGroup = formGroup('debts-account');
    const reminderGroup = formGroup('debts-reminder-enabled');
    const notesGroup = formGroup('debts-notes-new');
    const addFormRow = (left, right) => {
        const row = document.createElement('div');
        row.className = 'form-row debts-form-row';
        if (left) row.appendChild(left);
        if (right) row.appendChild(right);
        return row;
    };
    if (formBody && providerGroup && purposeGroup && amountGroup && frequencyGroup &&
        termGroup && endDateGroup && firstDateGroup && downPaymentGroup && totalPriceGroup &&
        categoryGroup && settlementGroup && interestGroup && rateGroup && accountGroup &&
        reminderGroup && notesGroup) {
        [termGroup, endDateGroup, downPaymentGroup, totalPriceGroup].forEach(group =>
            group.classList.add('debts-installment-only'));
        const oldRows = [...formBody.querySelectorAll('.form-row')];
        oldRows.forEach(row => row.hidden = true);
        [
            providerGroup,
            purposeGroup,
            addFormRow(amountGroup, termGroup),
            addFormRow(endDateGroup, frequencyGroup),
            addFormRow(firstDateGroup, downPaymentGroup),
            addFormRow(totalPriceGroup, categoryGroup),
            addFormRow(settlementGroup, interestGroup),
            addFormRow(rateGroup, accountGroup),
            addFormRow(reminderGroup, notesGroup)
        ].forEach(element => formBody.appendChild(element));
        debtUpdateKindFields();
    }
    document.querySelectorAll('.debts-kind-switch').forEach(element =>
        element.classList.add('form-row'));
    document.querySelector('.debts-kind-switch')?.addEventListener('click', event => {
        const button = event.target.closest('[data-debt-kind]');
        if (!button || !kindSelect) return;
        kindSelect.value = button.dataset.debtKind;
        kindSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    document.querySelectorAll('.debts-chip').forEach(button => {
        button.classList.add('btn', 'btn-outline');
    });
    // document.querySelectorAll('.debts-purpose-chips, .debts-reminder-chips').forEach(element =>
    //     element.classList.add('action-btns'));
    document.querySelector('.debt-detail-header')?.classList.add('debt-card-heading');
    document.getElementById('debt-detail-kind')?.classList.add('debt-type-chip');
    document.getElementById('debt-detail-content')?.classList.add('debt-card');
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.classList.add('btn');
        button.classList.toggle('btn-primary', button.classList.contains('active'));
        button.classList.toggle('btn-secondary', !button.classList.contains('active'));
    });
    document.querySelector('.debts-purpose-chips')?.addEventListener('click', event => {
        if (event.target.closest('[data-debt-purpose]')) {
            document.querySelectorAll('[data-debt-purpose]').forEach(button => {
                button.classList.remove('btn-primary');
                button.classList.add('btn-outline');
            });
        }
    });
    document.querySelector('.debts-reminder-chips')?.addEventListener('click', event => {
        const selected = event.target.closest('[data-reminder-days]');
        if (!selected) return;
        document.querySelectorAll('[data-reminder-days]').forEach(button => {
            button.classList.toggle('btn-primary', button === selected);
            button.classList.toggle('btn-outline', button !== selected);
        });
    });
});

const debtOpenEditModalForEmptyFields = debtOpenEditModal;
debtOpenEditModal = function (debt = null) {
    debtOpenEditModalForEmptyFields(debt);
    if (!debt) {
        const frequency = document.getElementById('debts-frequency-months');
        const downPayment = document.getElementById('debts-down-payment');
        const annualRate = document.getElementById('debts-rate-new');
        if (frequency) frequency.value = '';
        if (downPayment) downPayment.value = '';
        if (annualRate) annualRate.value = '';
    }
    const reminder = document.getElementById('debts-reminder-enabled');
    const reminderDays = document.getElementById('debts-reminder-days');
    if (reminder) reminder.setAttribute('aria-checked', String(reminder.checked));
    if (reminder && reminderDays) reminderDays.hidden = !reminder.checked;
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
};

const debtSaveForEmptyDefaults = debtSave;
debtSave = function (event) {
    const frequency = document.getElementById('debts-frequency-months');
    const downPayment = document.getElementById('debts-down-payment');
    const annualRate = document.getElementById('debts-rate-new');
    if (frequency && !frequency.value.trim()) frequency.value = '1';
    if (downPayment && !downPayment.value.trim()) downPayment.value = '0';
    if (annualRate && !annualRate.value.trim()) annualRate.value = '0';
    return debtSaveForEmptyDefaults(event);
};

const debtUpdateKindFieldsForSegmentedControl = debtUpdateKindFields;
debtUpdateKindFields = function () {
    debtUpdateKindFieldsForSegmentedControl();
    const kind = document.getElementById('debts-kind');
    const amountLabel = document.querySelector('#debts-installment-amount')
        ?.closest('.form-group')?.querySelector('label');
    if (amountLabel && kind) {
        amountLabel.textContent = kind.value === 'subscription'
            ? 'Subscription amount'
            : 'Installment amount';
    }
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
};

document.addEventListener('DOMContentLoaded', () => {
    const formBody = document.querySelector('.debts-new-form-body');
    const kindSwitch = document.querySelector('.debts-kind-switch');
    const form = document.getElementById('debts-form');
    const reminder = document.getElementById('debts-reminder-enabled');
    const reminderDays = document.getElementById('debts-reminder-days');
    if (!formBody || !kindSwitch || !form) return;

    const group = id => document.getElementById(id)?.closest('.form-group');
    const provider = group('debts-provider');
    const purpose = group('debts-purpose');
    const amount = group('debts-installment-amount');
    const frequency = group('debts-frequency-months');
    const months = group('debts-term-months');
    const endDate = group('debts-end-date');
    const firstDate = group('debts-start-date-new');
    const downPayment = group('debts-down-payment');
    const totalPrice = group('debts-total-price');
    const category = group('debts-category');
    const settlement = group('debts-settlement');
    const interest = group('debts-interest-type-new');
    const rate = group('debts-rate-new');
    const account = group('debts-account');
    const reminderGroup = group('debts-reminder-enabled');
    const notes = group('debts-notes-new');
    const fields = [
        provider, purpose, amount, frequency, months, endDate, firstDate, downPayment,
        totalPrice, category, settlement, interest, rate, account, reminderGroup, notes
    ];
    if (fields.some(field => !field)) return;

    const addRow = (left, right) => {
        const row = document.createElement('div');
        row.className = 'form-row debts-form-row';
        row.append(left, right);
        return row;
    };
    const append = element => formBody.appendChild(element);
    kindSwitch.classList.remove('form-row');
    formBody.prepend(kindSwitch);
    const oldRows = [...formBody.querySelectorAll(':scope > .form-row')];
    oldRows.forEach(row => row.hidden = true);
    append(provider);
    append(purpose);
    append(amount);
    append(addRow(months, endDate));
    const durationHint = document.createElement('small');
    durationHint.className = 'debts-duration-helper debts-installment-only';
    durationHint.textContent = 'Fill one, the other is calculated';
    append(durationHint);
    append(frequency);
    append(firstDate);
    append(addRow(downPayment, totalPrice));
    append(category);
    append(settlement);
    append(addRow(interest, rate));
    append(account);
    append(reminderGroup);
    append(notes);

    // const providerLabels = provider.querySelectorAll('label[for="debts-provider"]');
    // if (providerLabels.length > 1) providerLabels[0].closest('.form-group')?.setAttribute('hidden', '');
    const reminderLabel = reminderGroup.querySelector('.checkbox-label span');
    if (reminderLabel) reminderLabel.textContent = 'Remind me before each payment';
    const syncReminder = () => {
        if (reminder) reminder.setAttribute('aria-checked', String(reminder.checked));
        if (reminder && reminderDays) reminderDays.hidden = !reminder.checked;
    };
    reminder?.addEventListener('change', syncReminder);
    syncReminder();

    // kindSwitch.addEventListener('click', event => {
    //     const button = event.target.closest('[data-debt-kind]');
    //     if (!button) return;
    //     const kind = document.getElementById('debts-kind');
    //     if (!kind) return;
    //     kind.value = button.dataset.debtKind;
    //     kind.dispatchEvent(new Event('change', { bubbles: true }));
    // });
    document.querySelectorAll('[data-debt-kind]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    });
    debtUpdateKindFields();
});

const debtOpenDetailForUi = debtOpenDetail;
debtOpenDetail = async function (id) {
    await debtOpenDetailForUi(id);
    const provider = document.getElementById('debt-detail-provider');
    if (provider && provider.textContent.trim() === 'No provider') {
        provider.textContent = '';
    }
    if (provider) provider.hidden = !provider.textContent.trim();
    const undoButton = document.querySelector(
        '#debt-detail-content .debt-detail-actions [data-debt-action="undo"]'
    );
    // if (undoButton && !undoButton.querySelector('.debt-undo-label')) {
    //     const label = document.createElement('span');
    //     label.className = 'debt-undo-label';
    //     label.textContent = 'Undo';
    //     undoButton.appendChild(label);
    // }
    if (undoButton) {
        undoButton.setAttribute('aria-label', 'Undo last payment');
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const trigger = document.getElementById('debts-outlook-info-trigger');
    const panel = document.getElementById('debts-outlook-help');
    if (!trigger || !panel) return;

    const closeButton = panel.querySelector('.debts-outlook-help-close');
    if (!document.body) return;
    document.body.appendChild(panel);

    const positionPanel = () => {
        if (panel.hidden) return;
        const margin = 16;
        const triggerRect = trigger.getBoundingClientRect();
        const panelWidth = panel.getBoundingClientRect().width;
        const panelHeight = panel.getBoundingClientRect().height;
        const left = Math.max(
            margin,
            Math.min(triggerRect.right - panelWidth, window.innerWidth - panelWidth - margin)
        );
        let top = triggerRect.bottom + 8;
        if (top + panelHeight > window.innerHeight - margin) {
            top = triggerRect.top - panelHeight - 8;
        }
        top = Math.max(margin, Math.min(top, window.innerHeight - panelHeight - margin));
        panel.style.left = `${left}px`;
        panel.style.right = 'auto';
        panel.style.top = `${top}px`;
    };

    const setOpen = (open, restoreFocus = false) => {
        panel.hidden = !open;
        trigger.setAttribute('aria-expanded', String(open));
        if (open) positionPanel();
        if (open && closeButton) closeButton.focus();
        if (!open && restoreFocus) trigger.focus();
    };

    window.addEventListener('resize', positionPanel);
    window.addEventListener('scroll', positionPanel, true);

    trigger.addEventListener('click', event => {
        event.stopPropagation();
        setOpen(panel.hidden);
    });

    if (closeButton) {
        closeButton.addEventListener('click', () => setOpen(false, true));
    }

    document.addEventListener('click', event => {
        const target = event.target;
        if (target && !panel.contains(target) && !trigger.contains(target)) {
            setOpen(false);
        }
    });

    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && !panel.hidden) setOpen(false, true);
    });
});
