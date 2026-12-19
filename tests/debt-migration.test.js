const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { indexedDB, IDBKeyRange, crypto } = require('fake-indexeddb');

global.indexedDB = indexedDB;
global.IDBKeyRange = IDBKeyRange;

let testDatabaseSequence = 0;
const dbPath = path.resolve(__dirname, '..', 'js', 'db.js');

function openSeedDatabase(dbName, version, seed) {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(dbName, version);
        request.onupgradeneeded = () => {
            const database = request.result;
            const accounts = database.objectStoreNames.contains('savingsAccounts')
                ? request.transaction.objectStore('savingsAccounts')
                : database.createObjectStore('savingsAccounts', { keyPath: 'id', autoIncrement: true });
            const debts = database.objectStoreNames.contains('debts')
                ? request.transaction.objectStore('debts')
                : database.createObjectStore('debts', { keyPath: 'id', autoIncrement: true });

            database.objectStoreNames.contains('records') ||
                database.createObjectStore('records', { keyPath: 'id', autoIncrement: true });

            seed(accounts, debts);
        };
        request.onsuccess = () => {
            request.result.close();
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

async function migrate(version, seed) {
    testDatabaseSequence += 1;
    const dbName = `HouseSpendingDB-DebtMigrationTest-${testDatabaseSequence}`;
    await openSeedDatabase(dbName, version, seed);
    const context = vm.createContext({
        console,
        indexedDB,
        IDBKeyRange,
        crypto,
        Date,
        Number,
        Math,
        Object,
        Array,
        String,
        setTimeout,
        clearTimeout
    });
    const dbSource = fs.readFileSync(dbPath, 'utf8')
        .replace("const DB_NAME = 'HouseSpendingDB';", `const DB_NAME = '${dbName}';`);
    vm.runInContext(
        dbSource + '\nglobalThis.migrationTestApi = { initDB, getAll, debtBackfillRecord, STORE_DEBTS };',
        context
    );
    await context.migrationTestApi.initDB();
    return context.migrationTestApi.getAll(context.migrationTestApi.STORE_DEBTS);
}

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

async function run() {
    const debts = await migrate(11, (accounts, debts) => {
        accounts.add({ name: 'Salary', displayOrder: 0 });
        debts.add({
            name: 'Phone',
            type: 'installment',
            originalAmount: 500,
            monthlyPayment: 100,
            startDate: '2024-01-15',
            dueDay: 20,
            source: 'salary',
            interestType: 'reducing',
            payments: [
                { date: '2024-02-15', amount: 100, principalPaid: -25, interestAmount: 25, balanceBeforePayment: 500 },
                { date: '2024-02-30', amount: 40, interestAmount: 4, balanceBeforePayment: 400 },
                { date: '2024-01-15', amount: 100, principalPaid: 75, interestAmount: 10, balanceBeforePayment: 575 }
            ]
        });
        debts.add({
            name: 'No payments',
            type: 'loan',
            originalAmount: 1000,
            monthlyPayment: 100,
            startDate: '2024-01-01',
            source: '',
            interestType: 'none',
            payments: []
        });
    });

    const phone = debts.find(debt => debt.name === 'Phone');
    const noPayments = debts.find(debt => debt.name === 'No payments');
    const negativePayment = phone.payments.find(payment => payment.legacyPrincipalPaid !== undefined);
    assert(phone.accountId !== null, 'case-different source name should map to a savings account');
    assert(phone.kind === 'installment', 'legacy kind should default to installment');
    assert(phone.firstPaymentDate === '2024-01-20',
        'legacy first payment should follow the due day on or after start date');
    assert(phone.termMonths === null, 'legacy termMonths should be null');
    assert(phone.totalPrice === null, 'legacy totalPrice should be null');
    assert(phone.status === 'active', 'legacy status should be active');
    assert(noPayments.status === 'active', 'debt with no payments should be active');
    assert(noPayments.payments.length === 0, 'debt with no payments should keep empty history');
    assert(negativePayment.principalPaid === 0, 'negative principalPaid should become zero');
    assert(negativePayment.legacyPrincipalPaid === -25, 'negative principalPaid should be retained');
    assert(negativePayment.interestAmount === 25, 'interestAmount should remain unchanged');
    assert(negativePayment.balanceBeforePayment === 500, 'balanceBeforePayment should remain unchanged');
    assert(phone.payments.find(payment => payment.date === '2024-02-30').installmentNumber === 3,
        'invalid date payment should be ordered last');

    const noAccountsDebts = await migrate(11, (accounts, debts) => {
        debts.add({
            name: 'No account',
            type: 'personal',
            originalAmount: 100,
            monthlyPayment: 10,
            startDate: '2024-01-01',
            source: 'Missing account',
            payments: []
        });
    });
    assert(noAccountsDebts[0].accountId === null, 'missing savings accounts should leave accountId null');
    assert(noAccountsDebts[0].settlement === 'loan', 'personal legacy type should map to loan');

    const typeMappingDebts = await migrate(11, (accounts, debts) => {
        ['installment', 'loan', 'credit card', 'personal'].forEach((type, index) => {
            debts.add({ name: `type-${index}`, type, originalAmount: 100, monthlyPayment: 10, startDate: '2024-01-01', payments: [] });
        });
    });
    const mapping = Object.fromEntries(typeMappingDebts.map(debt => [debt.type, debt.settlement]));
    assert(mapping.installment === 'pay_as_you_go', 'installment should map to pay_as_you_go');
    assert(mapping.loan === 'loan', 'loan should map to loan');
    assert(mapping['credit card'] === 'credit_card', 'credit card should map to credit_card');
    assert(mapping.personal === 'loan', 'personal should map to loan');

    const v10Debts = await migrate(10, (accounts, debts) => {
        debts.add({
            name: 'Upgraded from 10',
            type: 'loan',
            originalAmount: 200,
            monthlyPayment: 20,
            startDate: '2024-01-01',
            payments: [{ date: '2024-02-01', amount: 20 }]
        });
    });
    assert(v10Debts[0].termMonths === null, 'upgrade from v10 should backfill termMonths');
    assert(v10Debts[0].payments[0].principalPaid === 20, 'v10 missing principal should fallback to amount');
    assert(v10Debts[0].payments[0].loggedTransactionId === null, 'v10 payment should default loggedTransactionId');

    console.log('Debt migration tests passed.');
}

// run().catch(error => {
//     console.error(error);
//     process.exit(1);
// });

function loadDebtScheduleApi() {
    const debtsPath = path.resolve(__dirname, '..', 'js', 'debts.js');
    const context = vm.createContext({
        console,
        document: { addEventListener() {} },
        formatCurrency: amount => String(amount),
        Date,
        Math,
        Number,
        Object,
        Array,
        String
    });
    const source = fs.readFileSync(debtsPath, 'utf8') +
        '\nglobalThis.scheduleTestApi = {' +
        'debtAddMonths, debtDateKey, debtGetPaymentCountForTerm, debtScheduleFromEndDate, ' +
        'debtGetLastPaymentDate, debtGetNextPaymentDate' +
        '};';
    vm.runInContext(source, context, { filename: debtsPath });
    vm.runInContext('globalThis.scheduleTestApi.debtGetState = debtGetState;', context);
    return context.scheduleTestApi;
}

function loadDebtSaveValidationApi() {
    const values = {
        'debts-id': { value: '' },
        'debts-kind': { value: 'installment' },
        'debts-provider': { value: '' },
        'debts-provider-other': { value: '' },
        'debts-purpose': { value: 'Laptop' },
        'debts-installment-amount': { value: '100' },
        'debts-frequency-months': { value: '1' },
        'debts-start-date-new': { value: '2026-01-31' },
        'debts-down-payment': { value: '0' },
        'debts-total-price': { value: '' },
        'debts-category': { value: '' },
        'debts-account': { value: '' },
        'debts-settlement': { value: 'loan' },
        'debts-interest-type-new': { value: 'reducing' },
        'debts-rate-new': { value: '5' },
        'debts-reminder-enabled': { checked: false },
        'debts-notes-new': { value: '' }
    };
    const toasts = [];
    const context = vm.createContext({
        console,
        document: {
            addEventListener() {},
            getElementById: id => values[id] || null,
            querySelector: () => null,
            querySelectorAll: () => []
        },
        formatCurrency: amount => String(amount),
        showToast: message => toasts.push(message),
        Date,
        Math,
        Number,
        Object,
        Array,
        String
    });
    const debtsPath = path.resolve(__dirname, '..', 'js', 'debts.js');
    vm.runInContext(fs.readFileSync(debtsPath, 'utf8'), context, { filename: debtsPath });
    return { save: context.debtSave, toasts };
}

async function runNamedTests() {
    const schedule = loadDebtScheduleApi();
    const debtValidation = loadDebtSaveValidationApi();
    const tests = [
        {
            name: 'Legacy v11 debt migration preserves payment metadata',
            run: async () => {
                const debts = await migrate(11, (accounts, debts) => {
                    accounts.add({ name: 'Salary', displayOrder: 0 });
                    debts.add({
                        name: 'Phone',
                        type: 'installment',
                        originalAmount: 500,
                        monthlyPayment: 100,
                        startDate: '2024-01-15',
                        dueDay: 20,
                        source: 'salary',
                        interestType: 'reducing',
                        payments: [
                            { date: '2024-02-15', amount: 100, principalPaid: -25, interestAmount: 25, balanceBeforePayment: 500 },
                            { date: '2024-02-30', amount: 40, interestAmount: 4, balanceBeforePayment: 400 },
                            { date: '2024-01-15', amount: 100, principalPaid: 75, interestAmount: 10, balanceBeforePayment: 575 }
                        ]
                    });
                    debts.add({
                        name: 'No payments',
                        type: 'loan',
                        originalAmount: 1000,
                        monthlyPayment: 100,
                        startDate: '2024-01-01',
                        source: '',
                        interestType: 'none',
                        payments: []
                    });
                });
                const phone = debts.find(debt => debt.name === 'Phone');
                const noPayments = debts.find(debt => debt.name === 'No payments');
                const negativePayment = phone.payments.find(payment => payment.legacyPrincipalPaid !== undefined);
                assert(phone.accountId !== null, 'case-different source should map to an account');
                assert(phone.kind === 'installment', 'legacy kind should default to installment');
                assert(phone.firstPaymentDate === '2024-01-20',
                    'legacy first payment should follow the due day on or after start date');
                assert(phone.termMonths === null && phone.totalPrice === null, 'legacy term and price should remain null');
                assert(negativePayment.principalPaid === 0 && negativePayment.legacyPrincipalPaid === -25,
                    'negative principal should be retained and normalized');
                assert(negativePayment.interestAmount === 25 && negativePayment.balanceBeforePayment === 500,
                    'interest and pre-payment balance should be preserved');
                assert(phone.payments.find(payment => payment.date === '2024-02-30').installmentNumber === 3,
                    'invalid date should sort last');
                assert(noPayments.status === 'active' && noPayments.payments.length === 0,
                    'debt without payments should remain active and empty');
            }
        },
        {
            name: 'Missing accounts and legacy settlement mapping',
            run: async () => {
                const debts = await migrate(11, (accounts, debtStore) => {
                    ['installment', 'loan', 'credit card', 'personal'].forEach((type, index) => {
                        debtStore.add({
                            name: `type-${index}`,
                            type,
                            source: 'Missing account',
                            originalAmount: 100,
                            monthlyPayment: 10,
                            startDate: '2024-01-01',
                            payments: []
                        });
                    });
                });
                const mapping = Object.fromEntries(debts.map(debt => [debt.type, debt.settlement]));
                assert(debts.every(debt => debt.accountId === null), 'missing savings accounts should map to null');
                assert(mapping.installment === 'pay_as_you_go' && mapping.loan === 'loan' &&
                    mapping['credit card'] === 'credit_card' && mapping.personal === 'loan',
                'legacy types should map to their settlement values');
            }
        },
        {
            name: 'Version 10 upgrade backfills payment fields',
            run: async () => {
                const debts = await migrate(10, (accounts, debtStore) => {
                    debtStore.add({
                        name: 'Upgraded from 10',
                        type: 'loan',
                        originalAmount: 200,
                        monthlyPayment: 20,
                        startDate: '2024-01-01',
                        payments: [{ date: '2024-02-01', amount: 20 }]
                    });
                });
                assert(debts[0].termMonths === null, 'version 10 term should default to null');
                assert(debts[0].payments[0].principalPaid === 20, 'missing principal should use payment amount');
                assert(debts[0].payments[0].loggedTransactionId === null,
                    'logged transaction should default to null');
            }
        },
        {
            name: 'Frequency 2 and term 12 produce six payments and the correct last date',
            run: async () => {
                const debt = {
                    firstPaymentDate: '2026-01-31',
                    termMonths: 12,
                    frequencyMonths: 2
                };
                assert(schedule.debtGetPaymentCountForTerm(12, 2) === 6, 'payment count should be six');
                assert(schedule.debtDateKey(schedule.debtGetLastPaymentDate(debt)) === '2026-11-30',
                    'last payment should be clamped to November 30');
            }
        },
        {
            name: 'Non-divisible term is rejected',
            run: async () => {
                assert(schedule.debtGetPaymentCountForTerm(11, 2) === null,
                    'term 11 cannot be divided by frequency 2');
            }
        },
        {
            name: 'Entered end date snaps to the last scheduled payment',
            run: async () => {
                const result = schedule.debtScheduleFromEndDate('2026-01-31', '2026-06-15', 2);
                assert(result.termMonths === 6 && result.totalPayments === 3,
                    'end date should produce three payments over six months');
                assert(result.endDate === '2026-05-31', 'end date should snap to May 31');
            }
        },
        {
            name: 'Month addition clamps January 31 to February end',
            run: async () => {
                const result = schedule.debtAddMonths(new Date(2026, 0, 31), 1);
                assert(schedule.debtDateKey(result) === '2026-02-28',
                    'January 31 plus one month should be February 28');
            }
        },
        {
            name: 'No next payment after the scheduled payment count',
            run: async () => {
                const debt = {
                    status: 'active',
                    kind: 'installment',
                    originalAmount: 1000,
                    monthlyPayment: 100,
                    firstPaymentDate: '2026-01-31',
                    termMonths: 12,
                    frequencyMonths: 2,
                    payments: Array.from({ length: 6 }, (_, index) => ({
                        id: `payment-${index + 1}`,
                        date: '2026-01-31',
                        amount: 100,
                        principalPaid: 0
                    }))
                };
                assert(schedule.debtGetNextPaymentDate(debt) === null,
                    'six recorded cycles should exhaust a six-payment schedule');
            }
        },
        {
            name: 'Completed debt reports zero remaining balance',
            run: async () => {
                const state = schedule.debtGetState({
                    status: 'completed',
                    kind: 'installment',
                    originalAmount: 1200,
                    monthlyPayment: 100,
                    termMonths: 12,
                    frequencyMonths: 1,
                    payments: [{ amount: 100, principalPaid: 100 }]
                });
                assert(state.balance === 0, 'completed debt balance should be zero');
            }
        },
        {
            name: 'Reducing interest without total price is rejected',
            run: async () => {
                await debtValidation.save({ preventDefault() {} });
                assert(debtValidation.toasts.some(message =>
                    message.includes('Total price is required')),
                'reducing interest should require total price');
            }
        }
    ];

    let passed = 0;
    let failed = 0;
    for (const test of tests) {
        try {
            await test.run();
            passed += 1;
            console.log(`PASS ${test.name}`);
        } catch (error) {
            failed += 1;
            console.error(`FAIL ${test.name}: ${error.message}`);
        }
    }
    console.log(`${passed} passed, ${failed} failed`);
    if (failed) process.exitCode = 1;
}

runNamedTests().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
