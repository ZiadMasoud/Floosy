let plannerSelectedMonth = null;
let plannerEvents = [];
let plannerItems = [];
let plannerRecords = [];
let plannerDebts = [];
let plannerRecurringIncomeTemplates = [];
let plannerUpcomingOccurrences = [];
let plannerPriceCharts = new Map();
let plannerExpandedItems = new Set();
let plannerEventReturnFocus = null;
let plannerConfirmationReturnFocus = null;
let plannerPendingConfirmation = null;
const PLANNER_OUTLOOK_RANGES = {
    '6-months': { label: '6 months', months: 6 },
    '12-months': { label: '12 months', months: 12 },
    '5-years': { label: '5 years', months: 60 },
    'all-time': { label: 'All time', months: null }
};

function plannerEscape(value) {
    const element = document.createElement('span');
    element.textContent = String(value ?? '');
    return element.innerHTML;
}

function plannerGetMonthParts() {
    if (!plannerSelectedMonth) {
        const today = new Date();
        plannerSelectedMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    }
    const [year, month] = plannerSelectedMonth.split('-').map(Number);
    return { year, month };
}

function plannerGetTrackedItemType(item) {
    return item.type === 'income' ? 'income' : 'spending';
}

function plannerDateFromParts(year, month, day) {
    const lastDay = new Date(year, month, 0).getDate();
    return new Date(year, month - 1, Math.min(day, lastDay));
}

function plannerNextMonthlyStartDate(day, today = new Date()) {
    const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    let startDate = plannerDateFromParts(today.getFullYear(), today.getMonth() + 1, day);
    if (startDate < todayStart) {
        startDate = plannerDateFromParts(today.getFullYear(), today.getMonth() + 2, day);
    }
    return formatDateLocal(startDate);
}

function plannerIsOccurrenceSkipped(event, date) {
    return Boolean(event?.skippedOccurrences?.[date]);
}

function plannerGetOccurrences(event, year, month, includeSkipped = false) {
    if (!plannerIsValidDate(event?.startDate) || (event.endDate && !plannerIsValidDate(event.endDate))) {
        console.warn('Planner skipped an event with a missing or invalid date:', event);
        return [];
    }
    const startDate = parseDateLocal(event.startDate);
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const endDate = event.endDate ? parseDateLocal(event.endDate) : null;
    const occurrences = [];

    if (event.frequency === 'once') {
        if (startDate.getFullYear() === year && startDate.getMonth() === month - 1 &&
            (includeSkipped || !plannerIsOccurrenceSkipped(event, event.startDate))) {
            occurrences.push({ date: event.startDate, event, isSkipped: plannerIsOccurrenceSkipped(event, event.startDate) });
        }
        return occurrences;
    }

    if (startDate > monthEnd || (endDate && endDate < monthStart)) return occurrences;

    if (event.frequency === 'monthly') {
        const monthlyDay = Number(event.dayOfMonth);
        const day = Number.isInteger(monthlyDay) && monthlyDay >= 1 && monthlyDay <= 31
            ? monthlyDay
            : startDate.getDate();
        const date = plannerDateFromParts(year, month, day);
        const dateString = formatDateLocal(date);
        if (date >= startDate && (!endDate || date <= endDate) &&
            (includeSkipped || !plannerIsOccurrenceSkipped(event, dateString))) {
            occurrences.push({ date: dateString, event, isSkipped: plannerIsOccurrenceSkipped(event, dateString) });
        }
        return occurrences;
    }

    if (event.frequency === 'weekly') {
        const dayOffset = (startDate.getDay() - monthStart.getDay() + 7) % 7;
        for (let date = new Date(year, month - 1, 1 + dayOffset); date <= monthEnd; date.setDate(date.getDate() + 7)) {
            if (date < startDate || (endDate && date > endDate)) continue;
            const dateString = formatDateLocal(date);
            if (includeSkipped || !plannerIsOccurrenceSkipped(event, dateString)) {
                occurrences.push({ date: dateString, event, isSkipped: plannerIsOccurrenceSkipped(event, dateString) });
            }
        }
    }

    return occurrences;
}

function plannerFrequencyLabel(event) {
    if (event.frequency === 'once') return 'One time';
    if (event.frequency === 'weekly') {
        return `Weekly · ${parseDateLocal(event.startDate).toLocaleDateString('en-US', { weekday: 'long' })}`;
    }
    return `Monthly · day ${Number(event.dayOfMonth) || parseDateLocal(event.startDate).getDate()}`;
}

function plannerDestroyCharts() {
    plannerPriceCharts.forEach(chart => chart.destroy());
    plannerPriceCharts.clear();
}

function plannerIsValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = parseDateLocal(value);
    return !Number.isNaN(date.getTime()) &&
        date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function plannerGetMonthOccurrences(events, year, month, includeSkipped = false, includeExpectedIncome = true) {
    // return events.flatMap(event => plannerGetOccurrences(event, year, month))
    //     .sort((left, right) => left.date.localeCompare(right.date));
    return [
        ...events.flatMap(event => plannerGetOccurrences(event, year, month, includeSkipped)),
        ...plannerGetDebtMonthOccurrences(plannerDebts, year, month, includeSkipped),
        ...(includeExpectedIncome ? plannerGetExpectedIncomeOccurrences(year, month, includeSkipped) : [])
    ].sort((left, right) => left.date.localeCompare(right.date));
}

function plannerGetExpectedIncomeOccurrences(year, month, includeSkipped = false) {
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const occurrences = [];
    const receivedRecurringOccurrences = new Set(
        (Array.isArray(plannerRecords) ? plannerRecords : [])
            .filter(record => record.type === 'income' && !record.isProjected && record.fromRecurringTemplate)
            .map(record => `${record.fromRecurringTemplate}:${record.expectedDate || record.date}`)
    );
    (Array.isArray(plannerRecords) ? plannerRecords : []).forEach(record => {
        if (record.type !== 'income' || !record.isProjected || (record.skipped && !includeSkipped) ||
            !plannerIsValidDate(record.date)) return;
        const date = parseDateLocal(record.date);
        if (date < monthStart || date > monthEnd) return;
        occurrences.push({
            date: record.date,
            isSkipped: Boolean(record.skipped),
            event: {
                id: `expected-income-record-${record.id}`,
                title: record.projectedSource || record.item || record.category || 'Expected income',
                type: 'income',
                amount: Number(record.amount) || 0,
                frequency: 'once',
                recurrence: 'Expected income',
                category: record.category || '',
                person: record.person || '',
                isExpectedIncomeProjection: true,
                expectedIncomeId: record.id,
                expectedIncomeRecurring: false
            }
        });
    });

    (Array.isArray(plannerRecurringIncomeTemplates) ? plannerRecurringIncomeTemplates : [])
        .forEach(template => {
            const day = Number(template.dayOfMonth);
            const monthKey = `${year}-${String(month).padStart(2, '0')}`;
            const isSkipped = template.ignoredOccurrences?.includes(monthKey) || false;
            if (!Number.isInteger(day) || day < 1 || day > 31 ||
                (isSkipped && !includeSkipped)) return;
            const date = plannerDateFromParts(year, month, day);
            const dateString = formatDateLocal(date);
            if (receivedRecurringOccurrences.has(`${template.id}:${dateString}`)) return;
            occurrences.push({
                date: dateString,
                isSkipped,
                event: {
                    id: `expected-income-recurring-${template.id}-${monthKey}`,
                    title: template.source || template.category || 'Recurring income',
                    type: 'income',
                    amount: Number(template.amount) || 0,
                    frequency: 'monthly',
                    recurrence: `Expected income · monthly`,
                    category: template.category || '',
                    person: template.person || '',
                    isExpectedIncomeProjection: true,
                    expectedIncomeId: template.id,
                    expectedIncomeRecurring: true
                }
            });
        });
    return occurrences;
}

function plannerGetDebtMonthOccurrences(debts, year, month, includeSkipped = false) {
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const occurrences = [];
    // (Array.isArray(debts) ? debts : []).forEach(debt => {
    (Array.isArray(debts) ? debts : []).map(debtNormalize).forEach(debt => {
        Object.entries(debt.plannedCompletions || {}).forEach(([date, paymentId]) => {
            if (!plannerIsValidDate(date)) return;
            const dateValue = parseDateLocal(date);
            if (dateValue < monthStart || dateValue > monthEnd) return;
            const payment = (Array.isArray(debt.payments) ? debt.payments : [])
                .find(item => String(item.id) === String(paymentId));
            if (!payment) return;
            occurrences.push({
                date,
                event: {
                    id: `debt-${debt.id}-${payment.id}`,
                    title: debt.purpose || debt.name || 'Debt payment',
                    type: 'expense',
                    amount: Number(payment.amount) || 0,
                    frequency: 'once',
                    recurrence: 'Debt payment',
                    category: debt.category || 'Debt Repayment',
                    person: '',
                    debtId: debt.id,
                    accountId: debt.accountId,
                    paymentId: payment.id,
                    isDebtProjection: true,
                    isDebtPaid: true,
                    isPlannedCompletion: true,
                    status: 'received'
                }
            });
        });
        if (debt.status !== 'active') return;
        const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
        const monthlyCents = Math.round((Number(debt.monthlyPayment) || 0) * 100);
        if (monthlyCents <= 0) return;
        const paymentCount = Array.isArray(debt.payments) ? debt.payments.length : 0;
        const firstDateValue = debt.firstPaymentDate || debt.startDate;
        if (!plannerIsValidDate(firstDateValue)) return;
        const firstDate = parseDateLocal(firstDateValue);
        const hasTerm = debt.termMonths !== null && debt.termMonths !== undefined;
        const totalPayments = !hasTerm
            ? null
            : debtGetPaymentCountForTerm(debt.termMonths, frequency);
        const subscription = debt.kind === 'subscription';
        if (hasTerm && !totalPayments) return;
        const openEnded = subscription || !hasTerm;
        const remainingCents = Math.round((debtGetState(debt).balance || 0) * 100);
        const makeOccurrence = (date, number, paid, amountCents) => {
            if (date < monthStart || date > monthEnd) return;
            const dateString = formatDateLocal(date);
            if (debt.plannedCompletions?.[dateString] ||
                (!includeSkipped && debt.skippedPlannedOccurrences?.[dateString])) return;
            occurrences.push({
                date: dateString,
                isSkipped: Boolean(debt.skippedPlannedOccurrences?.[dateString]),
                event: {
                    id: `debt-${debt.id}-${number}`,
                    title: debt.purpose || debt.name || 'Debt payment',
                    type: 'expense',
                    amount: amountCents / 100,
                    frequency: 'once',
                    recurrence: `Every ${frequency} month${frequency === 1 ? '' : 's'}`,
                    category: debt.category || 'Debt Repayment',
                    debtId: debt.id,
                    accountId: debt.accountId,
                    paymentId: paid ? debt.payments?.[number - 1]?.id : null,
                    isDebtProjection: true,
                    isDebtPaid: paid,
                    status: paid ? 'received' : 'pending'
                }
            });
        };

        if (!openEnded && totalPayments) {
            const nextDueDate = debtGetNextPaymentDate(debt);
            for (let number = 1; number <= totalPayments; number++) {
                const date = number === paymentCount + 1 && nextDueDate
                    ? nextDueDate
                    : debtAddMonths(firstDate, (number - 1) * frequency);
                makeOccurrence(
                    date,
                    number,
                    number <= paymentCount,
                    monthlyCents
                );
            }
            return;
        }

        // let nextDate = debtGetNextPaymentDate(debt);
        const nextDate = debtGetNextPaymentDate(debt);
        if (!nextDate) return;
        const anchorDate = nextDate;
        const monthsToView = Math.max(0,
            (monthStart.getFullYear() - anchorDate.getFullYear()) * 12 +
            monthStart.getMonth() - anchorDate.getMonth());
        const startIndex = Math.ceil(monthsToView / frequency);
        let remaining = subscription
            ? remainingCents
            : Math.max(0, remainingCents - startIndex * monthlyCents);
        let number = paymentCount + startIndex + 1;
        // for (let generated = 0; generated < 36 && nextDate <= monthEnd; generated++) {
        for (let generated = 0; generated < 36; generated++) {
            const occurrenceDate = debtAddMonths(anchorDate, (startIndex + generated) * frequency);
            if (occurrenceDate > monthEnd) break;
            if (!subscription && remaining <= 0) break;
            const amountCents = subscription ? monthlyCents : Math.min(monthlyCents, remaining);
            // makeOccurrence(nextDate, number, false, amountCents);
            makeOccurrence(occurrenceDate, number, false, amountCents);
            if (!subscription) remaining -= amountCents;
            number += 1;
            // nextDate = debtAddMonths(firstDate, (number - 1) * frequency);
        }
    });
    return occurrences;
}

function plannerCategoryTypeForEvent(type) {
    return type === 'income' ? 'income' : 'spending';
}

function plannerGetUpcomingOccurrences(events, fromDate, toDate, includeSkipped = false) {
    const start = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
    const end = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
    const fromStr = formatDateLocal(start);
    const toStr = formatDateLocal(end);
    const months = [];
    const cursor = new Date(start.getFullYear(), start.getMonth(), 1);
    const lastMonth = new Date(end.getFullYear(), end.getMonth(), 1);
    while (cursor <= lastMonth) {
        months.push({ year: cursor.getFullYear(), month: cursor.getMonth() + 1 });
        cursor.setMonth(cursor.getMonth() + 1);
    }
    return months.flatMap(({ year, month }) =>
        plannerGetMonthOccurrences(events, year, month, includeSkipped))
        .filter(({ date }) => date >= fromStr && date <= toStr)
        .sort((left, right) => left.date.localeCompare(right.date));
}

function plannerGetUpcomingWidgetRange(today = new Date()) {
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const end = new Date(start);
    end.setDate(end.getDate() + 3);
    return { start, end };
}

function plannerGetTotals(occurrences) {
    const income = occurrences.reduce((sum, occurrence) =>
        plannerGetMainBalanceType(occurrence.event) === 'income'
            ? sum + Number(occurrence.event.amount || 0)
            : sum, 0);
    const expenses = occurrences.reduce((sum, occurrence) =>
        plannerGetMainBalanceType(occurrence.event) === 'expense' &&
        !occurrence.event.isDebtPaid
            ? sum + Number(occurrence.event.amount || 0)
            : sum, 0);
    return { income, expenses, remaining: income - expenses };
}

function plannerIsSavingsMode(event) {
    if (event?.entryMode === 'savings') return true;
    if (event?.entryMode === 'transaction') return false;
    return event?.type === 'savings' ||
        event?.balanceLocation === 'savings' ||
        event?.balanceLocation === 'outside';
}

function plannerGetMainBalanceType(event) {
    if (plannerIsSavingsMode(event)) {
        const type = event.type === 'savings' ? 'income' : event.type;
        if (type === 'income') {
            const incomeSource = event.incomeSource ||
                (event.type === 'savings' || event.balanceLocation === 'outside' ? 'external' : 'current');
            return incomeSource === 'current' ? 'expense' : null;
        }
        return null;
    }
    return event.type === 'income' || event.type === 'expense' ? event.type : null;
}

function plannerSyncMonthControls(year, month) {
    plannerSelectedMonth = `${year}-${String(month).padStart(2, '0')}`;
    const monthInput = document.getElementById('planner-month');
    if (monthInput) monthInput.value = plannerSelectedMonth;
    const monthDisplay = document.getElementById('current-month-display');
    if (monthDisplay) {
        monthDisplay.textContent = new Date(year, month - 1)
            .toLocaleString('default', { month: 'short', year: 'numeric' });
    }
}

function plannerBuildCalendarOptions(year, month, occurrences, totals) {
    const items = occurrences.map(({ date, event }) => ({
        id: event.id,
        date,
        name: event.title,
        amount: Number(event.amount) || 0,
        type: plannerGetMainBalanceType(event) || (event.type === 'savings' ? 'income' : event.type),
        frequency: event.frequency,
        // recurrence: plannerFrequencyLabel(event),
        recurrence: event.recurrence || plannerFrequencyLabel(event),
        category: event.category || '',
        person: event.person || '',
        status: event.status,
        debtId: event.debtId,
        isDebtProjection: event.isDebtProjection,
        isDebtPaid: event.isDebtPaid,
        isExpectedIncomeProjection: event.isExpectedIncomeProjection,
        expectedIncomeId: event.expectedIncomeId,
        expectedIncomeRecurring: event.expectedIncomeRecurring
    }));
    return {
        year,
        month,
        items,
        colorRules: { income: 'income', expense: 'expense' },
        // statuses: true,
        statuses: false,
        // showStatus: false,
        showStatus: false,
        showTypeDetails: true,
        formatCurrency,
        emptyMessage: 'No events planned for this month.',
        summary: [
            { label: 'Income', value: `+$${formatCurrency(totals.income)}`, amount: true },
            { label: 'Expenses', value: `−$${formatCurrency(totals.expenses)}`, amount: true },
            { label: 'Net', value: `${totals.remaining < 0 ? '−' : '+'}$${formatCurrency(Math.abs(totals.remaining))}`, amount: true }
        ],
        legend: [
            { tone: 'income', label: 'Planned income' },
            { tone: 'expense', label: 'Planned expense' },
            { tone: 'split', label: 'Both' }
        ],
        actions: [
            {
                id: 'edit',
                label: 'Edit',
                icon: 'fa-pen',
                tone: 'primary',
                isVisible: item => !item.isDebtProjection,
                closeCardBeforeSelect: true,
                onSelect: item => item.isExpectedIncomeProjection
                    ? editUpcomingIncome(item.expectedIncomeId, item.expectedIncomeRecurring)
                    : plannerEditEvent(item.id)
            },
            {
                id: 'delete',
                label: 'Delete',
                icon: 'fa-trash',
                tone: 'danger',
                isVisible: item => !item.isDebtProjection,
                closeCardBeforeSelect: true,
                onSelect: item => item.isExpectedIncomeProjection
                    ? deleteUpcomingIncome(item.expectedIncomeId, item.expectedIncomeRecurring)
                    : plannerDeleteEvent(item.id)
            }
        ],
        onMonthChange: ({ year: nextYear, month: nextMonth }) => {
            plannerSyncMonthControls(nextYear, nextMonth);
            const nextOccurrences = plannerGetMonthOccurrences(plannerEvents, nextYear, nextMonth);
            const nextTotals = plannerGetTotals(nextOccurrences);
            plannerRenderKpis(nextOccurrences, nextTotals);
            return plannerBuildCalendarOptions(nextYear, nextMonth, nextOccurrences, nextTotals);
        },
        afterAction: () => {
            const selected = plannerGetMonthParts();
            const currentOccurrences = plannerGetMonthOccurrences(plannerEvents, selected.year, selected.month);
            const currentTotals = plannerGetTotals(currentOccurrences);
            plannerRenderKpis(currentOccurrences, currentTotals);
            return plannerBuildCalendarOptions(selected.year, selected.month, currentOccurrences, currentTotals);
        },
        onError: error => showToast(`Could not update the calendar: ${error.message}`, 'error')
    };
}

function plannerRenderCalendar(occurrences, totals) {
    const container = document.getElementById('planner-calendar');
    if (!container) return;
    if (!window.MonthlyCalendar) throw new Error('The shared monthly calendar module is unavailable.');
    const { year, month } = plannerGetMonthParts();
    window.MonthlyCalendar.render(container, plannerBuildCalendarOptions(year, month, occurrences, totals));
}

async function plannerDeleteEvent(id) {
    const plannedEvent = plannerEvents.find(event => String(event.id) === String(id));
    if (!plannedEvent) return;
    const isRecurring = plannedEvent.frequency === 'monthly' || plannedEvent.frequency === 'weekly';
    const confirmation = isRecurring
        ? 'Delete this recurring planned event? This will delete all occurrences.'
        : 'Delete this planned event?';
    if (!await showConfirm(confirmation)) return;

    try {
        await remove(STORE_PLANNED_EVENTS, Number(id));
        showToast('Planned event deleted.', 'success');
        await renderPlanner();
    } catch (error) {
        console.error('Failed to delete planned event:', error);
        showToast('Could not delete the planned event.', 'error');
    }
}

function plannerRenderKpis(occurrences, totals = plannerGetTotals(occurrences)) {
    const { income, expenses, remaining } = totals;
    const today = formatDateLocal(new Date());
    const nextOccurrence = occurrences
        .filter(occurrence => occurrence.date >= today)
        .sort((left, right) => left.date.localeCompare(right.date))[0];
    const nextEvent = nextOccurrence
        ? `${parseDateLocal(nextOccurrence.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} · ${nextOccurrence.event.title}`
        : 'No upcoming events';

    const kpis = [
        { label: 'Planned income', value: `+$${formatCurrency(income)}`, icon: 'fa-arrow-down', tone: 'income' },
        { label: 'Planned expenses', value: `−$${formatCurrency(expenses)}`, icon: 'fa-arrow-up', tone: 'expense' },
        { label: 'Planned remaining', value: `${remaining < 0 ? '−' : '+'}$${formatCurrency(Math.abs(remaining))}`, icon: 'fa-wallet', tone: remaining < 0 ? 'negative' : 'balance' },
        { label: 'Next planned event', value: nextEvent, icon: 'fa-clock', tone: 'next' }
    ];

    const container = document.getElementById('planner-kpis');
    if (container) {
        container.innerHTML = kpis.map(kpi => `
          <article class="planner-kpi ${kpi.tone}">
            <span class="planner-kpi-icon"><i class="fas ${kpi.icon}" aria-hidden="true"></i></span>
            <span class="planner-kpi-label">${kpi.label}</span>
            <strong>${plannerEscape(kpi.value)}</strong>
          </article>`).join('');
    }
}

function plannerRenderPriceChart(item, canvas) {
    const history = Array.isArray(item.priceHistory) ? item.priceHistory.slice() : [];
    const sorted = history.sort((left, right) => left.date.localeCompare(right.date));
    if (sorted.length === 0) return;
    if (typeof Chart === 'undefined') {
        const message = document.createElement('p');
        message.className = 'planner-chart-unavailable';
        message.textContent = 'Price chart is unavailable right now; your saved price history is still shown below.';
        canvas.replaceWith(message);
        return;
    }

    const chart = new Chart(canvas, {
        type: 'line',
        data: {
            labels: sorted.map(entry => parseDateLocal(entry.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })),
            datasets: [{
                data: sorted.map(entry => Number(entry.price) || 0),
                borderColor: '#0B2849',
                backgroundColor: 'rgba(53, 88, 114, 0.12)',
                fill: true,
                tension: 0.3,
                pointRadius: 3,
                pointHoverRadius: 5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: context => `$${formatCurrency(context.parsed.y)}`
                    }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { maxTicksLimit: 6 } },
                y: {
                    beginAtZero: false,
                    ticks: { callback: value => `$${formatCurrency(Number(value))}` }
                }
            }
        }
    });
    plannerPriceCharts.set(item.id, chart);
}

function plannerGetCategoryHistory(item, range = '12-months') {
    const monthlyTotals = new Map();
    const addRecord = record => {
        if (record.type !== plannerGetTrackedItemType(item) || record.category !== item.category) return;
        if (!record.date || record.isProjected || record.excludeFromIncomeTotals) return;
        if (record.type === 'spending' &&
            (record.isSavingsTransfer || record.savingsAccountId || record.category === 'Savings Transfer')) return;

        const amount = Number.parseFloat(record.amount);
        if (!Number.isFinite(amount)) return;
        const date = record.type === 'income' && typeof getIncomeAttributionDate === 'function'
            ? getIncomeAttributionDate(record)
            : parseDateLocal(record.date);
        if (!date || Number.isNaN(date.getTime())) return;

        const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        const total = monthlyTotals.get(monthKey) || { amount: 0, count: 0 };
        total.amount += amount;
        total.count += 1;
        monthlyTotals.set(monthKey, total);
    };

    plannerRecords.forEach(record => {
        if (record.formatType === 'combined' && Array.isArray(record.combinedTransactions)) {
            record.combinedTransactions.forEach(transaction => {
                addRecord({
                    ...record,
                    ...transaction,
                    amount: (Number.parseFloat(transaction.amount) || 0) * (Number.parseInt(transaction.quantity, 10) || 1),
                    isSavingsTransfer: !!(record.isSavingsTransfer || record.savingsAccountId || transaction.savingsAccountId)
                });
            });
        } else {
            addRecord(record);
        }
    });

    const now = new Date();
    const currentMonthDate = new Date(now.getFullYear(), now.getMonth(), 1);
    const currentMonth = `${currentMonthDate.getFullYear()}-${String(currentMonthDate.getMonth() + 1).padStart(2, '0')}`;
    const rangeConfig = PLANNER_OUTLOOK_RANGES[range] || PLANNER_OUTLOOK_RANGES['12-months'];
    const recordedMonths = Array.from(monthlyTotals.keys()).filter(month => month <= currentMonth).sort();
    const defaultStartDate = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const defaultStartMonth = `${defaultStartDate.getFullYear()}-${String(defaultStartDate.getMonth() + 1).padStart(2, '0')}`;
    const rangeStartDate = rangeConfig.months === null
        ? null
        : new Date(now.getFullYear(), now.getMonth() - rangeConfig.months + 1, 1);
    const firstMonth = rangeConfig.months === null
        ? recordedMonths[0] || defaultStartMonth
        : `${rangeStartDate.getFullYear()}-${String(rangeStartDate.getMonth() + 1).padStart(2, '0')}`;
    const [startYear, startMonth] = firstMonth.split('-').map(Number);
    const monthsToRender = Math.max(1,
        (currentMonthDate.getFullYear() - startYear) * 12 + currentMonthDate.getMonth() - (startMonth - 1) + 1);

    return Array.from({ length: monthsToRender }, (_, index) => {
        const monthDate = new Date(startYear, startMonth - 1 + index, 1);
        const month = `${monthDate.getFullYear()}-${String(monthDate.getMonth() + 1).padStart(2, '0')}`;
        return { month, ...(monthlyTotals.get(month) || { amount: 0, count: 0 }) };
    });
}

function plannerFilterOutlierMonths(months) {
    const values = months.filter(month => month.count > 0 && month.amount > 0)
        .map(month => month.amount)
        .sort((left, right) => left - right);
    if (values.length < 3) return values;

    const quantile = fraction => {
        const position = (values.length - 1) * fraction;
        const lower = Math.floor(position);
        const upper = Math.ceil(position);
        return values[lower] + ((values[upper] - values[lower]) * (position - lower));
    };
    const q1 = quantile(0.25);
    const q3 = quantile(0.75);
    const spread = q3 - q1;
    const lowerFence = q1 - 1.5 * spread;
    const upperFence = q3 + 1.5 * spread;
    const middle = Math.floor(values.length / 2);
    const median = values.length % 2
        ? values[middle]
        : (values[middle - 1] + values[middle]) / 2;
    const deviations = values.map(value => Math.abs(value - median)).sort((left, right) => left - right);
    const madMiddle = Math.floor(deviations.length / 2);
    const medianDeviation = deviations.length % 2
        ? deviations[madMiddle]
        : (deviations[madMiddle - 1] + deviations[madMiddle]) / 2;
    const robustZScore = value => medianDeviation
        ? 0.6745 * Math.abs(value - median) / medianDeviation
        : 0;
    return values.filter(value =>
        value >= lowerFence &&
        value <= upperFence &&
        (!medianDeviation || robustZScore(value) <= 3.5));
}

function plannerRenderCategoryChart(item, canvas, history) {
    if (!history.length) return;
    if (typeof Chart === 'undefined') {
        const message = document.createElement('p');
        message.className = 'planner-chart-unavailable';
        message.textContent = 'The category chart is unavailable right now; monthly totals are still shown below.';
        canvas.replaceWith(message);
        return;
    }

    const isIncome = plannerGetTrackedItemType(item) === 'income';
    const chart = new Chart(canvas, {
        type: 'bar',
        data: {
            labels: history.map(entry => {
                const [year, month] = entry.month.split('-').map(Number);
                return new Date(year, month - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
            }),
            datasets: [{
                data: history.map(entry => entry.amount),
                backgroundColor: isIncome ? 'rgba(16, 185, 129, 0.72)' : 'rgba(239, 68, 68, 0.68)',
                borderRadius: 5
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: context => `$${formatCurrency(context.parsed.y)}`
                    }
                }
            },
            scales: {
                x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } },
                y: {
                    beginAtZero: true,
                    ticks: { callback: value => `$${formatCurrency(Number(value))}` }
                }
            }
        }
    });
    plannerPriceCharts.set(item.id, chart);
}

function plannerRenderItems() {
    const container = document.getElementById('planner-items');
    if (!container) return;
    plannerDestroyCharts();

    if (!plannerItems.length) {
        container.innerHTML = `
          <div class="planner-empty-state planner-items-empty">
            <i class="fas fa-tags" aria-hidden="true"></i>
            <strong>No tracked items yet</strong>
            <span>Track recorded income or spending by category, or log prices for named items.</span>
          </div>`;
        return;
    }

    const today = formatDateLocal(new Date());
    container.innerHTML = plannerItems.map(item => {
        const isCategoryTracker = !!item.category;
        const outlookRange = PLANNER_OUTLOOK_RANGES[item.outlookRange] ? item.outlookRange : '12-months';
        const categoryHistory = isCategoryTracker ? plannerGetCategoryHistory(item, outlookRange) : [];
        const allTimeHistory = isCategoryTracker ? plannerGetCategoryHistory(item, 'all-time') : [];
        const priceHistory = Array.isArray(item.priceHistory) ? item.priceHistory : [];
        const sortedPriceHistory = priceHistory.slice().sort((left, right) => left.date.localeCompare(right.date));
        const latestPrice = sortedPriceHistory[sortedPriceHistory.length - 1];
        const previousPrice = sortedPriceHistory.length > 1 ? sortedPriceHistory[sortedPriceHistory.length - 2] : null;
        const totalCategoryAmount = categoryHistory.reduce((total, entry) => total + entry.amount, 0);
        const rangeStatValues = plannerFilterOutlierMonths(categoryHistory);
        const averageCategoryAmount = rangeStatValues.length
            ? rangeStatValues.reduce((total, amount) => total + amount, 0) / rangeStatValues.length
            : 0;
        const minimumCategoryMonth = categoryHistory.filter(entry =>
            entry.count > 0 && rangeStatValues.includes(entry.amount)).reduce((minimum, entry) =>
            !minimum || entry.amount < minimum.amount ? entry : minimum, null);
        const maximumCategoryMonth = categoryHistory.filter(entry =>
            entry.count > 0 && rangeStatValues.includes(entry.amount)).reduce((maximum, entry) =>
            !maximum || entry.amount > maximum.amount ? entry : maximum, null);
        const currentDate = new Date();
        const currentMonthKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
        const previousDate = new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1);
        const previousMonthKey = `${previousDate.getFullYear()}-${String(previousDate.getMonth() + 1).padStart(2, '0')}`;
        const currentCategoryMonth = allTimeHistory.find(entry => entry.month === currentMonthKey) || { amount: 0 };
        const previousCategoryMonth = allTimeHistory.find(entry => entry.month === previousMonthKey) || { amount: 0 };
        const change = latestPrice && previousPrice && Number(previousPrice.price) > 0
            ? ((Number(latestPrice.price) - Number(previousPrice.price)) / Number(previousPrice.price)) * 100
            : null;
        const frequencyLabels = { weekly: 'Weekly', monthly: 'Monthly', 'as-needed': 'As needed' };
        const frequency = frequencyLabels[item.frequency] || 'As needed';
        const displayName = String(item.name || '').trim() || item.category;
        const categoryLabel = isCategoryTracker
            ? `<span class="planner-item-category">${plannerEscape(plannerGetTrackedItemType(item) === 'income' ? 'Income' : 'Spending')} · ${plannerEscape(item.category)}</span>`
            : '';
        const expanded = plannerExpandedItems.has(String(item.id));
        const priceHistoryRows = sortedPriceHistory.slice().reverse().map(entry => `
          <li class="planner-price-row">
            <span>${plannerEscape(parseDateLocal(entry.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }))}</span>
            <span class="planner-price-record">${entry.notes ? `<small>${plannerEscape(entry.notes)}</small>` : ''}</span>
            <strong>$${formatCurrency(Number(entry.price) || 0)}</strong>
            <button type="button" class="btn-icon" data-delete-price="${plannerEscape(entry.id)}" data-item-id="${item.id}"
              aria-label="Delete price entry for ${plannerEscape(displayName)}">
              <i class="fas fa-times"></i>
            </button>
          </li>`).join('');
        const categoryHistoryRows = categoryHistory.slice().reverse().map(entry => {
            const [year, month] = entry.month.split('-').map(Number);
            const monthLabel = new Date(year, month - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
            return `
              <li class="planner-price-row category-month">
                <span>${plannerEscape(monthLabel)}</span>
                <span class="planner-price-record"><small>${entry.count === 0 ? 'No transactions' : entry.count === 1 ? '1 transaction' : `${entry.count} transactions`}</small></span>
                <strong>$${formatCurrency(entry.amount)}</strong>
              </li>`;
        }).join('');
        const displayedHistoryRows = isCategoryTracker ? categoryHistoryRows : priceHistoryRows;
        const historyCount = isCategoryTracker ? categoryHistory.length : priceHistory.length;
        const itemType = plannerGetTrackedItemType(item);
        const categoryMonthLabel = monthKey => {
            if (!monthKey) return 'No recorded months';
            const [year, month] = monthKey.split('-').map(Number);
            return new Date(year, month - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
        };
        const outlookStats = isCategoryTracker ? `
          <div class="planner-category-outlook" aria-label="${plannerEscape(PLANNER_OUTLOOK_RANGES[outlookRange].label)} ${itemType} outlook">
            <label class="planner-outlook-range">
              <span>Outlook range</span>
              <select data-outlook-range="${item.id}" aria-label="Outlook range for ${plannerEscape(displayName)}">
                ${Object.entries(PLANNER_OUTLOOK_RANGES).map(([value, option]) =>
                    `<option value="${value}" ${value === outlookRange ? 'selected' : ''}>${option.label}</option>`).join('')}
              </select>
            </label>
            <div class="planner-outlook-stat total">
              <span>Total</span>
              <strong>$${formatCurrency(totalCategoryAmount)}</strong>
            </div>
            <div class="planner-outlook-stat average">
              <span>Monthly Avg</span>
              <strong>$${formatCurrency(averageCategoryAmount)}</strong>
            </div>
            <div class="planner-outlook-stat minimum">
              <span>Minimum · ${plannerEscape(categoryMonthLabel(minimumCategoryMonth?.month))}</span>
              <strong>${minimumCategoryMonth ? `$${formatCurrency(minimumCategoryMonth.amount)}` : 'N/A'}</strong>
            </div>
            <div class="planner-outlook-stat maximum">
              <span>Maximum · ${plannerEscape(categoryMonthLabel(maximumCategoryMonth?.month))}</span>
              <strong>${maximumCategoryMonth ? `$${formatCurrency(maximumCategoryMonth.amount)}` : 'N/A'}</strong>
            </div>
            <div class="planner-outlook-stat current">
              <span>This month</span>
              <strong>$${formatCurrency(currentCategoryMonth.amount)}</strong>
            </div>
            <div class="planner-outlook-stat previous">
              <span>Last month</span>
              <strong>$${formatCurrency(previousCategoryMonth.amount)}</strong>
            </div>
          </div>` : '';
        const chartContent = isCategoryTracker
            ? `<div class="planner-price-chart-wrap"><canvas id="planner-chart-${item.id}" aria-label="Monthly ${itemType} totals for ${plannerEscape(item.category)} over ${plannerEscape(PLANNER_OUTLOOK_RANGES[outlookRange].label)}"></canvas></div>`
            : (priceHistory.length
                ? `<div class="planner-price-chart-wrap"><canvas id="planner-chart-${item.id}" aria-label="Price history chart for ${plannerEscape(displayName)}"></canvas></div>`
                : `<div class="planner-no-price-history"><i class="fas fa-chart-line" aria-hidden="true"></i><span>No price history yet. Add your first price below to start the chart.</span></div>`);
        const historyContent = historyCount
            ? `${chartContent}<ul class="planner-price-history">${displayedHistoryRows}</ul>`
            : chartContent;

        return `
          <article class="planner-item-card">
            <div class="planner-item-heading">
              <div class="planner-item-name">
                <div>
                  <h4>${plannerEscape(displayName)}</h4>
                  <span>${isCategoryTracker ? `${plannerEscape(PLANNER_OUTLOOK_RANGES[outlookRange].label)} outlook · from recorded transactions` : `${plannerEscape(frequency)} · descriptive only`}</span>
                  ${categoryLabel}
                </div>
              </div>
              <div class="planner-item-actions">
                <button type="button" class="btn-icon" data-edit-item="${item.id}" aria-label="Edit ${plannerEscape(displayName)}">
                  <i class="fas fa-pen"></i>
                </button>
                <button type="button" class="btn-icon" data-delete-item="${item.id}" aria-label="Delete ${plannerEscape(displayName)}">
                  <i class="fas fa-trash"></i>
                </button>
              </div>
            </div>
            ${isCategoryTracker ? outlookStats : `
              <div class="planner-item-latest">
                <div>
                  <span>Latest price</span>
                  <strong>${latestPrice ? `$${formatCurrency(Number(latestPrice.price) || 0)}` : 'No prices yet'}</strong>
                </div>
                <span class="planner-price-change ${change === null ? '' : change > 0 ? 'up' : change < 0 ? 'down' : 'steady'}">
                  ${change === null ? `${priceHistory.length} ${priceHistory.length === 1 ? 'entry' : 'entries'}` : `${change > 0 ? '+' : ''}${formatCurrency(change)}% since previous`}
                </span>
              </div>`}
            <details class="planner-item-details" data-item-details="${item.id}" ${expanded ? 'open' : ''}>
              <summary>${expanded ? 'Hide details' : isCategoryTracker ? `${plannerEscape(PLANNER_OUTLOOK_RANGES[outlookRange].label)} outlook` : 'Price history & details'}</summary>
              <div class="planner-item-detail-body">
                ${historyContent}
                ${!isCategoryTracker ? `<form class="planner-price-form" data-item-id="${item.id}">
                  <h5>Log a price</h5>
                  <div class="planner-price-form-fields">
                    <label class="form-group">
                      <span>Date</span>
                      <input type="date" name="date" value="${today}" required />
                    </label>
                    <label class="form-group">
                      <span>Price ($)</span>
                      <input type="number" name="price" min="0.01" step="0.01" required placeholder="0.00" />
                    </label>
                    <label class="form-group">
                      <span>Note <small>(optional)</small></span>
                      <input type="text" name="notes" maxlength="120" placeholder="Store, size, or other detail" />
                    </label>
                    <button class="btn btn-outline" type="submit"><i class="fas fa-plus"></i> Add price</button>
                  </div>
                </form>` : ''}
              </div>
            </details>
          </article>`;
    }).join('');

    container.querySelectorAll('[data-item-details]').forEach(details => {
        details.addEventListener('toggle', () => {
            const itemId = details.getAttribute('data-item-details');
            if (details.open) {
                plannerExpandedItems.add(itemId);
                const item = plannerItems.find(current => String(current.id) === itemId);
                const canvas = document.getElementById(`planner-chart-${itemId}`);
                if (item && canvas && !plannerPriceCharts.has(item.id)) {
                    if (item.category) plannerRenderCategoryChart(item, canvas, plannerGetCategoryHistory(item, item.outlookRange));
                    else plannerRenderPriceChart(item, canvas);
                }
            } else {
                plannerExpandedItems.delete(itemId);
                const item = plannerItems.find(current => String(current.id) === itemId);
                const chart = item ? plannerPriceCharts.get(item.id) : null;
                if (chart) {
                    chart.destroy();
                    plannerPriceCharts.delete(item.id);
                }
            }
            const summary = details.querySelector('summary');
            const item = plannerItems.find(current => String(current.id) === details.getAttribute('data-item-details'));
            if (summary) {
                summary.textContent = details.open
                    ? 'Hide details'
                    : item && item.category
                        ? `${PLANNER_OUTLOOK_RANGES[item.outlookRange]?.label || '12 months'} outlook`
                        : 'Price history & details';
            }
        });
        if (details.open) {
            const item = plannerItems.find(current => String(current.id) === details.getAttribute('data-item-details'));
            const canvas = details.querySelector('canvas');
            if (item && canvas) {
                if (item.category) plannerRenderCategoryChart(item, canvas, plannerGetCategoryHistory(item, item.outlookRange));
                else plannerRenderPriceChart(item, canvas);
            }
        }
    });
}

async function renderPlanner() {
    const monthInput = document.getElementById('planner-month');
    if (!monthInput) return;

    try {
        if (!plannerSelectedMonth) {
            const now = new Date();
            plannerSelectedMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        }
        monthInput.value = plannerSelectedMonth;
        const { year, month } = plannerGetMonthParts();
        plannerSyncMonthControls(year, month);
        plannerEvents = await getAll(STORE_PLANNED_EVENTS);
        plannerDebts = await getAll(STORE_DEBTS);
        plannerRecurringIncomeTemplates = await getAll(STORE_RECURRING_INCOME);
        plannerItems = await getAll(STORE_TRACKED_ITEMS);
        plannerRecords = await getAll(STORE_RECORDS);
        const occurrences = plannerGetMonthOccurrences(plannerEvents, year, month);
        const totals = plannerGetTotals(occurrences);

        plannerRenderKpis(occurrences, totals);
        plannerRenderCalendar(occurrences, totals);
        plannerRenderItems();
        if (typeof renderUpcomingWidget === 'function') {
            renderUpcomingWidget();
        }
    } catch (error) {
        console.error('Failed to load planner data:', error);
        showToast('Could not load planner data. Please try again.', 'error');
    }
}

function plannerResetEventForm() {
    const form = document.getElementById('planner-event-form');
    if (!form) return;
    form.reset();
    form.elements.id.value = '';
    form.elements.entryMode.value = 'transaction';
    form.elements.type.value = 'spending';
    form.elements.incomeSource.value = 'current';
    form.elements.frequency.value = 'monthly';
    const today = new Date();
    form.elements.startDate.value = formatDateLocal(today);
    form.elements.monthlyDay.value = String(today.getDate());
    form.elements.endDate.value = '';
    form.elements.person.value = '';
    form.elements.savingsAccountId.value = '';
    plannerPopulateEventPeople();
    plannerPopulateEventSavingsAccounts();
    plannerPopulateEventCategories('spending');
    plannerUpdateEventModeFields();
    form.elements.frequency.dispatchEvent(new Event('change'));
    plannerCloseEventModal();
    document.getElementById('planner-event-form-title').textContent = 'New planned event';
}

function plannerOpenEventModal() {
    const modal = document.getElementById('planner-event-modal');
    const form = document.getElementById('planner-event-form');
    plannerPopulateEventPeople(form?.elements.person.value || '');
    plannerPopulateEventSavingsAccounts(form?.elements.savingsAccountId.value || '');
    plannerPopulateEventCategories(form?.elements.type.value || 'income', form?.elements.category.value || '');
    plannerEventReturnFocus = document.activeElement;
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    document.getElementById('planner-event-form').elements.title.focus();
}

function plannerCloseEventModal() {
    const modal = document.getElementById('planner-event-modal');
    if (!modal) return;
    modal.classList.remove('active');
    document.body.classList.remove('modal-open');
    const returnFocus = plannerEventReturnFocus instanceof HTMLElement && plannerEventReturnFocus.isConnected
        ? plannerEventReturnFocus
        : document.getElementById('planner-add-event-toggle');
    returnFocus?.focus();
    modal.setAttribute('aria-hidden', 'true');
    plannerEventReturnFocus = null;
}

function plannerEditEvent(id) {
    const event = plannerEvents.find(item => String(item.id) === String(id));
    const form = document.getElementById('planner-event-form');
    if (!event || !form) return;
    form.elements.id.value = event.id;
    form.elements.title.value = event.title;
    form.elements.type.value = event.type === 'income' || event.type === 'savings'
        ? 'income'
        : 'spending';
    form.elements.entryMode.value = plannerIsSavingsMode(event) ? 'savings' : 'transaction';
    form.elements.amount.value = event.amount;
    form.elements.person.value = event.person || '';
    form.elements.savingsAccountId.value = event.savingsAccountId || '';
    form.elements.incomeSource.value = event.incomeSource ||
        (event.type === 'savings' || event.balanceLocation === 'outside' ? 'external' : 'current');
    form.elements.frequency.value = event.frequency;
    form.elements.monthlyDay.value = String(
        event.dayOfMonth || parseDateLocal(event.startDate).getDate()
    );
    form.elements.startDate.value = event.startDate;
    form.elements.endDate.value = event.endDate || '';
    plannerPopulateEventCategories(form.elements.type.value, event.category || '');
    plannerUpdateEventModeFields();
    form.elements.frequency.dispatchEvent(new Event('change'));
    document.getElementById('planner-event-form-title').textContent = 'Edit planned event';
    plannerOpenEventModal();
}

function plannerResetItemForm() {
    const form = document.getElementById('planner-item-form');
    if (!form) return;
    form.reset();
    form.elements.id.value = '';
    form.elements.type.value = 'spending';
    form.elements.category.value = '';
    plannerPopulateItemCategories('spending');
    plannerUpdateItemFormFields();
    form.hidden = true;
    document.getElementById('planner-item-form-title').textContent = 'Track an item';
}

function plannerPopulateEventCategories(type = 'income', selectedCategory = '') {
    const categorySelect = document.querySelector('#planner-event-form [name="category"]');
    if (!categorySelect) return;
    const categoryType = plannerCategoryTypeForEvent(type);
    const availableCategories = (Array.isArray(categories) ? categories : [])
        .filter(category => category.type === categoryType);
    const options = availableCategories
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(category => `<option value="${plannerEscape(category.name)}">${plannerEscape(category.name)}</option>`)
        .join('');
    const retainedCategory = selectedCategory &&
        !availableCategories.some(category => category.name === selectedCategory)
        ? `<option value="${plannerEscape(selectedCategory)}">${plannerEscape(selectedCategory)} (existing category)</option>`
        : '';
    const placeholder = availableCategories.length ? 'Uncategorized' : `No ${categoryType} categories`;
    categorySelect.innerHTML = `<option value="">${plannerEscape(placeholder)}</option>${options}${retainedCategory}`;
    categorySelect.value = selectedCategory;
    categorySelect.disabled = false;
}

function plannerPopulateEventPeople(selectedPerson = '') {
    const personSelect = document.querySelector('#planner-event-form [name="person"]');
    if (!personSelect) return;
    const peopleOptions = (Array.isArray(people) ? people : [])
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(person => `<option value="${plannerEscape(person.name)}">${plannerEscape(person.name)}</option>`)
        .join('');
    personSelect.innerHTML = `<option value="">Select Person (Optional)</option>${peopleOptions}`;
    personSelect.value = selectedPerson;
}

function plannerPopulateEventSavingsAccounts(selectedAccountId = '') {
    const accountSelect = document.querySelector('#planner-event-form [name="savingsAccountId"]');
    if (!accountSelect) return;
    const accountOptions = (Array.isArray(savingsAccounts) ? savingsAccounts : [])
        .map(account => `<option value="${plannerEscape(account.id)}">${plannerEscape(account.name)}</option>`)
        .join('');
    accountSelect.innerHTML = `<option value="">Select savings account</option>${accountOptions}`;
    accountSelect.value = selectedAccountId ? String(selectedAccountId) : '';
}

function plannerUpdateEventModeFields() {
    const form = document.getElementById('planner-event-form');
    if (!form) return;
    const isSavingsMode = form.elements.entryMode.value === 'savings';
    form.querySelectorAll('[data-entry-mode]').forEach(button => {
        const isActive = button.dataset.entryMode === form.elements.entryMode.value;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });
    const savingsField = form.querySelector('.planner-event-savings-field');
    const typeHint = form.querySelector('.planner-event-type-hint');
    savingsField.hidden = !isSavingsMode;
    typeHint.hidden = !isSavingsMode;
    form.elements.savingsAccountId.required = isSavingsMode;
    form.elements.savingsAccountId.disabled = !isSavingsMode;
    const incomeSourceField = form.querySelector('.planner-event-income-source-field');
    const usesIncomeSource = isSavingsMode &&
        !!form.elements.savingsAccountId.value &&
        form.elements.type.value === 'income';
    incomeSourceField.hidden = !usesIncomeSource;
    form.elements.incomeSource.disabled = !usesIncomeSource;
    if (!usesIncomeSource) form.elements.incomeSource.value = 'current';
}

function plannerSetEventMode(mode) {
    const form = document.getElementById('planner-event-form');
    if (!form || !['transaction', 'savings'].includes(mode)) return;
    form.elements.entryMode.value = mode;
    form.elements.type.value = mode === 'savings' ? 'income' : 'spending';
    form.elements.savingsAccountId.value = '';
    form.elements.incomeSource.value = 'current';
    plannerPopulateEventCategories(form.elements.type.value);
    plannerUpdateEventModeFields();
}

function plannerPopulateItemCategories(type = 'spending', selectedCategory = '') {
    const categorySelect = document.querySelector('#planner-item-form [name="category"]');
    if (!categorySelect) return;
    const availableCategories = (Array.isArray(categories) ? categories : [])
        .filter(category => category.type === type);
    const options = availableCategories
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map(category => `<option value="${plannerEscape(category.name)}">${plannerEscape(category.name)}</option>`)
        .join('');
    const placeholder = availableCategories.length ? 'Select category (optional)' : `No ${type} categories`;
    categorySelect.innerHTML = `<option value="">${plannerEscape(placeholder)}</option>${options}`;
    categorySelect.value = selectedCategory;
    plannerUpdateItemFormFields();
}

function plannerUpdateItemFormFields() {
    const form = document.getElementById('planner-item-form');
    if (!form) return;
    const hasCategory = !!form.elements.category.value;
    form.elements.name.required = !hasCategory;
    form.elements.frequency.required = !hasCategory;
    form.querySelector('[data-frequency-field]').hidden = hasCategory;
}

function plannerEditItem(id) {
    const item = plannerItems.find(current => String(current.id) === String(id));
    const form = document.getElementById('planner-item-form');
    if (!item || !form) return;
    form.elements.id.value = item.id;
    form.elements.name.value = item.name;
    form.elements.frequency.value = item.frequency;
    form.elements.type.value = plannerGetTrackedItemType(item);
    plannerPopulateItemCategories(form.elements.type.value, item.category || '');
    form.hidden = false;
    document.getElementById('planner-item-form-title').textContent = 'Edit tracked item';
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.elements.name.focus();
}

function plannerFormatEventType(type) {
    if (type === 'income') return 'Income';
    if (type === 'savings') return 'Savings';
    return 'Spending';
}

function plannerGetCompletion(event, date) {
    if (event.isDebtProjection) {
        return event.isPlannedCompletion && event.isDebtPaid && event.paymentId
            ? { kind: 'debt', paymentId: event.paymentId }
            : null;
    }
    return event.completedOccurrences?.[date] || null;
}

function plannerIsOccurrenceDone(occurrence) {
    return Boolean(occurrence.isSkipped || plannerGetCompletion(occurrence.event, occurrence.date));
}

function plannerRenderConfirmationDetails() {
    if (!plannerPendingConfirmation) return;
    const { date, occurrences } = plannerPendingConfirmation;
    const dateLabel = parseDateLocal(date).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
    document.getElementById('planned-confirm-title').textContent = occurrences.length > 1
        ? `Review ${occurrences.length} transactions`
        : 'Review transaction';
    document.getElementById('planned-confirm-details').innerHTML = `
      <p class="planned-confirm-date">${plannerEscape(dateLabel)}</p>
      ${occurrences.map((occurrence, index) => {
        const { event } = occurrence;
        const isSkipped = occurrence.isSkipped;
        const isCompleted = !isSkipped && Boolean(plannerGetCompletion(event, date));
        return `
      <article class="planned-confirm-item">
        <div class="planned-confirm-item-heading">
          <strong>${plannerEscape(event.title || event.category || 'Planned transaction')}</strong>
          <span>${plannerEscape(isSkipped ? 'Skipped' : isCompleted ? 'Confirmed' : (
            plannerIsSavingsMode(event)
                ? (event.type === 'expense' ? 'Savings withdrawal' : 'Savings deposit')
                : plannerFormatEventType(event.type)
          ))}</span>
        </div>
        <dl>
          <div><dt>Amount</dt><dd data-privacy-value>$${formatCurrency(Number(event.amount) || 0)}</dd></div>
          <div><dt>Category</dt><dd>${plannerEscape(event.category || 'Uncategorized')}</dd></div>
          ${plannerIsSavingsMode(event) ? `
          <div><dt>Savings account</dt><dd>${plannerEscape(
            savingsAccounts.find(account => Number(account.id) === Number(event.savingsAccountId))?.name ||
            'Account unavailable'
          )}</dd></div>
          ${event.type === 'income' || event.type === 'savings'
            ? `<div><dt>Source</dt><dd>${event.incomeSource === 'external' ||
              event.balanceLocation === 'outside' || event.type === 'savings'
                ? 'Outside source'
                : 'Main balance'}</dd></div>`
            : ''}
          ` : ''}
        </dl>
        ${plannerIsOccurrenceDone(occurrence) ? '' : `
        <div class="planned-confirm-item-actions">
          <button type="button" class="btn btn-primary" data-confirm-occurrence-action="confirm" data-occurrence-index="${index}">
            <i class="fas fa-check" aria-hidden="true"></i> Confirm
          </button>
          <button type="button" class="btn btn-outline upcoming-action-skip" data-confirm-occurrence-action="skip" data-occurrence-index="${index}">
            <i class="fas fa-forward" aria-hidden="true"></i> Skip
          </button>
        </div>
        `}
      </article>
      `;
      }).join('')}
    `;
}

function plannerOpenConfirmation(date) {
    const occurrences = plannerUpcomingOccurrences.filter(occurrence => occurrence.date === date);
    if (!occurrences.length) return;

    plannerPendingConfirmation = { date, occurrences };
    plannerRenderConfirmationDetails();

    const modal = document.getElementById('planned-confirm-modal');
    plannerConfirmationReturnFocus = document.activeElement;
    modal.classList.add('active');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
    document.getElementById('planned-confirm-cancel').focus();
}

function plannerCloseConfirmation() {
    const modal = document.getElementById('planned-confirm-modal');
    if (!modal) return;
    modal.classList.remove('active');
    const returnFocus = plannerConfirmationReturnFocus instanceof HTMLElement &&
        plannerConfirmationReturnFocus.isConnected
        ? plannerConfirmationReturnFocus
        : document.querySelector('#upcoming-widget [data-planned-action="confirm"]');
    returnFocus?.focus();
    modal.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('modal-open');
    plannerConfirmationReturnFocus = null;
    plannerPendingConfirmation = null;
}

async function plannerCreateConfirmedOccurrence(occurrence, date) {
    const { event } = occurrence;
    if (event.isDebtProjection) {
        if (typeof debtRecordPlannedPayment !== 'function') {
            throw new Error('Debt payment recording is unavailable.');
        }
        const payment = await debtRecordPlannedPayment(
            event.debtId,
            date,
            event.accountId,
            Number(event.amount)
        );
        return { kind: 'debt', paymentId: payment.paymentId, debtId: event.debtId };
    }

    const accountId = event.savingsAccountId ? Number(event.savingsAccountId) : null;
    const usesSavingsAccount = event.balanceLocation === 'savings' || event.balanceLocation === 'outside';
    const requiresSavingsAccount = usesSavingsAccount || event.type === 'savings';
    const selectedAccountExists = accountId &&
        Array.isArray(savingsAccounts) &&
        savingsAccounts.some(account => Number(account.id) === accountId);
    if (requiresSavingsAccount && !accountId) {
        throw new Error('Choose a savings account for this planned event in the Planner.');
    }
    if (accountId && !selectedAccountExists) {
        throw new Error('The savings account for this planned event no longer exists. Edit the event in the Planner.');
    }
    const item = event.title || event.category || 'Planned transaction';
    const eventType = event.type === 'income' || event.type === 'savings' ? 'income' : 'spending';
    if (accountId) {
        const account = savingsAccounts.find(item => Number(item.id) === accountId);
        const savingsTransaction = {
            accountId,
            type: eventType === 'income' ? 'deposit' : 'withdrawal',
            amount: Number(event.amount),
            date,
            item,
            person: event.person || '',
            category: event.category || '',
            notes: `Planned ${plannerFormatEventType(event.type).toLowerCase()}: ${item}`,
            linkedRecordId: 0,
            managedByPlanner: true,
            plannedEventId: event.id,
            plannedDate: date
        };
        const transactionId = await add(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
        let transferRecordId = null;
        try {
            const incomeSource = event.incomeSource ||
                (event.balanceLocation === 'outside' || event.type === 'savings' ? 'external' : 'current');
            if (eventType === 'income' && incomeSource === 'current') {
                transferRecordId = await add(STORE_RECORDS, {
                    formatType: 'single',
                    type: 'spending',
                    date,
                    timestamp: Date.now(),
                    item,
                    category: 'Savings Transfer',
                    person: event.person || '',
                    amount: Number(event.amount),
                    quantity: '1',
                    notes: `Planned savings transfer: ${item}`,
                    savingsAccountId: accountId,
                    savingsBeneficiary: account?.person || '',
                    isSavingsTransfer: true,
                    savingsTransactionType: 'deposit',
                    managedByPlanner: true,
                    plannedEventId: event.id,
                    plannedDate: date
                });
                savingsTransaction.id = transactionId;
                savingsTransaction.linkedRecordId = transferRecordId;
                await updateRecord(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
            }
            const completion = { kind: 'savings', transactionId, recordId: transferRecordId };
            const updatedEvent = {
                ...event,
                completedOccurrences: { ...(event.completedOccurrences || {}), [date]: completion },
                updatedAt: new Date().toISOString()
            };
            await updateRecord(STORE_PLANNED_EVENTS, updatedEvent);
            event.completedOccurrences = updatedEvent.completedOccurrences;
            return completion;
        } catch (error) {
            if (transferRecordId) await remove(STORE_RECORDS, transferRecordId);
            await remove(STORE_SAVINGS_TRANSACTIONS, transactionId);
            throw error;
        }
    }

    const recordId = await add(STORE_RECORDS, {
        formatType: 'single',
        type: eventType,
        date,
        timestamp: Date.now(),
        item,
        category: event.category || '',
        person: event.person || '',
        amount: Number(event.amount),
        quantity: '1',
        notes: `Planned ${plannerFormatEventType(event.type).toLowerCase()}: ${item}`,
        savingsAccountId: null,
        savingsBeneficiary: '',
        isSavingsTransfer: false,
        savingsTransactionType: null,
        managedByPlanner: true,
        plannedEventId: event.id,
        plannedDate: date
    });
    const completion = { kind: 'record', recordId };
    const updatedEvent = {
        ...event,
        completedOccurrences: { ...(event.completedOccurrences || {}), [date]: completion },
        updatedAt: new Date().toISOString()
    };
    try {
        await updateRecord(STORE_PLANNED_EVENTS, updatedEvent);
    } catch (error) {
        await remove(STORE_RECORDS, recordId);
        throw error;
    }
    event.completedOccurrences = updatedEvent.completedOccurrences;
    return completion;
}

async function plannerConfirmUpcoming(occurrence) {
    if (!plannerPendingConfirmation || !occurrence || plannerIsOccurrenceDone(occurrence)) return;
    const { date } = plannerPendingConfirmation;
    const actionButton = document.querySelector(
        `[data-confirm-occurrence-action="confirm"][data-occurrence-index="${plannerPendingConfirmation.occurrences.indexOf(occurrence)}"]`
    );
    if (actionButton) actionButton.disabled = true;
    try {
        if (occurrence.event.isExpectedIncomeProjection) {
            if (typeof collectIncome !== 'function') {
                throw new Error('Expected income collection is unavailable.');
            }
            plannerCloseConfirmation();
            collectIncome(
                occurrence.event.expectedIncomeId,
                occurrence.event.expectedIncomeRecurring,
                date
            );
            return;
        }
        const completion = await plannerCreateConfirmedOccurrence(occurrence, date);
        if (completion.kind === 'debt') {
            occurrence.event.isDebtPaid = true;
            occurrence.event.isPlannedCompletion = true;
            occurrence.event.paymentId = completion.paymentId;
        }
        await refreshData();
        await renderPlanner();
        showToast('Planned transaction confirmed.', 'success');
    } catch (error) {
        console.error('Failed to confirm planned transaction:', error);
        showToast(`Could not confirm planned transaction: ${error.message}`, 'error');
    } finally {
        await renderUpcomingWidget();
        if (plannerPendingConfirmation) {
            plannerRenderConfirmationDetails();
            if (plannerPendingConfirmation.occurrences.every(plannerIsOccurrenceDone)) {
                plannerCloseConfirmation();
            }
        }
    }
}

async function plannerUndoUpcoming(date, selectedOccurrence = null) {
    const occurrences = selectedOccurrence
        ? [selectedOccurrence]
        : plannerUpcomingOccurrences.filter(occurrence => occurrence.date === date);
    const completed = occurrences.filter(({ event }) => plannerGetCompletion(event, date));
    const skipped = occurrences.filter(occurrence => occurrence.isSkipped);
    const undoable = [...completed, ...skipped];
    if (!undoable.length || !await showConfirm(
        `Undo ${undoable.length === 1 ? 'this planned transaction' : 'these planned transactions'}?`
    )) return;
    try {
        const [plannedEvents, debts, records, recurringIncomeTemplates] = skipped.length
            ? await Promise.all([
                getAll(STORE_PLANNED_EVENTS),
                getAll(STORE_DEBTS),
                getAll(STORE_RECORDS),
                getAll(STORE_RECURRING_INCOME)
            ])
            : [[], [], [], []];
        for (const occurrence of undoable) {
            const { event } = occurrence;
            if (occurrence.isSkipped) {
                if (event.isExpectedIncomeProjection && event.expectedIncomeRecurring) {
                    const original = recurringIncomeTemplates.find(item =>
                        String(item.id) === String(event.expectedIncomeId));
                    if (!original) throw new Error('The skipped expected income could not be found.');
                    const monthKey = date.slice(0, 7);
                    const updated = {
                        ...original,
                        ignoredOccurrences: (original.ignoredOccurrences || [])
                            .filter(ignoredMonth => ignoredMonth !== monthKey),
                        updatedAt: new Date().toISOString()
                    };
                    await updateRecord(STORE_RECURRING_INCOME, updated);
                } else if (event.isExpectedIncomeProjection) {
                    const original = records.find(item =>
                        String(item.id) === String(event.expectedIncomeId));
                    if (!original) throw new Error('The skipped expected income could not be found.');
                    await updateRecord(STORE_RECORDS, { ...original, skipped: false });
                } else if (event.isDebtProjection) {
                    const original = debts.find(debt => String(debt.id) === String(event.debtId));
                    if (!original) throw new Error('The skipped debt payment could not be found.');
                    const updated = {
                        ...original,
                        skippedPlannedOccurrences: { ...(original.skippedPlannedOccurrences || {}) },
                        updatedAt: new Date().toISOString()
                    };
                    delete updated.skippedPlannedOccurrences[date];
                    await updateRecord(STORE_DEBTS, updated);
                } else {
                    const original = plannedEvents.find(item => String(item.id) === String(event.id));
                    if (!original) throw new Error('The skipped planned event could not be found.');
                    const updated = {
                        ...original,
                        skippedOccurrences: { ...(original.skippedOccurrences || {}) },
                        updatedAt: new Date().toISOString()
                    };
                    delete updated.skippedOccurrences[date];
                    await updateRecord(STORE_PLANNED_EVENTS, updated);
                }
                occurrence.isSkipped = false;
                continue;
            }

            const completion = plannerGetCompletion(event, date);
            if (completion.kind === 'debt') {
                await debtUndoPlannedPayment(event.debtId, completion.paymentId);
            } else {
                if (completion.kind === 'savings') {
                    await remove(STORE_SAVINGS_TRANSACTIONS, completion.transactionId);
                    if (completion.recordId) await remove(STORE_RECORDS, completion.recordId);
                } else if (completion.kind === 'record') {
                    await remove(STORE_RECORDS, completion.recordId);
                }
                const updatedEvent = {
                    ...event,
                    completedOccurrences: { ...(event.completedOccurrences || {}) },
                    updatedAt: new Date().toISOString()
                };
                delete updatedEvent.completedOccurrences[date];
                await updateRecord(STORE_PLANNED_EVENTS, updatedEvent);
                event.completedOccurrences = updatedEvent.completedOccurrences;
            }
        }
        await refreshData();
        await renderPlanner();
        showToast('Planned transaction undo complete.', 'success');
    } catch (error) {
        console.error('Failed to undo planned transaction:', error);
        showToast(`Could not undo planned transaction: ${error.message}`, 'error');
    } finally {
        await renderUpcomingWidget();
    }
}

async function plannerSkipUpcoming(date, selectedOccurrence = null) {
    const occurrences = selectedOccurrence
        ? [selectedOccurrence]
        : plannerUpcomingOccurrences.filter(occurrence => occurrence.date === date);
    const pending = occurrences.filter(({ event }) => !plannerGetCompletion(event, date));
    if (!pending.length || !await showConfirm(
        `Skip ${pending.length === 1 ? 'this planned transaction' : `${pending.length} planned transactions`} for this date? Future recurring occurrences will remain scheduled.`
    )) return;

    const updatedItems = [];
    try {
        const [plannedEvents, debts, records, recurringIncomeTemplates] = await Promise.all([
            getAll(STORE_PLANNED_EVENTS),
            getAll(STORE_DEBTS),
            getAll(STORE_RECORDS),
            getAll(STORE_RECURRING_INCOME)
        ]);
        for (const { event } of pending) {
            if (event.isExpectedIncomeProjection) {
                if (event.expectedIncomeRecurring) {
                    const original = recurringIncomeTemplates.find(item =>
                        String(item.id) === String(event.expectedIncomeId));
                    if (!original) throw new Error('The expected income could not be found.');
                    const monthKey = date.slice(0, 7);
                    const updated = {
                        ...original,
                        ignoredOccurrences: [...new Set([
                            ...(original.ignoredOccurrences || []),
                            monthKey
                        ])],
                        updatedAt: new Date().toISOString()
                    };
                    await updateRecord(STORE_RECURRING_INCOME, updated);
                    updatedItems.push({ store: STORE_RECURRING_INCOME, original });
                } else {
                    const original = records.find(item =>
                        String(item.id) === String(event.expectedIncomeId));
                    if (!original) throw new Error('The expected income could not be found.');
                    await updateRecord(STORE_RECORDS, { ...original, skipped: true });
                    updatedItems.push({ store: STORE_RECORDS, original });
                }
            } else if (event.isDebtProjection) {
                const original = debts.find(debt => String(debt.id) === String(event.debtId));
                if (!original) throw new Error('The planned debt payment could not be found.');
                const updated = {
                    ...original,
                    skippedPlannedOccurrences: {
                        ...(original.skippedPlannedOccurrences || {}),
                        [date]: true
                    },
                    updatedAt: new Date().toISOString()
                };
                await updateRecord(STORE_DEBTS, updated);
                updatedItems.push({ store: STORE_DEBTS, original });
            } else {
                const original = plannedEvents.find(item => String(item.id) === String(event.id));
                if (!original) throw new Error('The planned event could not be found.');
                const updated = {
                    ...original,
                    skippedOccurrences: {
                        ...(original.skippedOccurrences || {}),
                        [date]: true
                    },
                    updatedAt: new Date().toISOString()
                };
                await updateRecord(STORE_PLANNED_EVENTS, updated);
                updatedItems.push({ store: STORE_PLANNED_EVENTS, original });
            }
        }
        pending.forEach(occurrence => {
            occurrence.isSkipped = true;
        });
        await refreshData();
        await renderPlanner();
        showToast('Planned event skipped.', 'success');
    } catch (error) {
        for (const { store, original } of updatedItems.reverse()) {
            try {
                await updateRecord(store, original);
            } catch (rollbackError) {
                console.error('Could not roll back a partially skipped planned event:', rollbackError);
            }
        }
        console.error('Failed to skip planned event:', error);
        showToast(`Could not skip the planned event: ${error.message}`, 'error');
    } finally {
        await renderUpcomingWidget();
        if (plannerPendingConfirmation) {
            plannerRenderConfirmationDetails();
            if (plannerPendingConfirmation.occurrences.every(plannerIsOccurrenceDone)) {
                plannerCloseConfirmation();
            }
        }
    }
}

function plannerInit() {
    const monthInput = document.getElementById('planner-month');
    const eventForm = document.getElementById('planner-event-form');
    const eventModal = document.getElementById('planner-event-modal');
    const itemForm = document.getElementById('planner-item-form');
    const itemsContainer = document.getElementById('planner-items');
    const upcomingWidget = document.getElementById('upcoming-widget');
    const confirmationModal = document.getElementById('planned-confirm-modal');
    const eventFrequency = eventForm.elements.frequency;
    const eventType = eventForm.elements.type;
    const itemType = itemForm.elements.type;
    const itemCategory = itemForm.elements.category;
    const endDateLabel = eventForm.querySelector('.planner-end-date-field');
    const startDateLabel = eventForm.querySelector('.planner-start-date-field');
    const monthlyDayLabel = eventForm.querySelector('.planner-monthly-day-field');
    const entryModeButtons = eventForm.querySelectorAll('[data-entry-mode]');
    const savingsAccountSelect = eventForm.elements.savingsAccountId;
    const updateScheduleFields = () => {
        const isOneTime = eventFrequency.value === 'once';
        const isMonthly = eventFrequency.value === 'monthly';
        startDateLabel.hidden = isMonthly;
        eventForm.elements.startDate.required = !isMonthly;
        monthlyDayLabel.hidden = !isMonthly;
        eventForm.elements.monthlyDay.required = isMonthly;
        eventForm.elements.monthlyDay.disabled = !isMonthly;
        endDateLabel.hidden = isOneTime || isMonthly;
        if (isOneTime || isMonthly) eventForm.elements.endDate.value = '';
    };
    eventFrequency.addEventListener('change', updateScheduleFields);
    eventType.addEventListener('change', () => {
        plannerPopulateEventCategories(eventType.value);
        plannerUpdateEventModeFields();
    });
    entryModeButtons.forEach(button => {
        button.addEventListener('click', () => plannerSetEventMode(button.dataset.entryMode));
    });
    savingsAccountSelect.addEventListener('change', plannerUpdateEventModeFields);
    plannerPopulateEventPeople();
    plannerPopulateEventSavingsAccounts();
    plannerPopulateEventCategories(eventType.value);
    plannerUpdateEventModeFields();
    updateScheduleFields();

    document.getElementById('planner-add-event-toggle').addEventListener('click', () => {
        plannerResetEventForm();
        plannerOpenEventModal();
    });
    document.getElementById('planner-event-cancel').addEventListener('click', plannerResetEventForm);
    document.getElementById('planner-event-close').addEventListener('click', plannerResetEventForm);
    eventModal.addEventListener('click', event => {
        if (event.target === eventModal) plannerResetEventForm();
    });
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape' && eventModal.classList.contains('active')) plannerResetEventForm();
        if (event.key === 'Escape' && confirmationModal.classList.contains('active')) plannerCloseConfirmation();
    });
    let upcomingTouchStart = null;
    upcomingWidget?.addEventListener('touchstart', event => {
        upcomingTouchStart = null;
        const target = event.target instanceof Element ? event.target : null;
        const row = target?.closest('.upcoming-item');
        if (!row || target.closest('.upcoming-actions')) return;
        const touch = event.changedTouches[0];
        if (!touch) return;
        upcomingWidget.querySelectorAll('.upcoming-item.is-actions-revealed').forEach(openRow => {
            if (openRow !== row) openRow.classList.remove('is-actions-revealed');
        });
        upcomingTouchStart = { row, x: touch.clientX, y: touch.clientY };
    }, { passive: true });
    upcomingWidget?.addEventListener('touchend', event => {
        if (!upcomingTouchStart) return;
        const touch = event.changedTouches[0];
        if (touch) {
            const deltaX = touch.clientX - upcomingTouchStart.x;
            const deltaY = touch.clientY - upcomingTouchStart.y;
            if (Math.abs(deltaX) > 32 && Math.abs(deltaX) > Math.abs(deltaY)) {
                upcomingTouchStart.row.classList.toggle('is-actions-revealed', deltaX < 0);
            }
        }
        upcomingTouchStart = null;
    }, { passive: true });
    upcomingWidget?.addEventListener('touchcancel', () => {
        upcomingTouchStart = null;
    }, { passive: true });
    upcomingWidget?.addEventListener('click', async event => {
        if (!(event.target instanceof Element)) return;
        const action = event.target.closest('[data-planned-action]');
        if (!action) return;
        action.closest('.upcoming-item')?.classList.remove('is-actions-revealed');
        const date = action.getAttribute('data-date');
        const occurrence = plannerUpcomingOccurrences[Number(action.getAttribute('data-occurrence-index'))];
        if (action.getAttribute('data-planned-action') === 'confirm') {
            plannerOpenConfirmation(date);
        } else if (action.getAttribute('data-planned-action') === 'undo') {
            await plannerUndoUpcoming(date, occurrence);
        } else if (action.getAttribute('data-planned-action') === 'skip') {
            await plannerSkipUpcoming(date, occurrence);
        }
    });
    document.getElementById('planned-confirm-details').addEventListener('click', async event => {
        if (!(event.target instanceof Element) || !plannerPendingConfirmation) return;
        const action = event.target.closest('[data-confirm-occurrence-action]');
        if (!action) return;
        const occurrence = plannerPendingConfirmation.occurrences[
            Number(action.getAttribute('data-occurrence-index'))
        ];
        if (!occurrence) return;
        if (action.getAttribute('data-confirm-occurrence-action') === 'confirm') {
            await plannerConfirmUpcoming(occurrence);
        } else if (action.getAttribute('data-confirm-occurrence-action') === 'skip') {
            await plannerSkipUpcoming(plannerPendingConfirmation.date, occurrence);
        }
    });
    document.getElementById('planned-confirm-cancel').addEventListener('click', plannerCloseConfirmation);
    document.getElementById('planned-confirm-close').addEventListener('click', plannerCloseConfirmation);
    confirmationModal.addEventListener('click', event => {
        if (event.target === confirmationModal) plannerCloseConfirmation();
    });
    document.getElementById('planner-add-item-toggle').addEventListener('click', () => {
        plannerResetItemForm();
        itemForm.hidden = false;
        itemForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        itemForm.elements.name.focus();
    });
    document.getElementById('planner-item-cancel').addEventListener('click', plannerResetItemForm);
    itemType.addEventListener('change', () => plannerPopulateItemCategories(itemType.value));
    itemCategory.addEventListener('change', plannerUpdateItemFormFields);

    monthInput.addEventListener('change', async () => {
        if (!monthInput.value) return;
        plannerSelectedMonth = monthInput.value;
        await renderPlanner();
    });

    eventForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(eventForm);
        const eventName = String(formData.get('title') || '').trim();
        const amount = Number(formData.get('amount'));
        const selectedType = String(formData.get('type'));
        const type = selectedType === 'spending' ? 'expense' : selectedType;
        const frequency = String(formData.get('frequency'));
        const entryMode = String(formData.get('entryMode') || 'transaction');
        const id = formData.get('id');
        const existing = id ? plannerEvents.find(item => String(item.id) === String(id)) : null;
        const monthlyDay = Number(formData.get('monthlyDay'));
        let startDate = String(formData.get('startDate') || '');
        let endDate = String(formData.get('endDate') || '');
        const category = String(formData.get('category') || '').trim();
        const person = String(formData.get('person') || '').trim();
        const selectedBalanceLocation = entryMode === 'savings' ? 'savings' : 'main';
        const savingsAccountValue = entryMode === 'savings'
            ? String(eventForm.elements.savingsAccountId.value || '')
            : '';
        const savingsAccountId = savingsAccountValue ? Number(savingsAccountValue) : null;
        const incomeSource = entryMode === 'savings' && type === 'income'
            ? String(formData.get('incomeSource') || 'current')
            : 'current';
        if (frequency === 'monthly') {
            if (!Number.isInteger(monthlyDay) || monthlyDay < 1 || monthlyDay > 31) {
                showToast('Enter a monthly day from 1 to 31.', 'warning');
                return;
            }
            startDate = existing?.frequency === 'monthly' && plannerIsValidDate(existing.startDate)
                ? existing.startDate
                : plannerNextMonthlyStartDate(monthlyDay);
            endDate = '';
        } else if (frequency === 'once') {
            endDate = '';
        }
        if (!Number.isFinite(amount) || amount <= 0 || !parseDateLocal(startDate).getTime()) {
            showToast('Enter a valid date and an amount greater than zero.', 'warning');
            return;
        }
        if (endDate && (!parseDateLocal(endDate).getTime() || endDate < startDate)) {
            showToast('The end date must be on or after the first date.', 'warning');
            return;
        }
        if (!['income', 'expense'].includes(type) ||
            !['transaction', 'savings'].includes(entryMode) ||
            !['once', 'monthly', 'weekly'].includes(frequency)) {
            showToast('Choose a valid transaction type, entry mode, and repeat schedule.', 'warning');
            return;
        }
        if (entryMode === 'savings' &&
            (!savingsAccountId || !Array.isArray(savingsAccounts) ||
                !savingsAccounts.some(account => Number(account.id) === savingsAccountId))) {
            showToast('Choose a savings account for this planned event.', 'warning');
            return;
        }
        if (entryMode === 'savings' && type === 'income' &&
            !['current', 'external'].includes(incomeSource)) {
            showToast('Choose where this savings income comes from.', 'warning');
            return;
        }
        if (frequency === 'once' && endDate) {
            showToast('A one-time event cannot have an end date.', 'warning');
            return;
        }
        try {
            const record = {
                ...(existing || {}),
                title: eventName || category,
                type,
                entryMode,
                category,
                person,
                balanceLocation: selectedBalanceLocation,
                incomeSource,
                savingsAccountId,
                amount,
                frequency,
                dayOfMonth: frequency === 'monthly' ? monthlyDay : null,
                startDate,
                endDate,
                updatedAt: new Date().toISOString()
            };
            if (id) {
                record.id = Number(id);
                await updateRecord(STORE_PLANNED_EVENTS, record);
                showToast('Planned event updated.', 'success');
            } else {
                record.createdAt = record.updatedAt;
                await add(STORE_PLANNED_EVENTS, record);
                showToast('Planned event added.', 'success');
            }
            plannerResetEventForm();
            await renderPlanner();
        } catch (error) {
            console.error('Failed to save planned event:', error);
            showToast('Could not save the planned event.', 'error');
        }
    });

    itemForm.addEventListener('submit', async event => {
        event.preventDefault();
        const formData = new FormData(itemForm);
        const name = String(formData.get('name') || '').trim();
        const type = String(formData.get('type') || '');
        const frequency = String(formData.get('frequency'));
        const category = String(formData.get('category') || '').trim();
        if ((!name && !category) || !['income', 'spending'].includes(type) || !['weekly', 'monthly', 'as-needed'].includes(frequency)) {
            showToast('Choose income or spending and add a name or category.', 'warning');
            return;
        }

        try {
            const id = formData.get('id');
            const existing = id ? plannerItems.find(item => String(item.id) === String(id)) : null;
            const record = {
                name,
                type,
                frequency,
                category,
                priceHistory: existing && Array.isArray(existing.priceHistory) ? existing.priceHistory : [],
                updatedAt: new Date().toISOString()
            };
            if (id) {
                record.id = Number(id);
                await updateRecord(STORE_TRACKED_ITEMS, record);
                showToast('Tracked item updated.', 'success');
            } else {
                record.createdAt = record.updatedAt;
                await add(STORE_TRACKED_ITEMS, record);
                showToast('Item added to your tracker.', 'success');
            }
            plannerResetItemForm();
            await renderPlanner();
        } catch (error) {
            console.error('Failed to save tracked item:', error);
            showToast('Could not save the tracked item.', 'error');
        }
    });

    itemsContainer.addEventListener('submit', async event => {
        if (!(event.target instanceof Element)) return;
        const form = event.target.closest('.planner-price-form');
        if (!form) return;
        event.preventDefault();
        const item = plannerItems.find(current => String(current.id) === form.getAttribute('data-item-id'));
        const formData = new FormData(form);
        const date = String(formData.get('date'));
        const price = Number(formData.get('price'));
        const notes = String(formData.get('notes') || '').trim();
        if (!item || !date || !Number.isFinite(price) || price <= 0) {
            showToast('Enter a valid date and a price greater than zero.', 'warning');
            return;
        }

        try {
            item.priceHistory = Array.isArray(item.priceHistory) ? item.priceHistory : [];
            item.priceHistory.push({
                id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                date,
                price,
                notes
            });
            item.updatedAt = new Date().toISOString();
            await updateRecord(STORE_TRACKED_ITEMS, item);
            plannerExpandedItems.add(String(item.id));
            showToast('Price added to item history.', 'success');
            await renderPlanner();
        } catch (error) {
            console.error('Failed to save item price:', error);
            showToast('Could not save the item price.', 'error');
        }
    });

    itemsContainer.addEventListener('change', async event => {
        if (!(event.target instanceof Element)) return;
        const rangeSelect = event.target.closest('[data-outlook-range]');
        if (!rangeSelect) return;
        const item = plannerItems.find(current => String(current.id) === rangeSelect.getAttribute('data-outlook-range'));
        const range = rangeSelect.value;
        if (!item || !PLANNER_OUTLOOK_RANGES[range]) return;

        try {
            item.outlookRange = range;
            item.updatedAt = new Date().toISOString();
            await updateRecord(STORE_TRACKED_ITEMS, item);
            await renderPlanner();
        } catch (error) {
            console.error('Failed to save tracker outlook range:', error);
            showToast('Could not save the outlook range.', 'error');
        }
    });

    itemsContainer.addEventListener('click', async event => {
        if (!(event.target instanceof Element)) return;
        const editButton = event.target.closest('[data-edit-item]');
        const deleteButton = event.target.closest('[data-delete-item]');
        const priceDeleteButton = event.target.closest('[data-delete-price]');
        if (editButton) {
            plannerEditItem(editButton.getAttribute('data-edit-item'));
            return;
        }
        if (deleteButton && await showConfirm('Delete this tracked item and its price history?')) {
            try {
                const itemId = deleteButton.getAttribute('data-delete-item');
                await remove(STORE_TRACKED_ITEMS, Number(itemId));
                plannerExpandedItems.delete(String(itemId));
                showToast('Tracked item deleted.', 'success');
                await renderPlanner();
            } catch (error) {
                console.error('Failed to delete tracked item:', error);
                showToast('Could not delete the tracked item.', 'error');
            }
            return;
        }
        if (priceDeleteButton && await showConfirm('Delete this price entry?')) {
            try {
                const item = plannerItems.find(current => String(current.id) === priceDeleteButton.getAttribute('data-item-id'));
                if (!item) return;
                item.priceHistory = (Array.isArray(item.priceHistory) ? item.priceHistory : [])
                    .filter(entry => String(entry.id) !== priceDeleteButton.getAttribute('data-delete-price'));
                item.updatedAt = new Date().toISOString();
                await updateRecord(STORE_TRACKED_ITEMS, item);
                plannerExpandedItems.add(String(item.id));
                showToast('Price entry deleted.', 'success');
                await renderPlanner();
            } catch (error) {
                console.error('Failed to delete item price:', error);
                showToast('Could not delete the price entry.', 'error');
            }
        }
    });
}

document.addEventListener('DOMContentLoaded', plannerInit);
