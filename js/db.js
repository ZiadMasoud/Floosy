const DB_NAME = 'HouseSpendingDB';
const DB_VERSION = 12; // adds planning and item price tracking stores; adds installments and subscription debt fields
const STORE_RECORDS = 'records';
const STORE_CATEGORIES = 'categories';
const STORE_PEOPLE = 'people';

// new stores for savings feature
const STORE_SAVINGS_ACCOUNTS = 'savingsAccounts';
const STORE_SAVINGS_TRANSACTIONS = 'savingsTransactions';

// new store for budget limits
const STORE_BUDGET_LIMITS = 'budgetLimits';

// new store for monthly balance carry-over settings
const STORE_MONTHLY_BALANCE_SETTINGS = 'monthlyBalanceSettings';

// new store for recurring income templates
const STORE_RECURRING_INCOME = 'recurringIncome';

// Planner stores are independent from actual transaction records.
const STORE_PLANNED_EVENTS = 'plannedEvents';
const STORE_TRACKED_ITEMS = 'trackedItems';

// application metadata store
const STORE_APP_META = 'appMeta';
const STORE_DEBTS = 'debts';

const DEFAULT_CATEGORIES = [
    { name: 'Rent/Mortgage', type: 'spending' },
    { name: 'Groceries', type: 'spending' },
    { name: 'Utilities', type: 'spending' },
    { name: 'Transport', type: 'spending' },
    { name: 'Entertainment', type: 'spending' },
    { name: 'Salary', type: 'income' },
    { name: 'Freelance', type: 'income' },
    { name: 'Investment', type: 'income' },
    { name: 'Debt Repayment', type: 'spending', color: '#355872', icon: 'fa-credit-card' }
];

let db;

function debtRoundCents(value) {
    const amount = Number(value);
    if (!Number.isFinite(amount)) return 0;
    return Math.round((amount + Number.EPSILON) * 100) / 100;
}

function debtValidDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year &&
        date.getMonth() === month - 1 &&
        date.getDate() === day;
}

function debtFirstDateOnDueDay(startDate, dueDay) {
    const dayOfMonth = Number(dueDay);
    if (!debtValidDate(startDate) ||
        !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
        return startDate;
    }
    const [year, month, startDay] = startDate.split('-').map(Number);
    const start = new Date(year, month - 1, startDay);
    const dateForMonth = (monthStart, targetDay) => {
        const lastDay = new Date(
            monthStart.getFullYear(),
            monthStart.getMonth() + 1,
            0
        ).getDate();
        return new Date(
            monthStart.getFullYear(),
            monthStart.getMonth(),
            Math.min(targetDay, lastDay)
        );
    };
    let result = dateForMonth(new Date(year, month - 1, 1), dayOfMonth);
    if (result < start) {
        const nextMonth = new Date(year, month, 1);
        result = dateForMonth(nextMonth, dayOfMonth);
    }
    return `${result.getFullYear()}-${String(result.getMonth() + 1).padStart(2, '0')}-${String(result.getDate()).padStart(2, '0')}`;
}

function debtCreateUuid() {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return `payment-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function debtBackfillPayment(payment, installmentNumber) {
    const amount = debtRoundCents(payment?.amount);
    const hasPrincipalPaid = Object.prototype.hasOwnProperty.call(payment || {}, 'principalPaid');
    const hasNegativePrincipalPaid = hasPrincipalPaid &&
        payment.principalPaid !== null &&
        payment.principalPaid !== '' &&
        Number.isFinite(Number(payment.principalPaid)) &&
        Number(payment.principalPaid) < 0;
    const hasValidPrincipalPaid = hasPrincipalPaid &&
        payment.principalPaid !== null &&
        payment.principalPaid !== '' &&
        Number.isFinite(Number(payment.principalPaid)) &&
        Number(payment.principalPaid) >= 0;
    const principalPaid = hasNegativePrincipalPaid
        ? 0
        : hasValidPrincipalPaid
        ? debtRoundCents(payment.principalPaid)
        : amount;

    return {
        ...payment,
        id: typeof payment?.id === 'string' && payment.id.trim()
            ? payment.id
            : debtCreateUuid(),
        date: typeof payment?.date === 'string' ? payment.date : '',
        amount,
        principalPaid,
        ...(hasNegativePrincipalPaid ? { legacyPrincipalPaid: payment.principalPaid } : {}),
        installmentNumber,
        loggedTransactionId: payment?.loggedTransactionId ?? null,
        createdAt: typeof payment?.createdAt === 'string' && payment.createdAt
            ? payment.createdAt
            : new Date().toISOString()
    };
}

function debtBackfillRecord(debt, accounts = []) {
    const payments = Array.isArray(debt.payments) ? debt.payments : [];
    const validPayments = [];
    const invalidPayments = [];

    payments.forEach((payment, originalIndex) => {
        const entry = { payment, originalIndex };
        if (debtValidDate(payment?.date)) {
            validPayments.push(entry);
        } else {
            invalidPayments.push(entry);
        }
    });

    validPayments.sort((left, right) =>
        left.payment.date.localeCompare(right.payment.date) ||
        String(left.payment.createdAt || '').localeCompare(String(right.payment.createdAt || '')) ||
        left.originalIndex - right.originalIndex
    );
    const orderedPayments = [...validPayments, ...invalidPayments];
    const backfilledPayments = orderedPayments.map((entry, index) =>
        debtBackfillPayment(entry.payment, index + 1)
    );

    const originalAmount = debtRoundCents(debt.originalAmount);
    const principalPaidCents = backfilledPayments.reduce(
        (total, payment) => debtRoundCents(total + debtRoundCents(payment.principalPaid)),
        0
    );
    const status = principalPaidCents >= originalAmount ? 'completed' : 'active';
    const existingStartDate = typeof debt.startDate === 'string' && debtValidDate(debt.startDate)
        ? debt.startDate
        : null;
    // const existingFirstPaymentDate = typeof debt.firstPaymentDate === 'string' && debtValidDate(debt.firstPaymentDate)
    //     ? debt.firstPaymentDate
    //     : existingStartDate;
    const existingFirstPaymentDate = typeof debt.firstPaymentDate === 'string' &&
        debtValidDate(debt.firstPaymentDate)
        ? debt.firstPaymentDate
        : existingStartDate
            ? debtFirstDateOnDueDay(existingStartDate, debt.dueDay)
            : null;
    const today = new Date();
    const firstPaymentDate = existingFirstPaymentDate ||
        `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    let accountId = null;
    if (debt.accountId !== undefined && debt.accountId !== null) {
        accountId = debt.accountId;
    } else if (typeof debt.source === 'string' && debt.source.trim()) {
        const sourceName = debt.source.trim().toLowerCase();
        const matchingAccount = accounts.find(account =>
            typeof account.name === 'string' &&
            account.name.trim().toLowerCase() === sourceName
        );
        accountId = matchingAccount?.id ?? null;
    }

    const settlement = ['loan', 'credit_card', 'pay_as_you_go'].includes(debt.settlement)
        ? debt.settlement
        : debt.type === 'credit card'
            ? 'credit_card'
            : debt.type === 'installment'
                ? 'pay_as_you_go'
                : 'loan';
    const validReminderDays = [1, 2, 3, 7];

    return {
        ...debt,
        kind: debt.kind === 'subscription' ? 'subscription' : 'installment',
        provider: typeof debt.provider === 'string' && debt.provider.trim()
            ? debt.provider
            : null,
        purpose: typeof debt.purpose === 'string' && debt.purpose.trim()
            ? debt.purpose
            : (typeof debt.name === 'string' ? debt.name : ''),
        frequencyMonths: Number.isInteger(Number(debt.frequencyMonths)) && Number(debt.frequencyMonths) > 0
            ? Number(debt.frequencyMonths)
            : 1,
        firstPaymentDate,
        termMonths: null,
        downPayment: debtRoundCents(debt.downPayment),
        totalPrice: null,
        categoryId: null,
        category: null,
        accountId,
        settlement,
        reminderDaysBefore: validReminderDays.includes(Number(debt.reminderDaysBefore))
            ? Number(debt.reminderDaysBefore)
            : 7,
        reminderEnabled: typeof debt.reminderEnabled === 'boolean'
            ? debt.reminderEnabled
            : false,
        status,
        payments: backfilledPayments
    };
}

function initDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;
            const oldVersion = event.oldVersion;
            const newVersion = event.newVersion;
            console.log(`Upgrading database from version ${oldVersion} to ${newVersion}`);

            // Migration handler - ensures all stores exist for each version upgrade
            const ensureStore = (storeName) => {
                if (!db.objectStoreNames.contains(storeName)) {
                    db.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true });
                    console.log(`Created store: ${storeName}`);
                    return true;
                }
                return false;
            };

            // Version 1: Initial stores
            ensureStore(STORE_RECORDS);
            ensureStore(STORE_CATEGORIES);
            ensureStore(STORE_PEOPLE);

            // Version 2: Added savings stores
            ensureStore(STORE_SAVINGS_ACCOUNTS);
            ensureStore(STORE_SAVINGS_TRANSACTIONS);

            // Version 3: Added budget limits
            ensureStore(STORE_BUDGET_LIMITS);

            // Version 4-5: Reserved

            // Version 6: Added monthly balance settings
            ensureStore(STORE_MONTHLY_BALANCE_SETTINGS);

            // Version 7: Added recurring income
            ensureStore(STORE_RECURRING_INCOME);

            // Version 10: Added independent cash-flow planning and item price tracking
            ensureStore(STORE_PLANNED_EVENTS);
            ensureStore(STORE_TRACKED_ITEMS);

            // App meta store (keyed by 'key')
            if (!db.objectStoreNames.contains(STORE_APP_META)) {
                db.createObjectStore(STORE_APP_META, { keyPath: 'key' });
                console.log(`Created store: ${STORE_APP_META}`);
            }

            // Version 11: Added debt tracking without changing existing stores.
            if (oldVersion < 11) ensureStore(STORE_DEBTS);
            if (oldVersion < 12) ensureStore(STORE_DEBTS);

            if (oldVersion < 12) {
                const migrationTransaction = event.target.transaction;
                const accountsRequest = migrationTransaction.objectStore(STORE_SAVINGS_ACCOUNTS).getAll();
                accountsRequest.onsuccess = () => {
                    const accounts = accountsRequest.result;
                    const debtStore = migrationTransaction.objectStore(STORE_DEBTS);
                    const debtCursorRequest = debtStore.openCursor();

                    debtCursorRequest.onsuccess = (cursorEvent) => {
                        const cursor = cursorEvent.target.result;
                        if (!cursor) return;

                        const debt = cursor.value;
                        const legacyPayments = Array.isArray(debt.payments) ? debt.payments : [];
                        const invalidLegacyPayments = legacyPayments
                            .filter(payment => !debtValidDate(payment?.date))
                            .map(payment => payment?.date);
                        if (invalidLegacyPayments.length) {
                            console.warn(
                                `Migrated debt ${debt.id}: invalid payment dates kept and ordered last:`,
                                invalidLegacyPayments
                            );
                        }

                        const migratedDebt = debtBackfillRecord(debt, accounts);
                        cursor.update(migratedDebt);
                        cursor.continue();
                    };

                    debtCursorRequest.onerror = () => {
                        console.error('Debt migration could not read the debts store:', debtCursorRequest.error);
                    };
                };
                accountsRequest.onerror = () => {
                    console.error('Debt migration could not read savings accounts:', accountsRequest.error);
                };
            }

            console.log('Database upgrade complete. Stores:', Array.from(db.objectStoreNames));
        };

        request.onsuccess = (event) => {
            db = event.target.result;
            resolve(db);
        };

        request.onerror = (event) => {
            reject('IndexedDB error: ' + event.target.errorCode);
        };
    });
}

// Generic CRUD operations
async function getAll(storeName) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readonly');
        const store = transaction.objectStore(storeName);
        const request = store.getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function add(storeName, data) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.add(data);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function updateRecord(storeName, data) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.put(data);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function remove(storeName, id) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.delete(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function clearStore(storeName) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, 'readwrite');
        const store = transaction.objectStore(storeName);
        const request = store.clear();
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
    });
}

async function resetDB() {
    if (!db) await initDB();

    // Clear every store so newly added user-data stores are reset as well.
    const storeNames = Array.from(db.objectStoreNames);
    for (const storeName of storeNames) {
        await clearStore(storeName);
    }

    // Full reset also removes app preferences and browser-session state.
    localStorage.clear();
    sessionStorage.clear();
    await seedDefaultCategories();
}

async function seedDefaultCategories() {
    const categories = await getAll(STORE_CATEGORIES);
    if (categories.length > 0) return;

    for (const category of DEFAULT_CATEGORIES) {
        await add(STORE_CATEGORIES, category);
    }
}

// Simple app metadata helpers (stored in STORE_APP_META as { key, value })
async function setMeta(key, value) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_APP_META, 'readwrite');
        const store = tx.objectStore(STORE_APP_META);
        const request = store.put({ key: key, value: value });
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

async function getMeta(key) {
    if (!db) await initDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_APP_META, 'readonly');
        const store = tx.objectStore(STORE_APP_META);
        const request = store.get(key);
        request.onsuccess = () => resolve(request.result ? request.result.value : null);
        request.onerror = () => reject(request.error);
    });
}

// Monthly balance carry-over functions
async function getMonthlyBalanceSettings(year, month) {
    const settings = await getAll(STORE_MONTHLY_BALANCE_SETTINGS);
    const monthKey = `${year}-${month.toString().padStart(2, '0')}`;
    return settings.find(s => s.monthKey === monthKey);
}

async function setMonthlyBalanceCarryOver(year, month, carryOver, remainingBalance = 0) {
    const monthKey = `${year}-${month.toString().padStart(2, '0')}`;
    const settings = await getAll(STORE_MONTHLY_BALANCE_SETTINGS);
    const existing = settings.find(s => s.monthKey === monthKey);
    
    const data = {
        monthKey,
        year,
        month,
        carryOver, // boolean: whether to carry over previous month's balance
        remainingBalance, // the balance amount to carry over (if carryOver is true)
        updatedAt: new Date().toISOString()
    };
    
    if (existing) {
        data.id = existing.id;
        await updateRecord(STORE_MONTHLY_BALANCE_SETTINGS, data);
    } else {
        await add(STORE_MONTHLY_BALANCE_SETTINGS, data);
    }
}

async function getPreviousMonthCarriedBalance(year, month) {
    // Get previous month
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    
    const settings = await getAll(STORE_MONTHLY_BALANCE_SETTINGS);
    const monthKey = `${prevYear}-${prevMonth.toString().padStart(2, '0')}`;
    const prevSetting = settings.find(s => s.monthKey === monthKey);
    
    // Only return balance if carryOver is enabled
    if (prevSetting && prevSetting.carryOver) {
        return prevSetting.remainingBalance || 0;
    }
    return 0;
}

async function clearRecordsByDateRange(startDate, endDate) {
    const records = await getAll(STORE_RECORDS);
    const toDelete = records.filter(r => {
        const recordDate = new Date(r.date);
        return recordDate >= startDate && recordDate <= endDate;
    });
    
    for (const record of toDelete) {
        await remove(STORE_RECORDS, record.id);
    }
    return toDelete.length;
}

async function clearSavingsTransactionsByDateRange(startDate, endDate) {
    const transactions = await getAll(STORE_SAVINGS_TRANSACTIONS);
    const toDelete = transactions.filter(t => {
        const txDate = new Date(t.date);
        return txDate >= startDate && txDate <= endDate;
    });
    
    for (const tx of toDelete) {
        await remove(STORE_SAVINGS_TRANSACTIONS, tx.id);
    }
    return toDelete.length;
}

async function clearCurrentMonthData() {
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    
    let recordsDeleted = 0;
    let savingsDeleted = 0;
    
    recordsDeleted = await clearRecordsByDateRange(startOfMonth, endOfMonth);
    savingsDeleted = await clearSavingsTransactionsByDateRange(startOfMonth, endOfMonth);
    
    return { recordsDeleted, savingsDeleted };
}
async function selectiveReset(options) {
    const {
        resetType,
        startDate,
        endDate,
        resetRecords,
        resetSavings,
        resetPlanner,
        resetCategories,
        resetPeople
    } = options;
    
    let recordsDeleted = 0;
    let savingsDeleted = 0;
    let plannerEventsDeleted = 0;
    let trackedItemsDeleted = 0;
    
    if (resetRecords) {
        if (resetType === 'all') {
            await clearStore(STORE_RECORDS);
            recordsDeleted = -1; // Indicates all records cleared
        } else if (resetType === 'month') {
            const result = await clearCurrentMonthData();
            recordsDeleted = result.recordsDeleted;
        } else if (resetType === 'period' && startDate && endDate) {
            recordsDeleted = await clearRecordsByDateRange(startDate, endDate);
        }
    }
    
    if (resetSavings) {
        if (resetType === 'all') {
            await clearStore(STORE_SAVINGS_ACCOUNTS);
            await clearStore(STORE_SAVINGS_TRANSACTIONS);
            savingsDeleted = -1; // Indicates all savings cleared
        } else if (resetType === 'month') {
            const result = await clearCurrentMonthData();
            savingsDeleted = result.savingsDeleted;
        } else if (resetType === 'period' && startDate && endDate) {
            savingsDeleted = await clearSavingsTransactionsByDateRange(startDate, endDate);
        }
    }

    if (resetPlanner) {
        plannerEventsDeleted = (await getAll(STORE_PLANNED_EVENTS)).length;
        trackedItemsDeleted = (await getAll(STORE_TRACKED_ITEMS)).length;
        await clearStore(STORE_PLANNED_EVENTS);
        await clearStore(STORE_TRACKED_ITEMS);
    }
    
    if (resetCategories) {
        await clearStore(STORE_CATEGORIES);
        await seedDefaultCategories();
    }
    
    if (resetPeople) {
        await clearStore(STORE_PEOPLE);
    }
    
    return { recordsDeleted, savingsDeleted, plannerEventsDeleted, trackedItemsDeleted };
}
