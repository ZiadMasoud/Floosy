const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function run() {
    const savingsTransactions = [];
    const records = [];
    const plannedEvents = [];
    const debts = [];
    let nextId = 1;
    const context = vm.createContext({
        console,
        Date,
        Math,
        Number,
        Object,
        Array,
        String,
        parseDateLocal: value => {
            const [year, month, day] = value.split('-').map(Number);
            return new Date(year, month - 1, day);
        },
        formatDateLocal: date =>
            `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
        document: { addEventListener() {}, getElementById: () => null },
        debtNormalize: debt => debt,
        savingsAccounts: [{ id: 7, name: 'Test savings' }],
        STORE_RECORDS: 'records',
        STORE_SAVINGS_TRANSACTIONS: 'savingsTransactions',
        STORE_PLANNED_EVENTS: 'plannedEvents',
        STORE_DEBTS: 'debts',
        add: async (storeName, data) => {
            const store = storeName === 'records'
                ? records
                : storeName === 'savingsTransactions'
                    ? savingsTransactions
                    : plannedEvents;
            const id = nextId++;
            store.push({ ...data, id });
            return id;
        },
        updateRecord: async (storeName, data) => {
            const store = storeName === 'records'
                ? records
                : storeName === 'savingsTransactions'
                    ? savingsTransactions
                    : plannedEvents;
            const existingIndex = store.findIndex(item => item.id === data.id);
            if (existingIndex >= 0) store[existingIndex] = { ...data };
            else store.push({ ...data });
            return data.id;
        },
        getAll: async storeName => storeName === 'plannedEvents' ? plannedEvents : debts,
        remove: async () => {},
        showConfirm: async () => true,
        showToast() {},
        refreshData: async () => {},
        renderPlanner: async () => {},
        renderUpcomingWidget: async () => {}
    });
    const plannerPath = path.resolve(__dirname, '..', 'js', 'planner.js');
    const source = fs.readFileSync(plannerPath, 'utf8') +
        '\nglobalThis.plannerTestApi = { plannerCreateConfirmedOccurrence, plannerGetOccurrences, plannerGetUpcomingOccurrences, plannerGetUpcomingWidgetRange, plannerNextMonthlyStartDate, plannerGetMainBalanceType, plannerGetTotals, plannerSkipUpcoming, setUpcoming: value => plannerUpcomingOccurrences = value };';
    vm.runInContext(source, context, { filename: plannerPath });
    const { plannerCreateConfirmedOccurrence } = context.plannerTestApi;

    const internalIncome = await plannerCreateConfirmedOccurrence({
        event: {
            id: 1,
            type: 'income',
            entryMode: 'savings',
            balanceLocation: 'savings',
            savingsAccountId: 7,
            incomeSource: 'current',
            amount: 25,
            title: 'Internal income',
            category: 'Income category'
        }
    }, '2026-12-20');
    assert.equal(savingsTransactions[0].type, 'deposit');
    assert.equal(savingsTransactions[0].accountId, 7);
    assert.equal(savingsTransactions[0].category, 'Income category');
    assert.equal(records[0].type, 'spending');
    assert.equal(records[0].isSavingsTransfer, true);
    assert.equal(savingsTransactions[0].linkedRecordId, records[0].id);
    assert.equal(internalIncome.recordId, records[0].id);

    await plannerCreateConfirmedOccurrence({
        event: {
            id: 2,
            type: 'income',
            entryMode: 'savings',
            balanceLocation: 'savings',
            savingsAccountId: 7,
            incomeSource: 'external',
            amount: 30,
            title: 'External income'
        }
    }, '2026-12-20');
    assert.equal(savingsTransactions[1].type, 'deposit');
    assert.equal(records.length, 1);

    await plannerCreateConfirmedOccurrence({
        event: {
            id: 3,
            type: 'expense',
            entryMode: 'transaction',
            balanceLocation: 'main',
            savingsAccountId: null,
            amount: 10,
            title: 'Main balance spending'
        }
    }, '2026-12-20');
    assert.equal(records[1].type, 'spending');
    assert.equal(records[1].savingsAccountId, null);

    await assert.rejects(
        plannerCreateConfirmedOccurrence({
            event: {
                id: 4,
                type: 'income',
                balanceLocation: 'savings',
                savingsAccountId: null,
                amount: 10,
                title: 'Missing destination'
            }
        }, '2026-12-20'),
        /Choose a savings account/
    );

    await plannerCreateConfirmedOccurrence({
        event: {
            id: 5,
            type: 'savings',
            savingsAccountId: 7,
            amount: 15,
            title: 'Legacy savings event'
        }
    }, '2026-12-20');
    assert.equal(savingsTransactions[2].type, 'deposit');
    assert.equal(records.length, 2);

    const monthlyEvent = {
        startDate: '2027-01-31',
        dayOfMonth: 31,
        frequency: 'monthly'
    };
    assert.equal(
        context.plannerTestApi.plannerGetOccurrences(monthlyEvent, 2027, 2)[0].date,
        '2027-02-28'
    );
    assert.equal(
        context.plannerTestApi.plannerGetOccurrences(monthlyEvent, 2027, 3)[0].date,
        '2027-03-31'
    );
    assert.equal(
        context.plannerTestApi.plannerNextMonthlyStartDate(12, new Date(2027, 1, 13)),
        '2027-03-12'
    );
    const skippedWeeklyEvent = {
        startDate: '2026-12-01',
        frequency: 'weekly',
        skippedOccurrences: { '2026-12-08': true }
    };
    const upcomingDates = Array.from(
        context.plannerTestApi.plannerGetUpcomingOccurrences(
            [skippedWeeklyEvent],
            new Date(2026, 11, 1),
            new Date(2026, 11, 31)
        ),
        occurrence => occurrence.date
    );
    assert.deepEqual(upcomingDates, [
        '2026-12-01',
        '2026-12-15',
        '2026-12-22',
        '2026-12-29'
    ]);
    const upcomingWithSkipped = Array.from(
        context.plannerTestApi.plannerGetUpcomingOccurrences(
            [skippedWeeklyEvent],
            new Date(2026, 11, 1),
            new Date(2026, 11, 31),
            true
        ),
        occurrence => [occurrence.date, occurrence.isSkipped]
    );
    assert.deepEqual(upcomingWithSkipped, [
        ['2026-12-01', false],
        ['2026-12-08', true],
        ['2026-12-15', false],
        ['2026-12-22', false],
        ['2026-12-29', false]
    ]);
    const widgetRange = context.plannerTestApi.plannerGetUpcomingWidgetRange(new Date(2026, 11, 1, 15));
    assert.equal(context.formatDateLocal(widgetRange.start), '2026-12-01');
    assert.equal(context.formatDateLocal(widgetRange.end), '2026-12-03');
    const eventToSkip = {
        id: 77,
        frequency: 'weekly',
        startDate: '2026-12-01'
    };
    plannedEvents.push({ ...eventToSkip });
    context.plannerTestApi.setUpcoming([{ date: '2026-12-08', event: eventToSkip }]);
    await context.plannerTestApi.plannerSkipUpcoming('2026-12-08');
    assert.equal(
        plannedEvents.find(event => event.id === eventToSkip.id).skippedOccurrences['2026-12-08'],
        true
    );
    const balanceTotals = context.plannerTestApi.plannerGetTotals([
        { event: { entryMode: 'savings', type: 'income', incomeSource: 'current', amount: 200 } },
        { event: { entryMode: 'savings', type: 'income', incomeSource: 'external', amount: 50 } },
        { event: { entryMode: 'savings', type: 'expense', amount: 15 } },
        { event: { entryMode: 'transaction', type: 'income', amount: 100 } },
        { event: { entryMode: 'transaction', type: 'expense', amount: 10 } }
    ]);
    assert.equal(balanceTotals.income, 100);
    assert.equal(balanceTotals.expenses, 210);
    assert.equal(balanceTotals.remaining, -110);

    console.log('PASS Planned events follow main and savings-account transaction behavior');
    console.log('PASS Outside events require a valid savings account');
    console.log('PASS Legacy savings events continue to record as deposits');
    console.log('PASS Monthly schedules accept days 1-31 and clamp short months');
    console.log('PASS Savings-mode planned deposits affect the main balance only when funded by it');
    console.log('PASS Skipping a recurring occurrence leaves later dates scheduled');
    console.log('PASS Skipping a planned event stores the skipped occurrence');
    console.log('PASS Widget range includes only today and the following two days');
    console.log('PASS Skipped occurrences remain available to the widget');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
