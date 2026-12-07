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

run().catch(error => {
    console.error(error);
    process.exit(1);
});
