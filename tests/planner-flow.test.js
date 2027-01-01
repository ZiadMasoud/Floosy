const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

async function run() {
    const savingsTransactions = [];
    const records = [];
    const plannedEvents = [];
    const debts = [];
    const recurringIncomeTemplates = [];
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
        STORE_RECURRING_INCOME: 'recurringIncome',
        STORE_PLANNED_EVENTS: 'plannedEvents',
        STORE_DEBTS: 'debts',
        add: async (storeName, data) => {
            const store = storeName === 'records'
                ? records
                : storeName === 'savingsTransactions'
                    ? savingsTransactions
                    : storeName === 'recurringIncome'
                        ? recurringIncomeTemplates
                    : storeName === 'debts'
                        ? debts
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
                    : storeName === 'recurringIncome'
                        ? recurringIncomeTemplates
                    : storeName === 'debts'
                        ? debts
                        : plannedEvents;
            const existingIndex = store.findIndex(item => item.id === data.id);
            if (existingIndex >= 0) store[existingIndex] = { ...data };
            else store.push({ ...data });
            return data.id;
        },
        getAll: async storeName => storeName === 'plannedEvents'
            ? plannedEvents
            : storeName === 'recurringIncome'
                ? recurringIncomeTemplates
                : storeName === 'records'
                    ? records
                : debts,
        remove: async () => {},
        showConfirm: async () => true,
        showToast() {},
        refreshData: async () => {},
        renderPlanner: async () => {},
        renderUpcomingWidget: async () => {}
    });
    const plannerPath = path.resolve(__dirname, '..', 'js', 'planner.js');
    const source = fs.readFileSync(plannerPath, 'utf8') +
        '\nglobalThis.plannerTestApi = { plannerCreateConfirmedOccurrence, plannerGetOccurrences, plannerGetMonthOccurrences, plannerGetUpcomingOccurrences, plannerGetUpcomingWidgetRange, plannerNextMonthlyStartDate, plannerGetMainBalanceType, plannerGetTotals, plannerSkipUpcoming, plannerUndoUpcoming, setUpcoming: value => plannerUpcomingOccurrences = value, setExpectedIncome: (records, templates) => { plannerRecords = records; plannerRecurringIncomeTemplates = templates; } };';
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
    assert.equal(context.formatDateLocal(widgetRange.end), '2026-12-04');
    assert.deepEqual(
        Array.from(
            context.plannerTestApi.plannerGetUpcomingOccurrences(
                [
                    { startDate: '2026-12-01', frequency: 'once' },
                    { startDate: '2026-12-04', frequency: 'once' },
                    { startDate: '2026-12-05', frequency: 'once' }
                ],
                widgetRange.start,
                widgetRange.end
            ),
            occurrence => occurrence.date
        ),
        ['2026-12-01', '2026-12-04']
    );
    context.plannerTestApi.setExpectedIncome(
        [{
            id: 101,
            type: 'income',
            date: '2027-01-15',
            isProjected: true,
            projectedSource: 'Expected paycheck',
            amount: 500,
            category: 'Salary',
            person: 'Alex'
        }],
        [{
            id: 102,
            source: 'Monthly contract',
            dayOfMonth: 31,
            amount: 250,
            category: 'Freelance',
            person: 'Sam'
        }]
    );
    const expectedIncomeOccurrences = context.plannerTestApi.plannerGetMonthOccurrences(
        [],
        2027,
        1
    );
    assert.deepEqual(
        Array.from(expectedIncomeOccurrences, occurrence => [
            occurrence.date,
            occurrence.event.title,
            occurrence.event.category,
            occurrence.event.person,
            occurrence.event.isExpectedIncomeProjection
        ]),
        [
            ['2027-01-15', 'Expected paycheck', 'Salary', 'Alex', true],
            ['2027-01-31', 'Monthly contract', 'Freelance', 'Sam', true]
        ]
    );
    const expectedIncomeIncludingSkipped = context.plannerTestApi.plannerGetMonthOccurrences(
        [],
        2027,
        1,
        true
    );
    assert.deepEqual(
        Array.from(expectedIncomeIncludingSkipped, occurrence => occurrence.date),
        ['2027-01-15', '2027-01-31']
    );
    context.plannerTestApi.setExpectedIncome(
        [{
            id: 107,
            type: 'income',
            date: '2027-01-15',
            expectedDate: '2027-01-31',
            fromRecurringTemplate: 102
        }],
        [{
            id: 102,
            source: 'Monthly contract',
            dayOfMonth: 31,
            amount: 250
        }]
    );
    assert.equal(
        context.plannerTestApi.plannerGetMonthOccurrences([], 2027, 1).length,
        0
    );
    const skippedOneTimeIncome = {
        id: 105,
        type: 'income',
        date: '2027-01-03',
        isProjected: true,
        projectedSource: 'One-time expected',
        amount: 125
    };
    const skippedRecurringTemplate = {
        id: 106,
        source: 'Monthly expected',
        dayOfMonth: 4,
        amount: 225
    };
    records.push(skippedOneTimeIncome);
    recurringIncomeTemplates.push(skippedRecurringTemplate);
    context.plannerTestApi.setExpectedIncome(
        [skippedOneTimeIncome],
        [skippedRecurringTemplate]
    );
    const expectedIncomeToSkip = context.plannerTestApi.plannerGetUpcomingOccurrences(
        [],
        new Date(2027, 0, 1),
        new Date(2027, 0, 4),
        true
    );
    context.plannerTestApi.setUpcoming(expectedIncomeToSkip);
    await context.plannerTestApi.plannerSkipUpcoming('2027-01-03', expectedIncomeToSkip[0]);
    assert.equal(records.find(record => record.id === 105).skipped, true);
    context.plannerTestApi.setExpectedIncome(
        records.filter(record => record.isProjected),
        recurringIncomeTemplates
    );
    const skippedIncomeVisible = context.plannerTestApi.plannerGetUpcomingOccurrences(
        [],
        new Date(2027, 0, 1),
        new Date(2027, 0, 4),
        true
    );
    assert.deepEqual(
        Array.from(skippedIncomeVisible, occurrence => [occurrence.date, occurrence.isSkipped]),
        [['2027-01-03', true], ['2027-01-04', false]]
    );
    await context.plannerTestApi.plannerUndoUpcoming('2027-01-03', expectedIncomeToSkip[0]);
    assert.equal(records.find(record => record.id === 105).skipped, false);
    await context.plannerTestApi.plannerSkipUpcoming('2027-01-04', expectedIncomeToSkip[1]);
    assert.equal(recurringIncomeTemplates[0].ignoredOccurrences[0], '2027-01');
    context.plannerTestApi.setExpectedIncome(
        records.filter(record => record.isProjected),
        recurringIncomeTemplates
    );
    const skippedRecurringVisible = context.plannerTestApi.plannerGetUpcomingOccurrences(
        [],
        new Date(2027, 0, 1),
        new Date(2027, 0, 4),
        true
    );
    assert.deepEqual(
        Array.from(skippedRecurringVisible, occurrence => [occurrence.date, occurrence.isSkipped]),
        [['2027-01-03', false], ['2027-01-04', true]]
    );
    await context.plannerTestApi.plannerUndoUpcoming('2027-01-04', expectedIncomeToSkip[1]);
    assert.equal(recurringIncomeTemplates[0].ignoredOccurrences.length, 0);
    context.plannerTestApi.setExpectedIncome(
        [{
            id: 101,
            type: 'income',
            date: '2027-01-15',
            isProjected: true,
            projectedSource: 'Expected paycheck',
            amount: 500,
            category: 'Salary',
            person: 'Alex'
        }],
        [{
            id: 102,
            source: 'Monthly contract',
            dayOfMonth: 31,
            amount: 250,
            category: 'Freelance',
            person: 'Sam'
        }]
    );
    assert.equal(
        context.plannerTestApi.plannerGetTotals(expectedIncomeOccurrences).income,
        750
    );
    assert.deepEqual(
        Array.from(
            context.plannerTestApi.plannerGetUpcomingOccurrences(
                [],
                new Date(2027, 0, 1),
                new Date(2027, 0, 31)
            ),
            occurrence => occurrence.date
        ),
        ['2027-01-15', '2027-01-31']
    );
    context.plannerTestApi.setExpectedIncome(
        [{
            id: 103,
            type: 'income',
            date: '2027-01-03',
            isProjected: true,
            projectedSource: 'Upcoming paycheck',
            amount: 500
        }],
        [{
            id: 104,
            source: 'Upcoming contract',
            dayOfMonth: 2,
            amount: 250
        }]
    );
    const expectedIncomeWidgetRange = context.plannerTestApi.plannerGetUpcomingWidgetRange(
        new Date(2027, 0, 1, 15)
    );
    assert.deepEqual(
        Array.from(context.plannerTestApi.plannerGetUpcomingOccurrences(
            [],
            expectedIncomeWidgetRange.start,
            expectedIncomeWidgetRange.end
        ), occurrence => occurrence.date),
        ['2027-01-02', '2027-01-03']
    );
    const eventToSkip = {
        id: 77,
        frequency: 'weekly',
        startDate: '2026-12-01'
    };
    plannedEvents.push({ ...eventToSkip });
    const skippedOccurrence = { date: '2026-12-08', event: eventToSkip };
    context.plannerTestApi.setUpcoming([skippedOccurrence]);
    await context.plannerTestApi.plannerSkipUpcoming('2026-12-08');
    assert.equal(
        plannedEvents.find(event => event.id === eventToSkip.id).skippedOccurrences['2026-12-08'],
        true
    );
    await context.plannerTestApi.plannerUndoUpcoming('2026-12-08', skippedOccurrence);
    assert.equal(
        plannedEvents.find(event => event.id === eventToSkip.id).skippedOccurrences['2026-12-08'],
        undefined
    );
    assert.equal(skippedOccurrence.isSkipped, false);

    const debtToSkip = {
        id: 88,
        skippedPlannedOccurrences: {},
        purpose: 'Test debt'
    };
    debts.push(debtToSkip);
    const skippedDebtOccurrence = {
        date: '2026-12-09',
        event: { id: 'debt-88-1', debtId: debtToSkip.id, isDebtProjection: true }
    };
    context.plannerTestApi.setUpcoming([skippedDebtOccurrence]);
    await context.plannerTestApi.plannerSkipUpcoming('2026-12-09');
    assert.equal(debts[0].skippedPlannedOccurrences['2026-12-09'], true);
    await context.plannerTestApi.plannerUndoUpcoming('2026-12-09', skippedDebtOccurrence);
    assert.equal(debts[0].skippedPlannedOccurrences['2026-12-09'], undefined);
    assert.equal(skippedDebtOccurrence.isSkipped, false);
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
    console.log('PASS Undo restores a skipped planned event');
    console.log('PASS Undo restores a skipped debt occurrence');
    console.log('PASS Widget range includes today and the following three days');
    console.log('PASS Skipped occurrences remain available to the widget');
    console.log('PASS One-time and recurring expected income appear in planned cashflow and the widget range');
    console.log('PASS Expected income Skip and Undo update their stored occurrence');
}

run().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
