// App State
let currentTab = 'dashboard';
const DASHBOARD_FILTER_YEAR_KEY = 'floosy_dashboard_filter_year';
const DASHBOARD_FILTER_MONTH_KEY = 'floosy_dashboard_filter_month';

// ============================================
// INACTIVITY TIMEOUT (Auto Blur)
// ============================================
const INACTIVITY_TIMEOUT = 3 * 60 * 1000; // 3 minutes in milliseconds
let inactivityTimer = null;
let privacyCountdownTimer = null;
let privacyCountdownDeadline = 0;
let isContentBlurred = false;
let isManualPrivacyMode = false;
let isAutoBlurEnabled = true;
let areDashboardKpisBlurred = false;
let areDashboardKpisRevealed = false;
const PRIVACY_COUNTDOWN_CIRCUMFERENCE = 2 * Math.PI * 43;

// ============================================
// LOGO CONFIGURATION
// ============================================
// Set to true to use custom image logo, false to use Font Awesome icon
const USE_CUSTOM_LOGO = false;

// Path to your custom logo image (relative to index.html)
const CUSTOM_LOGO_PATH = 'images/logo.png';

// Font Awesome icon class for default logo (if not using custom image)
const DEFAULT_LOGO_ICON = 'fas fa-wallet';

// ============================================

// Helper to get local date string YYYY-MM-DD
function formatDateLocal(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function parseDateLocal(dateValue) {
    if (typeof dateValue === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
        const [year, month, day] = dateValue.split('-').map(Number);
        return new Date(year, month - 1, day);
    }
    return new Date(dateValue);
}

function getWeekOfMonth(date) {
    const day = date.getDate();
    if (day <= 7) return 1;
    if (day < 15) return 2;
    if (day < 22) return 3;
    return 4;
}

function getCategoryIconValue(category) {
    const iconValue = typeof category === 'string' ? category : category?.icon;
    return CATEGORY_ICON_OPTIONS.some(option => option.value === iconValue) ? iconValue : 'fa-tag';
}

function populateCategoryIconSelect(selectId, selectedIcon = 'fa-tag') {
    const select = document.getElementById(selectId);
    if (!select) return;
    select.innerHTML = '';
    CATEGORY_ICON_OPTIONS.forEach(option => {
        const element = document.createElement('option');
        element.value = option.value;
        element.textContent = option.label;
        select.appendChild(element);
    });
    select.value = getCategoryIconValue(selectedIcon);
}

function updateCategoryIconPreview(selectId, previewId) {
    const select = document.getElementById(selectId);
    const preview = document.getElementById(previewId);
    if (!select || !preview) return;
    const icon = document.createElement('i');
    icon.className = `fas ${getCategoryIconValue(select.value)}`;
    preview.replaceChildren(icon);
}

function getSavingsTransactionCategory(transaction) {
    if (transaction.category) return transaction.category;
    const categoryMatch = (transaction.notes || '').match(/^(Income|Spending):\s*([^-]+)/);
    return categoryMatch ? categoryMatch[2].trim() : '';
}

// Convert hex color to lighter transparent RGBA format
function getLighterColor(hex, opacity = 0.08) {
    if (!hex) return 'transparent';
    let cleanHex = hex.replace('#', '');
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split('').map(char => char + char).join('');
    }
    if (cleanHex.length !== 6) return 'transparent';
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

// Helper to determine readable text color (white or black) based on hex background color
function getContrastColor(hexColor) {
    if (!hexColor) return '#ffffff';
    let cleanHex = hexColor.replace('#', '');
    if (cleanHex.length === 3) {
        cleanHex = cleanHex.split('').map(char => char + char).join('');
    }
    if (cleanHex.length !== 6) return '#ffffff';
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    const yiq = ((r * 299) + (g * 587) + (b * 114)) / 1000;
    return (yiq >= 128) ? '#000000' : '#ffffff';
}

// Initialize logo based on configuration
function initializeLogo() {
    const logoIcon = document.getElementById('logo-icon');
    const logoImage = document.getElementById('logo-image');

    if (!logoIcon || !logoImage) return;

    if (USE_CUSTOM_LOGO) {
        // Use custom image logo
        logoIcon.style.display = 'none';
        logoImage.style.display = 'block';
        logoImage.src = CUSTOM_LOGO_PATH;
    } else {
        // Use Font Awesome icon
        logoIcon.style.display = 'block';
        logoImage.style.display = 'none';
        logoIcon.className = DEFAULT_LOGO_ICON + ' logo-icon';
    }
}

// Helper to calculate usage frequency for all categories and people
function getUsageMaps() {
    const categoryUsage = {};
    const personUsage = {};
    if (Array.isArray(records)) {
        records.forEach(r => {
            if (r.carriedForwardFrom) return;
            if (r.category) {
                categoryUsage[r.category] = (categoryUsage[r.category] || 0) + 1;
            }
            if (r.person) {
                personUsage[r.person] = (personUsage[r.person] || 0) + 1;
            }
            if (r.formatType === 'combined' && Array.isArray(r.combinedTransactions)) {
                r.combinedTransactions.forEach(ct => {
                    if (ct.category) {
                        categoryUsage[ct.category] = (categoryUsage[ct.category] || 0) + 1;
                    }
                    if (ct.person) {
                        personUsage[ct.person] = (personUsage[ct.person] || 0) + 1;
                    }
                });
            }
        });
    }
    return { categoryUsage, personUsage };
}

function incomeExcludedFromTotals(r) {
    return !!(r && (r.isProjected || r.excludeFromIncomeTotals));
}

function getIncomeAttributionDate(r) {
    return r ? parseDateLocal(r.date) : null;
}

function isDateInMonth(dateValue, year, month) {
    const date = parseDateLocal(dateValue);
    return date.getFullYear() === year && date.getMonth() === month - 1;
}

function getAROutstandingAmount(r) {
    if (!r || r.type !== 'account_receivable' || r.collected) return 0;
    return Math.max(0, (parseFloat(r.amount) || 0) - (parseFloat(r.collectedAmount) || 0));
}

function getAPOutstandingAmount(r) {
    if (!r || r.type !== 'account_payable' || r.paid) return 0;
    return Math.max(0, (parseFloat(r.amount) || 0) - (parseFloat(r.paidAmount) || 0));
}

function getProvisionalHeld(r) {
    if (!r || r.type !== 'provisional') return 0;
    if (r.status === 'closed') return 0;
    if (r.heldAmount !== undefined && r.heldAmount !== null) {
        const h = parseFloat(r.heldAmount);
        if (!Number.isNaN(h)) return Math.max(0, h);
    }
    return Math.max(0, (parseFloat(r.amount) || 0) - provisionalReturnedTotal(r) - provisionalSpentTotal(r));
}

function provisionalReturnedTotal(r) {
    return (r.resolutions || []).filter(x => x.action === 'return' && !x.undone).reduce((s, x) => s + (parseFloat(x.amount) || 0), 0);
}

function provisionalSpentTotal(r) {
    return (r.resolutions || []).filter(x => x.action === 'spend' && !x.undone).reduce((s, x) => s + (parseFloat(x.amount) || 0), 0);
}

function refreshProvisionalDerivedFields(rec) {
    if (!rec || rec.type !== 'provisional') return;
    const total = parseFloat(rec.amount) || 0;
    const ret = provisionalReturnedTotal(rec);
    const sp = provisionalSpentTotal(rec);
    rec.heldAmount = Math.max(0, total - ret - sp);
    if (rec.heldAmount <= 0.0001) {
        rec.heldAmount = 0;
        rec.status = 'closed';
    } else if ((rec.resolutions || []).length > 0) {
        rec.status = 'partially_resolved';
    } else {
        rec.status = 'open';
    }
}

function provisionalBalanceEffectInMonth(r, year, month) {
    let n = 0;
    const created = parseDateLocal(r.date);
    if (created.getFullYear() === year && created.getMonth() === month - 1) {
        n -= parseFloat(r.amount) || 0;
    }
    (r.resolutions || []).forEach(res => {
        if ((res.action !== 'return' && res.action !== 'spend') || res.undone) return;
        const rd = parseDateLocal(res.date);
        if (rd.getFullYear() === year && rd.getMonth() === month - 1) {
            n += parseFloat(res.amount) || 0;
        }
    });
    return n;
}

function provisionalBalanceEffectPriorToTimestamp(r, targetTimestamp, excludeRecordId) {
    let n = 0;
    const createdTs = parseDateLocal(r.date).getTime();
    if (createdTs < targetTimestamp || (createdTs === targetTimestamp && Number(r.id) < Number(excludeRecordId))) {
        n -= parseFloat(r.amount) || 0;
    }
    (r.resolutions || []).forEach(res => {
        if ((res.action !== 'return' && res.action !== 'spend') || res.undone) return;
        const rdTs = parseDateLocal(res.date).getTime();
        if (rdTs < targetTimestamp) {
            n += parseFloat(res.amount) || 0;
        }
    });
    return n;
}

let categoryChart = null;
let trendChart = null;
let monthlyTrendChart = null;
let personChart = null;
let categoryComparisonChart = null;
let categoryComparisonExpanded = false;
let records = [];
let categories = [];
let people = [];

// Combined transactions state
let combinedTransactions = [];
let combinedTransactionIdCounter = 0;

// savings feature state
let savingsAccounts = [];
let savingsTransactions = [];
let savingsPage = {}; // tracks current page for each account (zero-based)
const SAVINGS_OUTLOOK_RANGES = {
    '3-months': { months: 3 },
    '6-months': { months: 6 },
    '1-year': { months: 12 },
    '5-years': { months: 60 },
    'all-time': { months: null }
};
let savingsOutlookRange = 'all-time';
const CATEGORY_ICON_OPTIONS = [
    { value: 'fa-tag', label: 'Tag' },
    { value: 'fa-utensils', label: 'Food' },
    { value: 'fa-house', label: 'Home' },
    { value: 'fa-car', label: 'Car' },
    { value: 'fa-heart', label: 'Health' },
    { value: 'fa-kit-medical', label: 'Medical' },
    { value: 'fa-stethoscope', label: 'Doctor' },
    { value: 'fa-bolt', label: 'Utilities' },
    { value: 'fa-water', label: 'Water' },
    { value: 'fa-wifi', label: 'Internet' },
    { value: 'fa-gas-pump', label: 'Fuel' },
    { value: 'fa-book', label: 'Education' },
    { value: 'fa-gift', label: 'Gift' },
    { value: 'fa-plane', label: 'Travel' },
    { value: 'fa-suitcase', label: 'Holiday' },
    { value: 'fa-paw', label: 'Pets' },
    { value: 'fa-cart-shopping', label: 'Shopping' },
    { value: 'fa-basket-shopping', label: 'Groceries' },
    { value: 'fa-shirt', label: 'Clothing' },
    { value: 'fa-laptop', label: 'Technology' },
    { value: 'fa-phone', label: 'Phone' },
    { value: 'fa-briefcase', label: 'Work' },
    { value: 'fa-coins', label: 'Money' },
    { value: 'fa-money-bill-wave', label: 'Cash' },
    { value: 'fa-piggy-bank', label: 'Savings' },
    { value: 'fa-train', label: 'Transport' },
    { value: 'fa-bicycle', label: 'Cycling' },
    { value: 'fa-mug-hot', label: 'Cafe' },
    { value: 'fa-child', label: 'Family' },
    { value: 'fa-baby', label: 'Baby' },
    { value: 'fa-dumbbell', label: 'Fitness' },
    { value: 'fa-spa', label: 'Wellness' },
    { value: 'fa-music', label: 'Music' },
    { value: 'fa-headphones', label: 'Audio' },
    { value: 'fa-tv', label: 'Entertainment' },
    { value: 'fa-camera', label: 'Photography' },
    { value: 'fa-calendar-days', label: 'Events' },
    { value: 'fa-receipt', label: 'Bills' },
    { value: 'fa-seedling', label: 'Garden' },
    { value: 'fa-wrench', label: 'Repairs' },
    { value: 'fa-cloud', label: 'Cloud services' }
];

// Budget limits state
let budgetLimits = [];

// Recurring income templates state
let recurringIncomeTemplates = [];
let budgetCalendarSelectedMonth = null;

// DOM Elements
const navLinks = document.querySelectorAll('.nav-links [data-tab]');
const tabContents = document.querySelectorAll('.tab-content');
const tabTitle = document.getElementById('tab-title');
const debtsBetaHeader = document.getElementById('debts-beta-header');
const debtsBetaNoticeModal = document.getElementById('debts-beta-notice-modal');
const debtsBetaNoticeOkBtn = document.getElementById('debts-beta-notice-ok');
const recordModal = document.getElementById('record-modal');
const recordForm = document.getElementById('record-form');
const cancelModalBtn = document.getElementById('cancel-modal');
const addRecordBtn = document.getElementById('add-record-btn');

const recordCategorySelect = document.getElementById('record-category');
const recordPersonSelect = document.getElementById('record-person');
const recordSavingsAccountSelect = document.getElementById('record-savings-account');
const recordSavingsSourceSelect = document.getElementById('record-savings-source');
const recordEntryModeInput = document.getElementById('record-entry-mode');
const recordFormatTypeSelect = document.getElementById('record-format-type');
const combinedTransactionsSection = document.getElementById('combined-transactions-section');
const combinedTransactionsList = document.getElementById('combined-transactions-list');
const addTransactionBtn = document.getElementById('add-transaction-btn');
const incomeCategoryList = document.getElementById('income-category-list');
const spendingCategoryList = document.getElementById('spending-category-list');
const personList = document.getElementById('person-list');
const newCategoryBtn = document.getElementById('add-category-btn');
const newPersonBtn = document.getElementById('add-person-btn');
const exportBtn = document.getElementById('export-btn');
const heroExportBtn = document.getElementById('hero-export-btn');
const importFile = document.getElementById('import-file');
const resetBtn = document.getElementById('reset-btn');
const selectiveResetBtn = document.getElementById('selective-reset-btn');
const resetTypeSelect = document.getElementById('reset-type');
const periodOptionsDiv = document.getElementById('period-options');
const viewAllRecordsBtn = document.getElementById('view-all-records');
const recordTypeSelect = document.getElementById('record-type');
const itemFieldContainer = document.getElementById('item-field-container');

// savings DOM elements (some may not exist on other tabs)
const addAccountBtn = document.getElementById('add-account-btn');
const savingsListEl = document.getElementById('savings-list');
const accountModal = document.getElementById('account-modal');
const accountForm = document.getElementById('account-form');
const cancelAccountBtn = document.getElementById('cancel-account-modal');
const transactionModal = document.getElementById('transaction-modal');
const transactionForm = document.getElementById('transaction-form');
const cancelTransactionBtn = document.getElementById('cancel-transaction-modal');

// Record Details Modal Elements
const recordDetailsModal = document.getElementById('record-details-modal');
const recordDetailsContent = document.getElementById('record-details-content');
const closeDetailsModalBtn = document.getElementById('close-details-modal');
const editDetailsBtn = document.getElementById('edit-details-btn');
const privacyToggle = document.getElementById('privacy-toggle');
const autoBlurToggle = document.getElementById('auto-blur-toggle');
let currentDetailRecordId = null;
let isPrivacyMode = false;

// Category Edit Modal Elements
const categoryAddModal = document.getElementById('category-add-modal');
const categoryAddForm = document.getElementById('category-add-form');
const cancelCategoryAddBtn = document.getElementById('cancel-category-add-modal');
const closeCategoryAddBtn = document.getElementById('close-category-add-modal');
const categoryEditModal = document.getElementById('category-edit-modal');
const categoryEditForm = document.getElementById('category-edit-form');
const editCategoryIdInput = document.getElementById('edit-category-id');
const editCategoryNameInput = document.getElementById('edit-category-name');
const editCategoryTypeSelect = document.getElementById('edit-category-type');
const cancelCategoryEditBtn = document.getElementById('cancel-category-edit-modal');

// Budget DOM Elements
const addBudgetLimitBtn = document.getElementById('add-budget-limit-btn');
const budgetLimitModal = document.getElementById('budget-limit-modal');
const budgetLimitForm = document.getElementById('budget-limit-form');
const budgetLimitIdInput = document.getElementById('budget-limit-id');
const budgetLimitCategorySelect = document.getElementById('budget-limit-category');
const budgetLimitAmountInput = document.getElementById('budget-limit-amount');
const budgetLimitThresholdInput = document.getElementById('budget-limit-threshold');
const cancelBudgetLimitBtn = document.getElementById('cancel-budget-limit-modal');
const resetAllBudgetsBtn = document.getElementById('reset-all-budgets-btn');

// Upcoming Income DOM Elements
const addUpcomingIncomeBtn = document.getElementById('add-upcoming-income-btn');
const upcomingIncomeModal = document.getElementById('upcoming-income-modal');
const upcomingIncomeForm = document.getElementById('upcoming-income-form');
const upcomingIncomeSourceInput = document.getElementById('upcoming-income-source');
const upcomingIncomeDateInput = document.getElementById('upcoming-income-date');
const upcomingIncomeAmountInput = document.getElementById('upcoming-income-amount');
const upcomingIncomeCategorySelect = document.getElementById('upcoming-income-category');
const upcomingIncomePersonSelect = document.getElementById('upcoming-income-person');
const upcomingIncomeNotesInput = document.getElementById('upcoming-income-notes');
const upcomingIncomeRecurringCheckbox = document.getElementById('upcoming-income-recurring');
const cancelUpcomingIncomeBtn = document.getElementById('cancel-upcoming-income-modal');

// Show More Buttons
const showMoreCategoriesBtn = document.getElementById('show-more-categories');
const showMorePeopleBtn = document.getElementById('show-more-people');

// Pagination State
let categoriesVisible = window.innerWidth > 768 ? 3 : 2;
let peopleVisible = window.innerWidth > 768 ? 3 : 2;
let categoriesExpanded = false;
let peopleExpanded = false;

// Chart categories pagination state
let chartCategoriesVisible = 5;
let chartCategoriesExpanded = false;

// Category breakdown pagination state
const categoryBreakdownLimit = 8;

// Spending breakdown pagination state
let spendingBreakdownPage = 0;
let currentSpendingData = [];

// Income breakdown pagination state
let incomeBreakdownPage = 0;
let currentIncomeData = [];

// Utility Notification Functions
function showToast(message, type = 'info') {
    console.log(`Toast (${type}): ${message}`);
    
    // Fallback if Toastify is not loaded
    if (typeof Toastify === 'undefined') {
        alert(message);
        return;
    }

    let backgroundColor = "#355872"; // default navy
    if (type === 'error') backgroundColor = "#ef4444";
    if (type === 'success') backgroundColor = "#10b981";
    if (type === 'warning') backgroundColor = "#f59e0b";

    Toastify({
        text: message,
        duration: 3000,
        close: true,
        gravity: "top",
        position: "center",
        stopOnFocus: true,
        style: {
            background: backgroundColor,
            borderRadius: "8px",
            fontFamily: "Inter, sans-serif",
            fontWeight: "500"
        }
    }).showToast();
}

function showConfirm(message) {
    return new Promise((resolve) => {
        const modal = document.getElementById('custom-confirm-modal');
        if (!modal) return resolve(confirm(message));

        const msgEl = document.getElementById('custom-confirm-message');
        const okBtn = document.getElementById('custom-confirm-ok');
        const cancelBtn = document.getElementById('custom-confirm-cancel');

        msgEl.textContent = message;
        modal.classList.add('active');

        const cleanup = () => {
            modal.classList.remove('active');
            okBtn.removeEventListener('click', onOk);
            cancelBtn.removeEventListener('click', onCancel);
        };

        const onOk = () => { cleanup(); resolve(true); };
        const onCancel = () => { cleanup(); resolve(false); };

        okBtn.addEventListener('click', onOk);
        cancelBtn.addEventListener('click', onCancel);
    });
}

// ============================================
// INACTIVITY BLUR FUNCTIONS
// ============================================
function blurContent() {
    if (!isAutoBlurEnabled) return;
    isContentBlurred = true;
    isPrivacyMode = true;
    areDashboardKpisRevealed = false;
    document.body.classList.add('privacy-mode', 'auto-blurred');
    updateDashboardKpiPrivacy();
    updatePrivacyIcon();
}

function unblurContent() {
    if (!isContentBlurred) return;
    isContentBlurred = false;
    isPrivacyMode = isManualPrivacyMode;
    document.body.classList.toggle('privacy-mode', isPrivacyMode);
    document.body.classList.remove('auto-blurred');
    updateDashboardKpiPrivacy();
    localStorage.setItem('floosy_privacy_mode', isManualPrivacyMode);
    localStorage.setItem('floosy_manual_privacy_mode', isManualPrivacyMode);
    updatePrivacyIcon();
}

function resetInactivityTimer() {
    if (inactivityTimer) {
        clearTimeout(inactivityTimer);
        inactivityTimer = null;
    }
    if (privacyCountdownTimer) {
        clearInterval(privacyCountdownTimer);
        privacyCountdownTimer = null;
    }

    privacyCountdownDeadline = 0;
    if (isContentBlurred || !isAutoBlurEnabled) {
        updatePrivacyCountdown();
        return;
    }

    // Set new timer for inactivity
    privacyCountdownDeadline = Date.now() + INACTIVITY_TIMEOUT;
    updatePrivacyCountdown();
    privacyCountdownTimer = setInterval(updatePrivacyCountdown, 250);
    inactivityTimer = setTimeout(() => {
        inactivityTimer = null;
        blurContent();
        updatePrivacyCountdown();
    }, INACTIVITY_TIMEOUT);
}

function updatePrivacyCountdown() {
    const progressElements = document.querySelectorAll('.privacy-countdown-progress');
    const privacyToggleButtons = document.querySelectorAll('#privacy-toggle, #hero-privacy-toggle');
    if (!progressElements.length || !privacyToggleButtons.length) return;

    if (!isAutoBlurEnabled) {
        progressElements.forEach(progress => {
            progress.style.strokeDashoffset = String(PRIVACY_COUNTDOWN_CIRCUMFERENCE);
        });
        const label = isPrivacyMode
            ? 'Content is blurred. Toggle Privacy Mode to reveal it.'
            : 'Toggle Privacy Mode. Automatic blur is off.';
        privacyToggleButtons.forEach(button => {
            button.title = label;
            button.setAttribute('aria-label', label);
        });
        if (privacyCountdownTimer) {
            clearInterval(privacyCountdownTimer);
            privacyCountdownTimer = null;
        }
        return;
    }
    if (!privacyCountdownDeadline) return;

    const remaining = Math.max(0, privacyCountdownDeadline - Date.now());
    const fractionRemaining = remaining / INACTIVITY_TIMEOUT;
    const strokeDashoffset = String(PRIVACY_COUNTDOWN_CIRCUMFERENCE * (1 - fractionRemaining));
    progressElements.forEach(progress => {
        progress.style.strokeDashoffset = strokeDashoffset;
    });

    const remainingSeconds = Math.ceil(remaining / 1000);
    const minutes = Math.floor(remainingSeconds / 60);
    const seconds = String(remainingSeconds % 60).padStart(2, '0');
    const label = isContentBlurred
        ? 'Content is blurred. Toggle Privacy Mode to reveal it.'
        : `Toggle Privacy Mode. Auto-blur in ${minutes}:${seconds}`;
    privacyToggleButtons.forEach(button => {
        button.title = label;
        button.setAttribute('aria-label', label);
    });
    if (!remaining && privacyCountdownTimer) {
        clearInterval(privacyCountdownTimer);
        privacyCountdownTimer = null;
    }
}

// Initialize App
document.addEventListener('DOMContentLoaded', async function initApp() {
    try {
        isAutoBlurEnabled = localStorage.getItem('floosy_auto_blur_enabled') !== 'false';
        if (autoBlurToggle) autoBlurToggle.checked = isAutoBlurEnabled;

        await initDB();
        await seedDefaultCategories();

        // Initialize Privacy Mode
        const savedManualPrivacyMode = localStorage.getItem('floosy_manual_privacy_mode');
        if (savedManualPrivacyMode === null) {
            isManualPrivacyMode = false;
            isContentBlurred = isAutoBlurEnabled && localStorage.getItem('floosy_privacy_mode') === 'true';
            localStorage.setItem('floosy_manual_privacy_mode', 'false');
        } else {
            isManualPrivacyMode = savedManualPrivacyMode === 'true';
            isContentBlurred = false;
        }
        isPrivacyMode = isManualPrivacyMode;
        if (isContentBlurred) isPrivacyMode = true;
        if (isPrivacyMode) {
            document.body.classList.add('privacy-mode');
            if (isContentBlurred) document.body.classList.add('auto-blurred');
            updatePrivacyIcon();
        }

        // Initialize Logo
        initializeLogo();

        // Initialize Inactivity Blur
        resetInactivityTimer();

        initEventListeners();
        await refreshData();

        // Set default date in modal
        document.getElementById('record-date').value = formatDateLocal(new Date());
        // Note: Accounts Receivable are no longer duplicated month-to-month.
        // Pending A/R are treated as outstanding until collected, regardless of month.

        // Initialize checkbox labels for custom checkboxes
        const checkboxLabels = document.querySelectorAll('.checkbox-label');
        checkboxLabels.forEach(label => {
            label.addEventListener('click', function (e) {
                e.preventDefault();
                const checkbox = this.querySelector('input[type="checkbox"]');
                if (checkbox) {
                    checkbox.checked = !checkbox.checked;
                    checkbox.dispatchEvent(new Event('change'));

                    // Update visual state
                    if (checkbox.checked) {
                        this.classList.add('checked');
                    } else {
                        this.classList.remove('checked');
                    }
                }
            });

            // Initialize visual state based on current checked status
            const checkbox = label.querySelector('input[type="checkbox"]');
            if (checkbox && checkbox.checked) {
                label.classList.add('checked');
            }
        });

        await switchTab('dashboard');

        // Test monthly balance reset functionality
        testMonthlyBalanceReset();

    } catch (error) {
        console.error('Error initializing app:', error);
    }
});

function initEventListeners() {
    window.addEventListener('resize', updateSavingsAccountNameMarquees);

    // Reset inactivity timer on genuine user button clicks only
    document.addEventListener('click', (e) => {
        // Only reset on trusted (genuine user) clicks, not programmatic events
        if (e.isTrusted && (e.target.closest('button') || e.target.closest('[data-tab]'))) {
            if (e.target.closest('#privacy-toggle, #hero-privacy-toggle')) return;
            resetInactivityTimer();
        }
    });

    // Navigation
    navLinks.forEach(link => {
        link.addEventListener('click', async () => {
            const tabId = link.getAttribute('data-tab');
            if (tabId) await switchTab(tabId);
        });
    });

    const moreToggle = document.getElementById('nav-more-toggle');
    const moreMenu = document.getElementById('nav-more-menu');
    if (moreToggle && moreMenu) {
        moreToggle.addEventListener('click', () => {
            setMoreMenuOpen(moreMenu.hidden);
        });
        document.addEventListener('click', (event) => {
            if (!event.target.closest('.nav-more')) {
                setMoreMenuOpen(false);
            }
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !moreMenu.hidden) {
                setMoreMenuOpen(false);
                moreToggle.focus();
            }
        });
    }

    if (viewAllRecordsBtn) {
        viewAllRecordsBtn.addEventListener('click', async () => await switchTab('records'));
    }

    // Privacy Toggle
    if (privacyToggle) {
        privacyToggle.addEventListener('click', togglePrivacyMode);
    }
    const heroPrivacyToggle = document.getElementById('hero-privacy-toggle');
    if (heroPrivacyToggle) {
        heroPrivacyToggle.addEventListener('click', togglePrivacyMode);
    }
    if (autoBlurToggle) {
        autoBlurToggle.addEventListener('change', () => {
            isAutoBlurEnabled = autoBlurToggle.checked;
            localStorage.setItem('floosy_auto_blur_enabled', String(isAutoBlurEnabled));
            if (!isAutoBlurEnabled && isContentBlurred) unblurContent();
            resetInactivityTimer();
        });
    }

    setupDashboardKpiPrivacy();
    setupCarriedDebtRepaymentListeners();

    // Records
    addRecordBtn.addEventListener('click', () => openModal());
    cancelModalBtn.addEventListener('click', closeModal);
    recordForm.addEventListener('submit', handleRecordSubmit);

    const filterType = document.getElementById('filter-type');
    if (filterType) {
        filterType.addEventListener('change', renderRecords);
    }

    // Filter panels (opened via header button)
    const recordsFilterControls = document.getElementById('records-filter-controls');
    const recordsFilterPanel = document.getElementById('records-filter-panel');

    // Date filters
    const filterYear = document.getElementById('filter-year');
    const filterMonth = document.getElementById('filter-month');
    const filterPerson = document.getElementById('filter-person');
    const filterCategory = document.getElementById('filter-category');
    const clearFiltersBtn = document.getElementById('clear-filters');

    if (filterYear) {
        filterYear.addEventListener('change', renderRecords);
    }

    if (filterMonth) {
        filterMonth.addEventListener('change', renderRecords);
    }

    if (filterPerson) {
        filterPerson.addEventListener('change', renderRecords);
    }

    if (filterCategory) {
        filterCategory.addEventListener('change', renderRecords);
    }

    if (clearFiltersBtn) {
        clearFiltersBtn.addEventListener('click', () => {
            if (filterType) filterType.value = 'all';
            if (filterYear) filterYear.value = '';
            if (filterMonth) filterMonth.value = '';
            if (filterPerson) filterPerson.value = '';
            if (filterCategory) filterCategory.value = '';
            renderRecords();
        });
    }

    // Dashboard Filters
    const dashboardFilterType = document.getElementById('dashboard-filter-type');
    const dashboardFilterYear = document.getElementById('dashboard-filter-year');
    const dashboardFilterMonth = document.getElementById('dashboard-filter-month');
    const dashboardFilterPerson = document.getElementById('dashboard-filter-person');
    const dashboardFilterCategory = document.getElementById('dashboard-filter-category');
    const dashboardClearFiltersBtn = document.getElementById('dashboard-clear-filters');
    const dashboardFilterBtn = document.getElementById('dashboard-filter-btn');
    const dashboardFilterPanel = document.getElementById('dashboard-filter-panel');
    const dashboardFilterControls = document.getElementById('dashboard-filter-controls');

    if (dashboardFilterType) {
        dashboardFilterType.addEventListener('change', async () => {
            await renderDashboard();
        });
    }
    if (dashboardFilterYear) {
        dashboardFilterYear.addEventListener('change', async () => {
            localStorage.setItem(DASHBOARD_FILTER_YEAR_KEY, dashboardFilterYear.value);
            await renderDashboard();
        });
    }
    if (dashboardFilterMonth) {
        dashboardFilterMonth.addEventListener('change', async () => {
            localStorage.setItem(DASHBOARD_FILTER_MONTH_KEY, dashboardFilterMonth.value);
            await renderDashboard();
        });
    }
    if (dashboardFilterPerson) {
        dashboardFilterPerson.addEventListener('change', async () => {
            await renderDashboard();
        });
    }
    if (dashboardFilterCategory) {
        dashboardFilterCategory.addEventListener('change', async () => {
            await renderDashboard();
        });
    }
    if (dashboardClearFiltersBtn) {
        dashboardClearFiltersBtn.addEventListener('click', async () => {
            const now = new Date();
            if (dashboardFilterType) dashboardFilterType.value = 'all';
            if (dashboardFilterYear) dashboardFilterYear.value = String(now.getFullYear());
            if (dashboardFilterMonth) {
                dashboardFilterMonth.value = String(now.getMonth() + 1).padStart(2, '0');
            }
            if (dashboardFilterPerson) dashboardFilterPerson.value = '';
            if (dashboardFilterCategory) dashboardFilterCategory.value = '';
            localStorage.removeItem(DASHBOARD_FILTER_YEAR_KEY);
            localStorage.removeItem(DASHBOARD_FILTER_MONTH_KEY);
            await renderDashboard();
        });
    }

    const dashboardSortBtn = document.getElementById('dashboard-sort-btn');
    const dashboardSortPanel = document.getElementById('dashboard-sort-panel');
    const dashboardSortOrder = document.getElementById('dashboard-sort-order');
    if (dashboardSortBtn && dashboardSortPanel) {
        dashboardSortBtn.addEventListener('click', () => {
            const isOpen = dashboardSortPanel.hidden;
            dashboardSortPanel.hidden = !isOpen;
            dashboardSortBtn.setAttribute('aria-expanded', String(isOpen));
            dashboardSortBtn.classList.toggle('active', isOpen);
        });
    }
    if (dashboardSortOrder) {
        dashboardSortOrder.addEventListener('change', () => renderDashboard());
    }

    // Dashboard filter button toggle
    if (dashboardFilterBtn && dashboardFilterPanel && dashboardFilterControls) {
        dashboardFilterBtn.addEventListener('click', () => {
            const isVisible = dashboardFilterPanel.style.display !== 'none';
            dashboardFilterPanel.style.display = isVisible ? 'none' : 'block';
            dashboardFilterControls.style.display = isVisible ? 'none' : 'flex';
            dashboardFilterBtn.classList.toggle('active', !isVisible);
        });

        const dashboardFilterClose = document.getElementById('dashboard-filter-close');
        if (dashboardFilterClose) {
            dashboardFilterClose.addEventListener('click', () => {
                const isMobile = window.innerWidth <= 480;
                if (isMobile) {
                    dashboardFilterPanel.classList.remove('active');
                    document.body.classList.remove('filter-open');
                }
                dashboardFilterPanel.style.display = 'none';
                dashboardFilterControls.style.display = 'none';
                dashboardFilterBtn.classList.remove('active');
            });
        }
    }

    // Hero month selector click handler - open filter panel
    const heroMonthSelector = document.querySelector('.hero-month-selector');
    if (heroMonthSelector) {
        heroMonthSelector.addEventListener('click', () => {
            const dashboardFilterBtn = document.getElementById('dashboard-filter-btn');
            if (dashboardFilterBtn) {
                dashboardFilterBtn.click();
            }
        });
    }

    const heroAnalyticsBtn = document.getElementById('hero-analytics-btn');
    if (heroAnalyticsBtn) {
        heroAnalyticsBtn.addEventListener('click', async event => {
            event.stopPropagation();
            await switchTab('analytics');
        });
    }

    // Monthly Balance Carry-Over Button
    const carryOverBtn = document.getElementById('carry-over-btn');
    if (carryOverBtn) {
        carryOverBtn.addEventListener('click', handleCarryOverToggle);
    }

    // Analytics Filters
    const analyticsFilterType = document.getElementById('analytics-filter-type');
    const analyticsFilterYear = document.getElementById('analytics-filter-year');
    const analyticsFilterMonth = document.getElementById('analytics-filter-month');
    const analyticsFilterPerson = document.getElementById('analytics-filter-person');
    const analyticsFilterCategory = document.getElementById('analytics-filter-category');
    const analyticsClearFiltersBtn = document.getElementById('analytics-clear-filters');

    const analyticsFilterControls = document.getElementById('analytics-filter-controls');
    const analyticsFilterPanel = document.getElementById('analytics-filter-panel');

    function togglePanel(panelEl, controlsEl) {
        if (!panelEl || !controlsEl) return;
        const isMobile = window.innerWidth <= 480;
        const isVisible = isMobile ? panelEl.classList.contains('active') : controlsEl.style.display !== 'none';

        if (isMobile) {
            // Mobile: use class-based toggle with body scroll lock
            if (isVisible) {
                panelEl.classList.remove('active');
                document.body.classList.remove('filter-open');
            } else {
                panelEl.classList.add('active');
                document.body.classList.add('filter-open');
            }
            // Keep controls visible when panel is active on mobile
            controlsEl.style.display = isVisible ? 'none' : 'flex';
        } else {
            // Desktop: use display toggle
            controlsEl.style.display = isVisible ? 'none' : 'flex';
            panelEl.style.display = isVisible ? 'none' : 'flex';
        }
    }

    // Close filter panel when clicking outside on mobile
    const closeFilterOnBackdropClick = (e) => {
        const isMobile = window.innerWidth <= 480;
        if (!isMobile) return;

        const recordsPanel = document.getElementById('records-filter-panel');
        const analyticsPanel = document.getElementById('analytics-filter-panel');
        const recordsControls = document.getElementById('records-filter-controls');
        const analyticsControls = document.getElementById('analytics-filter-controls');

        if (e.target === recordsPanel && recordsPanel?.classList.contains('active')) {
            recordsPanel.classList.remove('active');
            if (recordsControls) recordsControls.style.display = 'none';
            document.body.classList.remove('filter-open');
            headerFiltersBtn?.classList.remove('active');
        }
        if (e.target === analyticsPanel && analyticsPanel?.classList.contains('active')) {
            analyticsPanel.classList.remove('active');
            if (analyticsControls) analyticsControls.style.display = 'none';
            document.body.classList.remove('filter-open');
            headerFiltersBtn?.classList.remove('active');
        }
    };

    window.addEventListener('click', closeFilterOnBackdropClick);

    // Header Filters button (next to month)
    const headerFiltersBtn = document.getElementById('header-filters-btn');
    const clearAnalyticsFiltersHeaderBtn = document.getElementById('clear-analytics-filters-btn');
    if (headerFiltersBtn) {
        headerFiltersBtn.addEventListener('click', () => {
            if (currentTab === 'dashboard') togglePanel(dashboardFilterPanel, dashboardFilterControls);
            if (currentTab === 'analytics') togglePanel(analyticsFilterPanel, analyticsFilterControls);

            const isOpen =
                (currentTab === 'dashboard' && dashboardFilterPanel.style.display !== 'none') ||
                (currentTab === 'analytics' && analyticsFilterPanel.style.display !== 'none');
            headerFiltersBtn.classList.toggle('active', isOpen);
        });
    }

    if (clearAnalyticsFiltersHeaderBtn) {
        clearAnalyticsFiltersHeaderBtn.addEventListener('click', () => {
            if (analyticsFilterType) analyticsFilterType.value = 'all';
            if (analyticsFilterYear) analyticsFilterYear.value = '';
            if (analyticsFilterMonth) analyticsFilterMonth.value = '';
            if (analyticsFilterPerson) analyticsFilterPerson.value = '';
            if (analyticsFilterCategory) analyticsFilterCategory.value = '';
            renderAnalytics();
        });
    }

    const analyticsFilterClose = document.getElementById('analytics-filter-close');
    if (analyticsFilterClose) {
        analyticsFilterClose.addEventListener('click', () => {
            const isMobile = window.innerWidth <= 480;
            if (isMobile) {
                analyticsFilterPanel.classList.remove('active');
                document.body.classList.remove('filter-open');
            }
            analyticsFilterPanel.style.display = 'none';
            analyticsFilterControls.style.display = 'none';
            headerFiltersBtn.classList.remove('active');
        });
    }

    if (analyticsFilterType) {
        analyticsFilterType.addEventListener('change', renderAnalytics);
    }
    if (analyticsFilterYear) {
        analyticsFilterYear.addEventListener('change', renderAnalytics);
    }
    if (analyticsFilterMonth) {
        analyticsFilterMonth.addEventListener('change', renderAnalytics);
    }
    if (analyticsFilterPerson) {
        analyticsFilterPerson.addEventListener('change', renderAnalytics);
    }
    if (analyticsFilterCategory) {
        analyticsFilterCategory.addEventListener('change', renderAnalytics);
    }
    if (analyticsClearFiltersBtn) {
        analyticsClearFiltersBtn.addEventListener('click', () => {
            if (analyticsFilterType) analyticsFilterType.value = 'all';
            if (analyticsFilterYear) analyticsFilterYear.value = '';
            if (analyticsFilterMonth) analyticsFilterMonth.value = '';
            if (analyticsFilterPerson) analyticsFilterPerson.value = '';
            if (analyticsFilterCategory) analyticsFilterCategory.value = '';
            renderAnalytics();
        });
    }

    function isAnalyticsFilterActive() {
        return (
            (analyticsFilterType && analyticsFilterType.value !== 'all') ||
            (analyticsFilterYear && analyticsFilterYear.value !== '') ||
            (analyticsFilterMonth && analyticsFilterMonth.value !== '') ||
            (analyticsFilterPerson && analyticsFilterPerson.value !== '') ||
            (analyticsFilterCategory && analyticsFilterCategory.value !== '')
        );
    }

    function updateAnalyticsClearHeaderButtonVisibility() {
        const clearBtn = document.getElementById('clear-analytics-filters-btn');
        if (!clearBtn) return;
        clearBtn.style.display = isAnalyticsFilterActive() ? '' : 'none';
    }

    // Category Breakdown Pagination
    // Spending breakdown pagination
    const prevSpendingBtn = document.getElementById('prev-spending-page');
    const nextSpendingBtn = document.getElementById('next-spending-page');
    if (prevSpendingBtn) {
        prevSpendingBtn.addEventListener('click', () => {
            if (spendingBreakdownPage > 0) {
                spendingBreakdownPage--;
                renderSpendingBreakdownTable();
            }
        });
    }
    if (nextSpendingBtn) {
        nextSpendingBtn.addEventListener('click', () => {
            const maxPage = Math.ceil(currentSpendingData.length / categoryBreakdownLimit) - 1;
            if (spendingBreakdownPage < maxPage) {
                spendingBreakdownPage++;
                renderSpendingBreakdownTable();
            }
        });
    }

    // Income breakdown pagination
    const prevIncomeBtn = document.getElementById('prev-income-page');
    const nextIncomeBtn = document.getElementById('next-income-page');
    if (prevIncomeBtn) {
        prevIncomeBtn.addEventListener('click', () => {
            if (incomeBreakdownPage > 0) {
                incomeBreakdownPage--;
                renderIncomeBreakdownTable();
            }
        });
    }
    if (nextIncomeBtn) {
        nextIncomeBtn.addEventListener('click', () => {
            const maxPage = Math.ceil(currentIncomeData.length / categoryBreakdownLimit) - 1;
            if (incomeBreakdownPage < maxPage) {
                incomeBreakdownPage++;
                renderIncomeBreakdownTable();
            }
        });
    }

    // Categories
    newCategoryBtn.addEventListener('click', openAddCategoryModal);
    categoryAddForm.addEventListener('submit', handleAddCategory);
    cancelCategoryAddBtn.addEventListener('click', closeAddCategoryModal);
    closeCategoryAddBtn.addEventListener('click', closeAddCategoryModal);

    // People
    if (newPersonBtn) {
        newPersonBtn.addEventListener('click', handleAddPerson);
    }

    // Show More Buttons
    if (showMoreCategoriesBtn) {
        showMoreCategoriesBtn.addEventListener('click', toggleCategoriesVisibility);
    }
    if (showMorePeopleBtn) {
        showMorePeopleBtn.addEventListener('click', togglePeopleVisibility);
    }

    // Show More Chart Categories Button
    const showMoreChartCategoriesBtn = document.getElementById('show-more-chart-categories');
    if (showMoreChartCategoriesBtn) {
        showMoreChartCategoriesBtn.addEventListener('click', toggleChartCategoriesVisibility);
    }

    // Data Management
    exportBtn.addEventListener('click', handleExport);
    if (heroExportBtn) {
        heroExportBtn.addEventListener('click', handleExport);
    }
    importFile.addEventListener('change', handleImport);
    if (resetBtn) {
        resetBtn.addEventListener('click', handleReset);
    } else {
        console.error('reset-btn not found');
    }

    // Selective Reset
    ensureDebtResetOption();
    if (selectiveResetBtn) {
        selectiveResetBtn.addEventListener('click', handleSelectiveReset);
    } else {
        console.error('selective-reset-btn not found');
    }
    if (resetTypeSelect) {
        resetTypeSelect.addEventListener('change', handleResetTypeChange);
    } else {
        console.error('reset-type not found');
    }

    // Record Type Toggle (Simplify Income)
    recordTypeSelect.addEventListener('change', () => {
        updateCategoryDropdowns();
        toggleItemField();
        updateSavingsSourceField();
    });

    document.querySelectorAll('[data-record-entry-mode]').forEach(button => {
        button.addEventListener('click', () => setRecordEntryMode(button.dataset.recordEntryMode));
    });

    // Record Format Type Toggle (Single vs Combined)
    if (recordFormatTypeSelect) {
        recordFormatTypeSelect.addEventListener('change', toggleRecordFormat);
    }

    // Savings Account Dropdown - Update Beneficiary Field
    if (recordSavingsAccountSelect) {
        recordSavingsAccountSelect.addEventListener('change', () => {
            updateSavingsBeneficiaryField();
            updateSavingsSourceField();
        });
    }

    // Add Transaction Button for Combined Transactions
    if (addTransactionBtn) {
        addTransactionBtn.addEventListener('click', addCombinedTransaction);
    }

    // Savings tab: add account, transaction and pagination handlers
    if (addAccountBtn) {
        addAccountBtn.addEventListener('click', () => openAccountModal());
    }

    // Set up account form event listener directly
    const accountFormEl = document.getElementById('account-form');
    if (accountFormEl) {
        accountFormEl.addEventListener('submit', handleAccountSubmit);
    }

    const cancelAccountBtnEl = document.getElementById('cancel-account-modal');
    if (cancelAccountBtnEl) {
        cancelAccountBtnEl.addEventListener('click', closeAccountModal);
    }

    if (transactionForm) {
        transactionForm.addEventListener('submit', handleTransactionSubmit);
        const transactionTypeSelect = document.getElementById('tx-type-display');
        const transactionCategorySelect = document.getElementById('tx-category');
        if (transactionTypeSelect) {
            transactionTypeSelect.addEventListener('change', () => {
                populateSavingsCategoryDropdown(transactionTypeSelect.value, transactionCategorySelect?.value);
            });
        }
    }
    if (cancelTransactionBtn) {
        cancelTransactionBtn.addEventListener('click', closeTransactionModal);
    }

    const savingsOutlookRangeSelect = document.getElementById('savings-outlook-range');
    if (savingsOutlookRangeSelect) {
        const savedRange = localStorage.getItem('floosy_savings_outlook_range');
        if (Object.prototype.hasOwnProperty.call(SAVINGS_OUTLOOK_RANGES, savedRange)) {
            savingsOutlookRange = savedRange;
        }
        savingsOutlookRangeSelect.value = savingsOutlookRange;
        savingsOutlookRangeSelect.addEventListener('change', () => {
            if (!Object.prototype.hasOwnProperty.call(SAVINGS_OUTLOOK_RANGES, savingsOutlookRangeSelect.value)) return;
            savingsOutlookRange = savingsOutlookRangeSelect.value;
            localStorage.setItem('floosy_savings_outlook_range', savingsOutlookRange);
            renderSavings();
        });
    }

    // delegate click events inside savings list (deposit/withdraw buttons, pagination)
    if (savingsListEl) {
        savingsListEl.addEventListener('click', async (e) => {
            const card = e.target.closest('.savings-card');
            if (!card) return;
            const accountId = parseInt(card.getAttribute('data-id'));
            if (e.target.closest('.deposit-btn')) {
                openTransactionModal(accountId, 'deposit');
            } else if (e.target.closest('.withdraw-btn')) {
                openTransactionModal(accountId, 'withdrawal');
            } else if (e.target.closest('.edit-acc-btn')) {
                const accId = parseInt(e.target.closest('.edit-acc-btn').getAttribute('data-acc-id'));
                const acc = savingsAccounts.find(a => a.id === accId);
                if (acc) openAccountModal(acc);
            } else if (e.target.closest('.delete-acc-btn')) {
                const accId = parseInt(e.target.closest('.delete-acc-btn').getAttribute('data-acc-id'));
                if (await showConfirm('Delete this account? All its transactions will be removed too.')) {
                    // remove transactions first
                    const txsToDelete = savingsTransactions.filter(t => t.accountId === accId);
                    Promise.all(txsToDelete.map(t => remove(STORE_SAVINGS_TRANSACTIONS, t.id)))
                        .then(() => remove(STORE_SAVINGS_ACCOUNTS, accId))
                        .then(() => refreshData());
                }
            } else if (e.target.closest('.edit-btn')) {
                const txId = parseInt(e.target.closest('.edit-btn').getAttribute('data-tx-id'));
                const tx = savingsTransactions.find(t => t.id === txId);
                if (tx) openTransactionModal(accountId, tx.type, tx);
            } else if (e.target.closest('.delete-btn')) {
                const txId = parseInt(e.target.closest('.delete-btn').getAttribute('data-tx-id'));
                if (await showConfirm('Delete this transaction?')) {
                    remove(STORE_SAVINGS_TRANSACTIONS, txId).then(() => refreshData());
                }
            }
        });
    }

    // global delegation in case buttons are moved out of cards
    document.body.addEventListener('click', async (e) => {
        let btn;
        if (btn = e.target.closest('.deposit-btn')) {
            e.stopPropagation();
            const accId = parseInt(btn.getAttribute('data-acc-id'));
            if (!isNaN(accId)) openTransactionModal(accId, 'deposit');
            return;
        }
        if (btn = e.target.closest('.withdraw-btn')) {
            e.stopPropagation();
            const accId = parseInt(btn.getAttribute('data-acc-id'));
            if (!isNaN(accId)) openTransactionModal(accId, 'withdrawal');
            return;
        }
        if (btn = e.target.closest('.edit-acc-btn')) {
            e.stopPropagation();
            const accId = parseInt(btn.getAttribute('data-acc-id'));
            const acc = savingsAccounts.find(a => a.id === accId);
            if (acc) openAccountModal(acc);
            return;
        }
        if (btn = e.target.closest('.delete-acc-btn')) {
            e.stopPropagation();
            const accId = parseInt(btn.getAttribute('data-acc-id'));
            if (await showConfirm('Delete this account? All its transactions will be removed too.')) {
                const txsToDelete = savingsTransactions.filter(t => t.accountId === accId);
                Promise.all(txsToDelete.map(t => remove(STORE_SAVINGS_TRANSACTIONS, t.id)))
                    .then(() => remove(STORE_SAVINGS_ACCOUNTS, accId))
                    .then(() => refreshData());
            }
            return;
        }
        if (btn = e.target.closest('button.edit-btn[data-tx-id]')) {
            e.stopPropagation();
            const accId = parseInt(btn.getAttribute('data-acc-id'));
            const txId = parseInt(btn.getAttribute('data-tx-id'));
            const tx = savingsTransactions.find(t => t.id === txId);
            if (tx) openTransactionModal(accId, tx.type, tx);
            return;
        }
        if (btn = e.target.closest('button.delete-btn[data-tx-id]')) {
            e.stopPropagation();
            const txId = parseInt(btn.getAttribute('data-tx-id'));
            if (await showConfirm('Delete this transaction?')) {
                remove(STORE_SAVINGS_TRANSACTIONS, txId).then(() => refreshData());
            }
            return;
        }
        if (btn = e.target.closest('.next-page')) {
            e.stopPropagation();
            const card = e.target.closest('.savings-card');
            const accId = card ? parseInt(card.getAttribute('data-id')) : null;
            if (accId !== null) changePage(accId, 1);
            return;
        }
        if (btn = e.target.closest('.prev-page')) {
            e.stopPropagation();
            const card = e.target.closest('.savings-card');
            const accId = card ? parseInt(card.getAttribute('data-id')) : null;
            if (accId !== null) changePage(accId, -1);
            return;
        }
    });

    // Close modal on click outside
    window.addEventListener('click', (e) => {
        if (e.target === recordModal) closeModal();
        if (e.target === recordDetailsModal) closeDetailsModal();
        if (e.target === accountModal) closeAccountModal();
        if (e.target === transactionModal) closeTransactionModal();
        if (e.target === categoryAddModal) closeAddCategoryModal();
        if (e.target === categoryEditModal) closeCategoryEditModal();
        if (e.target === debtsBetaNoticeModal) closeDebtsBetaNotice();
    });
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && categoryAddModal?.classList.contains('active')) {
            closeAddCategoryModal();
        }
        if (e.key === 'Escape' && debtsBetaNoticeModal?.classList.contains('active')) {
            closeDebtsBetaNotice();
        }
    });
    debtsBetaNoticeOkBtn?.addEventListener('click', closeDebtsBetaNotice);

    // Handle window resize for chart container
    window.addEventListener('resize', () => {
        if (chartCategoriesExpanded) {
            const chartContainer = document.querySelector('#categoryChart')?.closest('.chart-container');
            if (chartContainer) {
                // Recalculate height on resize
                const currentMonth = new Date().getMonth();
                const currentYear = new Date().getFullYear();
                const monthlyRecords = records.filter(r => {
                    const recordDate = new Date(r.date);
                    return recordDate.getMonth() === currentMonth && recordDate.getFullYear() === currentYear;
                });

                const spendingByCategory = {};
                const spendingRecords = monthlyRecords.filter(r =>
                    r.type === 'spending' || r.type === 'debt_repayment'
                );
                spendingRecords.forEach(r => {
                    spendingByCategory[r.category] = (spendingByCategory[r.category] || 0) + parseFloat(r.amount);
                });

                const categoryCount = Object.keys(spendingByCategory).length;
                const neededHeight = Math.max(300, 250 + (categoryCount * 25));
                chartContainer.style.height = neededHeight + 'px';
            }
        }
        
        // Re-render settings to dynamically adjust category/people collapsed limits on resize
        if (currentTab === 'settings') {
            renderSettings();
        }
    });

    // Record Details Modal
    if (closeDetailsModalBtn) {
        closeDetailsModalBtn.addEventListener('click', closeDetailsModal);
    }
    if (editDetailsBtn) {
        editDetailsBtn.addEventListener('click', () => {
            if (currentDetailRecordId) {
                closeDetailsModal();
                editRecord(currentDetailRecordId);
            }
        });
    }

    // Savings Transaction Details Modal
    const closeSavingsDetailsBtn = document.getElementById('close-savings-details-modal');
    const savingsTransactionDetailsModal = document.getElementById('savings-transaction-details-modal');
    if (closeSavingsDetailsBtn && savingsTransactionDetailsModal) {
        closeSavingsDetailsBtn.addEventListener('click', () => {
            savingsTransactionDetailsModal.classList.remove('active');
        });
        // Close on clicking outside
        savingsTransactionDetailsModal.addEventListener('click', (e) => {
            if (e.target === savingsTransactionDetailsModal) {
                savingsTransactionDetailsModal.classList.remove('active');
            }
        });
    }

    // Category Edit Modal
    if (cancelCategoryEditBtn) {
        cancelCategoryEditBtn.addEventListener('click', closeCategoryEditModal);
    }
    if (categoryEditForm) {
        categoryEditForm.addEventListener('submit', handleEditSubmit);
    }
    const newCategoryIconSelect = document.getElementById('new-category-icon');
    const editCategoryIconSelect = document.getElementById('edit-category-icon');
    populateCategoryIconSelect('new-category-icon');
    populateCategoryIconSelect('edit-category-icon');
    updateCategoryIconPreview('new-category-icon', 'new-category-icon-preview');
    updateCategoryIconPreview('edit-category-icon', 'edit-category-icon-preview');
    newCategoryIconSelect?.addEventListener('change', () => updateCategoryIconPreview(
        'new-category-icon',
        'new-category-icon-preview'
    ));
    editCategoryIconSelect?.addEventListener('change', () => updateCategoryIconPreview(
        'edit-category-icon',
        'edit-category-icon-preview'
    ));

    // Budget Limit Modal
    if (addBudgetLimitBtn) {
        addBudgetLimitBtn.addEventListener('click', () => openBudgetLimitModal());
    }
    if (cancelBudgetLimitBtn) {
        cancelBudgetLimitBtn.addEventListener('click', closeBudgetLimitModal);
    }
    if (budgetLimitForm) {
        budgetLimitForm.addEventListener('submit', handleBudgetLimitSubmit);
    }
    if (resetAllBudgetsBtn) {
        resetAllBudgetsBtn.addEventListener('click', handleResetAllBudgets);
    }

    // Budget limit list delegation for edit/delete/reset
    const budgetLimitsList = document.getElementById('budget-limits-list');
    if (budgetLimitsList) {
        budgetLimitsList.addEventListener('click', async (e) => {
            const editBtn = e.target.closest('.edit-budget-btn');
            const deleteBtn = e.target.closest('.delete-budget-btn');
            const resetBtn = e.target.closest('.reset-budget-btn');
            
            if (editBtn) {
                const id = parseInt(editBtn.getAttribute('data-id'));
                const limit = budgetLimits.find(l => l.id === id);
                if (limit) openBudgetLimitModal(limit);
            } else if (deleteBtn) {
                const id = parseInt(deleteBtn.getAttribute('data-id'));
                if (await showConfirm('Delete this budget limit?')) {
                    await remove(STORE_BUDGET_LIMITS, id);
                    await refreshData();
                    renderBudget();
                    showToast('Budget limit deleted', 'success');
                }
            } else if (resetBtn) {
                const id = parseInt(resetBtn.getAttribute('data-id'));
                const limit = budgetLimits.find(l => l.id === id);
                if (limit) {
                    limit.lastResetDate = new Date().toISOString();
                    await updateRecord(STORE_BUDGET_LIMITS, limit);
                    renderBudget();
                    showToast('Spending reset for ' + limit.category + ' - tracking from now', 'success');
                }
            }
        });
    }

    // Close budget modal on click outside
    window.addEventListener('click', (e) => {
        if (e.target === budgetLimitModal) closeBudgetLimitModal();
    });

    // Upcoming Income Modal
    if (addUpcomingIncomeBtn) {
        addUpcomingIncomeBtn.addEventListener('click', openUpcomingIncomeModal);
    }
    if (cancelUpcomingIncomeBtn) {
        cancelUpcomingIncomeBtn.addEventListener('click', closeUpcomingIncomeModal);
    }
    if (upcomingIncomeForm) {
        upcomingIncomeForm.addEventListener('submit', handleUpcomingIncomeSubmit);
    }

    // Recurring checkbox styling toggle - fix: handle click on wrapper to toggle checkbox
    if (upcomingIncomeRecurringCheckbox) {
        const wrapper = upcomingIncomeRecurringCheckbox.closest('.recurring-checkbox-wrapper');
        if (wrapper) {
            // Sync visual state on change
            upcomingIncomeRecurringCheckbox.addEventListener('change', () => {
                wrapper.classList.toggle('active', upcomingIncomeRecurringCheckbox.checked);
            });

            // Click on wrapper should toggle checkbox (since checkbox is hidden)
            wrapper.addEventListener('click', (e) => {
                // Don't double-toggle if clicking the label (label's for= already toggles)
                if (e.target.tagName === 'LABEL') return;
                upcomingIncomeRecurringCheckbox.checked = !upcomingIncomeRecurringCheckbox.checked;
                wrapper.classList.toggle('active', upcomingIncomeRecurringCheckbox.checked);
            });
        }
    }

    // Close upcoming income modal on click outside
    window.addEventListener('click', (e) => {
        if (e.target === upcomingIncomeModal) closeUpcomingIncomeModal();
    });

    // AR Collection Card Listeners
    const arCard = document.getElementById('ar-collection-card');
    const arOverlay = document.getElementById('ar-collection-overlay');
    const closeBtn = document.getElementById('close-ar-collection-card');
    const cancelBtn = document.getElementById('cancel-ar-collection');
    const confirmBtn = document.getElementById('confirm-ar-collection');
    const fullCollectBtn = document.getElementById('ar-collect-full-btn');
    const amountInput = document.getElementById('ar-collected-amount');

    closeBtn?.addEventListener('click', hideARCollectionCard);
    cancelBtn?.addEventListener('click', hideARCollectionCard);
    confirmBtn?.addEventListener('click', processPartialARCollection);
    arOverlay?.addEventListener('click', hideARCollectionCard);
    fullCollectBtn?.addEventListener('click', () => {
        if (currentARCollection) {
            amountInput.value = currentARCollection.remainingAmount.toFixed(2);
            updateARProgress();
        }
    });

    amountInput?.addEventListener('input', updateARProgress);

    // AR Write-off button listener
    const arWriteoffBtn = document.getElementById('ar-writeoff-btn');
    const arWriteoffAmountGroup = document.getElementById('ar-writeoff-amount-group');
    const arWriteoffCategoryGroup = document.getElementById('ar-writeoff-category-group');
    const arWriteoffCategory = document.getElementById('ar-writeoff-category');
    
    arWriteoffBtn?.addEventListener('click', () => {
        const isActive = arWriteoffBtn.classList.contains('btn-primary');
        
        if (!isActive) {
            arWriteoffBtn.classList.remove('btn-outline');
            arWriteoffBtn.classList.add('btn-primary');
            arWriteoffAmountGroup.style.display = 'block';
            arWriteoffCategoryGroup.style.display = 'block';
            
            // Populate categories
            arWriteoffCategory.innerHTML = '<option value="">Select category...</option>';
            categories.forEach(cat => {
                const option = document.createElement('option');
                option.value = cat.name;
                option.textContent = cat.name;
                arWriteoffCategory.appendChild(option);
            });
        } else {
            arWriteoffBtn.classList.remove('btn-primary');
            arWriteoffBtn.classList.add('btn-outline');
            arWriteoffAmountGroup.style.display = 'none';
            arWriteoffCategoryGroup.style.display = 'none';
            document.getElementById('ar-writeoff-amount').value = '';
            arWriteoffCategory.value = '';
        }
    });

    // Allow Enter key to confirm
    amountInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            processPartialARCollection();
        }
    });

    // Close on escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && arCard?.classList.contains('active')) {
            hideARCollectionCard();
        }
    });

    // Income Collection Card Listeners
    const incomeCard = document.getElementById('income-collection-card');
    const incomeOverlay = document.getElementById('income-collection-overlay');
    const closeIncomeBtn = document.getElementById('close-income-collection-card');
    const cancelIncomeBtn = document.getElementById('cancel-income-collection');
    const confirmIncomeBtn = document.getElementById('confirm-income-collection');
    const sameAmountBtn = document.getElementById('income-receive-same-btn');
    const incomeAmountInput = document.getElementById('income-received-amount');

    closeIncomeBtn?.addEventListener('click', hideIncomeCollectionCard);
    cancelIncomeBtn?.addEventListener('click', hideIncomeCollectionCard);
    confirmIncomeBtn?.addEventListener('click', processIncomeCollection);
    incomeOverlay?.addEventListener('click', hideIncomeCollectionCard);
    sameAmountBtn?.addEventListener('click', () => {
        if (currentIncomeCollection) {
            incomeAmountInput.value = currentIncomeCollection.amount.toFixed(2);
        }
    });

    incomeAmountInput?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            processIncomeCollection();
        }
    });

    // Close income card on Escape
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && incomeCard?.classList.contains('active')) {
            hideIncomeCollectionCard();
        }
    });

    const apCard = document.getElementById('ap-collection-card');
    const apOverlay = document.getElementById('ap-collection-overlay');
    document.getElementById('close-ap-collection-card')?.addEventListener('click', hideAPCollectionCard);
    document.getElementById('cancel-ap-collection')?.addEventListener('click', hideAPCollectionCard);
    document.getElementById('confirm-ap-collection')?.addEventListener('click', processPartialAPPayment);
    apOverlay?.addEventListener('click', hideAPCollectionCard);
    document.getElementById('ap-pay-full-btn')?.addEventListener('click', () => {
        const inp = document.getElementById('ap-paid-amount');
        if (currentAPCollection && inp) {
            inp.value = currentAPCollection.remainingAmount.toFixed(2);
            updateAPProgress();
        }
    });
    document.getElementById('ap-paid-amount')?.addEventListener('input', updateAPProgress);
    document.getElementById('ap-paid-amount')?.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') processPartialAPPayment();
    });

    // AP Write-off button listener
    const apWriteoffBtn = document.getElementById('ap-writeoff-btn');
    const apWriteoffAmountGroup = document.getElementById('ap-writeoff-amount-group');
    
    apWriteoffBtn?.addEventListener('click', () => {
        const isActive = apWriteoffBtn.classList.contains('btn-primary');
        
        if (!isActive) {
            apWriteoffBtn.classList.remove('btn-outline');
            apWriteoffBtn.classList.add('btn-primary');
            apWriteoffAmountGroup.style.display = 'block';
        } else {
            apWriteoffBtn.classList.remove('btn-primary');
            apWriteoffBtn.classList.add('btn-outline');
            apWriteoffAmountGroup.style.display = 'none';
            document.getElementById('ap-writeoff-amount').value = '';
        }
    });

    const provCard = document.getElementById('provisional-resolve-card');
    const provOverlay = document.getElementById('provisional-resolve-overlay');
    document.getElementById('close-provisional-resolve-card')?.addEventListener('click', hideProvisionalResolveCard);
    document.getElementById('cancel-provisional-resolve')?.addEventListener('click', hideProvisionalResolveCard);
    provOverlay?.addEventListener('click', hideProvisionalResolveCard);
    document.getElementById('confirm-provisional-return')?.addEventListener('click', processProvisionalReturn);
    document.getElementById('confirm-provisional-spend')?.addEventListener('click', processProvisionalSpend);
    document.getElementById('confirm-provisional-mix')?.addEventListener('click', processProvisionalMix);
    document.getElementById('prov-return-full-btn')?.addEventListener('click', () => {
        const inp = document.getElementById('prov-return-amount');
        if (currentProvisionalResolve && inp) {
            inp.value = currentProvisionalResolve.heldRemaining.toFixed(2);
        }
    });
    document.getElementById('prov-spend-full-btn')?.addEventListener('click', () => {
        const inp = document.getElementById('prov-spend-amount');
        if (currentProvisionalResolve && inp) {
            inp.value = currentProvisionalResolve.heldRemaining.toFixed(2);
        }
    });

    // Provisional undo selection card
    const provUndoCard = document.getElementById('provisional-undo-card');
    const provUndoOverlay = document.getElementById('provisional-undo-overlay');
    document.getElementById('close-provisional-undo-card')?.addEventListener('click', hideProvisionalUndoCard);
    document.getElementById('cancel-provisional-undo')?.addEventListener('click', hideProvisionalUndoCard);
    provUndoOverlay?.addEventListener('click', hideProvisionalUndoCard);

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && apCard?.classList.contains('active')) hideAPCollectionCard();
        if (e.key === 'Escape' && provCard?.classList.contains('active')) hideProvisionalResolveCard();
        if (e.key === 'Escape' && provUndoCard?.classList.contains('active')) hideProvisionalUndoCard();
    });
}

function toggleItemField() {
    const recordItem = document.getElementById('record-item');
    const formatType = recordFormatTypeSelect?.value || 'single';
    const recordType = recordTypeSelect?.value || 'spending';

    if (recordType === 'income' && recordEntryModeInput?.value !== 'savings') {
        itemFieldContainer.style.display = 'none';
        recordItem.removeAttribute('required');
    } else {
        // Show item field for spending, A/R, A/P, and provisional
        itemFieldContainer.style.display = 'block';
        // Item field is optional - if empty, category name will be used
        recordItem.removeAttribute('required');
    }
}

function updateCombinedTransactionCategoryDropdown() {
    const combinedCategorySelect = document.getElementById('combined-transaction-category');
    if (!combinedCategorySelect) return;

    const selectedValue = combinedCategorySelect.value;

    // Show all categories for combined transactions (both income and spending)
    combinedCategorySelect.innerHTML = '<option value="">Select Category (Optional)</option>' +
        categories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');

    combinedCategorySelect.value = selectedValue;
}

function getCombinedTransactionNetType() {
    if (combinedTransactions.length === 0) return 'spending';

    let totalIncome = 0;
    let totalSpending = 0;

    combinedTransactions.forEach(t => {
        const amount = parseFloat(t.amount) || 0;
        const quantity = parseInt(t.quantity) || 1;
        const totalAmount = amount * quantity;

        if (t.type === 'income') {
            totalIncome += totalAmount;
        } else {
            totalSpending += totalAmount;
        }
    });

    return totalIncome >= totalSpending ? 'income' : 'spending';
}

function toggleRecordFormat() {
    const formatType = recordFormatTypeSelect.value;
    const isCombined = formatType === 'combined';

    // Show/hide combined transactions section
    if (combinedTransactionsSection) {
        combinedTransactionsSection.style.display = isCombined ? 'block' : 'none';
    }

    // For combined transactions, hide individual transaction fields and remove required
    const individualFields = [
        { element: document.getElementById('record-item'), container: document.getElementById('item-field-container') },
        { element: document.getElementById('record-amount'), container: document.getElementById('record-amount')?.closest('.form-group') },
        { element: document.getElementById('record-quantity'), container: document.getElementById('record-quantity')?.closest('.form-group') },
        { element: document.getElementById('record-category'), container: document.getElementById('record-category')?.closest('.form-group') },
        { element: document.getElementById('record-person'), container: document.getElementById('record-person')?.closest('.form-group') }
    ];

    individualFields.forEach(({ element, container }) => {
        if (element && container) {
            if (isCombined) {
                container.style.display = 'none';
                element.removeAttribute('required');
            } else {
                container.style.display = 'block';
                // Restore required attribute for necessary fields only
                if (element.id === 'record-amount') {
                    element.setAttribute('required', '');
                }
            }
        }
    });

    // Update combined transaction category dropdown when switching to combined format
    if (isCombined) {
        updateCombinedTransactionCategoryDropdown();
    }

    // Reset combined transactions when switching format
    if (!isCombined) {
        combinedTransactions = [];
        combinedTransactionIdCounter = 0;
        if (combinedTransactionsList) {
            combinedTransactionsList.innerHTML = '';
        }
    }
}

function updateSavingsAccountDropdown() {
    if (!recordSavingsAccountSelect) return;
    const selectedValue = recordSavingsAccountSelect.value;
    const placeholder = recordEntryModeInput?.value === 'savings'
        ? 'Select savings account'
        : 'Main balance';
    recordSavingsAccountSelect.innerHTML = `<option value="">${placeholder}</option>` +
        savingsAccounts.map(acc => `<option value="${acc.id}">${acc.name}</option>`).join('');
    recordSavingsAccountSelect.value = selectedValue;
}

function updateSavingsBeneficiaryField() {
    const savingsAccountId = recordEntryModeInput?.value === 'savings'
        ? recordSavingsAccountSelect?.value
        : '';
    const beneficiaryGroup = document.getElementById('savings-beneficiary-group');
    const beneficiarySelect = document.getElementById('record-savings-beneficiary');

    if (!beneficiaryGroup || !beneficiarySelect) return;

    if (!savingsAccountId) {
        beneficiaryGroup.style.display = 'none';
        beneficiarySelect.value = '';
        return;
    }

    const account = savingsAccounts.find(acc => acc.id === parseInt(savingsAccountId));
    if (account && account.person) {
        beneficiaryGroup.style.display = 'block';
        beneficiarySelect.innerHTML = `<option value="${account.person}">${account.person}</option>`;
        beneficiarySelect.value = account.person;
    } else {
        beneficiaryGroup.style.display = 'block';
        beneficiarySelect.innerHTML = '<option value="">No owner assigned to this account</option>';
        beneficiarySelect.value = '';
    }
}

function updateSavingsSourceField() {
    const sourceGroup = document.getElementById('savings-source-group');
    if (!sourceGroup) return;
    const showSource = recordEntryModeInput?.value === 'savings' &&
        !!recordSavingsAccountSelect?.value && recordTypeSelect?.value === 'income';
    sourceGroup.style.display = showSource ? 'block' : 'none';
    if (!showSource && recordSavingsSourceSelect) recordSavingsSourceSelect.value = 'current';
}

function addCombinedTransaction() {
    const transaction = {
        id: combinedTransactionIdCounter++,
        type: recordTypeSelect.value,
        category: '',
        item: '',
        person: '',
        amount: '',
        quantity: '1',
        savingsAccountId: ''
    };

    // Add to beginning of array so new transactions appear at top
    combinedTransactions.unshift(transaction);
    renderCombinedTransactions();
}

function removeCombinedTransaction(id) {
    combinedTransactions = combinedTransactions.filter(t => t.id !== id);
    // Re-index remaining transactions to maintain sequential numbering
    combinedTransactions.forEach((transaction, index) => {
        transaction.id = index;
    });
    combinedTransactionIdCounter = combinedTransactions.length;
    renderCombinedTransactions();
}

function renderCombinedTransactions() {
    if (!combinedTransactionsList) return;

    combinedTransactionsList.innerHTML = '';

    // Get the total element
    const totalElement = document.getElementById('combined-transactions-total');

    combinedTransactions.forEach((transaction, index) => {
        // Display number in reverse order (newest gets highest number)
        const displayNumber = combinedTransactions.length - index;

        const div = document.createElement('div');
        div.className = 'combined-transaction-item';
        div.innerHTML = `
            <div class="transaction-header">
                <span>Transaction #${displayNumber}</span>
                <button type="button" class="remove-transaction" onclick="removeCombinedTransaction(${transaction.id})">
                    <i class="fas fa-times"></i> Remove
                </button>
            </div>
            <div class="transaction-details">
                <div class="form-row">
                    <div class="form-group">
                        <label>Type</label>
                        <select onchange="updateCombinedTransaction(${transaction.id}, 'type', this.value)">
                            <option value="spending" ${transaction.type === 'spending' ? 'selected' : ''}>Spending</option>
                            <option value="income" ${transaction.type === 'income' ? 'selected' : ''}>Income</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Category</label>
                        <select onchange="updateCombinedTransaction(${transaction.id}, 'category', this.value)">
                            <option value="">Select Category</option>
                            ${categories.filter(c => c.type === transaction.type).map(c =>
            `<option value="${c.name}" ${transaction.category === c.name ? 'selected' : ''}>${c.name}</option>`
        ).join('')}
                        </select>
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group" ${transaction.type === 'income' ? 'style="display: none;"' : ''}>
                        <label>Item</label>
                        <input type="text" placeholder="e.g. Grocery shopping" 
                               value="${transaction.item}"
                               onchange="updateCombinedTransaction(${transaction.id}, 'item', this.value)">
                    </div>
                    <div class="form-group">
                        <label>Amount</label>
                        <input type="number" step="0.01" placeholder="0.00" 
                               value="${transaction.amount}"
                               onchange="updateCombinedTransaction(${transaction.id}, 'amount', this.value)">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label>Person</label>
                        <select onchange="updateCombinedTransaction(${transaction.id}, 'person', this.value)">
                            <option value="">Select Person (Optional)</option>
                            ${people.map(p =>
            `<option value="${p.name}" ${transaction.person === p.name ? 'selected' : ''}>${p.name}</option>`
        ).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <label>Quantity</label>
                        <input type="number" placeholder="1" 
                               value="${transaction.quantity}"
                               onchange="updateCombinedTransaction(${transaction.id}, 'quantity', this.value)">
                    </div>
                </div>
                <div class="form-row">
                    <div class="form-group">
                        <label>Savings Account (Optional)</label>
                        <select onchange="updateCombinedTransaction(${transaction.id}, 'savingsAccountId', this.value)">
                            <option value="">Main balance</option>
                            ${savingsAccounts.map(acc =>
            `<option value="${acc.id}" ${transaction.savingsAccountId == acc.id ? 'selected' : ''}>${acc.name}</option>`
        ).join('')}
                        </select>
                    </div>
                    <div class="form-group">
                        <!-- Empty div for grid layout balance -->
                    </div>
                </div>
            </div>
        `;
        combinedTransactionsList.appendChild(div);
    });

    // Update total display in header
    if (totalElement) {
        if (combinedTransactions.length > 0) {
            let totalIncome = 0;
            let totalSpending = 0;

            combinedTransactions.forEach(t => {
                const amount = parseFloat(t.amount) || 0;
                const quantity = parseInt(t.quantity) || 1;
                const totalAmount = amount * quantity;

                if (t.type === 'income') {
                    totalIncome += totalAmount;
                } else {
                    totalSpending += totalAmount;
                }
            });

            const netAmount = totalIncome - totalSpending;
            const incomeCount = combinedTransactions.filter(t => t.type === 'income').length;
            const spendingCount = combinedTransactions.filter(t => t.type === 'spending').length;

            totalElement.innerHTML = `Total: ${netAmount >= 0 ? '+' : ''}$${formatCurrency(Math.abs(netAmount))} (${incomeCount} income, ${spendingCount} spending)`;
            totalElement.style.display = 'block';

            // Update combined transaction category dropdown when transactions change
            updateCombinedTransactionCategoryDropdown();
        } else {
            totalElement.style.display = 'none';
        }
    }
}

function updateCombinedTransaction(id, field, value) {
    const transaction = combinedTransactions.find(t => t.id === id);
    if (transaction) {
        transaction[field] = value;

        // If type changed, update category options and item field visibility
        if (field === 'type') {
            transaction.category = '';
            transaction.item = '';
            renderCombinedTransactions();
        }
    }
}

async function calculateBalanceAtTransaction(recordDate, excludeRecordId = null) {
    const targetDate = parseDateLocal(recordDate);
    const targetTimestamp = targetDate.getTime();
    const recordYear = targetDate.getFullYear();
    const recordMonth = targetDate.getMonth() + 1; // 1-indexed

    // Carry-over records are the source of truth for this month's opening balance.
    const monthCarryoverRecords = records.filter(r => {
        const date = parseDateLocal(r.date);
        return r.isCarryover
            && date.getFullYear() === recordYear
            && date.getMonth() + 1 === recordMonth;
    });
    const monthCarryoverBalance = monthCarryoverRecords
        .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    const carriedBalance = monthCarryoverRecords.length
        ? monthCarryoverBalance
        : await getLiveCarriedBalance(recordYear, recordMonth);

    // Get records from the SAME MONTH as this transaction that come BEFORE it
    const priorRecords = records.filter(r => {
        const recordDateTime = parseDateLocal(r.date);
        const recordTimestamp = recordDateTime.getTime();
        const rYear = recordDateTime.getFullYear();
        const rMonth = recordDateTime.getMonth() + 1; // 1-indexed

        // Only include records from the same month
        if (rYear !== recordYear || rMonth !== recordMonth) {
            return false;
        }

        // Exclude the record itself if specified
        if (excludeRecordId !== null && Number(r.id) === Number(excludeRecordId)) {
            return false;
        }

        // Include records with earlier dates in the same month
        if (recordTimestamp < targetTimestamp) {
            return true;
        }

        // For same date, use timestamp or ID to determine order
        if (recordTimestamp === targetTimestamp) {
            // If both have timestamps, compare them
            if (r.timestamp && excludeRecordId !== null) {
                const currentRecord = records.find(rec => Number(rec.id) === Number(excludeRecordId));
                if (currentRecord && currentRecord.timestamp) {
                    return r.timestamp < currentRecord.timestamp;
                }
            }
            // Fallback: use ID (lower ID = earlier)
            if (excludeRecordId !== null) {
                return Number(r.id) < Number(excludeRecordId);
            }
        }

        return false;
    });

    // Calculate income and spending from prior records in this month (same logic as dashboard)
    let income = 0;
    let spending = 0;
    let saved = 0;

    priorRecords.forEach(r => {
        // Skip carried-forward AR duplicates
        if (r.type === 'account_receivable' && r.carriedForwardFrom) return;
        if (r.isProjected || r.isCarryover) return;

        // Handle combined transactions - iterate through components
        if (r.formatType === 'combined' && r.combinedTransactions) {
            r.combinedTransactions.forEach(ct => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;

                if (r.savingsAccountId || ct.savingsAccountId) {
                    if (ct.type === 'income') saved += totalAmount;
                    return;
                }

                if (ct.type === 'income') {
                    income += totalAmount;
                } else if (ct.type === 'spending') {
                    spending += totalAmount;
                }
            });
            return;
        }

        const amount = parseFloat(r.amount) || 0;

        // Savings deposits funded from the wallet reduce the balance without counting as spending.
        if (r.isSavingsTransfer || r.category === 'Savings Transfer' || r.type === 'savings_transfer') {
            if (r.savingsTransactionType === 'deposit' || r.type === 'income' || !r.savingsTransactionType) {
                saved += amount;
            }
            return;
        }

        if (r.isCarriedDebt) return;
        if (r.type === 'debt_repayment') {
            spending += amount;
            return;
        }
        if (r.type === 'income') {
            if (!r.excludeFromIncomeTotals) income += amount;
        } else if (r.type === 'spending') {
            spending += amount;
        }
        // account_receivable / account_payable excluded from income/spending here — balance handled below
    });

    // Calculate AR impact from prior records in this month (only pending AR, partial-aware)
    const arImpact = priorRecords
        .filter(r => r.type === 'account_receivable' && !r.collected && !r.carriedForwardFrom)
        .reduce((sum, r) => sum - getAROutstandingAmount(r), 0);

    const apImpact = priorRecords
        .filter(r => r.type === 'account_payable')
        .reduce((sum, r) => sum - (parseFloat(r.paidAmount) || 0), 0);

    const targetTs = targetDate.getTime();
    let provImpact = 0;
    records.forEach(r => {
        if (r.type !== 'provisional' || r.isProjected) return;
        const d = parseDateLocal(r.date);
        if (d.getFullYear() !== recordYear || d.getMonth() + 1 !== recordMonth) {
            (r.resolutions || []).forEach(res => {
                if (res.action !== 'return' || res.undone) return;
                const rd = parseDateLocal(res.date);
                if (rd.getFullYear() !== recordYear || rd.getMonth() + 1 !== recordMonth) return;
                if (rd.getTime() < targetTs) {
                    provImpact += parseFloat(res.amount) || 0;
                }
            });
            return;
        }
        provImpact += provisionalBalanceEffectPriorToTimestamp(r, targetTs, excludeRecordId);
    });

    // Opening Balance = Carried Balance + Income (this month) - Spending (this month) + AR Impact (this month) + AP paid impact + provisional
    const openingBalance = carriedBalance + income - spending - saved + arImpact + apImpact + provImpact;

    return openingBalance;
}

function calculateRecordBalanceEffect(record) {
    if (record.isProjected || record.isCarryover) return 0;
    if (record.type === 'account_receivable' && record.carriedForwardFrom) return 0;

    if (record.formatType === 'combined' && Array.isArray(record.combinedTransactions)) {
        return record.combinedTransactions.reduce((effect, transaction) => {
            const amount = (parseFloat(transaction.amount) || 0) * (parseInt(transaction.quantity) || 1);
            if (record.savingsAccountId || transaction.savingsAccountId) {
                return effect - (transaction.type === 'income' ? amount : 0);
            }
            if (transaction.type === 'income') return effect + amount;
            if (transaction.type === 'spending') return effect - amount;
            return effect;
        }, 0);
    }

    const amount = parseFloat(record.amount) || 0;
    if (record.isSavingsTransfer || record.category === 'Savings Transfer' || record.type === 'savings_transfer') {
        return record.savingsTransactionType === 'deposit' || record.type === 'income' || !record.savingsTransactionType
            ? -amount
            : 0;
    }
    if (record.isCarriedDebt) return 0;
    if (record.type === 'income') return record.excludeFromIncomeTotals ? 0 : amount;
    if (record.type === 'spending' || record.type === 'provisional' || record.type === 'debt_repayment') return -amount;
    if (record.type === 'account_receivable' && !record.collected) return -getAROutstandingAmount(record);
    if (record.type === 'account_payable') return -(parseFloat(record.paidAmount) || 0);
    return 0;
}

function formatCurrency(amount) {
    return amount.toLocaleString('en-US', { 
        minimumFractionDigits: 0, 
        maximumFractionDigits: 2 
    });
}

// Monthly Balance Carry-Over Handler
async function handleCarryOverToggle() {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1-indexed

    // Get current settings for this month
    const settings = await getMonthlyBalanceSettings(currentYear, currentMonth);
    const currentCarryOver = settings ? settings.carryOver : false;

    // Toggle the setting
    const newCarryOver = !currentCarryOver;

    // Save as global default for future months
    localStorage.setItem('floosy_carry_over_default', newCarryOver);

    // If enabling carry-over, calculate and store the current balance as remaining balance
    // This is now just a snapshot, the actual carry-over is calculated live
    let remainingBalance = 0;
    if (newCarryOver) {
        remainingBalance = await calculateCurrentMonthRemainingBalance(currentYear, currentMonth);
    }

    // Save the setting
    await setMonthlyBalanceCarryOver(currentYear, currentMonth, newCarryOver, remainingBalance);

    // Update UI
    updateCarryOverUI(newCarryOver, remainingBalance);

    // Refresh dashboard to show updated balance
    await renderDashboard();

    showToast(newCarryOver ? 'Balance will carry over to next month' : 'Balance starts fresh each month', 'info');
}

/**
 * Gets the carried balance from the previous month live.
 * If carry-over is enabled for the previous month, it recursively calculates its balance.
 */
async function getLiveCarriedBalance(year, month) {
    // Get previous month
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;

    // Check if carry-over is enabled for the previous month
    const settings = await getMonthlyBalanceSettings(prevYear, prevMonth);

    if (settings && settings.carryOver) {
        // Recursively calculate the balance for the previous month
        // This ensures changes multiple months back propagate forward instantly
        return await calculateCurrentMonthRemainingBalance(prevYear, prevMonth);
    }

    return 0;
}

// Calculate the remaining balance for a specific month
async function calculateCurrentMonthRemainingBalance(year, month) {
    // Get all records for this month
    const monthRecords = records.filter(r => {
        const d = parseDateLocal(r.date);
        return d.getFullYear() === year && d.getMonth() === month - 1;
    });

    // Carry-over transactions are the source of truth for the month's opening balance.
    const storedCarryoverBalance = monthRecords
        .filter(r => r.isCarryover)
        .reduce((sum, r) => sum + (parseFloat(r.amount) || 0), 0);
    const hasStoredCarryover = monthRecords.some(r => r.isCarryover);
    const carriedBalance = hasStoredCarryover
        ? storedCarryoverBalance
        : await getLiveCarriedBalance(year, month);

    let income = 0;
    let spending = 0;
    let saved = 0;
    let arImpact = 0;
    let apImpact = 0;
    let provImpact = 0;
    let debtRepayments = 0;

    monthRecords.forEach(r => {
        // Skip projected/expected income - they don't affect actual balance
        if (r.isProjected) return;
        // Skip carryover records - they're already accounted for in carriedBalance
        if (r.isCarryover) return;

        if (r.formatType === 'combined' && r.combinedTransactions) {
            r.combinedTransactions.forEach(ct => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;

                // Savings deposits funded from Current Balance reduce cash as Saved;
                // savings withdrawals do not affect the wallet balance.
                const isComponentSavingsTransfer = !!(r.savingsAccountId || ct.savingsAccountId);
                if (isComponentSavingsTransfer) {
                    if (ct.type === 'income') saved += totalAmount;
                    return;
                }

                if (ct.type === 'income') {
                    income += totalAmount;
                } else if (ct.type === 'spending') {
                    spending += totalAmount;
                }
            });
        } else {
            const amount = parseFloat(r.amount) || 0;

            if (r.type === 'debt_repayment') {
                debtRepayments += amount;
                return;
            }

            // Current Balance -> Savings is Saved, while Savings spending is isolated.
            if (r.isSavingsTransfer) {
                if (r.savingsTransactionType === 'deposit' || r.type === 'income') saved += amount;
                return;
            }

            if (r.type === 'income') {
                income += amount;
            } else if (r.type === 'spending') {
                spending += amount;
            } else if (r.type === 'account_receivable' && !r.collected && !r.carriedForwardFrom) {
                arImpact -= Math.max(0, amount - (r.collectedAmount || 0));
            } else if (r.type === 'account_payable') {
                apImpact -= parseFloat(r.paidAmount) || 0;
            } else if (r.type === 'provisional') {
                provImpact += provisionalBalanceEffectInMonth(r, year, month);
            }
        }
    });

    records.forEach(r => {
        if (r.type !== 'provisional' || r.isProjected) return;
        const d = parseDateLocal(r.date);
        if (d.getFullYear() === year && d.getMonth() === month - 1) return;
        provImpact += provisionalBalanceEffectInMonth(r, year, month);
    });

    // We need to calculate the balance by excluding the portion of income that went to savings
    const walletIncome = monthRecords
        .filter(r => !r.isSavingsTransfer && !r.isProjected && !r.isCarryover)
        .reduce((sum, r) => {
            if (r.formatType === 'combined' && r.combinedTransactions) {
                // Only include income components, exclude savings transfers
                return sum + r.combinedTransactions
                    .filter(ct => ct.type === 'income' && !(r.savingsAccountId || ct.savingsAccountId))
                    .reduce((s, ct) => s + ((parseFloat(ct.amount) || 0) * (parseInt(ct.quantity) || 1)), 0);
            } else if (r.type === 'income') {
                // Single income record (non-savings, non-combined)
                return sum + (parseFloat(r.amount) || 0);
            }
            return sum;
        }, 0);

    return carriedBalance + walletIncome - spending - saved - debtRepayments + arImpact + apImpact + provImpact;
}

// Update the carry-over button UI
function updateCarryOverUI(carryOver, remainingBalance = 0) {
    const carryOverBtn = document.getElementById('carry-over-btn');
    const carryOverText = document.getElementById('carry-over-text');
    const carryOverHint = document.getElementById('carry-over-hint');

    if (!carryOverBtn || !carryOverText || !carryOverHint) return;

    if (carryOver) {
        carryOverBtn.classList.add('active');
        carryOverText.textContent = `Carry Over: $${formatCurrency(Math.abs(remainingBalance))}`;
        carryOverHint.textContent = remainingBalance >= 0
            ? `+$${formatCurrency(remainingBalance)} will be added next month`
            : `-$${formatCurrency(Math.abs(remainingBalance))} deficit will carry over`;
        carryOverHint.classList.add('carry-active');
    } else {
        carryOverBtn.classList.remove('active');
        carryOverText.textContent = 'Start Fresh (No Carry-Over)';
        carryOverHint.textContent = 'Balance starts at 0 each month';
        carryOverHint.classList.remove('carry-active');
    }
}

// Test function for monthly balance reset
function testMonthlyBalanceReset() {
    // Create test records spanning multiple months
    const testRecords = [
        { id: 1, date: '2027-02-15', type: 'income', amount: 1000, formatType: 'single' },
        { id: 2, date: '2027-02-20', type: 'spending', amount: 200, formatType: 'single' },
        { id: 3, date: '2027-03-01', type: 'income', amount: 500, formatType: 'single' },
        { id: 4, date: '2027-03-05', type: 'spending', amount: 100, formatType: 'single' },
        { id: 5, date: '2027-03-10', type: 'income', amount: 300, formatType: 'single' }
    ];

    // Temporarily replace records with test data
    const originalRecords = records;
    records = testRecords;

    // Test February transaction (should have opening balance of 0)
    const febBalance = calculateBalanceAtTransaction('2027-02-20', 2);
    console.log('February transaction opening balance:', febBalance); // Should be 1000

    // Test March transaction (should have opening balance of 0, ignoring February)
    const marchBalance = calculateBalanceAtTransaction('2027-03-05', 4);
    console.log('March transaction opening balance:', marchBalance); // Should be 500

    // Test later March transaction (should include earlier March transactions)
    const lateMarchBalance = calculateBalanceAtTransaction('2027-03-10', 5);
    console.log('Late March transaction opening balance:', lateMarchBalance); // Should be 500 + (-100) = 400

    // Restore original records
    records = originalRecords;

    console.log('Monthly balance reset test completed');
}

function setMoreMenuOpen(isOpen) {
    const moreToggle = document.getElementById('nav-more-toggle');
    const moreMenu = document.getElementById('nav-more-menu');
    if (!moreToggle || !moreMenu) return;
    moreMenu.hidden = !isOpen;
    moreToggle.setAttribute('aria-expanded', String(isOpen));
    document.body.classList.toggle('more-menu-open', isOpen);
}

async function refreshDebtReminders() {
    try {
        // const debts = await getAll(STORE_DEBTS);
        const debts = (await getAll(STORE_DEBTS)).map(debtNormalize);
        const today = new Date();
        const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate());
        const dueSoon = [];
        const overdue = [];
        if (currentTab === 'debts') {
            document.querySelectorAll('[data-debt-reminder-status]').forEach(badge => badge.remove());
        }
        debts.forEach(debt => {
            if (debt.status !== 'active' || !debt.reminderEnabled ||
                typeof debtGetNextPaymentDate !== 'function') return;
            const dueDate = debtGetNextPaymentDate(debt);
            if (!dueDate) return;
            const date = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate());
            const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) -
                Date.UTC(todayStart.getFullYear(), todayStart.getMonth(), todayStart.getDate())) / 86400000);
            const reminderDays = Math.max(0, Number(debt.reminderDaysBefore) || 0);
            const status = days < 0 ? 'overdue' : days <= reminderDays ? 'soon' : '';
            if (status === 'overdue') overdue.push(debt);
            if (status === 'soon') dueSoon.push(debt);

            if (currentTab === 'debts') {
                const card = [...document.querySelectorAll('.debt-card')].find(item =>
                    String(item.querySelector('[data-debt-id]')?.dataset.debtId) === String(debt.id)
                );
                const badges = card?.querySelector('.debt-card-badges');
                if (badges) {
                    badges.querySelector('[data-debt-reminder-status]')?.remove();
                    if (status) {
                        const badge = document.createElement('span');
                        // badge.className = `debt-reminder-badge debt-reminder-badge--${status}`;
                        badge.className = `debt-type-chip debt-due debt-due--${status}`;
                        badge.dataset.debtReminderStatus = status;
                        badge.textContent = status === 'overdue' ? 'Overdue' : 'Due soon';
                        badges.appendChild(badge);
                    }
                }
            }
        });
        if (dueSoon.length || overdue.length) {
            const reminderSignature = [
                formatDateLocal(todayStart),
                `overdue:${overdue.map(debt => String(debt.id)).sort().join(',')}`,
                `soon:${dueSoon.map(debt => String(debt.id)).sort().join(',')}`
            ].join('|');
            const storageKey = 'floosy_debt_reminder_signature';
            if (localStorage.getItem(storageKey) !== reminderSignature) {
                localStorage.setItem(storageKey, reminderSignature);
                showToast(
                    `${overdue.length} overdue payment${overdue.length === 1 ? '' : 's'}; ` +
                    `${dueSoon.length} due soon.`,
                    'warning'
                );
            }
        }
    } catch (error) {
        console.error('Could not load debt reminders:', error);
        showToast(`Could not load debt reminders: ${error.message}`, 'error');
    }
}

async function refreshDebtTabSummary() {
    const remainingElement = document.getElementById('debts-summary-remaining');
    const monthlyElement = document.getElementById('debts-summary-monthly');
    const countElement = document.getElementById('debts-summary-count');
    const dateElement = document.getElementById('debts-summary-date');
    if (!remainingElement || !monthlyElement || !countElement || !dateElement) return;
    try {
        // const activeDebts = (await getAll(STORE_DEBTS))
        //     .filter(debt => debt.status === 'active');
        const activeDebts = (await getAll(STORE_DEBTS))
            .map(debtNormalize)
            .filter(debt => debt.status === 'active');
        let remainingCents = 0;
        let monthlyCommitmentCents = 0;
        const completionDates = [];
        activeDebts.forEach(debt => {
            const state = debtGetState(debt);
            const debtRemainingCents = Math.max(0, Math.round(debtRoundCents(state.balance) * 100));
            const installmentCents = Math.max(0, Math.round(debtRoundCents(debt.monthlyPayment) * 100));
            const frequency = Math.max(1, Number(debt.frequencyMonths) || 1);
            remainingCents += debtRemainingCents;
            monthlyCommitmentCents += Math.round(installmentCents / frequency);
            if (debt.kind === 'subscription') return;

            if (debt.termMonths !== null && debt.termMonths !== undefined &&
                typeof debtGetLastPaymentDate === 'function') {
                const lastPaymentDate = debtGetLastPaymentDate(debt);
                if (lastPaymentDate) completionDates.push({ date: lastPaymentDate, estimate: false });
                return;
            }
            if (debtRemainingCents > 0 && installmentCents > 0 &&
                typeof debtGetNextPaymentDate === 'function') {
                const nextPaymentDate = debtGetNextPaymentDate(debt);
                if (!nextPaymentDate) return;
                const remainingPayments = Math.ceil(debtRemainingCents / installmentCents);
                completionDates.push({
                    date: debtAddMonths(nextPaymentDate, (remainingPayments - 1) * frequency),
                    estimate: true
                });
            }
        });
        const latestCompletion = completionDates.reduce((latest, item) =>
            !latest || item.date > latest.date ? item : latest, null);
        remainingElement.textContent = `$${formatCurrency(remainingCents / 100)}`;
        monthlyElement.textContent = `$${formatCurrency(monthlyCommitmentCents / 100)}`;
        countElement.textContent = String(activeDebts.length);
        dateElement.textContent = latestCompletion
            ? `${latestCompletion.date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}` +
                `${latestCompletion.estimate ? ' (estimate)' : ''}`
            : 'n/a';
    } catch (error) {
        console.error('Could not update debt summary:', error);
        showToast(`Could not update debt summary: ${error.message}`, 'error');
    }
}

async function refreshData() {
    records = await getAll(STORE_RECORDS);
    categories = await getAll(STORE_CATEGORIES);
    await ensureDebtRepaymentCategory();
    categories.sort((a, b) => a.name.localeCompare(b.name));
    people = await getAll(STORE_PEOPLE);
    // new: load savings
    savingsAccounts = await getAll(STORE_SAVINGS_ACCOUNTS);
    
    // Ensure all accounts have a displayOrder
    let needsOrderUpdate = false;
    savingsAccounts.forEach((acc, i) => {
        if (acc.displayOrder === undefined) {
            acc.displayOrder = i;
            needsOrderUpdate = true;
        }
    });
    
    if (needsOrderUpdate) {
        for (const acc of savingsAccounts) {
            await updateRecord(STORE_SAVINGS_ACCOUNTS, acc);
        }
    }
    
    savingsAccounts.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    savingsTransactions = await getAll(STORE_SAVINGS_TRANSACTIONS);
    // load budget limits
    budgetLimits = await getAll(STORE_BUDGET_LIMITS);
    // load recurring income templates
    recurringIncomeTemplates = await getAll(STORE_RECURRING_INCOME);
    savingsPage = {}; // start pages over so user sees first page after data change
    updateCategoryDropdowns();
    updatePersonDropdown();
    updateSavingsAccountDropdown();
    populateYearFilter();
    populateAnalyticsFilterDropdowns();

    await renderAll();
    await refreshDebtReminders();
    if (currentTab === 'debts') await refreshDebtTabSummary();
}

async function ensureDebtRepaymentCategory() {
    const categoryName = 'Debt Repayment';
    const existingCategory = categories.find(category =>
        category.name.trim().toLowerCase() === categoryName.toLowerCase()
    );

    if (existingCategory) {
        const requiredCategory = { ...existingCategory, name: categoryName, type: 'spending' };
        if (existingCategory.name !== categoryName || existingCategory.type !== 'spending') {
            await updateRecord(STORE_CATEGORIES, requiredCategory);
            Object.assign(existingCategory, requiredCategory);
        }
    } else {
        const id = await add(STORE_CATEGORIES, {
            name: categoryName,
            type: 'spending',
            color: '#355872',
            icon: 'fa-credit-card'
        });
        categories.push({ id, name: categoryName, type: 'spending', color: '#355872', icon: 'fa-credit-card' });
    }

    for (const record of records) {
        if (record.type === 'debt_repayment' && record.category !== categoryName) {
            record.category = categoryName;
            await updateRecord(STORE_RECORDS, record);
        }
    }
}

async function switchTab(tabId) {
    setMoreMenuOpen(false);
    if (currentTab === tabId) return;
    currentTab = tabId;
    navLinks.forEach(link => {
        link.classList.toggle('active', link.getAttribute('data-tab') === tabId);
    });
    const moreNavItem = document.querySelector('.nav-more');
    if (moreNavItem) moreNavItem.classList.toggle('has-active', tabId === 'analytics' || tabId === 'settings' || tabId === 'debts');
    tabContents.forEach(content => {
        content.classList.toggle('active', content.id === tabId);
    });
    tabTitle.textContent = tabId.charAt(0).toUpperCase() + tabId.slice(1);

    // Set default analytics filters when switching to analytics tab
    if (tabId === 'analytics') {
        const analyticsYearSelect = document.getElementById('analytics-filter-year');
        const analyticsMonthSelect = document.getElementById('analytics-filter-month');
        
        if (analyticsYearSelect && analyticsMonthSelect) {
            // Set defaults if either filter is empty
            if (!analyticsYearSelect.value || !analyticsMonthSelect.value) {
                const now = new Date();
                const currentYear = now.getFullYear().toString();
                const currentMonth = (now.getMonth() + 1).toString();
                
                analyticsYearSelect.value = currentYear;
                analyticsMonthSelect.value = currentMonth;
                
                // Trigger change events to re-render analytics
                analyticsYearSelect.dispatchEvent(new Event('change'));
                analyticsMonthSelect.dispatchEvent(new Event('change'));
            }
        }
    }

    const header = document.querySelector('header');
    if (header) {
        header.classList.toggle('dashboard-header-hide', tabId === 'dashboard');
    }
    const headerFiltersBtn = document.getElementById('header-filters-btn');
    const userInfo = document.querySelector('.user-info');

    // Show floating user-info on selected secondary tabs.
    const showUserInfoTabs = ['planner', 'analytics', 'budget', 'savings', 'settings', 'debts'];
    if (userInfo) {
        userInfo.style.display = showUserInfoTabs.includes(tabId) ? 'flex' : 'none';
        userInfo.classList.toggle('analytics-active', tabId === 'analytics');
    }

    // Update tab name inside user-info box
    const tabNameBadgeUserInfo = document.getElementById('tab-name-badge-userinfo');
    if (tabNameBadgeUserInfo) {
        if (showUserInfoTabs.includes(tabId)) {
            tabNameBadgeUserInfo.textContent = tabId.charAt(0).toUpperCase() + tabId.slice(1);
            tabNameBadgeUserInfo.style.display = 'inline-block';
        } else {
            tabNameBadgeUserInfo.style.display = 'none';
        }
    }
    if (debtsBetaHeader) debtsBetaHeader.hidden = tabId !== 'debts';

    if (headerFiltersBtn) {
        headerFiltersBtn.style.display = tabId === 'analytics' ? '' : 'none';
        headerFiltersBtn.classList.remove('active');
    }
    const clearAnalyticsFiltersHeaderBtn = document.getElementById('clear-analytics-filters-btn');
    if (clearAnalyticsFiltersHeaderBtn) {
        clearAnalyticsFiltersHeaderBtn.style.display = tabId === 'analytics' ? '' : 'none';
    }

    // Close any open filter panels when switching tabs
    const idsToHide = [
        'records-filter-controls',
        'records-filter-panel',
        'analytics-filter-controls',
        'analytics-filter-panel'
    ];
    idsToHide.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.style.display = 'none';
            el.classList?.remove('active');
        }
    });

    // Remove body scroll lock class when switching tabs
    document.body.classList.remove('filter-open');

    await renderAll();
    if (tabId === 'debts') {
        await refreshDebtTabSummary();
        await refreshDebtReminders();
        openDebtsBetaNotice();
    }
    if (tabId === 'savings') {
        updateSavingsAccountNameMarquees();
    }

    // Scroll to top on tab switch
    window.scrollTo({ top: 0, behavior: 'instant' });
}

function openDebtsBetaNotice() {
    if (!debtsBetaNoticeModal || localStorage.getItem('floosy_debts_beta_notice_seen') === 'true') return;
    debtsBetaNoticeModal.classList.add('active');
    debtsBetaNoticeModal.setAttribute('aria-hidden', 'false');
    debtsBetaNoticeOkBtn?.focus();
}

function closeDebtsBetaNotice() {
    if (!debtsBetaNoticeModal) return;
    localStorage.setItem('floosy_debts_beta_notice_seen', 'true');
    debtsBetaNoticeModal.classList.remove('active');
    debtsBetaNoticeModal.setAttribute('aria-hidden', 'true');
    document.getElementById('nav-more-toggle')?.focus();
}

async function renderAll() {
    if (currentTab === 'dashboard') await renderDashboard();
    else if (currentTab === 'planner') await renderPlanner();
    else if (currentTab === 'analytics') await renderAnalytics();
    else if (currentTab === 'settings') renderSettings();
    else if (currentTab === 'savings') renderSavings();
    else if (currentTab === 'budget') renderBudget();
    else if (currentTab === 'debts') await renderDebts();
}

// Dashboard Functions

// Create carryover transaction record if it doesn't exist
async function ensureCarryoverRecord(year, month) {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1; // 1-indexed
    
    // Only create carryover record for current month
    if (year !== currentYear || month !== currentMonth) {
        return;
    }
    
    // A prior-month deficit is tracked separately as debt, even when cash carry-over is disabled.
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const prevSettings = await getMonthlyBalanceSettings(prevYear, prevMonth);

    const previousClosingBalance = await calculateCurrentMonthRemainingBalance(prevYear, prevMonth);
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const monthStart = new Date(year, month - 1, 1);
    const monthEnd = new Date(year, month, 0);
    const legacyNegativeCarryover = records.find(r => {
        if (!r.isCarryover || (parseFloat(r.amount) || 0) >= 0) return false;
        const date = parseDateLocal(r.date);
        return date >= monthStart && date <= monthEnd;
    });

    if (legacyNegativeCarryover) {
        legacyNegativeCarryover.amount = 0;
        await updateRecord(STORE_RECORDS, legacyNegativeCarryover);
    }

    const existingDebt = records.find(r => r.isCarriedDebt && r.debtMonthKey === monthKey);
    const debtPayments = existingDebt
        ? records
            .filter(record => record.type === 'debt_repayment' && record.debtId === existingDebt.id)
            .reduce((total, record) => total + (parseFloat(record.amount) || 0), 0)
        : 0;

    if (previousClosingBalance < -0.01) {
        const originDate = new Date(prevYear, prevMonth - 1, 1);
        const originRecordIds = getCarriedDebtOriginIds(prevYear, prevMonth);
        const debtAmount = Math.abs(previousClosingBalance);

        if (!existingDebt) {
            const debtRecord = {
                type: 'carried_debt',
                formatType: 'single',
                item: `Carried shortfall from ${originDate.toLocaleString('default', { month: 'long', year: 'numeric' })}`,
                category: 'Prior Debt',
                amount: debtAmount,
                date: formatDateLocal(monthStart),
                timestamp: Date.now(),
                isCarriedDebt: true,
                debtMonthKey: monthKey,
                originMonthKey: `${prevYear}-${String(prevMonth).padStart(2, '0')}`,
                originRecordIds,
                notes: `Unfunded balance from ${originDate.toLocaleString('default', { month: 'long', year: 'numeric' })}`
            };
            const debtId = await add(STORE_RECORDS, debtRecord);
            debtRecord.id = debtId;
            records.push(debtRecord);
        } else {
            existingDebt.amount = Math.max(debtAmount, debtPayments);
            existingDebt.originRecordIds = originRecordIds;
            await updateRecord(STORE_RECORDS, existingDebt);
        }
    } else if (existingDebt) {
        if (debtPayments > 0) {
            existingDebt.amount = debtPayments;
            existingDebt.originRecordIds = getCarriedDebtOriginIds(prevYear, prevMonth);
            await updateRecord(STORE_RECORDS, existingDebt);
        } else {
            await remove(STORE_RECORDS, existingDebt.id);
            records = records.filter(record => record.id !== existingDebt.id);
        }
    }

    if (previousClosingBalance > 0.01 && prevSettings?.carryOver) {
        const existingCarryover = records.find(r => {
            const date = parseDateLocal(r.date);
            return date >= monthStart && date <= monthEnd && r.isCarryover;
        });

        if (existingCarryover) return;

        const carryoverRecord = {
            type: 'income',
            category: 'Balance Carryover',
            amount: previousClosingBalance,
            date: formatDateLocal(monthStart),
            notes: `Balance carried over from ${new Date(prevYear, prevMonth - 1).toLocaleString('default', { month: 'long', year: 'numeric' })}`,
            excludeFromIncomeTotals: true,
            isCarryover: true
        };
        const carryoverId = await add(STORE_RECORDS, carryoverRecord);
        carryoverRecord.id = carryoverId;
        records.push(carryoverRecord);
    }
}

function getCarriedDebtOutstanding(debtRecord, asOfDate = new Date()) {
    const paidAmount = records
        .filter(record => record.type === 'debt_repayment' && record.debtId === debtRecord.id)
        .filter(record => parseDateLocal(record.date) <= asOfDate)
        .reduce((total, record) => total + (parseFloat(record.amount) || 0), 0);
    return Math.max(0, (parseFloat(debtRecord.amount) || 0) - paidAmount);
}

function hasCarriedDebtPaymentInPeriod(debtRecord, year, month) {
    return records.some(record => {
        if (record.type !== 'debt_repayment' || record.debtId !== debtRecord.id) return false;
        const date = parseDateLocal(record.date);
        return (!year || date.getFullYear().toString() === year) &&
            (!month || (date.getMonth() + 1).toString().padStart(2, '0') === month);
    });
}

function getCarriedDebtTotal(year, month) {
    const monthEnd = new Date(year, month, 0, 23, 59, 59, 999);
    return records
        .filter(record => record.isCarriedDebt && parseDateLocal(record.date) <= monthEnd)
        .reduce((total, record) => total + getCarriedDebtOutstanding(record, monthEnd), 0);
}

function getCarriedDebtOriginIds(year, month) {
    const openingCash = records
        .filter(record => record.isCarryover && isDateInMonth(record.date, year, month))
        .reduce((sum, record) => sum + (parseFloat(record.amount) || 0), 0);

    const monthRecords = records
        .filter(record => {
            if (record.isProjected || record.isCarryover || record.isCarriedDebt) return false;
            return isDateInMonth(record.date, year, month);
        })
        .sort((a, b) => {
            const dateCompare = parseDateLocal(a.date) - parseDateLocal(b.date);
            if (dateCompare !== 0) return dateCompare;
            return (a.timestamp || 0) - (b.timestamp || 0) || Number(a.id) - Number(b.id);
        });

    let running = openingCash;
    let originIds = [];
    monthRecords.forEach(record => {
        const effect = calculateRecordBalanceEffect(record);
        running += effect;
        if (running >= -0.01) {
            originIds = [];
        } else if (effect < -0.01) {
            originIds.push(record.id);
        }
    });
    return originIds;
}

function getCarriedDebtOriginAmounts(debtRecord) {
    const [year, month] = (debtRecord.originMonthKey || '').split('-').map(Number);
    if (!year || !month) return new Map();

    const openingCash = records
        .filter(record => record.isCarryover && isDateInMonth(record.date, year, month))
        .reduce((sum, record) => sum + (parseFloat(record.amount) || 0), 0);
    const monthRecords = records
        .filter(record => {
            if (record.isProjected || record.isCarryover || record.isCarriedDebt) return false;
            return isDateInMonth(record.date, year, month);
        })
        .sort((a, b) => {
            const dateCompare = parseDateLocal(a.date) - parseDateLocal(b.date);
            if (dateCompare !== 0) return dateCompare;
            return (a.timestamp || 0) - (b.timestamp || 0) || Number(a.id) - Number(b.id);
        });

    let runningBalance = openingCash;
    const contributions = new Map();
    monthRecords.forEach(record => {
        const effect = calculateRecordBalanceEffect(record);
        if (effect < -0.01) {
            const contribution = Math.max(0, -effect - Math.max(0, runningBalance));
            if (contribution > 0.01) {
                contributions.set(record.id, (contributions.get(record.id) || 0) + contribution);
            }
        } else if (effect > 0.01 && runningBalance < 0) {
            let amountToApply = effect;
            for (const [originId, contribution] of contributions) {
                const applied = Math.min(amountToApply, contribution);
                const remaining = contribution - applied;
                if (remaining <= 0.01) {
                    contributions.delete(originId);
                } else {
                    contributions.set(originId, remaining);
                }
                amountToApply -= applied;
                if (amountToApply <= 0.01) break;
            }
        }

        runningBalance += effect;
        if (runningBalance >= -0.01) contributions.clear();
    });

    const originIds = new Set((debtRecord.originRecordIds || []).map(Number));
    return new Map([...contributions].filter(([originId]) => originIds.has(Number(originId))));
}

function findCarriedDebtForOrigin(recordId) {
    return records.find(record =>
        record.isCarriedDebt &&
        Array.isArray(record.originRecordIds) &&
        record.originRecordIds.some(originId => Number(originId) === Number(recordId))
    );
}

function setupCarriedDebtRepaymentListeners() {
    const overlay = document.getElementById('debt-repayment-overlay');
    const closeButton = document.getElementById('close-debt-repayment-card');
    const cancelButton = document.getElementById('cancel-debt-repayment');
    const confirmButton = document.getElementById('confirm-debt-repayment');
    const availableButton = document.getElementById('debt-repay-available-btn');
    const amountInput = document.getElementById('debt-repayment-amount');

    overlay?.addEventListener('click', closeCarriedDebtRepayment);
    closeButton?.addEventListener('click', closeCarriedDebtRepayment);
    cancelButton?.addEventListener('click', closeCarriedDebtRepayment);
    confirmButton?.addEventListener('click', processCarriedDebtRepayment);
    availableButton?.addEventListener('click', () => {
        if (!currentCarriedDebtRepayment || !amountInput) return;
        const repayable = Math.min(
            currentCarriedDebtRepayment.outstanding,
            currentCarriedDebtRepayment.availableBalance
        );
        amountInput.value = repayable.toFixed(2);
    });
    document.getElementById('debt-repay-full-btn')?.addEventListener('click', () => {
        if (!currentCarriedDebtRepayment || !amountInput) return;
        amountInput.value = Math.min(
            currentCarriedDebtRepayment.outstanding,
            currentCarriedDebtRepayment.availableBalance
        ).toFixed(2);
    });
    amountInput?.addEventListener('keypress', (event) => {
        if (event.key === 'Enter') processCarriedDebtRepayment();
    });
}

async function openCarriedDebtRepayment(debtId) {
    const debtRecord = records.find(record => record.isCarriedDebt && record.id === debtId);
    if (!debtRecord) {
        showToast('This carried debt could not be found.', 'error');
        return;
    }

    const now = new Date();
    const availableBalance = Math.max(0, await calculateCurrentMonthRemainingBalance(
        now.getFullYear(),
        now.getMonth() + 1
    ));
    const outstanding = getCarriedDebtOutstanding(debtRecord);
    if (outstanding <= 0.01) {
        showToast('This carried debt has already been repaid.', 'info');
        return;
    }

    currentCarriedDebtRepayment = { debtId, outstanding, availableBalance };
    document.getElementById('debt-repayment-outstanding').textContent = `$${formatCurrency(outstanding)}`;
    document.getElementById('debt-repayment-available').textContent = `$${formatCurrency(availableBalance)}`;
    const amountInput = document.getElementById('debt-repayment-amount');
    amountInput.value = '';
    amountInput.max = Math.min(outstanding, availableBalance).toFixed(2);
    document.getElementById('debt-repay-available-btn').disabled = availableBalance <= 0;
    const fullButton = document.getElementById('debt-repay-full-btn');
    if (fullButton) {
        fullButton.disabled = availableBalance <= 0;
        fullButton.innerHTML = `<i class="fas fa-check"></i> Repay full ($${formatCurrency(Math.min(outstanding, availableBalance))})`;
    }
    document.getElementById('confirm-debt-repayment').disabled = availableBalance <= 0;

    document.getElementById('debt-repayment-card')?.classList.add('active');
    document.getElementById('debt-repayment-overlay')?.classList.add('active');
    setTimeout(() => amountInput.focus(), 100);
}

function closeCarriedDebtRepayment() {
    document.getElementById('debt-repayment-card')?.classList.remove('active');
    document.getElementById('debt-repayment-overlay')?.classList.remove('active');
    currentCarriedDebtRepayment = null;
}

async function processCarriedDebtRepayment() {
    if (!currentCarriedDebtRepayment) return;
    const amount = parseFloat(document.getElementById('debt-repayment-amount').value);
    const debtRecord = records.find(record => record.isCarriedDebt && record.id === currentCarriedDebtRepayment.debtId);
    if (!debtRecord) {
        showToast('This carried debt could not be found.', 'error');
        closeCarriedDebtRepayment();
        return;
    }

    const now = new Date();
    const currentBalance = await calculateCurrentMonthRemainingBalance(now.getFullYear(), now.getMonth() + 1);
    const availableBalance = Math.max(0, currentBalance);
    const outstanding = getCarriedDebtOutstanding(debtRecord);
    if (!Number.isFinite(amount) || amount <= 0) {
        showToast('Enter a valid repayment amount.', 'error');
        return;
    }
    if (amount > outstanding + 0.001) {
        showToast(`Repayment cannot exceed the outstanding debt of $${formatCurrency(outstanding)}.`, 'error');
        return;
    }
    if (amount > availableBalance + 0.001) {
        showToast(`Repayment cannot exceed the available balance of $${formatCurrency(availableBalance)}.`, 'error');
        return;
    }

    try {
        await add(STORE_RECORDS, {
            type: 'debt_repayment',
            formatType: 'single',
            item: 'Prior debt repayment',
            category: 'Debt Repayment',
            amount,
            date: formatDateLocal(now),
            timestamp: Date.now(),
            debtId: debtRecord.id,
            isDebtRepayment: true,
            notes: `Repayment toward ${debtRecord.item}`
        });
        closeCarriedDebtRepayment();
        await refreshData();
        renderBudget();
        showToast(`Debt repayment of $${formatCurrency(amount)} recorded.`, 'success');
    } catch (error) {
        console.error('Error recording carried debt repayment:', error);
        showToast(`Error recording repayment: ${error.message || error}`, 'error');
    }
}

async function undoCarriedDebtRepayment(repaymentId) {
    const repayment = records.find(record =>
        record.id === repaymentId && record.type === 'debt_repayment'
    );
    if (!repayment) {
        showToast('This debt repayment could not be found.', 'error');
        return;
    }

    const debt = records.find(record =>
        record.isCarriedDebt && record.id === repayment.debtId
    );
    if (!debt) {
        showToast('The carried debt for this repayment could not be found.', 'error');
        return;
    }

    if (!await showConfirm(`Undo the $${formatCurrency(parseFloat(repayment.amount) || 0)} debt repayment? The amount will be restored to your balance.`)) {
        return;
    }

    try {
        await remove(STORE_RECORDS, repayment.id);
        await refreshData();
        renderBudget();
        showToast('Debt repayment undone and balance restored.', 'success');
    } catch (error) {
        console.error('Error undoing carried debt repayment:', error);
        showToast(`Error undoing repayment: ${error.message || error}`, 'error');
    }
}

async function renderDashboard() {
    // Get filter values
    const filterType = document.getElementById('dashboard-filter-type')?.value || 'all';
    const filterYearValue = document.getElementById('dashboard-filter-year')?.value;
    const filterMonthValue = document.getElementById('dashboard-filter-month')?.value;
    const filterPerson = document.getElementById('dashboard-filter-person')?.value;
    const filterCategoryValue = document.getElementById('dashboard-filter-category')?.value;

    const now = new Date();
    // Default context is current month/year
    const currentMonth = filterMonthValue ? (parseInt(filterMonthValue) - 1) : now.getMonth();
    const currentYear = filterYearValue ? parseInt(filterYearValue) : now.getFullYear();
    
    // Ensure the current month's carry-in is processed even when viewing another period.
    await ensureCarryoverRecord(now.getFullYear(), now.getMonth() + 1);

    const monthDisplay = document.getElementById('current-month-display');
    const heroMonthEl = document.getElementById('hero-month-display');

    // Update labels to reflect filtered month/year
    const displayDate = new Date(currentYear, currentMonth);
    let displayLabel = "";
    if (filterMonthValue && filterYearValue) {
        displayLabel = displayDate.toLocaleString('default', { month: 'short', year: 'numeric' });
    } else if (filterMonthValue) {
        displayLabel = displayDate.toLocaleString('default', { month: 'short' });
    } else if (filterYearValue) {
        displayLabel = filterYearValue;
    } else {
        displayLabel = now.toLocaleString('default', { month: 'short', year: 'numeric' });
    }

    if (monthDisplay) monthDisplay.textContent = displayLabel;
    if (heroMonthEl) {
        const shortDisplayDate = new Date(currentYear, currentMonth);
        const shortDisplayLabel = filterMonthValue
            ? (filterYearValue
                ? shortDisplayDate.toLocaleString('default', { month: 'short', year: 'numeric' })
                : shortDisplayDate.toLocaleString('default', { month: 'short' }))
            : filterYearValue
                ? filterYearValue
                : now.toLocaleString('default', { month: 'short', year: 'numeric' });
        heroMonthEl.textContent = shortDisplayLabel;
    }
    updateExportStatusUI();


    // Process records to expand combined transactions for KPI calculations
    const expandedRecords = [];
    records.forEach(r => {
        // Skip projected/expected income - they don't affect actual totals
        if (r.isProjected) return;

        if (r.formatType === 'combined' && r.combinedTransactions) {
            // Expand combined transactions into individual components
            r.combinedTransactions.forEach((ct, index) => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;

                // Check if this component is a savings transfer (parent has savingsAccountId or component has its own)
                const isComponentSavingsTransfer = !!(r.savingsAccountId || ct.savingsAccountId);

                expandedRecords.push({
                    ...r,
                    type: ct.type,
                    category: 'Combined',
                    actualCategory: ct.category,
                    person: ct.person || r.person,
                    item: ct.item || r.item,
                    amount: totalAmount,
                    quantity: quantity,
                    originalId: r.id,
                    isCombinedComponent: true,
                    componentIndex: index,
                    isSavingsTransfer: isComponentSavingsTransfer
                });
            });
        } else {
            // Ignore legacy carried-forward A/R duplicates (we keep the original record as the source of truth)
            if (!(r.type === 'account_receivable' && r.carriedForwardFrom)) {
                expandedRecords.push(r);
            }
        }
    });

    // Filter records for KPI calculation based on ALL active filters
    const kpiFilteredRecords = expandedRecords.filter(r => {
        const isSavings = !!r.isSavingsTransfer;

        // Type filter
        let typeMatch = true;
        if (filterType !== 'all') {
            if (filterType === 'savings') typeMatch = isSavings;
            else if (filterType === 'spending') typeMatch = (r.type === 'spending' || r.type === 'debt_repayment') && !isSavings;
            else if (filterType === 'income') typeMatch = r.type === 'income' && !isSavings; // Exclude savings transfers from income filter
            else if (filterType === 'account_receivable') typeMatch = r.type === 'account_receivable';
            else if (filterType === 'account_payable') typeMatch = r.type === 'account_payable';
            else if (filterType === 'provisional') typeMatch = r.type === 'provisional';
        }

        // Person/Category filters
        const personMatch = !filterPerson || r.person === filterPerson;
        let categoryMatch = !filterCategoryValue;
        if (filterCategoryValue) {
            const catToMatch = r.isCombinedComponent ? r.actualCategory : r.category;
            if (filterCategoryValue === 'all-income') {
                categoryMatch = r.type === 'income'; // Include savings income
            } else if (filterCategoryValue === 'all-spending') {
                categoryMatch = (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'account_receivable' || r.type === 'account_payable' || r.type === 'provisional') && !isSavings;
            } else {
                categoryMatch = catToMatch === filterCategoryValue;
            }
        }

        const d = (r.type === 'income' && !r.isProjected) ? getIncomeAttributionDate(r) : parseDateLocal(r.date);
        const yearMatch = !filterYearValue || d.getFullYear().toString() === filterYearValue;
        const monthMatch = !filterMonthValue || (d.getMonth() + 1).toString().padStart(2, '0') === filterMonthValue;

        let isInPeriod = false;
        if (!filterYearValue && !filterMonthValue) {
            // Default: current month
            isInPeriod = (d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear());
        } else {
            // Filtered period
            isInPeriod = yearMatch && monthMatch;
        }

        return typeMatch && isInPeriod && personMatch && categoryMatch;
    });

    const monthlyRecords = kpiFilteredRecords;

    // Get the year/month we're displaying
    const displayYear = filterYearValue ? parseInt(filterYearValue) : now.getFullYear();
    const displayMonth = filterMonthValue
        ? parseInt(filterMonthValue)
        : filterYearValue ? 12 : now.getMonth() + 1;

    // Calculate the remaining balance for current month (what will be carried TO next month)
    const currentLiveRemainingBalance = await calculateCurrentMonthRemainingBalance(displayYear, displayMonth);

    const actualYear = now.getFullYear();
    const actualMonth = now.getMonth() + 1;
    const currentMonthBalance = displayYear === actualYear && displayMonth === actualMonth
        ? currentLiveRemainingBalance
        : await calculateCurrentMonthRemainingBalance(actualYear, actualMonth);
    let currentSettings = await getMonthlyBalanceSettings(actualYear, actualMonth);

    if (!currentSettings) {
        const defaultCarryOver = localStorage.getItem('floosy_carry_over_default') === 'true';
        await setMonthlyBalanceCarryOver(actualYear, actualMonth, defaultCarryOver, currentMonthBalance);
        currentSettings = { carryOver: defaultCarryOver, remainingBalance: currentMonthBalance };
    }

    updateCarryOverUI(currentSettings.carryOver, currentMonthBalance);

    // Sync the live balance to the database cache if carry-over is active.
    if (currentSettings.carryOver &&
        Math.abs((currentSettings.remainingBalance || 0) - currentMonthBalance) > 0.001) {
        await setMonthlyBalanceCarryOver(actualYear, actualMonth, true, currentMonthBalance);
    }

    // Calculate income and spending (AR does NOT affect either - it's balance-only)
    let income = 0;
    let spending = 0;
    let saved = 0; // Track savings transfers separately
    let dashboardBalanceIncome = 0;
    let dashboardBalanceSpending = 0;

    // Debug: Log all savings transfers
    console.log('=== Processing monthly records ===', monthlyRecords.length);

    monthlyRecords.forEach(r => {
        // Skip projected/expected income - they don't affect actual balance
        if (r.isProjected) return;

        const amount = parseFloat(r.amount) || 0;

        // Process savings transfers: income-to-savings counts as 'saved' and deducts from balance
        if (r.isSavingsTransfer) {
            console.log(`Savings transfer: type=${r.type}, amount=${amount}, item=${r.item || r.category}`);
            if (r.savingsTransactionType === 'deposit' || r.type === 'income') {
                saved += amount;
                dashboardBalanceSpending += amount;
                console.log(`  -> Added to saved. Saved now: ${saved}. Deducted from wallet balance.`);
            }
            return;
        }

        if (r.type === 'income') {
            if (!incomeExcludedFromTotals(r)) {
                income += amount;
            }
            dashboardBalanceIncome += amount;
        } else if (r.type === 'spending') {
            spending += amount;
            dashboardBalanceSpending += amount;
        } else if (r.type === 'debt_repayment') {
            spending += amount;
            dashboardBalanceSpending += amount;
        }
        // account_receivable excluded - affects balance only, not income/spending
    });

    // Calculate AR impact on balance for current period (only PENDING AR reduces balance - collected has no effect)
    const arImpact = monthlyRecords
        .filter(r => r.type === 'account_receivable' && !r.collected)
        .reduce((sum, r) => sum - Math.max(0, (parseFloat(r.amount) || 0) - (r.collectedAmount || 0)), 0);

    // Current Balance = Money on hand = the amount that will be carried to next month
    // This represents actual cash in wallet (Income - Spent - Saved - AR)
    const currentBalance = currentLiveRemainingBalance;
    const openingBalance = currentBalance;
    const endingBalance = currentBalance;
    const balance = currentBalance;

    // Calculate Accounts Receivable (filter by selected person/category if applicable)
    const arPending = expandedRecords
        .filter(r => {
            if (r.type !== 'account_receivable' || r.collected) return false;

            const personMatch = !filterPerson || r.person === filterPerson;
            const categoryMatch = !filterCategoryValue || (r.isCombinedComponent ? r.actualCategory : r.category) === filterCategoryValue;

            return personMatch && categoryMatch;
        })
        .reduce((sum, r) => sum + Math.max(0, (parseFloat(r.amount) || 0) - (r.collectedAmount || 0)), 0);

    const apOutstanding = expandedRecords
        .filter(r => {
            if (r.type !== 'account_payable' || r.paid) return false;
            const personMatch = !filterPerson || r.person === filterPerson;
            const categoryMatch = !filterCategoryValue || (r.isCombinedComponent ? r.actualCategory : r.category) === filterCategoryValue;
            return personMatch && categoryMatch;
        })
        .reduce((sum, r) => sum + getAPOutstandingAmount(r), 0);

    const heldTotal = expandedRecords
        .filter(r => {
            if (r.type !== 'provisional') return false;
            const personMatch = !filterPerson || r.person === filterPerson;
            const categoryMatch = !filterCategoryValue || (r.isCombinedComponent ? r.actualCategory : r.category) === filterCategoryValue;
            return personMatch && categoryMatch;
        })
        .reduce((sum, r) => sum + getProvisionalHeld(r), 0);

    const incomeEl = document.getElementById('total-income');
    const spendingEl = document.getElementById('total-spending');
    const balanceEl = document.getElementById('total-balance');
    const arEl = document.getElementById('total-ar');
    const apEl = document.getElementById('total-ap');
    const heldEl = document.getElementById('total-held');
    const carriedDebtEl = document.getElementById('total-carried-debt');

    const carriedDebtTotal = getCarriedDebtTotal(displayYear, displayMonth);
    if (incomeEl) incomeEl.innerHTML = `<span class="dollar-positive">+$</span><span class="amount-num">${formatCurrency(income)}</span>`;
    if (spendingEl) spendingEl.innerHTML = `<span class="dollar-negative">-$</span><span class="amount-num">${formatCurrency(spending)}</span>`;
    if (balanceEl) {
        balanceEl.innerHTML = `<span class="${balance >= 0 ? 'dollar-positive' : 'dollar-negative'}">${balance >= 0 ? '+' : '-'}$</span><span class="amount-num">${formatCurrency(Math.abs(balance))}</span>`;
        const debtNote = document.getElementById('balance-debt-note');
        if (debtNote) {
            debtNote.hidden = carriedDebtTotal <= 0.01;
            debtNote.textContent = carriedDebtTotal > 0.01
                ? `Prior debt -$${formatCurrency(carriedDebtTotal)}`
                : '';
        }
    }
    if (arEl) arEl.innerHTML = `<span class="dollar-negative">-$</span><span class="amount-num">${formatCurrency(arPending)}</span>`;
    if (apEl) apEl.innerHTML = `<span class="ap-kpi-amount">$</span><span class="amount-num">${formatCurrency(apOutstanding)}</span>`;
    if (heldEl) heldEl.innerHTML = `<span class="held-kpi-amount">$</span><span class="amount-num">${formatCurrency(heldTotal)}</span>`;
    if (carriedDebtEl) carriedDebtEl.innerHTML = `<span class="dollar-negative">-$</span><span class="amount-num">${formatCurrency(carriedDebtTotal)}</span>`;
    const carriedDebtCard = document.querySelector('.carried-debt-kpi');
    if (carriedDebtCard) carriedDebtCard.classList.toggle('is-empty', carriedDebtTotal <= 0.01);

    // Update Mobile Hero Metrics
    // heroMonthEl update already handled above


    const heroSpendingEl = document.getElementById('hero-spending');
    const heroSavedEl = document.getElementById('hero-saved');
    const heroIncomeEl = document.getElementById('hero-income');
    const heroThisMonthValEl = document.getElementById('hero-this-month-val');
    const heroTrendIconEl = document.getElementById('hero-trend-icon');
    const heroBalanceLabelEl = document.querySelector('.hero-balance-label');
    const heroArDisplayEl = document.getElementById('hero-ar-display');
    const heroApDisplayEl = document.getElementById('hero-ap-display');
    const heroHeldDisplayEl = document.getElementById('hero-held-display');
    const heroDebtDisplayEl = document.getElementById('hero-debt-display');

    if (heroSpendingEl) heroSpendingEl.innerHTML = `<span class="dollar-icon spending-icon">$</span><span class="amount-num">${formatCurrency(spending)}</span>`;
    if (heroSavedEl) heroSavedEl.innerHTML = `Saved: <span class="dollar-icon savings-icon">$</span><span class="amount-num">${formatCurrency(saved)}</span>`;
    if (heroIncomeEl) heroIncomeEl.innerHTML = `<span class="dollar-icon income-icon">$</span><span class="amount-num">${formatCurrency(income)}</span>`;
    if (heroThisMonthValEl) {
        heroThisMonthValEl.innerHTML = `<span class="currency-sign" data-privacy-value>${balance >= 0 ? '+$' : '-$'}</span><span class="amount-num" data-privacy-value>${formatCurrency(Math.abs(balance))}</span>`;
    }

    // Show debt breakdown in hero section when debt is present
    const heroDebtBreakdownEl = document.getElementById('hero-debt-breakdown');
    const heroBalanceRow = document.querySelector('.hero-balance-row');
    if (heroDebtBreakdownEl) {
        heroDebtBreakdownEl.style.display = carriedDebtTotal > 0.01 ? 'inline' : 'none';
        heroDebtBreakdownEl.innerHTML = carriedDebtTotal > 0.01
            ? `(Debt: <span class="dollar-negative">-$</span><span class="amount-num" data-privacy-value>${formatCurrency(carriedDebtTotal)}</span>)`
            : '';
    }
    if (heroBalanceRow) heroBalanceRow.classList.toggle('has-debt', carriedDebtTotal > 0.01);
    if (heroBalanceLabelEl) {
        heroBalanceLabelEl.textContent = 'CURRENT BALANCE';
    }

    if (heroTrendIconEl) {
        // Trend based on balance (positive = up/green, negative = down/red)
        if (balance >= 0) {
            heroTrendIconEl.className = 'fas fa-arrow-trend-up trend-up';
        } else {
            heroTrendIconEl.className = 'fas fa-arrow-trend-down trend-down';
        }
    }
    if (heroArDisplayEl) {
        heroArDisplayEl.style.display = 'block';
        heroArDisplayEl.innerHTML = `AR: <span class="dollar-icon ar-icon">$</span><span class="amount-num">${formatCurrency(arPending)}</span>`;
    }
    if (heroApDisplayEl) {
        heroApDisplayEl.style.display = 'block';
        heroApDisplayEl.innerHTML = `AP: <span class="dollar-icon ap-icon">$</span><span class="amount-num">${formatCurrency(apOutstanding)}</span>`;
    }
    if (heroHeldDisplayEl) {
        heroHeldDisplayEl.style.display = 'block';
        heroHeldDisplayEl.innerHTML = `Held: <span class="dollar-icon held-icon">$</span><span class="amount-num">${formatCurrency(heldTotal)}</span>`;
    }
    if (heroDebtDisplayEl) {
        heroDebtDisplayEl.style.display = carriedDebtTotal > 0.01 ? 'flex' : 'none';
        heroDebtDisplayEl.innerHTML = `Debt: <span class="dollar-icon spending-icon">-$</span><span class="amount-num">${formatCurrency(carriedDebtTotal)}</span>`;
    }

    markDashboardKpiValuesPrivate();

    // Render records - pass ORIGINAL records (not expanded) so combined transactions appear as single entries
    // Only expand for the dashboard display list, not for KPI calculations which need to count each component
    const originalNonCarriedRecords = records.filter(r => !(r.type === 'account_receivable' && r.carriedForwardFrom));
    renderDashboardRecords(originalNonCarriedRecords);
    
    renderMonthCountdown();

    // Render planned cash-flow widget
    await renderUpcomingWidget();
}

// Helper function: Convert savings transactions to displayable record format
function convertSavingsTransactionsToRecords(savingsTxs, now) {
    return savingsTxs.filter(tx => !tx.linkedRecordId).map(tx => {
        const account = savingsAccounts.find(acc => acc.id === tx.accountId);
        const accountName = account?.name || `Account ${tx.accountId}`;
        
        return {
            id: `savings-${tx.id}`,
            originalSavingsTxId: tx.id,
            isSavingsTransaction: true,
            formatType: 'single',
            type: tx.type === 'deposit' ? 'income' : 'spending',
            savingsTransactionType: tx.type, // 'deposit' or 'withdrawal'
            date: tx.date,
            timestamp: 0,
            item: tx.item || accountName,
            category: getSavingsTransactionCategory(tx) || 'Savings Transfer',
            person: tx.person || '',
            amount: tx.amount,
            quantity: 1,
            notes: tx.notes || '',
            savingsAccountId: tx.accountId,
            savingsBeneficiary: account?.person || '',
            accountDisplayName: accountName
        };
    });
}

// Dashboard Records - Card Based Layout (matching mobile app screenshots)
function renderDashboardRecords(recordsToRender) {
    const container = document.getElementById('dashboard-records-list');
    if (!container) return;

    const now = new Date();

    // Merge savings transactions with main records for unified display
    const savingsRecords = convertSavingsTransactionsToRecords(savingsTransactions || [], now);
    const allRecords = [...recordsToRender, ...savingsRecords];

    // Get filter values
    const filterType = document.getElementById('dashboard-filter-type')?.value || 'all';
    const filterYear = document.getElementById('dashboard-filter-year')?.value;
    const filterMonth = document.getElementById('dashboard-filter-month')?.value;
    const filterPerson = document.getElementById('dashboard-filter-person')?.value;
    const filterCategory = document.getElementById('dashboard-filter-category')?.value;

    // Apply filters
    let filteredRecords = allRecords.filter(r => {
        // Exclude projected/expected income - they only show in Upcoming Income section
        if (r.isProjected) return false;

        const isSavings = !!r.isSavingsTransaction;

        // Correct type matching:
        // if filterType is 'income', match r.type === 'income' AND NOT savings transaction
        // if filterType is 'spending', match r.type === 'spending' AND NOT savings transaction
        // if filterType is 'savings', match isSavings === true
        // if filterType is 'account_receivable', match r.type === 'account_receivable'

        let typeMatch = false;
        if (filterType === 'all') {
            typeMatch = true;
        } else if (filterType === 'savings') {
            typeMatch = isSavings;
        } else if (filterType === 'spending') {
            typeMatch = (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'provisional') && !isSavings;
        } else if (filterType === 'income') {
            typeMatch = r.type === 'income' && !isSavings; // Exclude savings transactions from income filter
        } else if (filterType === 'account_receivable') {
            typeMatch = r.type === 'account_receivable';
        } else if (filterType === 'account_payable') {
            typeMatch = r.type === 'account_payable';
        } else if (filterType === 'provisional') {
            typeMatch = r.type === 'provisional';
        }

        const recordDate = parseDateLocal(r.date);
        const expectedDate = r.type === 'income' && r.expectedDate
            ? parseDateLocal(r.expectedDate)
            : null;
        const isEarlyReceipt = expectedDate && expectedDate > recordDate && !r.isProjected;
        const now = new Date();
        const viewYear = filterYear || String(now.getFullYear());
        const viewMonth = filterMonth || String(now.getMonth() + 1).padStart(2, '0');
        const originDebt = findCarriedDebtForOrigin(r.id);
        const originVisible = originDebt && (
            getCarriedDebtOutstanding(originDebt) > 0.01 ||
            hasCarriedDebtPaymentInPeriod(originDebt, viewYear, viewMonth)
        ) && isDateInMonth(originDebt.date, parseInt(viewYear, 10), parseInt(viewMonth, 10));

        // Date Period Match logic
        let periodMatch = false;
        if (!filterYear && !filterMonth) {
            // Default Dashboard View: Current month transactions OR any currently pending AR
            const isCurrentMonth = recordDate.getMonth() === now.getMonth() && recordDate.getFullYear() === now.getFullYear();
            const isPendingAR = r.type === 'account_receivable' && !r.collected;
            const isPendingAP = r.type === 'account_payable' && !r.paid;
            const isOpenProv = r.type === 'provisional' && r.status !== 'closed' && getProvisionalHeld(r) > 0;
            const expectedThisMonth = isEarlyReceipt &&
                expectedDate.getMonth() === now.getMonth() &&
                expectedDate.getFullYear() === now.getFullYear();
            const isOutstandingDebt = r.isCarriedDebt && getCarriedDebtOutstanding(r) > 0.01;
            const debtPaidThisMonth = r.isCarriedDebt && hasCarriedDebtPaymentInPeriod(
                r,
                String(now.getFullYear()),
                String(now.getMonth() + 1).padStart(2, '0')
            );
            periodMatch = isCurrentMonth || expectedThisMonth || isPendingAR || isPendingAP ||
                isOpenProv || isOutstandingDebt || debtPaidThisMonth || originVisible;
        } else {
            // Explicit Filter View: Match the selected Year and/or Month
            const yearMatch = !filterYear || recordDate.getFullYear().toString() === filterYear;
            const monthMatch = !filterMonth || (recordDate.getMonth() + 1).toString().padStart(2, '0') === filterMonth;
            const expectedYearMatch = !filterYear || expectedDate?.getFullYear().toString() === filterYear;
            const expectedMonthMatch = !filterMonth ||
                (expectedDate && (expectedDate.getMonth() + 1).toString().padStart(2, '0') === filterMonth);
            const expectedPeriodMatch = !!isEarlyReceipt && expectedYearMatch && expectedMonthMatch;
            const debtPaidInPeriod = r.isCarriedDebt && hasCarriedDebtPaymentInPeriod(r, filterYear, filterMonth);
            periodMatch = (yearMatch && monthMatch) || expectedPeriodMatch || debtPaidInPeriod || originVisible;

            // Special Dashboard Case: Pending AR is often kept visible on the dashboard even when filtering by month,
            // as it represents outstanding action items. Only show if it matches other active filters.
            if (r.type === 'account_receivable' && !r.collected && (filterType === 'all' || filterType === 'account_receivable')) {
                periodMatch = true;
            }
            if (r.type === 'account_payable' && !r.paid && (filterType === 'all' || filterType === 'account_payable')) {
                periodMatch = true;
            }
            if (r.type === 'provisional' && r.status !== 'closed' && getProvisionalHeld(r) > 0 && (filterType === 'all' || filterType === 'provisional' || filterType === 'spending')) {
                periodMatch = true;
            }
        }

        const personMatch = !filterPerson || r.person === filterPerson;

        let categoryMatch = !filterCategory;
        if (filterCategory) {
            const catToMatch = r.isCombinedComponent ? r.actualCategory : r.category;
            if (filterCategory === 'all-income') {
                categoryMatch = r.type === 'income'; // Include savings income
            } else if (filterCategory === 'all-spending') {
                categoryMatch = (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'account_receivable' || r.type === 'account_payable' || r.type === 'provisional') && !isSavings;
            } else {
                categoryMatch = catToMatch === filterCategory;
            }
        }

        return typeMatch && periodMatch && personMatch && categoryMatch;
    });

    const sortOrder = document.getElementById('dashboard-sort-order')?.value || 'date-desc';
    const compareNewestFirst = (a, b) => {
        const dateCompare = parseDateLocal(b.date) - parseDateLocal(a.date);
        return dateCompare || (b.timestamp || 0) - (a.timestamp || 0);
    };

    filteredRecords.sort((a, b) => {
        const amountA = Math.abs(parseFloat(a.amount) || 0);
        const amountB = Math.abs(parseFloat(b.amount) || 0);
        const categoryCompare = (a.category || '').localeCompare(b.category || '', undefined, {
            sensitivity: 'base',
            numeric: true
        });

        if (sortOrder === 'date-asc') return -compareNewestFirst(a, b);
        if (sortOrder === 'amount-desc') return amountB - amountA || compareNewestFirst(a, b);
        if (sortOrder === 'amount-asc') return amountA - amountB || compareNewestFirst(a, b);
        if (sortOrder === 'category-asc') return categoryCompare || compareNewestFirst(a, b);
        if (sortOrder === 'category-desc') return -categoryCompare || compareNewestFirst(a, b);
        return compareNewestFirst(a, b);
    });
    const showWeekSeparators = sortOrder === 'date-desc' || sortOrder === 'date-asc';

    // Clear container
    container.innerHTML = '';

    if (filteredRecords.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-receipt"></i>
                <p>No transactions yet</p>
                <span>Your transactions will appear here. Tap the button above to add your first one!</span>
            </div>
        `;
        return;
    }

    const isSavingsTransfer = (record) => !!(
        record.isSavingsTransaction ||
        record.isSavingsTransfer ||
        record.savingsAccountId ||
        record.category === 'Savings Transfer' ||
        record.type === 'savings_transfer'
    );

    // Group records by week for stats calculation
    const getWeekKey = (dateObj) => {
        return `${dateObj.getMonth()}-${dateObj.getFullYear()}-W${getWeekOfMonth(dateObj)}`;
    };

    // Calculate week stats
    const weekStats = {};
    filteredRecords.forEach(r => {
        if (r.isCarriedDebt) return;
        // Skip projected/expected income - they don't affect actual totals
        if (r.isProjected) return;
        const originDebt = findCarriedDebtForOrigin(r.id);
        const viewYear = filterYear || String(now.getFullYear());
        const viewMonth = filterMonth || String(now.getMonth() + 1).padStart(2, '0');
        if (originDebt && !isDateInMonth(r.date, parseInt(viewYear, 10), parseInt(viewMonth, 10))) return;

        // Use attribution date for early-received income to avoid double-counting
        const recordDateObj = (r.type === 'income' && !r.isProjected)
            ? (getIncomeAttributionDate(r) || parseDateLocal(r.date))
            : parseDateLocal(r.date);
        const weekKey = getWeekKey(recordDateObj);
        
        if (!weekStats[weekKey]) {
            weekStats[weekKey] = { count: 0, spending: 0, income: 0 };
        }
        weekStats[weekKey].count++;

        if (r.formatType === 'combined' && r.combinedTransactions) {
            // For combined transactions, calculate based on components
            r.combinedTransactions.forEach(ct => {
                if (r.savingsAccountId || ct.savingsAccountId) return;
                const amount = (parseFloat(ct.amount) || 0) * (parseInt(ct.quantity) || 1);
                if (ct.type === 'income') {
                    weekStats[weekKey].income += amount;
                } else {
                    weekStats[weekKey].spending += amount;
                }
            });
        } else {
            if (isSavingsTransfer(r)) return;
            const amount = parseFloat(r.amount) || 0;
            if (r.type === 'income') {
                weekStats[weekKey].income += amount;
            } else if (r.type === 'spending' || r.type === 'debt_repayment') {
                weekStats[weekKey].spending += amount;
            }
            // account_receivable excluded - affects balance only, not income/spending
        }
    });

    // Render each record as a card
    // reuse `now` from above
    let currentWeek = -1;
    let currentMonthYear = '';
    const shortfallGroups = new Map();

    filteredRecords.forEach(r => {
        const isCombined = r.formatType === 'combined';
        const isCarriedDebt = !!r.isCarriedDebt;
        const recordDateObj = parseDateLocal(r.date);
        const originDebt = findCarriedDebtForOrigin(r.id);
        const shortfallDebt = isCarriedDebt ? r : originDebt;
        const viewYear = filterYear || String(now.getFullYear());
        const viewMonth = filterMonth || String(now.getMonth() + 1).padStart(2, '0');
        const shownAsOrigin = !!(originDebt && !isDateInMonth(r.date, parseInt(viewYear, 10), parseInt(viewMonth, 10)));
        const isShortfallRecord = isCarriedDebt || shownAsOrigin;

        // Add Week Separators logic
        const monthYearKey = `${recordDateObj.getMonth()}-${recordDateObj.getFullYear()}`;
        const recordWeek = getWeekOfMonth(recordDateObj);

        // Detect if we transitioned to a different month (e.g. from current month to past AR items)
        if (showWeekSeparators && (typeof currentMonthYear === 'undefined' || monthYearKey !== currentMonthYear)) {
            currentMonthYear = monthYearKey;
            currentWeek = -1; // Reset week tracking for the new month
        }

        let shortfallGroup = null;
        if (isShortfallRecord && shortfallDebt) {
            currentWeek = recordWeek;
            shortfallGroup = shortfallGroups.get(shortfallDebt.id);
            if (!shortfallGroup) {
                shortfallGroup = document.createElement('div');
                shortfallGroup.className = 'shortfall-transactions';
                shortfallGroup.innerHTML = `
                    <div class="week-separator-header">
                        <div class="week-name"><span>Shortfall</span></div>
                    </div>
                    <div class="shortfall-transaction-list"></div>
                `;
                container.appendChild(shortfallGroup);
                shortfallGroups.set(shortfallDebt.id, shortfallGroup);
            }
        } else if (showWeekSeparators && recordWeek !== currentWeek) {
            currentWeek = recordWeek;
            const weekKey = getWeekKey(recordDateObj);
            const stats = weekStats[weekKey] || { count: 0, spending: 0, income: 0 };
            
            const separator = document.createElement('div');
            separator.className = 'week-separator';
            separator.innerHTML = `
                <div class="week-separator-header">
                    <div class="week-name"><span>Week ${currentWeek}</span></div>
                    <div class="week-separator-stats">
                        <span class="week-stat count">
                            <i class="fas fa-list-ol"></i> ${stats.count}
                        </span>
                        <span class="week-stat spending">
                            <i class="fas fa-arrow-down"></i> <span class="dollar-negative">$</span><span class="amount-num">${formatCurrency(stats.spending)}</span>
                        </span>
                        <span class="week-stat income">
                            <i class="fas fa-arrow-up"></i> <span class="dollar-positive">$</span><span class="amount-num">${formatCurrency(stats.income)}</span>
                        </span>
                    </div>
                </div>
            `;
            container.appendChild(separator);

            // Add scroll animation if text overflows for week name
            const weekNameEl = separator.querySelector('.week-name');
            if (weekNameEl) {
                const span = weekNameEl.querySelector('span');
                setTimeout(() => {
                    if (span && span.scrollWidth > weekNameEl.clientWidth) {
                        const scrollDist = span.scrollWidth - weekNameEl.clientWidth;
                        weekNameEl.style.setProperty('--scroll-dist', `-${scrollDist}px`);
                        const duration = Math.max(4, scrollDist / 20);
                        weekNameEl.style.setProperty('--scroll-duration', `${duration}s`);
                        weekNameEl.classList.add('animate-scroll');
                    }
                }, 0);
            }
        }
        const isAR = r.type === 'account_receivable';
        const isAP = r.type === 'account_payable';
        const isProv = r.type === 'provisional';
        const isDebtRepayment = r.type === 'debt_repayment';
        const originDebtOutstanding = originDebt ? getCarriedDebtOutstanding(originDebt) : 0;
        const isOriginDebtRepaid = shownAsOrigin && originDebtOutstanding <= 0.01;
        const carriedDebtOutstanding = isCarriedDebt ? getCarriedDebtOutstanding(r) : 0;
        const isDebtRepaid = (isCarriedDebt && carriedDebtOutstanding <= 0.01) || isOriginDebtRepaid;
        const originAmounts = shownAsOrigin ? getCarriedDebtOriginAmounts(originDebt) : null;
        const isSavingsTransfer = r.category === 'Savings Transfer' || r.type === 'savings_transfer';
        const savingsAccountName = isSavingsTransfer
            ? (savingsAccounts.find(account => account.id === parseInt(r.savingsAccountId))?.name || 'Savings Account')
            : '';
        const isCarriedForward = r.carriedForwardFrom;
        const arStatus = isAR ? (r.collected ? ' (Collected)' : ' (Pending)') : '';
        const apStatus = isAP ? (r.paid ? ' (Paid)' : ' (Open)') : '';
        const provStatusLabel = isProv ? (r.status === 'closed' ? 'Closed' : r.status === 'partially_resolved' ? 'Partial' : 'Open') : '';
        const provStatus = isProv ? ` (${provStatusLabel})` : '';

        // For combined transactions, calculate net and breakdown
        let combinedIncome = 0;
        let combinedSpending = 0;
        let combinedNet = 0;
        let hasMixedTypes = false;
        let combinedBreakdownHtml = '';

        if (isCombined && r.combinedTransactions) {
            r.combinedTransactions.forEach(ct => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;
                if (ct.type === 'income') {
                    combinedIncome += totalAmount;
                } else {
                    combinedSpending += totalAmount;
                }
            });
            combinedNet = combinedIncome - combinedSpending;
            hasMixedTypes = combinedIncome > 0 && combinedSpending > 0;

            // Create breakdown HTML
            const incomePart = combinedIncome > 0 ? `<span class="income-part">+${formatCurrency(combinedIncome)}</span>` : '';
            const spendingPart = combinedSpending > 0 ? `<span class="spending-part">-${formatCurrency(combinedSpending)}</span>` : '';
            const netClass = combinedNet >= 0 ? 'positive' : 'negative';
            const netSign = combinedNet >= 0 ? '+' : '';
            const netPart = `<span class="net-part ${netClass}">${netSign}${formatCurrency(combinedNet)}</span>`;

            combinedBreakdownHtml = `
                <div class="combined-breakdown">
                    ${incomePart}
                    ${spendingPart}
                    <span style="color: var(--border-color);">|</span>
                    Net: ${netPart}
                </div>
            `;
        }

        // Determine icon and colors based on type
        let icon, typeClass, amountClass, amountPrefix;
        const isSavingsTransaction = !!r.isSavingsTransaction;
        
        if (isSavingsTransaction) {
            // Savings transaction (from savingsTransactions store)
            icon = 'fa-piggy-bank';
            typeClass = 'savings';
            if (r.savingsTransactionType === 'deposit') {
                amountClass = 'income';
                amountPrefix = '+';
            } else {
                amountClass = 'spending';
                amountPrefix = '-';
            }
        } else if (isSavingsTransfer) {
            icon = 'fa-piggy-bank';
            typeClass = 'savings';
            amountClass = 'spending';
            amountPrefix = '-';
        } else if (isCombined) {
            // Combined transaction: show special styling
            icon = 'fa-layer-group';
            typeClass = 'combined';
            // For combined, use net to determine color
            if (combinedNet >= 0) {
                amountClass = 'income';
                amountPrefix = '+';
            } else {
                amountClass = 'spending';
                amountPrefix = '-';
            }
        } else if (isCarriedDebt) {
            icon = isDebtRepaid ? 'fa-circle-check' : 'fa-credit-card';
            typeClass = 'carried-debt';
            amountClass = isDebtRepaid ? 'income' : 'account_payable';
            amountPrefix = isDebtRepaid ? '' : '-';
        } else if (isDebtRepayment) {
            icon = 'fa-exclamation';
            typeClass = 'debt-repayment';
            amountClass = 'spending';
            amountPrefix = '-';
        } else if (r.type === 'income') {
            icon = 'fa-dollar-sign';
            typeClass = 'income';
            amountClass = 'income';
            amountPrefix = '+';
        } else if (r.type === 'account_receivable') {
            icon = 'fa-dollar-sign';
            typeClass = 'account_receivable';
            amountClass = r.collected ? 'income' : 'account_receivable';
            amountPrefix = '';
        } else if (r.type === 'account_payable') {
            icon = 'fa-file-invoice-dollar';
            typeClass = 'account_payable';
            amountClass = r.paid ? 'income' : 'account_payable';
            amountPrefix = '';
        } else if (r.type === 'provisional') {
            icon = 'fa-hourglass-half';
            typeClass = 'provisional';
            amountClass = r.status === 'closed' ? 'provisional-closed' : 'provisional';
            amountPrefix = '-';
        } else {
            icon = 'fa-dollar-sign';
            typeClass = 'spending';
            amountClass = 'spending';
            amountPrefix = '-';
        }

        if (shownAsOrigin) {
            typeClass = `${typeClass} carried-debt-origin`;
        }

        // Get display name - fallback to category if item is empty
        let displayName = r.isCombinedComponent ? (r.item || r.actualCategory || 'Combined Transaction') :
            (isCombined ? (r.item || 'Combined Transaction') : (r.item || r.category));
        if (isSavingsTransfer) displayName = `Transfer -> ${savingsAccountName}`;
        if (isCarriedForward) displayName += ' ↻';

        // Get category name
        const categoryName = r.isCombinedComponent ? r.actualCategory : r.category;
        const expectedIncomeDate = r.type === 'income' && r.expectedDate
            ? parseDateLocal(r.expectedDate)
            : null;
        const showEarlyReceipt = expectedIncomeDate && expectedIncomeDate > parseDateLocal(r.date);
        const viewingExpectedMonth = showEarlyReceipt &&
            isDateInMonth(r.expectedDate, parseInt(viewYear, 10), parseInt(viewMonth, 10)) &&
            !isDateInMonth(r.date, parseInt(viewYear, 10), parseInt(viewMonth, 10));
        const earlyReceiptLabel = showEarlyReceipt
            ? (viewingExpectedMonth
                ? `Received early on ${parseDateLocal(r.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`
                : `Received early for ${expectedIncomeDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`)
            : '';
        // Format date
        const dateObj = parseDateLocal(r.date);
        const dateStr = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

        const isSavingsRelevant = !!(r.savingsAccountId || r.isSavingsTransfer || isSavingsTransaction);
        const card = document.createElement('div');
        const provResolvedClass = isProv && r.status === 'closed' ? ' provisional-resolved' : '';
        card.className = `transaction-card ${typeClass} ${isSavingsRelevant ? 'savings-belong' : ''}${provResolvedClass}${isDebtRepaid ? ' carried-debt-repaid' : ''}`;

        // Apply custom category color as background and border
        const catObj = categories.find(c => c.name === categoryName);
        const catColor = catObj?.color || '#355872';
        if (catObj && !isCarriedDebt && !isDebtRepayment && !isAR && !isAP && !isProv && !isCombined && !isSavingsTransfer) {
            icon = getCategoryIconValue(catObj);
        }
        const lightBg = getLighterColor(catColor, 0.08);
        card.style.backgroundColor = lightBg;
        card.style.border = `1px solid ${catColor}`;
        card.onclick = async (e) => {
            // Don't open details if clicking on action buttons
            if (e.target.closest('.transaction-actions')) return;
            if (isCarriedDebt) return;
            
            // For savings transactions, open the savings account modal instead of details modal
            if (isSavingsTransaction) {
                await openSavingsTransactionDetails(r.originalSavingsTxId, r.savingsAccountId);
            } else {
                await openDetailsModal(r);
            }
        };

        // Combined indicator badge - removed as per user request
        const combinedBadge = '';

        // Show amount - for combined, show the net
        let displayAmount = parseFloat(r.amount);
        if (isCombined) {
            displayAmount = Math.abs(combinedNet);
        } else if (isProv) {
            displayAmount = r.status === 'closed' ? 0 : getProvisionalHeld(r);
        } else if (isAR) {
            displayAmount = getAROutstandingAmount(r);
        } else if (isAP) {
            displayAmount = getAPOutstandingAmount(r);
        } else if (isCarriedDebt) {
            displayAmount = isDebtRepaid ? parseFloat(r.amount) || 0 : carriedDebtOutstanding;
        } else if (shownAsOrigin && originAmounts) {
            displayAmount = originAmounts.get(r.id) ?? displayAmount;
        }

        let badgeType = isCombined ? (combinedNet >= 0 ? 'income' : 'spending') : typeClass;
        let badgeDisplay = isCarriedDebt
            ? (isDebtRepaid ? 'Prior Debt (Paid)' : 'Prior Debt (Open)')
            : isDebtRepayment ? 'Debt Repayment' : categoryName;
        let typeExtraStatus = isAR ? arStatus : (isAP ? apStatus : (isProv ? provStatus : ''));
        
        // For savings transactions, show clear "Savings" badge with type
        if (isSavingsTransaction) {
            badgeType = 'savings';
            badgeDisplay = `Savings - ${categoryName || (r.savingsTransactionType === 'deposit' ? 'Deposit' : 'Withdrawal')}`;
        } else if (isCombined) {
            badgeDisplay = 'Combined';
        }
        
        const amountIconClass = isAR ? 'ar-icon' : isAP ? 'ap-icon' : isProv ? 'held-icon' : (amountPrefix === '+' ? 'dollar-positive' : 'dollar-negative');
        const amountPrefixOut = isProv ? '-' : amountPrefix;

        card.innerHTML = `
            <div class="transaction-icon">
                <i class="fas ${icon}"${catObj ? ` style="color: ${catColor};"` : ''}></i>
            </div>
            <div class="transaction-info">
                <div class="transaction-name"><span>${displayName}</span>${isProv && r.status === 'closed' ? ' <i class="fas fa-check-circle prov-closed-icon" title="Resolved"></i>' : ''}</div>
                <div class="transaction-category">
                    <span class="category-badge badge-${badgeType}">${badgeDisplay}${typeExtraStatus}</span>
                    ${earlyReceiptLabel ? `<span class="early-receipt-badge">${earlyReceiptLabel}</span>` : ''}
                    ${r.person ? (() => {
                        const personObj = people.find(p => p.name === r.person);
                        const personColor = personObj?.color || '#355872';
                        return `<span><i class="fas fa-user" style="font-size: 0.7rem; color: ${personColor};"></i> <strong style="color: ${personColor}; font-weight: 600;">${r.person}</strong></span>`;
                    })() : ''}
                </div>
            </div>
            <div class="transaction-amount">
                <div class="amount ${amountClass}">
                    <div style="display: flex; align-items: baseline; justify-content: flex-end; gap: 2px;">
                        <span class="${amountIconClass}">${amountPrefixOut}$</span><span class="amount-num">${formatCurrency(displayAmount)}</span>
                    </div>
                    ${((isAR || isAP) && displayAmount < parseFloat(r.amount) - 0.001) ? `
                        <div style="font-size: 0.65rem; color: var(--text-muted); font-weight: 500; text-align: right; margin-top: -2px;">
                            of $${formatCurrency(parseFloat(r.amount))}
                        </div>
                    ` : ''}
                </div>
                <div class="date">${dateStr}</div>
            </div>
            <div class="transaction-actions">
                ${isSavingsTransaction ? `
                    <button class="btn-icon edit-btn" onclick="event.stopPropagation(); editSavingsTransaction(${r.savingsAccountId}, ${r.originalSavingsTxId})" title="Edit">
                        <i class="fas fa-pen"></i>
                    </button>
                    <button class="btn-icon delete-btn" onclick="event.stopPropagation(); deleteSavingsTransaction(${r.savingsAccountId}, ${r.originalSavingsTxId})" title="Delete">
                        <i class="fas fa-trash"></i>
                    </button>
                ` : ''}
                ${isAR ? `
                    ${!r.collected ? `
                        <button class="btn-icon collect-btn" onclick="event.stopPropagation(); collectAR(${r.isCombinedComponent ? r.originalId : r.id})" title="Mark Collected">
                            <i class="fas fa-check"></i>
                        </button>
                    ` : `
                        <button class="btn-icon undo-btn" onclick="event.stopPropagation(); undoCollectAR(${r.isCombinedComponent ? r.originalId : r.id})" title="Mark Pending">
                            <i class="fas fa-undo"></i>
                        </button>
                    `}
                ` : ''}
                ${isAP ? `
                    ${!r.paid ? `
                        <button class="btn-icon collect-btn" onclick="event.stopPropagation(); payDebtAP(${r.isCombinedComponent ? r.originalId : r.id})" title="Pay Debt">
                            <i class="fas fa-money-bill-wave"></i>
                        </button>
                    ` : `
                        <button class="btn-icon undo-btn" onclick="event.stopPropagation(); undoPayAP(${r.isCombinedComponent ? r.originalId : r.id})" title="Undo Payment">
                            <i class="fas fa-undo"></i>
                        </button>
                    `}
                ` : ''}
                ${isProv && r.status !== 'closed' && getProvisionalHeld(r) > 0 ? `
                        <button class="btn-icon collect-btn" onclick="event.stopPropagation(); resolveProvisional(${r.isCombinedComponent ? r.originalId : r.id})" title="Resolve Held Funds">
                            <i class="fas fa-sliders-h"></i>
                        </button>
                ` : ''}
                ${isProv && r.resolutions && r.resolutions.filter(res => !res.undone).length > 0 ? `
                        <button class="btn-icon undo-btn" onclick="event.stopPropagation(); undoLastProvisionalResolution(${r.isCombinedComponent ? r.originalId : r.id})" title="Undo Last Resolution">
                            <i class="fas fa-undo"></i>
                        </button>
                ` : ''}
                ${isDebtRepayment ? `
                    <button class="btn-icon undo-btn debt-repayment-undo-btn" onclick="event.stopPropagation(); undoCarriedDebtRepayment(${r.id})" title="Undo debt repayment">
                        <i class="fas fa-undo"></i>
                    </button>
                ` : ''}
                ${isCarriedDebt && !isDebtRepaid ? `
                    <button class="btn btn-primary debt-repay-btn" onclick="event.stopPropagation(); openCarriedDebtRepayment(${r.id})">
                        Repay
                    </button>
                ` : ''}
                ${!isSavingsTransaction && !isCarriedDebt && !isDebtRepayment ? `
                    <button class="btn-icon edit-btn" onclick="event.stopPropagation(); editRecord(${r.isCombinedComponent ? r.originalId : r.id})" title="Edit">
                        <i class="fas fa-pen"></i>
                    </button>
                ` : ''}
                ${!isSavingsTransaction && !isCarriedDebt ? `
                    <button class="btn-icon delete-btn" onclick="event.stopPropagation(); deleteRecord(${r.isCombinedComponent ? r.originalId : r.id})" title="Delete">
                        <i class="fas fa-trash"></i>
                    </button>
                ` : ''}
            </div>
        `;

        if (isShortfallRecord && shortfallGroup) {
            shortfallGroup.querySelector('.shortfall-transaction-list').appendChild(card);
        } else {
            container.appendChild(card);
        }

        // Add scroll animation if text overflows
        const nameEl = card.querySelector('.transaction-name');
        if (nameEl) {
            const span = nameEl.querySelector('span');
            // Use a small timeout to ensure DOM is rendered and dimensions are available
            setTimeout(() => {
                if (span && span.scrollWidth > nameEl.clientWidth) {
                    const scrollDist = span.scrollWidth - nameEl.clientWidth;
                    nameEl.style.setProperty('--scroll-dist', `-${scrollDist}px`);
                    // Slower duration for better readability (20px per second, min 4s)
                    const duration = Math.max(4, scrollDist / 20);
                    nameEl.style.setProperty('--scroll-duration', `${duration}s`);
                    nameEl.classList.add('animate-scroll');
                }
            }, 0);
        }
    });
}

function renderCharts(monthlyRecords) {
    const filterType = document.getElementById('analytics-filter-type')?.value || 'all';
    const filterCategory = document.getElementById('analytics-filter-category')?.value;

    // Detect focus based on filter
    let dataFocus = 'spending';
    if (filterType === 'income' || filterCategory === 'all-income') {
        dataFocus = 'income';
    } else if (filterCategory) {
        // If specific category is selected, try to find its type
        const cat = categories.find(c => c.name === filterCategory);
        if (cat && cat.type === 'income') dataFocus = 'income';
    }

    // Update Category Chart Title
    const catTitle = document.getElementById('category-chart-title');
    if (catTitle) {
        catTitle.textContent = dataFocus === 'income' ? 'Income by Category' : 'Spending by Category';
    }

    const categoryData = {};
    const relevantRecords = monthlyRecords.filter(r => r.type === dataFocus && !r.isSavingsTransfer);

    relevantRecords.forEach(r => {
        categoryData[r.category] = (categoryData[r.category] || 0) + parseFloat(r.amount);
    });

    // 1. Category Breakdown Table
    // Pass all monthly records to show both spending and income breakdowns
    renderCategoryBreakdown(monthlyRecords);

    // 2. Category Doughnut Chart
    const canvasCat = document.getElementById('categoryChart');
    if (canvasCat) {
        const ctxCat = canvasCat.getContext('2d');
        if (categoryChart) categoryChart.destroy();

        let labels = Object.keys(categoryData);
        let data = Object.values(categoryData);
        const chartCard = canvasCat.closest('.card');
        const canvasWrapper = canvasCat.closest('.chart-container');

        if (labels.length > 0) {
            chartCard.style.display = 'block';
            if (canvasWrapper) {
                canvasWrapper.style.display = 'block';
                const msg = canvasWrapper.querySelector('.no-data-msg');
                if (msg) msg.remove();
                canvasCat.style.display = 'block';
            }
            
            // Re-use logic for mobile truncation
            const isMobile = window.innerWidth <= 768;
            const showMoreBtn = document.getElementById('show-more-chart-categories');
            
            if (isMobile && !chartCategoriesExpanded && labels.length > chartCategoriesVisible) {
                const sorted = labels.map((l, i) => ({ l, v: data[i] })).sort((a,b) => b.v - a.v);
                labels = sorted.slice(0, chartCategoriesVisible).map(x => x.l);
                data = sorted.slice(0, chartCategoriesVisible).map(x => x.v);
                const otherVal = sorted.slice(chartCategoriesVisible).reduce((s, x) => s + x.v, 0);
                if (otherVal > 0) {
                    labels.push('Other');
                    data.push(otherVal);
                }
                if (showMoreBtn) showMoreBtn.style.display = 'block';
            } else if (showMoreBtn) {
                showMoreBtn.style.display = (isMobile && Object.keys(categoryData).length > chartCategoriesVisible) ? 'block' : 'none';
            }

            // Shrink/Grow logic
            if (canvasWrapper) {
                const neededHeight = chartCategoriesExpanded ? Math.max(300, 250 + (labels.length * 25)) : 300;
                canvasWrapper.style.height = neededHeight + 'px';
            }

            categoryChart = new Chart(ctxCat, {
                type: 'doughnut',
                data: {
                    labels: labels,
                    datasets: [{
                        data: data,
                        backgroundColor: dataFocus === 'income' ? 
                            ['#10b981', '#34d399', '#6ee7b7', '#a7f3d0', '#047857', '#064e3b'] : 
                            ['#355872', '#7AAACE', '#9CD5FF', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'],
                        borderWidth: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            position: 'bottom',
                            labels: { usePointStyle: true, padding: 15, font: { size: 11 } }
                        }
                    }
                }
            });
        } else {
            // Shrink container instead of hiding
            if (canvasWrapper) {
                canvasWrapper.style.height = '100px';
                canvasWrapper.style.display = 'flex';
                canvasWrapper.style.alignItems = 'center';
                canvasWrapper.style.justifyContent = 'center';
                ctxCat.clearRect(0, 0, canvasCat.width, canvasCat.height);
                canvasCat.style.display = 'none';
                
                // Add a "No data" message if not already there
                let msg = canvasWrapper.querySelector('.no-data-msg');
                if (!msg) {
                    msg = document.createElement('div');
                    msg.className = 'no-data-msg';
                    msg.style.color = 'var(--text-muted)';
                    msg.style.fontSize = '0.875rem';
                    canvasWrapper.appendChild(msg);
                }
                msg.textContent = `No ${dataFocus} data for this period`;
            }
        }
    }

    // 3. Income vs Spending Chart
    const canvasTrend = document.getElementById('trendChart');
    if (canvasTrend) {
        const ctxTrend = canvasTrend.getContext('2d');
        if (trendChart) trendChart.destroy();

        const totalIncome = monthlyRecords.filter(r => r.type === 'income' && !r.isProjected && !r.isSavingsTransfer).reduce((s, r) => s + parseFloat(r.amount), 0);
        const totalSpending = monthlyRecords.reduce((s, r) => {
            if (r.isProjected) return s;
            if ((r.type === 'spending' || r.type === 'debt_repayment') && !r.isSavingsTransfer) {
                return s + (parseFloat(r.amount) || 0);
            }
            return s;
        }, 0);
        
        const trendCard = canvasTrend.closest('.card');
        if (totalIncome === 0 && totalSpending === 0) {
            trendCard.style.display = 'none';
        } else {
            trendCard.style.display = 'block';
            trendChart = new Chart(ctxTrend, {
                type: 'bar',
                data: {
                    labels: ['Income', 'Spending'],
                    datasets: [{
                        data: [totalIncome, totalSpending],
                        backgroundColor: ['#10b981', '#ef4444'],
                        borderRadius: 8,
                        barThickness: 40
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                        y: { beginAtZero: true, grid: { display: false } },
                        x: { grid: { display: false } }
                    }
                }
            });
        }
    }
}

function renderCategoryBreakdown(records, type) {
    // Process data for spending and income separately
    // Use composite key "category|isSavings" to separate normal from savings records
    const spendingStats = {};
    const incomeStats = {};
    let totalSpending = 0;
    let totalIncome = 0;
    let spendingCount = 0;
    let incomeCount = 0;

    records.forEach(r => {
        if (r.isProjected || r.isSavingsTransfer) return;

        const amt = parseFloat(r.amount) || 0;
        const categoryName = r.category;
        const isSavingsAccount = r.savingsAccountId ? true : false;
        // Create separate keys for normal vs savings records of the same category
        const categoryKey = isSavingsAccount ? `${categoryName}|savings` : `${categoryName}|normal`;

        if (r.type === 'spending' || r.type === 'debt_repayment') {
            if (!spendingStats[categoryKey]) {
                spendingStats[categoryKey] = { 
                    name: categoryName, 
                    amount: 0, 
                    count: 0, 
                    isSavingsAccount: isSavingsAccount 
                };
            }
            spendingStats[categoryKey].amount += amt;
            spendingStats[categoryKey].count += 1;
            totalSpending += amt;
            spendingCount += 1;
        } else if (r.type === 'income' && !incomeExcludedFromTotals(r)) {
            // Use attribution date for early-received income to avoid double-counting
            const attributionDate = getIncomeAttributionDate(r);
            if (!attributionDate) return;

            if (!incomeStats[categoryKey]) {
                incomeStats[categoryKey] = { 
                    name: categoryName, 
                    amount: 0, 
                    count: 0, 
                    isSavingsAccount: isSavingsAccount 
                };
            }
            incomeStats[categoryKey].amount += amt;
            incomeStats[categoryKey].count += 1;
            totalIncome += amt;
            incomeCount += 1;
        }

    });

    // Convert to arrays and sort by amount (descending)
    // Map to format: [displayName, stats]
    currentSpendingData = Object.entries(spendingStats)
        .map(([key, stats]) => [stats.name, stats])
        .sort((a, b) => b[1].amount - a[1].amount);
    currentIncomeData = Object.entries(incomeStats)
        .map(([key, stats]) => [stats.name, stats])
        .sort((a, b) => b[1].amount - a[1].amount);

    // Reset pagination
    spendingBreakdownPage = 0;
    incomeBreakdownPage = 0;

    // Show/hide spending card and update totals
    const spendingCard = document.getElementById('spending-breakdown-card');
    if (spendingCard) {
        if (currentSpendingData.length > 0) {
            spendingCard.style.display = 'block';
            document.getElementById('spending-total-count').textContent = spendingCount;
            document.getElementById('spending-total-amount').textContent = '$' + formatCurrency(totalSpending);
            renderSpendingBreakdownTable();
        } else {
            spendingCard.style.display = 'none';
        }
    }

    // Show/hide income card and update totals
    const incomeCard = document.getElementById('income-breakdown-card');
    if (incomeCard) {
        if (currentIncomeData.length > 0) {
            incomeCard.style.display = 'block';
            document.getElementById('income-total-count').textContent = incomeCount;
            document.getElementById('income-total-amount').textContent = '$' + formatCurrency(totalIncome);
            renderIncomeBreakdownTable();
        } else {
            incomeCard.style.display = 'none';
        }
    }
}

function renderSpendingBreakdownTable() {
    const tbody = document.getElementById('spending-breakdown-body');
    const pagination = document.getElementById('spending-breakdown-pagination');
    const pageInfo = document.getElementById('spending-page-info');
    const prevBtn = document.getElementById('prev-spending-page');
    const nextBtn = document.getElementById('next-spending-page');

    if (!tbody) return;

    const totalSpending = currentSpendingData.reduce((sum, item) => sum + item[1].amount, 0);
    const start = spendingBreakdownPage * categoryBreakdownLimit;
    const end = start + categoryBreakdownLimit;
    const paginatedItems = currentSpendingData.slice(start, end);
    const totalPages = Math.ceil(currentSpendingData.length / categoryBreakdownLimit);

    tbody.innerHTML = paginatedItems.map(([name, stats], index) => {
        const percentage = totalSpending > 0 ? ((stats.amount / totalSpending) * 100).toFixed(1) : 0;
        const isSavingsAccount = stats.isSavingsAccount;
        const rowClass = isSavingsAccount ? 'savings-account-row' : '';
        const displayName = name + (isSavingsAccount ? ' (Savings)' : '');
        const nameStyle = isSavingsAccount ? 'color: #ef4444; font-weight: 600;' : '';

        let barColor = 'rgba(53, 88, 114, 0.2)';
        if (percentage > 25) barColor = '#ef4444';
        else if (percentage > 10) barColor = '#355872';

        return `
            <tr class="${rowClass}">
                <td class="breakdown-category-name" id="spending-cat-${index}"><span style="${nameStyle}">${displayName}</span></td>
                <td>${stats.count}</td>
                <td class="amount-spending" style="font-weight: 700;">$${formatCurrency(stats.amount)}</td>
                <td>
                    <div class="percentage-bar-container">
                        <span class="percentage-bar">
                            <div class="percentage-bar-fill" style="width: ${percentage}%; background: ${barColor};"></div>
                        </span>
                        <span class="percentage-text">${percentage}%</span>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    // Trigger text scroll animation for long category names
    setTimeout(() => {
        paginatedItems.forEach(([name, stats], index) => {
            const catEl = document.getElementById(`spending-cat-${index}`);
            if (catEl) {
                const span = catEl.querySelector('span');
                // Use getBoundingClientRect for actual rendered width
                const containerWidth = catEl.getBoundingClientRect().width;
                if (span && span.scrollWidth > containerWidth + 2) { // +2 for safety margin
                    const scrollDist = span.scrollWidth - containerWidth;
                    catEl.style.setProperty('--scroll-dist', `-${scrollDist}px`);
                    const duration = Math.max(4, scrollDist / 20);
                    catEl.style.setProperty('--scroll-duration', `${duration}s`);
                    catEl.classList.add('animate-scroll');
                }
            }
        });
    }, 0);

    if (pagination) {
        pagination.style.display = totalPages > 1 ? 'flex' : 'none';
        if (pageInfo) pageInfo.textContent = `Page ${spendingBreakdownPage + 1} of ${totalPages || 1}`;
        if (prevBtn) prevBtn.disabled = spendingBreakdownPage === 0;
        if (nextBtn) nextBtn.disabled = spendingBreakdownPage >= totalPages - 1;
    }
}

function renderIncomeBreakdownTable() {
    const tbody = document.getElementById('income-breakdown-body');
    const pagination = document.getElementById('income-breakdown-pagination');
    const pageInfo = document.getElementById('income-page-info');
    const prevBtn = document.getElementById('prev-income-page');
    const nextBtn = document.getElementById('next-income-page');

    if (!tbody) return;

    const totalIncome = currentIncomeData.reduce((sum, item) => sum + item[1].amount, 0);
    const start = incomeBreakdownPage * categoryBreakdownLimit;
    const end = start + categoryBreakdownLimit;
    const paginatedItems = currentIncomeData.slice(start, end);
    const totalPages = Math.ceil(currentIncomeData.length / categoryBreakdownLimit);

    tbody.innerHTML = paginatedItems.map(([name, stats], index) => {
        const percentage = totalIncome > 0 ? ((stats.amount / totalIncome) * 100).toFixed(1) : 0;
        const isSavingsAccount = stats.isSavingsAccount;
        const rowClass = isSavingsAccount ? 'savings-account-row' : '';
        const displayName = name + (isSavingsAccount ? ' (Savings)' : '');
        const nameStyle = isSavingsAccount ? 'color: #ef4444; font-weight: 600;' : '';

        let barColor = 'rgba(16, 185, 129, 0.2)';
        if (percentage > 25) barColor = '#10b981';
        else if (percentage > 10) barColor = '#34d399';

        return `
            <tr class="${rowClass}">
                <td class="breakdown-category-name" id="income-cat-${index}"><span style="${nameStyle}">${displayName}</span></td>
                <td>${stats.count}</td>
                <td class="amount-income" style="font-weight: 700;">$${formatCurrency(stats.amount)}</td>
                <td>
                    <div class="percentage-bar-container">
                        <span class="percentage-bar">
                            <div class="percentage-bar-fill" style="width: ${percentage}%; background: ${barColor};"></div>
                        </span>
                        <span class="percentage-text">${percentage}%</span>
                    </div>
                </td>
            </tr>
        `;
    }).join('');

    // Trigger text scroll animation for long category names
    setTimeout(() => {
        paginatedItems.forEach(([name, stats], index) => {
            const catEl = document.getElementById(`income-cat-${index}`);
            if (catEl) {
                const span = catEl.querySelector('span');
                // Use getBoundingClientRect for actual rendered width
                const containerWidth = catEl.getBoundingClientRect().width;
                if (span && span.scrollWidth > containerWidth + 2) { // +2 for safety margin
                    const scrollDist = span.scrollWidth - containerWidth;
                    catEl.style.setProperty('--scroll-dist', `-${scrollDist}px`);
                    const duration = Math.max(4, scrollDist / 20);
                    catEl.style.setProperty('--scroll-duration', `${duration}s`);
                    catEl.classList.add('animate-scroll');
                }
            }
        });
    }, 0);

    if (pagination) {
        pagination.style.display = totalPages > 1 ? 'flex' : 'none';
        if (pageInfo) pageInfo.textContent = `Page ${incomeBreakdownPage + 1} of ${totalPages || 1}`;
        if (prevBtn) prevBtn.disabled = incomeBreakdownPage === 0;
        if (nextBtn) nextBtn.disabled = incomeBreakdownPage >= totalPages - 1;
    }
}

// Populate year dropdown
function populateYearFilter() {
    const yearSelect = document.getElementById('filter-year');
    const analyticsYearSelect = document.getElementById('analytics-filter-year');
    const dashboardYearSelect = document.getElementById('dashboard-filter-year');
    const dashboardMonthSelect = document.getElementById('dashboard-filter-month');
    const now = new Date();
    const currentYear = String(now.getFullYear());
    const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
    const savedDashboardYear = localStorage.getItem(DASHBOARD_FILTER_YEAR_KEY);
    const savedDashboardMonth = localStorage.getItem(DASHBOARD_FILTER_MONTH_KEY);
    const dashboardYearValue = savedDashboardYear !== null
        ? savedDashboardYear
        : (dashboardYearSelect?.value || currentYear);
    const dashboardMonthValue = savedDashboardMonth !== null
        ? savedDashboardMonth
        : (dashboardMonthSelect?.value || currentMonth);
    const yearsSet = new Set((records || [])
        .map(record => String(record.date || '').substring(0, 4))
        .filter(year => /^\d{4}$/.test(year)));
    yearsSet.add(currentYear);
    if (/^\d{4}$/.test(dashboardYearValue)) yearsSet.add(dashboardYearValue);
    const years = [...yearsSet].sort((a, b) => Number(b) - Number(a));

    const populateSelect = (select, selectedValue) => {
        if (!select) return;
        select.innerHTML = '<option value="">All Years</option>';
        years.forEach(year => {
            const option = document.createElement('option');
            option.value = year;
            option.textContent = year;
            select.appendChild(option);
        });
        select.value = years.includes(selectedValue) ? selectedValue : '';
    };

    populateSelect(yearSelect, yearSelect?.value || '');
    populateSelect(analyticsYearSelect, analyticsYearSelect?.value || '');
    populateSelect(dashboardYearSelect, dashboardYearValue);

    if (dashboardMonthSelect) {
        dashboardMonthSelect.value = dashboardMonthValue === '' ||
            /^(0[1-9]|1[0-2])$/.test(dashboardMonthValue)
            ? dashboardMonthValue
            : currentMonth;
    }
}

// Populate analytics person and category dropdowns
function populateAnalyticsFilterDropdowns() {
    const analyticsPersonSelect = document.getElementById('analytics-filter-person');
    const analyticsCategorySelect = document.getElementById('analytics-filter-category');
    const recordsPersonSelect = document.getElementById('filter-person');
    const recordsCategorySelect = document.getElementById('filter-category');
    const dashboardPersonSelect = document.getElementById('dashboard-filter-person');
    const dashboardCategorySelect = document.getElementById('dashboard-filter-category');

    const { categoryUsage, personUsage } = getUsageMaps();

    // Sort people by usage frequency (descending)
    const sortedPeople = [...people].sort((a, b) => {
        const usageA = personUsage[a.name] || 0;
        const usageB = personUsage[b.name] || 0;
        if (usageB !== usageA) return usageB - usageA;
        return compareStringsAlphabetically(a.name, b.name);
    });

    // Sort categories by type and usage frequency
    const incomeCategories = categories.filter(c => c.type === 'income').sort((a, b) => {
        const usageA = categoryUsage[a.name] || 0;
        const usageB = categoryUsage[b.name] || 0;
        if (usageB !== usageA) return usageB - usageA;
        return compareStringsAlphabetically(a.name, b.name);
    });
    const spendingCategories = categories.filter(c => c.type === 'spending').sort((a, b) => {
        const usageA = categoryUsage[a.name] || 0;
        const usageB = categoryUsage[b.name] || 0;
        if (usageB !== usageA) return usageB - usageA;
        return compareStringsAlphabetically(a.name, b.name);
    });

    // Populate analytics person dropdown
    if (analyticsPersonSelect) {
        const currentValue = analyticsPersonSelect.value;
        analyticsPersonSelect.innerHTML = '<option value="">All People</option>' +
            sortedPeople.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
        analyticsPersonSelect.value = currentValue;
    }

    const categoryOptions = '<option value="">All Categories</option>' +
        '<option value="all-income">All Income Categories</option>' +
        '<option value="all-spending">All Spending Categories</option>' +
        `<optgroup label="Income">${incomeCategories.map(c => `<option value="${c.name}">${c.name}</option>`).join('')}</optgroup>` +
        `<optgroup label="Spending">${spendingCategories.map(c => `<option value="${c.name}">${c.name}</option>`).join('')}</optgroup>`;

    // Populate analytics category dropdown
    if (analyticsCategorySelect) {
        const currentValue = analyticsCategorySelect.value;
        analyticsCategorySelect.innerHTML = categoryOptions;
        analyticsCategorySelect.value = currentValue;
    }

    // Populate records person dropdown
    if (recordsPersonSelect) {
        const currentValue = recordsPersonSelect.value;
        recordsPersonSelect.innerHTML = '<option value="">All People</option>' +
            sortedPeople.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
        recordsPersonSelect.value = currentValue;
    }

    // Populate records category dropdown
    if (recordsCategorySelect) {
        const currentValue = recordsCategorySelect.value;
        recordsCategorySelect.innerHTML = categoryOptions;
        recordsCategorySelect.value = currentValue;
    }

    // Populate dashboard person dropdown
    if (dashboardPersonSelect) {
        const currentValue = dashboardPersonSelect.value;
        dashboardPersonSelect.innerHTML = '<option value="">All People</option>' +
            sortedPeople.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
        dashboardPersonSelect.value = currentValue;
    }

    // Populate dashboard category dropdown
    if (dashboardCategorySelect) {
        const currentValue = dashboardCategorySelect.value;
        dashboardCategorySelect.innerHTML = categoryOptions;
        dashboardCategorySelect.value = currentValue;
    }
}

// Records Functions
function renderRecords() {
    const tbody = document.getElementById('records-body');
    if (!tbody) return;

    const filterTypeEl = document.getElementById('filter-type');
    tbody.innerHTML = '';

    const filterType = document.getElementById('filter-type')?.value || 'all';
    const filterYear = document.getElementById('filter-year')?.value;
    const filterMonth = document.getElementById('filter-month')?.value;
    const filterPerson = document.getElementById('filter-person')?.value;
    const filterCategory = document.getElementById('filter-category')?.value;

    // Expand combined transactions for rendering and filtering
    const expandedRecords = [];
    records.forEach(r => {
        if (r.formatType === 'combined' && r.combinedTransactions) {
            const total = r.combinedTransactions.length;
            r.combinedTransactions.forEach((ct, index) => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;

                expandedRecords.push({
                    ...r,
                    type: ct.type,
                    category: 'Combined',
                    actualCategory: ct.category, // Store for filtering
                    person: ct.person || r.person,
                    item: ct.item || r.item,
                    amount: totalAmount,
                    quantity: quantity,
                    originalId: r.id,
                    isCombinedComponent: true,
                    componentIndex: index,
                    totalComponents: total,
                    notes: r.notes // Keep parent notes or use component notes if added later
                });
            });
        } else {
            // Ignore legacy carried-forward A/R duplicates (we keep the original record as the source of truth)
            if (!(r.type === 'account_receivable' && r.carriedForwardFrom)) {
                expandedRecords.push(r);
            }
        }
    });

    // If month+year filters are set, pending A/R should "carry forward" into that month.
    // Example: viewing March 2027 should still show A/R from Feb 2027 if still pending.
    let filterMonthEnd = null;
    if (filterYear && filterMonth) {
        const y = parseInt(filterYear, 10);
        const m = parseInt(filterMonth, 10); // 1-12
        if (!Number.isNaN(y) && !Number.isNaN(m)) {
            // last millisecond of the filtered month
            filterMonthEnd = new Date(y, m, 0, 23, 59, 59, 999);
        }
    }

    let filteredRecords = expandedRecords.filter(r => {
        // Exclude projected/expected income - they only show in Upcoming Income section
        if (r.isProjected) return false;

        const isSavings = !!r.isSavingsTransfer;
        const typeMatch =
            filterType === 'all' ||
            (filterType === 'savings' ? isSavings :
             filterType === 'income' ? r.type === 'income' :
             filterType === 'spending' ? (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'provisional') && !isSavings :
             (r.type === filterType && !isSavings));
        const recordDate = new Date(r.date);
        const isPendingAR = r.type === 'account_receivable' && !r.collected;
        const isPendingAP = r.type === 'account_payable' && !r.paid;
        const isOpenProv = r.type === 'provisional' && r.status !== 'closed' && getProvisionalHeld(r) > 0;

        // Default year/month match behavior
        let yearMatch = !filterYear || recordDate.getFullYear().toString() === filterYear;
        let monthMatch = !filterMonth || (recordDate.getMonth() + 1).toString() === filterMonth;

        // Carry-forward behavior for pending A/R when filtering by a specific month+year
        if (filterMonthEnd && isPendingAR) {
            yearMatch = true;
            monthMatch = recordDate <= filterMonthEnd;
        }
        if (filterMonthEnd && isPendingAP) {
            yearMatch = true;
            monthMatch = recordDate <= filterMonthEnd;
        }
        if (filterMonthEnd && isOpenProv) {
            yearMatch = true;
            monthMatch = recordDate <= filterMonthEnd;
        }
        const personMatch = !filterPerson || r.person === filterPerson;

        let categoryMatch = !filterCategory;
        if (filterCategory) {
            const catToMatch = r.isCombinedComponent ? r.actualCategory : r.category;
            if (filterCategory === 'all-income') {
                categoryMatch = r.type === 'income' && !isSavings;
            } else if (filterCategory === 'all-spending') {
                categoryMatch = (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'account_receivable' || r.type === 'account_payable' || r.type === 'provisional') && !isSavings;
            } else {
                categoryMatch = catToMatch === filterCategory;
            }
        }

        return typeMatch && yearMatch && monthMatch && personMatch && categoryMatch;
    });

    if (filteredRecords.length === 0) {
        tbody.innerHTML = '<tr><td colspan="8" style="text-align:center; padding: 2rem; color: var(--text-muted);">No records found</td></tr>';
        return;
    }

    // Insert parent rows for grouped transactions if not filtering heavily
    const recordsWithParents = [];
    let lastOriginalId = null;
    const isFiltering = filterType !== 'all' || filterYear || filterMonth || filterPerson || filterCategory;

    filteredRecords.forEach(r => {
        if (!isFiltering && r.isCombinedComponent) {
            if (r.originalId !== lastOriginalId) {
                // Find original record to get total amount and name
                const parent = records.find(p => p.id === r.originalId);
                if (parent) {
                    recordsWithParents.push({
                        ...parent,
                        isParentGroupHeader: true
                    });
                }
                lastOriginalId = r.originalId;
            }
        } else if (!r.isCombinedComponent) {
            lastOriginalId = null;
        }
        recordsWithParents.push(r);
    });

    const finalRecords = isFiltering ? filteredRecords : recordsWithParents;

    // Group by month and sort by date (newest first within each month)
    const grouped = {};
    finalRecords.forEach(r => {
        const date = new Date(r.date);
        const monthKey = `${date.getFullYear()}-${date.getMonth()}`;
        if (!grouped[monthKey]) grouped[monthKey] = [];
        grouped[monthKey].push(r);
    });

    // Sort months by date (newest first)
    const sortedMonths = Object.keys(grouped).sort((a, b) => {
        const [aYear, aMonth] = a.split('-').map(Number);
        const [bYear, bMonth] = b.split('-').map(Number);
        return (bYear - aYear) || (bMonth - aMonth);
    });

    sortedMonths.forEach(monthKey => {
        const monthRecords = grouped[monthKey];
        // Sort records within month by date and ID (newest first)
        monthRecords.sort((a, b) => {
            const dateCompare = new Date(b.date) - new Date(a.date);
            if (dateCompare !== 0) return dateCompare;
            const idCompare = (b.originalId || b.id) - (a.originalId || a.id);
            if (idCompare !== 0) return idCompare;
            return (a.componentIndex || 0) - (b.componentIndex || 0); // Keep sub-transactions in original order
        });

        const [year, month] = monthKey.split('-').map(Number);
        const monthName = new Date(year, month).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

        // Add month separator
        const separatorRow = document.createElement('tr');
        separatorRow.innerHTML = `
            <td colspan="8" style="padding: 0;">
                <div class="month-separator" data-month="${monthName} - ${monthRecords.length} transactions"></div>
            </td>
        `;
        tbody.appendChild(separatorRow);

        // Add records for this month
        monthRecords.forEach(r => {
            const tr = document.createElement('tr');
            const isCombined = r.formatType === 'combined';
            const isCarriedForward = r.carriedForwardFrom;
            const carriedForwardText = isCarriedForward ? ' <span class="carried-forward-indicator">↻ Carried Forward</span>' : '';

            let rowClass = (r.type || '');
            if (r.isCombinedComponent) {
                rowClass += ' sub-row';
                if (r.componentIndex === 0) rowClass += ' group-start';
                if (r.componentIndex === r.totalComponents - 1) rowClass += ' group-end';
            } else if (r.isParentGroupHeader) {
                rowClass += ' parent-group-row';
            }
            if (r.isSavingsTransfer) {
                rowClass += ' savings-transfer-row';
            }

            tr.className = rowClass;
            tr.onclick = async () => await openDetailsModal(r);

            // Apply dynamic background color based on category color
            if (!r.isParentGroupHeader) {
                const recCat = r.isCombinedComponent ? r.actualCategory : r.category;
                const catObj = categories.find(c => c.name === recCat);
                const catColor = catObj?.color || '#355872';
                const lightBg = getLighterColor(catColor, 0.08);
                tr.style.backgroundColor = lightBg;
                tr.style.border = `1px solid ${catColor}`;
            }

            const isAR = r.type === 'account_receivable';
            const isAP = r.type === 'account_payable';
            const isProv = r.type === 'provisional';
            const arClass = isAR ? (r.collected ? 'collected' : 'pending') : '';
            const arStatusText = isAR ? (r.collected ? ' (Collected)' : ' (Pending)') : '';
            const apClass = isAP ? (r.paid ? 'collected' : 'pending') : '';
            const apStatusText = isAP ? (r.paid ? ' (Paid)' : ' (Open)') : '';
            const provLabel = isProv ? (r.status === 'closed' ? 'Closed' : r.status === 'partially_resolved' ? 'Partial' : 'Open') : '';
            const provStatusText = isProv ? ` (${provLabel})` : '';
            const isSavingsTransfer = !!r.isSavingsTransfer || r.category === 'Savings Transfer' || r.type === 'savings_transfer';
            const savingsTransferText = `<span class="category-badge badge-savings">Saving</span>`;
            const badgeExtra = isAR ? arClass : (isAP ? apClass : '');
            const typeExtra = isAR ? arStatusText : (isAP ? apStatusText : (isProv ? provStatusText : ''));
            const rowAmt = isProv ? getProvisionalHeld(r) : parseFloat(r.amount);
            const amtCellClass = r.type === 'income' ? 'amount-income'
                : (r.type === 'account_receivable' ? 'amount-account_receivable ' + arClass
                    : (r.type === 'account_payable' ? 'amount-account_payable ' + apClass
                        : (r.type === 'provisional' ? 'amount-provisional' : 'amount-spending')));
            const amtSpanClass = r.type === 'income' ? 'dollar-positive'
                : (r.type === 'account_receivable' ? 'ar-icon'
                    : (r.type === 'account_payable' ? 'ap-icon'
                        : (r.type === 'provisional' ? 'held-icon' : 'dollar-negative')));
            const amtPrefix = r.type === 'income' ? '+' : (r.type === 'account_receivable' || r.type === 'account_payable' ? '' : '-');

            tr.innerHTML = `
                <td>${r.isParentGroupHeader ? '' : r.date}</td>
                <td class="item-cell">${(r.isCombinedComponent ? (r.item || r.actualCategory || '-') : (isCombined ? (r.item || 'Combined Transaction') : (r.item || r.category))) + (r.isCombinedComponent ? '' : carriedForwardText)}</td>
                <td>
                    ${r.isParentGroupHeader ? '' : (isSavingsTransfer ? savingsTransferText : `
                        <span class="category-badge badge-${r.type} ${badgeExtra}">${r.isCombinedComponent ? r.actualCategory : r.category}${typeExtra}</span>
                    `)}
                </td>
                <td>${r.isParentGroupHeader ? '' : (() => {
                    if (!r.person) return '-';
                    const personObj = people.find(p => p.name === r.person);
                    const personColor = personObj?.color || '#355872';
                    return `<span style="color: ${personColor}; font-weight: 600;"><i class="fas fa-user" style="font-size: 0.7rem; color: ${personColor};"></i> ${r.person}</span>`;
                })()}</td>
                <td class="${amtCellClass}">
                    <span class="${amtSpanClass}">${amtPrefix}$</span><span class="amount-num">${formatCurrency(rowAmt)}</span>
                    ${((isAR || isAP) && rowAmt < parseFloat(r.amount) - 0.001) ? `<br><small style="color: var(--text-muted);">of $${formatCurrency(parseFloat(r.amount))}</small>` : ''}
                    ${isCombined && !r.isCombinedComponent && !r.isParentGroupHeader ? `<br><small style="color: var(--text-muted);">(${r.quantity} items)</small>` : ''}
                </td>
                <td>${r.isParentGroupHeader ? '' : (r.quantity || '-')}</td>
                <td><div class="notes-cell">${r.isParentGroupHeader ? '' : (r.notes || '-')}</div></td>
                <td>
                    <div class="action-btns">
                        ${isAR && !r.collected && !r.isParentGroupHeader ? `
                            <button class="btn-icon collect-btn" onclick="event.stopPropagation(); collectAR(${r.isCombinedComponent ? r.originalId : r.id})" title="Mark Collected">
                                <i class="fas fa-check"></i>
                            </button>
                        ` : ''}
                        ${isAR && r.collected && !r.isParentGroupHeader ? `
                            <button class="btn-icon uncollect-btn" onclick="event.stopPropagation(); uncollectAR(${r.isCombinedComponent ? r.originalId : r.id})" title="Mark Pending">
                                <i class="fas fa-undo"></i>
                            </button>
                        ` : ''}
                        ${isAP && !r.paid && !r.isParentGroupHeader ? `
                            <button class="btn-icon collect-btn" onclick="event.stopPropagation(); payDebtAP(${r.isCombinedComponent ? r.originalId : r.id})" title="Pay Debt">
                                <i class="fas fa-money-bill-wave"></i>
                            </button>
                        ` : ''}
                        ${isAP && r.paid && !r.isParentGroupHeader ? `
                            <button class="btn-icon uncollect-btn" onclick="event.stopPropagation(); undoPayAP(${r.isCombinedComponent ? r.originalId : r.id})" title="Undo Payment">
                                <i class="fas fa-undo"></i>
                            </button>
                        ` : ''}
                        ${isProv && r.status !== 'closed' && getProvisionalHeld(r) > 0 && !r.isParentGroupHeader ? `
                            <button class="btn-icon collect-btn" onclick="event.stopPropagation(); resolveProvisional(${r.isCombinedComponent ? r.originalId : r.id})" title="Resolve">
                                <i class="fas fa-sliders-h"></i>
                            </button>
                        ` : ''}
                        <button class="btn-icon edit-btn" onclick="event.stopPropagation(); editRecord(${r.isCombinedComponent ? r.originalId : (r.isParentGroupHeader ? r.id : r.id)})"><i class="fas fa-edit"></i></button>
                        <button class="btn-icon delete-btn" onclick="event.stopPropagation(); deleteRecord(${r.isCombinedComponent ? r.originalId : (r.isParentGroupHeader ? r.id : r.id)})"><i class="fas fa-trash"></i></button>
                    </div>
                </td>
            `;
            if (r.managedByDebt === true && r.debtId !== undefined && r.debtId !== null) {
                const itemCell = tr.querySelector('.item-cell');
                if (itemCell) {
                    const debtBadge = document.createElement('button');
                    debtBadge.type = 'button';
                    debtBadge.className = 'category-badge badge-debt';
                    debtBadge.textContent = 'Managed by Debt';
                    debtBadge.addEventListener('click', async event => {
                        event.stopPropagation();
                        try {
                            await switchTab('debts');
                            if (typeof debtOpenDetail !== 'function') {
                                throw new Error('Debt details are unavailable.');
                            }
                            await debtOpenDetail(r.debtId);
                        } catch (error) {
                            console.error('Could not open the linked debt:', error);
                            showToast(`Could not open the linked debt: ${error.message}`, 'error');
                        }
                    });
                    itemCell.appendChild(debtBadge);
                }
            }
            tbody.appendChild(tr);
        });
    });
}

// Analytics Functions
async function renderAnalytics() {
    const statsBody = document.getElementById('stats-body');
    if (!statsBody) return;
    statsBody.innerHTML = '';

    // Get filter values
    const filterType = document.getElementById('analytics-filter-type')?.value || 'all';
    const filterYear = document.getElementById('analytics-filter-year')?.value;
    const filterMonth = document.getElementById('analytics-filter-month')?.value;
    const filterPerson = document.getElementById('analytics-filter-person')?.value;
    const filterCategory = document.getElementById('analytics-filter-category')?.value;

    const clearAnalyticsFiltersHeaderBtn = document.getElementById('clear-analytics-filters-btn');
    if (clearAnalyticsFiltersHeaderBtn) {
        const filterActive = filterType !== 'all' || filterYear || filterMonth || filterPerson || filterCategory;
        clearAnalyticsFiltersHeaderBtn.style.display = filterActive ? '' : 'none';
    }

    // Update Date Display in Header/User Info
    const monthDisplay = document.getElementById('current-month-display');
    if (monthDisplay) {
        let displayLabel = "All History";
        if (filterYear && filterMonth) {
            const date = new Date(parseInt(filterYear), parseInt(filterMonth) - 1);
            displayLabel = date.toLocaleString('default', { month: 'short', year: 'numeric' });
        } else if (filterYear) {
            displayLabel = filterYear;
        } else if (filterMonth) {
            const date = new Date(2000, parseInt(filterMonth) - 1);
            displayLabel = date.toLocaleString('default', { month: 'short' });
        }
        monthDisplay.textContent = displayLabel;
    }

    // Process records to expand combined transactions for analytics
    const expandedRecords = [];
    records.forEach(r => {
        if (r.formatType === 'combined' && r.combinedTransactions) {
            // Expand combined transactions into individual components
            r.combinedTransactions.forEach(ct => {
                const amount = parseFloat(ct.amount) || 0;
                const quantity = parseInt(ct.quantity) || 1;
                const totalAmount = amount * quantity;

                expandedRecords.push({
                    ...r,
                    type: ct.type,
                    category: ct.category,
                    person: ct.person || r.person,
                    item: ct.item || r.item,
                    amount: totalAmount,
                    quantity: quantity,
                    originalId: r.id,
                    isCombinedComponent: true,
                    isSavingsTransfer: !!(r.savingsAccountId || ct.savingsAccountId)
                });
            });
        } else {
            // Ignore legacy carried-forward A/R duplicates (use the original record only)
            if (!(r.type === 'account_receivable' && r.carriedForwardFrom)) {
                expandedRecords.push(r);
            }
        }
    });

    // Apply filters
    const filteredRecords = expandedRecords.filter(r => {
        const recordDate = new Date(r.date);
        const isSavings = !!r.isSavingsTransfer;
        const typeMatch =
            filterType === 'all' ||
            (filterType === 'savings' ? isSavings :
             filterType === 'income' ? r.type === 'income' : // Include savings income
             (r.type === filterType && !isSavings));
        const yearMatch = !filterYear || recordDate.getFullYear().toString() === filterYear;
        const monthMatch = filterMonth === '' || (recordDate.getMonth() + 1).toString() === filterMonth;
        // Match person on either the record's person or the savings beneficiary
        const personMatch = !filterPerson || r.person === filterPerson || r.savingsBeneficiary === filterPerson;

        let categoryMatch = !filterCategory;
        if (filterCategory) {
            if (filterCategory === 'all-income') {
                categoryMatch = r.type === 'income'; // Include savings income
            } else if (filterCategory === 'all-spending') {
                categoryMatch = (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'account_receivable' || r.type === 'account_payable' || r.type === 'provisional') && !isSavings;
            } else {
                categoryMatch = r.category === filterCategory;
            }
        }

        return typeMatch && yearMatch && monthMatch && personMatch && categoryMatch;
    });

    // Group records by month
    const monthlyStats = {};
    filteredRecords.forEach(r => {
        // Skip projected/expected income - they don't affect actual totals
        if (r.isProjected) return;

        // Use attribution date for early-received income to avoid double-counting
        const attributionDate = (r.type === 'income' && !r.isProjected)
            ? (getIncomeAttributionDate(r) || parseDateLocal(r.date))
            : parseDateLocal(r.date);
        const monthKey = `${attributionDate.getFullYear()}-${String(attributionDate.getMonth() + 1).padStart(2, '0')}`;
        if (!monthlyStats[monthKey]) {
            monthlyStats[monthKey] = { income: 0, spending: 0, savings: 0, arPending: 0, arCollected: 0, categories: {} };
        }

        const amount = parseFloat(r.amount) || 0;

        if (r.type === 'income' && !incomeExcludedFromTotals(r)) {
            monthlyStats[monthKey].income += amount;
        } else if ((r.type === 'spending' || r.type === 'debt_repayment') && !r.isSavingsTransfer) {
            monthlyStats[monthKey].spending += parseFloat(r.amount);
            monthlyStats[monthKey].categories[r.category] = (monthlyStats[monthKey].categories[r.category] || 0) + parseFloat(r.amount);
        } else if (r.type === 'provisional') {
            const held = getProvisionalHeld(r);
            monthlyStats[monthKey].spending += held;
            monthlyStats[monthKey].categories[r.category] = (monthlyStats[monthKey].categories[r.category] || 0) + held;
        }
        
        // Count actual savings transfers (check both isSavingsTransfer flag and category/type)
        if (r.isSavingsTransfer || r.category === 'Savings Transfer' || r.type === 'savings_transfer') {
            monthlyStats[monthKey].savings += amount;
        }
        // account_receivable excluded - affects balance only, not income/spending


    });

    const sortedMonths = Object.keys(monthlyStats).sort().reverse();

    if (sortedMonths.length === 0) {
        statsBody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding: 3rem; color: var(--text-muted);">No historical data available</td></tr>';
    }

    sortedMonths.forEach(monthKey => {
        const stats = monthlyStats[monthKey];
        const totalSpending = stats.spending;
        const totalIncome = stats.income;
        const savings = stats.savings || 0; // Use actual savings transfers

        let topCategory = 'N/A';
        let maxAmount = 0;
        for (const [cat, amt] of Object.entries(stats.categories)) {
            if (amt > maxAmount) {
                maxAmount = amt;
                topCategory = cat;
            }
        }

        const tr = document.createElement('tr');
        const [year, month] = monthKey.split('-');
        const monthName = new Date(year, month - 1).toLocaleString('default', { month: 'short', year: 'numeric' });

        tr.innerHTML = `
            <td style="font-weight: 600;">${monthName}</td>
            <td class="amount-income"><span class="dollar-positive">+$</span><span class="amount-num">${formatCurrency(totalIncome)}</span></td>
            <td class="amount-spending"><span class="dollar-negative">-$</span><span class="amount-num">${formatCurrency(totalSpending)}</span></td>
            <td><span class="${savings >= 0 ? 'dollar-positive' : 'dollar-negative'}">${savings >= 0 ? '+' : '-'}$</span><span class="amount-num">${formatCurrency(Math.abs(savings))}</span></td>
            <td>${topCategory}</td>
        `;
        statsBody.appendChild(tr);
    });

    // If a specific month is selected, show daily trend when year is known.
    // If year isn't selected but the chosen month is the current month, assume current year (common "this month" workflow).
    const now = new Date();
    const effectiveYear =
        filterYear ? parseInt(filterYear, 10)
            : (filterMonth && parseInt(filterMonth, 10) === (now.getMonth() + 1) ? now.getFullYear() : null);

    if (filterMonth && effectiveYear) {
        const monthIndex = parseInt(filterMonth, 10) - 1; // 0-based
        const yearNum = effectiveYear;
        renderMonthlyTrendChart(monthlyStats, {
            mode: 'daily',
            year: yearNum,
            monthIndex
        }, filteredRecords);
    } else {
        renderMonthlyTrendChart(monthlyStats, { mode: 'monthly' });
    }
    // Render filter-specific KPIs
    await renderFilterKPIs(filteredRecords, filterCategory, filterPerson, filterYear, filterMonth);

    renderPersonChart(filteredRecords);

    // Initialize category comparison chart
    initializeCategoryComparison(expandedRecords, filteredRecords);

    // Render charts moved from Dashboard
    renderCharts(filteredRecords);
    renderSavingsCategoryAnalytics(filterYear, filterMonth);
}

function renderSavingsCategoryAnalytics(filterYear, filterMonth) {
    const body = document.getElementById('savings-category-analytics-body');
    const countElement = document.getElementById('savings-category-analytics-count');
    const totalElement = document.getElementById('savings-category-analytics-total');
    if (!body || !countElement || !totalElement) return;

    const categoryTotals = new Map();
    savingsTransactions.forEach(transaction => {
        const date = parseDateLocal(transaction.date);
        if (filterYear && date.getFullYear().toString() !== filterYear) return;
        if (filterMonth && (date.getMonth() + 1).toString() !== filterMonth) return;

        const isDeposit = transaction.type === 'deposit';
        const categoryName = getSavingsTransactionCategory(transaction) || 'Uncategorized';
        const key = `${isDeposit ? 'income' : 'spending'}:${categoryName}`;
        const summary = categoryTotals.get(key) || {
            category: categoryName,
            type: isDeposit ? 'income' : 'spending',
            count: 0,
            amount: 0
        };
        summary.count += 1;
        summary.amount += parseFloat(transaction.amount) || 0;
        categoryTotals.set(key, summary);
    });

    const summaries = [...categoryTotals.values()].sort((a, b) =>
        a.type.localeCompare(b.type) || b.amount - a.amount || a.category.localeCompare(b.category)
    );
    const totalCount = summaries.reduce((total, summary) => total + summary.count, 0);
    const totalAmount = summaries.reduce((total, summary) => total + summary.amount, 0);
    countElement.textContent = totalCount;
    totalElement.textContent = `$${formatCurrency(totalAmount)}`;
    body.innerHTML = summaries.length
        ? summaries.map(summary => {
            const category = categories.find(item => item.name === summary.category);
            const icon = getCategoryIconValue(category);
            const color = category?.color || '#355872';
            const typeLabel = summary.type === 'income' ? 'Deposit' : 'Withdrawal';
            return `
                <tr>
                  <td><i class="fas ${icon}" style="color: ${color}; margin-right: 0.4rem;" aria-hidden="true"></i>${summary.category}</td>
                  <td class="${summary.type === 'income' ? 'amount-income' : 'amount-spending'}">${typeLabel}</td>
                  <td>${summary.count}</td>
                  <td class="${summary.type === 'income' ? 'amount-income' : 'amount-spending'}">$${formatCurrency(summary.amount)}</td>
                </tr>
            `;
        }).join('')
        : '<tr><td colspan="4" style="text-align: center; padding: 1.5rem; color: var(--text-muted);">No savings transactions for the selected period</td></tr>';
}

// Render filter-specific KPIs for analytics
async function renderFilterKPIs(filteredRecords, filterCategory, filterPerson, filterYear, filterMonth) {
    const kpiContainer = document.getElementById('filter-kpi-container');
    const kpiCard = document.getElementById('analytics-filter-kpis');
    if (!kpiContainer || !kpiCard) return;

    // Let the Insights card's stylesheet control its layout.
    kpiCard.style.display = '';

    // Calculate totals for filtered context
    let contextIncome = 0;
    let contextSpending = 0;
    const categoryTotals = {};
    const personTotals = {};

    filteredRecords.forEach(r => {
        // Skip projected/expected income - they don't affect actual totals
        if (r.isProjected || r.isSavingsTransfer || r.category === 'Savings Transfer' ||
            r.type === 'savings_transfer' || (r.type === 'income' && incomeExcludedFromTotals(r))) return;

        const amount = parseFloat(r.amount) || 0;

        if (r.type === 'income' && !incomeExcludedFromTotals(r)) {
            contextIncome += amount;
        } else if (r.type === 'spending' || r.type === 'debt_repayment') {
            contextSpending += amount;
        }

        const categoryType = r.type === 'provisional' || r.type === 'debt_repayment' ? 'spending' : r.type;
        const categoryAmount = r.type === 'provisional' ? getProvisionalHeld(r) : amount;

        if (r.category && (categoryType === 'income' || categoryType === 'spending')) {
            if (!categoryTotals[r.category]) categoryTotals[r.category] = { income: 0, spending: 0 };
            categoryTotals[r.category][categoryType] += categoryAmount;
        }

        if (r.person && (categoryType === 'income' || categoryType === 'spending')) {
            if (!personTotals[r.person]) personTotals[r.person] = { income: 0, spending: 0 };
            personTotals[r.person][categoryType] += categoryAmount;
        }
    });

    const topThree = (totals, type) => Object.entries(totals)
        .map(([name, values]) => ({ name, amount: values[type], net: values.income - values.spending }))
        .filter(entry => entry.amount > 0)
        .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name))
        .slice(0, 3);
    const renderRanking = (entries, type, emptyLabel) => entries.length
        ? `<ol class="insight-ranking ${type}">${entries.map((entry, index) => `
            <li>
                <span class="insight-rank">${index + 1}</span>
                <span class="insight-rank-name">${entry.name}</span>
                <span class="insight-rank-values">
                    <strong>${entry.net >= 0 ? '+' : '-'}${formatCurrency(Math.abs(entry.net))}</strong>
                </span>
            </li>
        `).join('')}</ol>`
        : `<p class="insight-empty">${emptyLabel}</p>`;

    const now = new Date();
    const balanceYear = filterYear ? parseInt(filterYear, 10) : now.getFullYear();
    const balanceMonth = filterMonth ? parseInt(filterMonth, 10) : now.getMonth() + 1;
    const balance = await calculateCurrentMonthRemainingBalance(balanceYear, balanceMonth);
    const kpiHTML = `
        <section class="insight-summary-card">
            <div class="insight-card-heading">
                <h3>${filterPerson || 'Filtered Summary'}</h3>
            </div>
            <div class="kpi-details">
                <p class="insight-net ${balance >= 0 ? 'positive' : 'negative'}">
                    Balance ${balance >= 0 ? '+' : '-'}$${formatCurrency(Math.abs(balance))}
                </p>
                <div class="insight-total-pair">
                    <span class="income">Income <strong>+$${formatCurrency(contextIncome)}</strong></span>
                    <span class="spending">Spending <strong>-$${formatCurrency(contextSpending)}</strong></span>
                </div>
            </div>
        </section>
        <section class="insight-list-card">
            <div class="insight-card-heading">
                <h3>Top Categories</h3>
            </div>
            <div class="kpi-details">
                <div class="insight-ranking-columns">
                    <section>
                        <h4>Spending</h4>
                        ${renderRanking(topThree(categoryTotals, 'spending'), 'spending', 'No spending')}
                    </section>
                    <section>
                        <h4>Income</h4>
                        ${renderRanking(topThree(categoryTotals, 'income'), 'income', 'No income')}
                    </section>
                </div>
            </div>
        </section>
    `;

    kpiContainer.innerHTML = kpiHTML || '<p style="text-align:center; color: var(--text-muted);">No data available for selected filters</p>';
}

// Initialize category comparison chart
function initializeCategoryComparison(expandedRecords, filteredRecords) {
    const categorySelect = document.getElementById('category-comparison-select');
    if (!categorySelect) return;

    // Get all unique spending categories from filtered records
    const spendingCategories = new Set();
    filteredRecords.forEach(r => {
        if ((r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'provisional' || r.type === 'account_receivable' || r.type === 'account_payable') && r.category) {
            spendingCategories.add(r.category);
        }
    });

    // Populate dropdown
    const sortedCategories = Array.from(spendingCategories).sort();
    categorySelect.innerHTML = '<option value="">Select Category...</option>';
    sortedCategories.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat;
        option.textContent = cat;
        categorySelect.appendChild(option);
    });

    // Handle category selection
    categorySelect.addEventListener('change', () => {
        if (categorySelect.value) {
            renderCategoryComparisonChart(categorySelect.value, filteredRecords);
        } else {
            document.getElementById('category-comparison-container').style.display = 'none';
            document.getElementById('category-comparison-empty').style.display = 'block';
        }
    });

    // Show empty state initially
    document.getElementById('category-comparison-container').style.display = 'none';
    document.getElementById('category-comparison-empty').style.display = 'block';
}

// Render category comparison chart across months
function renderCategoryComparisonChart(selectedCategory, filteredRecords) {
    const container = document.getElementById('category-comparison-container');
    const emptyState = document.getElementById('category-comparison-empty');
    const statsContainer = document.getElementById('category-comparison-stats');

    if (!container || !statsContainer) return;

    // Group records by month for the selected category
    const monthlyData = {};
    let totalAmount = 0;
    let totalCount = 0;
    let maxAmount = 0;

    filteredRecords.forEach(r => {
        if (r.category === selectedCategory && (r.type === 'spending' || r.type === 'debt_repayment' || r.type === 'provisional' || r.type === 'account_receivable' || r.type === 'account_payable')) {
            const date = new Date(r.date);
            const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            
            const amount = r.type === 'provisional' ? getProvisionalHeld(r) : (parseFloat(r.amount) || 0);

            if (!monthlyData[monthKey]) {
                monthlyData[monthKey] = { amount: 0, count: 0 };
            }
            monthlyData[monthKey].amount += amount;
            monthlyData[monthKey].count += 1;
            totalAmount += amount;
            totalCount += 1;
            maxAmount = Math.max(maxAmount, monthlyData[monthKey].amount);
        }
    });

    if (totalCount === 0) {
        container.style.display = 'none';
        emptyState.style.display = 'block';
        return;
    }

    // Sort months
    const sortedMonths = Object.keys(monthlyData).sort();
    const labels = sortedMonths.map(m => {
        const [year, month] = m.split('-');
        return new Date(year, parseInt(month) - 1).toLocaleString('default', { month: 'short', year: '2-digit' });
    });
    const amounts = sortedMonths.map(m => monthlyData[m].amount);

    // Render chart
    const canvas = document.getElementById('categoryComparisonChart');
    const ctx = canvas.getContext('2d');
    
    if (categoryComparisonChart) {
        categoryComparisonChart.destroy();
    }

    categoryComparisonChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: `${selectedCategory}`,
                data: amounts,
                backgroundColor: 'rgba(11, 40, 73, 0.7)',
                borderColor: '#0B2849',
                borderWidth: 2,
                borderRadius: 6,
                hoverBackgroundColor: 'rgba(11, 40, 73, 0.9)',
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: {
                    display: true,
                    labels: { color: 'var(--text-main)' }
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: {
                        callback: function(value) {
                            return '$' + formatCurrency(value);
                        }
                    }
                }
            }
        }
    });

    // Render statistics
    const average = totalCount > 0 ? totalAmount / sortedMonths.length : 0;
    const highest = Math.max(...amounts);
    const lowest = Math.min(...amounts);

    const stats = [
        { label: 'Total', value: `$${formatCurrency(totalAmount)}` },
        { label: 'Average/Month', value: `$${formatCurrency(average)}` },
        { label: 'Highest', value: `$${formatCurrency(highest)}` },
        { label: 'Lowest', value: `$${formatCurrency(lowest)}` },
        { label: 'Transactions', value: `${totalCount}` },
        { label: 'Months Tracked', value: `${sortedMonths.length}` }
    ];

    statsContainer.innerHTML = stats.map((item, index) => `
        <div class="category-comparison-stat-item${index > 0 ? ' collapsed' : ''}">
            <div class="kpi-icon balance"><i class="fas fa-chart-line"></i></div>
            <div class="kpi-details">
                <h3>${item.label}</h3>
                <p>${item.value}</p>
            </div>
        </div>
    `).join('');

    const actionContainer = document.querySelector('.category-comparison-actions');
    const toggleBtn = document.getElementById('category-comparison-toggle');
    if (actionContainer && toggleBtn) {
        categoryComparisonExpanded = false;
        const showToggle = stats.length > 1;
        actionContainer.style.display = showToggle ? 'flex' : 'none';
        toggleBtn.style.display = showToggle ? 'inline-flex' : 'none';
        toggleBtn.textContent = 'Show More';
        toggleBtn.onclick = () => {
            categoryComparisonExpanded = !categoryComparisonExpanded;
            updateCategoryComparisonCollapsedState();
        };
        updateCategoryComparisonCollapsedState();
    }

    container.style.display = 'block';
    emptyState.style.display = 'none';
}

function updateCategoryComparisonCollapsedState() {
    const items = Array.from(document.querySelectorAll('#category-comparison-stats .category-comparison-stat-item'));
    items.forEach((item, index) => {
        if (index === 0) {
            item.classList.remove('collapsed');
            return;
        }
        item.classList.toggle('collapsed', !categoryComparisonExpanded);
    });

    const toggleBtn = document.getElementById('category-comparison-toggle');
    if (toggleBtn) {
        toggleBtn.textContent = categoryComparisonExpanded ? 'Show Less' : 'Show More';
    }
}

function renderMonthlyTrendChart(monthlyStats, view = { mode: 'monthly' }, filteredRecordsForDaily = null) {
    const canvas = document.getElementById('monthlyTrendChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (monthlyTrendChart) monthlyTrendChart.destroy();

    let labels = [];
    let incomeData = [];
    let spendingData = [];

    if (view?.mode === 'daily' && filteredRecordsForDaily && Number.isFinite(view.year) && Number.isFinite(view.monthIndex)) {
        const daysInMonth = new Date(view.year, view.monthIndex + 1, 0).getDate();
        labels = Array.from({ length: daysInMonth }, (_, i) => (i + 1).toString());
        incomeData = Array.from({ length: daysInMonth }, () => 0);
        spendingData = Array.from({ length: daysInMonth }, () => 0);

        filteredRecordsForDaily.forEach(r => {
            // Use attribution date for early-received income to avoid double-counting
            const attributionDate = (r.type === 'income' && !r.isProjected)
                ? (getIncomeAttributionDate(r) || parseDateLocal(r.date))
                : parseDateLocal(r.date);

            if (attributionDate.getFullYear() !== view.year || attributionDate.getMonth() !== view.monthIndex) return;
            const dayIdx = attributionDate.getDate() - 1;
            const amount = parseFloat(r.amount) || 0;

            if (r.type === 'income' && !incomeExcludedFromTotals(r)) {
                incomeData[dayIdx] += amount;
            } else if (r.type === 'spending' || r.type === 'debt_repayment') {
                spendingData[dayIdx] += amount;
            } else if (r.type === 'provisional') {
                spendingData[dayIdx] += getProvisionalHeld(r);
            }
            // account_receivable excluded - affects balance only, not income/spending


        });
    } else {
        const months = Object.keys(monthlyStats).sort();
        // Calculate total income and spending (AR does not affect either)
        incomeData = months.map(m => {
            const stats = monthlyStats[m];
            return stats.income;
        });
        spendingData = months.map(m => {
            const stats = monthlyStats[m];
            return stats.spending;
        });
        labels = months.map(m => {
            const [year, month] = m.split('-');
            return new Date(year, month - 1).toLocaleString('default', { month: 'short' });
        });
    }

    monthlyTrendChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels: labels,
            datasets: [
                {
                    label: 'Income',
                    data: incomeData,
                    borderColor: '#10b981',
                    backgroundColor: 'rgba(16, 185, 129, 0.1)',
                    fill: true,
                    tension: 0.4
                },
                {
                    label: 'Spending',
                    data: spendingData,
                    borderColor: '#ef4444',
                    backgroundColor: 'rgba(239, 68, 68, 0.1)',
                    fill: true,
                    tension: 0.4
                }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top' }
            },
            scales: {
                y: { beginAtZero: true, grid: { borderDash: [5, 5] } },
                x: { grid: { display: false } }
            }
        }
    });
}

function renderPersonChart(filteredRecords = null) {
    const canvas = document.getElementById('personChart');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (personChart) personChart.destroy();

    const filterType = document.getElementById('analytics-filter-type')?.value || 'all';
    const filterCategory = document.getElementById('analytics-filter-category')?.value;

    // Detect focus
    let dataFocus = 'spending';
    if (filterType === 'income' || filterCategory === 'all-income') {
        dataFocus = 'income';
    } else if (filterCategory) {
        const cat = categories.find(c => c.name === filterCategory);
        if (cat && cat.type === 'income') dataFocus = 'income';
    }

    const recordsToUse = filteredRecords || records;
    const dataByPerson = {};
    const relevantRecords = recordsToUse.filter(r => !r.isSavingsTransfer && r.person && (r.type === dataFocus || (dataFocus === 'spending' && r.type === 'provisional')));

    relevantRecords.forEach(r => {
        const amt = r.type === 'provisional' ? getProvisionalHeld(r) : parseFloat(r.amount);
        if (amt > 0) {
            dataByPerson[r.person] = (dataByPerson[r.person] || 0) + amt;
        }
    });

    const labels = Object.keys(dataByPerson);
    const data = Object.values(dataByPerson);
    const chartCard = canvas.closest('.card');
    const chartTitle = chartCard?.querySelector('h3');

    const canvasWrapper = canvas.closest('.chart-container');

    if (labels.length === 0) {
        if (chartCard) {
            chartCard.style.display = 'block';
            if (canvasWrapper) {
                canvasWrapper.style.height = '100px';
                canvasWrapper.style.display = 'flex';
                canvasWrapper.style.alignItems = 'center';
                canvasWrapper.style.justifyContent = 'center';
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                canvas.style.display = 'none';
                
                let msg = canvasWrapper.querySelector('.no-data-msg');
                if (!msg) {
                    msg = document.createElement('div');
                    msg.className = 'no-data-msg';
                    msg.style.color = 'var(--text-muted)';
                    msg.style.fontSize = '0.875rem';
                    canvasWrapper.appendChild(msg);
                }
                msg.textContent = `No ${dataFocus} data by person available`;
            }
        }
        return;
    }

    if (chartCard) {
        chartCard.style.display = 'block';
        if (canvasWrapper) {
            canvasWrapper.style.display = 'block';
            canvasWrapper.style.height = '300px';
            const msg = canvasWrapper.querySelector('.no-data-msg');
            if (msg) msg.remove();
            canvas.style.display = 'block';
        }
    }
    if (chartTitle) chartTitle.textContent = dataFocus === 'income' ? 'Income by Person' : 'Spending by Person';

    personChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels: labels,
            datasets: [{
                label: dataFocus === 'income' ? 'Income' : 'Spending',
                data: data,
                backgroundColor: dataFocus === 'income' ? 
                    ['#10b981', '#34d399', '#6ee7b7', '#a7f3d0'] : 
                    ['#355872', '#7AAACE', '#9CD5FF', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'],
                borderRadius: 8,
                barThickness: 40
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { beginAtZero: true, grid: { borderDash: [5, 5] } },
                x: { grid: { display: false } }
            }
        }
    });
}

// -- savings feature functions ------------------------------------------------

function openAccountModal(account = null) {
    // Populate the person dropdown
    const personSelect = document.getElementById('account-person');
    if (personSelect) {
        const currentValue = personSelect.value;
        personSelect.innerHTML = '<option value="">Select Owner (Optional)</option>' +
            people.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
        personSelect.value = currentValue;
    }

    if (!account) {
        accountForm.reset();
        accountForm.elements['account-id'].value = '';
        accountForm.elements['account-initial'].value = '';
        if (personSelect) personSelect.value = '';
        accountModal.querySelector('h2').textContent = 'New Savings Account';
    } else {
        accountForm.elements['account-id'].value = account.id;
        accountForm.elements['account-name'].value = account.name;
        accountForm.elements['account-initial'].value = '';
        if (personSelect) personSelect.value = account.person || '';
        accountModal.querySelector('h2').textContent = 'Edit Savings Account';
    }
    accountModal.classList.add('active');
}

function closeAccountModal() {
    if (accountModal) accountModal.classList.remove('active');
}

function populateSavingsCategoryDropdown(type, selectedCategory = '') {
    const select = document.getElementById('tx-category');
    if (!select) return;
    const categoryType = type === 'deposit' ? 'income' : 'spending';
    const availableCategories = categories.filter(category => category.type === categoryType);
    select.innerHTML = '';
    const uncategorizedOption = document.createElement('option');
    uncategorizedOption.value = '';
    uncategorizedOption.textContent = 'Uncategorized';
    select.appendChild(uncategorizedOption);
    availableCategories.forEach(category => {
        const option = document.createElement('option');
        option.value = category.name;
        option.textContent = category.name;
        select.appendChild(option);
    });
    if (selectedCategory && !availableCategories.some(category => category.name === selectedCategory)) {
        const previousOption = document.createElement('option');
        previousOption.value = selectedCategory;
        previousOption.textContent = `${selectedCategory} (previous category)`;
        select.appendChild(previousOption);
    }
    select.value = selectedCategory || '';
}

async function handleAccountSubmit(e) {
    e.preventDefault();

    // Get the form element from the event target
    const form = e.target.closest('form');
    if (!form) return;

    const id = form.elements['account-id'].value;
    const name = form.elements['account-name'].value.trim();
    const initial = parseFloat(form.elements['account-initial'].value) || 0;
    const person = form.elements['account-person']?.value || '';

    if (!name) {
        showToast('Please enter an account name', 'warning');
        return;
    }

    try {
        if (id) {
            // update existing account
            const acc = savingsAccounts.find(a => a.id === parseInt(id));
            if (acc) {
                acc.name = name;
                acc.person = person;
                // Preserve displayOrder if it exists
                await updateRecord(STORE_SAVINGS_ACCOUNTS, acc);
            }
        } else {
            const newAcc = { 
                name, 
                person,
                displayOrder: savingsAccounts.length // Set initial order to end of list
            };
            const newId = await add(STORE_SAVINGS_ACCOUNTS, newAcc);
            newAcc.id = newId;
            savingsAccounts.push(newAcc);

            // if initial deposit provided, add transaction (allow 0)
            if (initial > 0) {
                const tx = {
                    accountId: newAcc.id,
                    type: 'deposit',
                    amount: initial,
                    date: new Date().toISOString().split('T')[0],
                    notes: 'Initial balance'
                };
                await add(STORE_SAVINGS_TRANSACTIONS, tx);
                savingsTransactions.push(tx);
            }
        }

        closeAccountModal();
        await refreshData();
    } catch (error) {
        showToast('Error saving account: ' + error.message, 'error');
    }
}

function openTransactionModal(accountId, type, tx = null) {
    transactionForm.reset();
    const personSelect = transactionForm.elements['tx-person'];
    personSelect.innerHTML = '<option value="">Select Person (Optional)</option>' +
        people.map(person => `<option value="${person.name}">${person.name}</option>`).join('');
    transactionForm.elements['tx-account-id'].value = accountId;
    transactionForm.elements['tx-type'].value = type;
    // show readable type in header and set select value
    const label = type === 'deposit' ? 'Income' : 'Withdrawal';
    transactionModal.querySelector('h2').textContent = label;
    const typeDisplay = transactionForm.querySelector('#tx-type-display');
    if (typeDisplay) {
        typeDisplay.value = type;
    }
    const categorySelect = document.getElementById('tx-category');
    populateSavingsCategoryDropdown(type, tx ? getSavingsTransactionCategory(tx) : '');
    if (tx) {
        transactionForm.elements['tx-id'].value = tx.id;
        transactionForm.elements['tx-item'].value = tx.item || tx.notes || '';
        transactionForm.elements['tx-amount'].value = tx.amount;
        transactionForm.elements['tx-date'].value = tx.date;
        transactionForm.elements['tx-person'].value = tx.person || '';
        transactionForm.elements['tx-notes'].value = tx.notes || '';
        if (categorySelect) categorySelect.value = getSavingsTransactionCategory(tx);
    } else {
        transactionForm.elements['tx-id'].value = '';
        transactionForm.elements['tx-item'].value = '';
        transactionForm.elements['tx-person'].value = '';
        transactionForm.elements['tx-date'].value = formatDateLocal(new Date());
        if (categorySelect) categorySelect.value = '';
    }
    transactionModal.classList.add('active');
}

function closeTransactionModal() {
    if (transactionModal) transactionModal.classList.remove('active');
}

async function handleTransactionSubmit(e) {
    e.preventDefault();
    const id = transactionForm.elements['tx-id'].value;
    let savedTransactionId = id ? parseInt(id) : null;
    const accountId = parseInt(transactionForm.elements['tx-account-id'].value);
    // type may be changed via select
    let type = transactionForm.elements['tx-type'].value;
    const typeSelect = transactionForm.elements['tx-type-display'];
    if (typeSelect && typeSelect.value) {
        type = typeSelect.value;
    }
    const amount = parseFloat(transactionForm.elements['tx-amount'].value) || 0;
    const date = transactionForm.elements['tx-date'].value;
    const item = transactionForm.elements['tx-item'].value.trim();
    const person = transactionForm.elements['tx-person'].value;
    const category = document.getElementById('tx-category')?.value || '';
    const notes = transactionForm.elements['tx-notes'].value.trim();

    if (id) {
        const tx = savingsTransactions.find(t => t.id === parseInt(id));
        if (tx) {
            tx.type = type;
            tx.amount = amount;
            tx.date = date;
            tx.item = item;
            tx.person = person;
            tx.category = category;
            tx.notes = notes;
            await updateRecord(STORE_SAVINGS_TRANSACTIONS, tx);
        }
    } else {
        const newTx = { accountId, type, amount, date, item, person, category, notes };
        const newId = await add(STORE_SAVINGS_TRANSACTIONS, newTx);
        newTx.id = newId;
        savingsTransactions.push(newTx);
        savedTransactionId = newId;
    }
    closeTransactionModal();

    // Calculate which page the transaction would be on after sorting
    await refreshData();
    if (currentTab === 'savings') {
        const accountTransactions = savingsTransactions
            .filter(t => Number(t.accountId) === accountId)
            .sort((a, b) => parseDateLocal(b.date) - parseDateLocal(a.date) || b.id - a.id);
        const txIndex = accountTransactions.findIndex(t => Number(t.id) === savedTransactionId);
        savingsPage[accountId] = txIndex < 0 ? 0 : Math.floor(txIndex / 3);
        renderSavings();
    }
}

function changePage(accountId, delta) {
    const accountTransactionCount = savingsTransactions.filter(
        transaction => Number(transaction.accountId) === Number(accountId)
    ).length;
    const lastPage = Math.max(0, Math.ceil(accountTransactionCount / 3) - 1);
    const currentPage = savingsPage[accountId] || 0;
    savingsPage[accountId] = Math.min(lastPage, Math.max(0, currentPage + delta));
    renderSavings();
}

function renderSavings() {
    if (!savingsListEl) return;
    savingsListEl.innerHTML = '';

    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();
    const thisMonthTransactions = savingsTransactions.filter(transaction => {
        const date = parseDateLocal(transaction.date);
        return date.getMonth() === curMonth && date.getFullYear() === curYear;
    });
    const totalSavings = savingsTransactions.reduce((total, transaction) => {
        const amount = parseFloat(transaction.amount) || 0;
        return total + (transaction.type === 'deposit' ? amount : -amount);
    }, 0);
    const outlookRangeConfig = SAVINGS_OUTLOOK_RANGES[savingsOutlookRange] || SAVINGS_OUTLOOK_RANGES['all-time'];
    const outlookStart = outlookRangeConfig.months === null
        ? null
        : new Date(curYear, curMonth - outlookRangeConfig.months + 1, 1);
    const outlookTransactions = savingsTransactions.filter(transaction => {
        const date = parseDateLocal(transaction.date);
        return (!outlookStart || date >= outlookStart) && date <= now;
    });
    const totalIncome = outlookTransactions
        .filter(transaction => transaction.type === 'deposit')
        .reduce((total, transaction) => total + (parseFloat(transaction.amount) || 0), 0);
    const totalExpenses = outlookTransactions
        .filter(transaction => transaction.type === 'withdrawal')
        .reduce((total, transaction) => total + (parseFloat(transaction.amount) || 0), 0);
    const monthDeposits = thisMonthTransactions
        .filter(transaction => transaction.type === 'deposit')
        .reduce((total, transaction) => total + (parseFloat(transaction.amount) || 0), 0);
    const monthWithdrawals = thisMonthTransactions
        .filter(transaction => transaction.type === 'withdrawal')
        .reduce((total, transaction) => total + (parseFloat(transaction.amount) || 0), 0);
    document.getElementById('savings-outlook-accounts').textContent = savingsAccounts.length;
    document.getElementById('savings-outlook-balance').textContent = `$${formatCurrency(totalSavings)}`;
    document.getElementById('savings-outlook-income').textContent = `$${formatCurrency(totalIncome)}`;
    document.getElementById('savings-outlook-expenses').textContent = `$${formatCurrency(totalExpenses)}`;
    document.getElementById('savings-outlook-month-deposits').textContent = `+$${formatCurrency(monthDeposits)}`;
    document.getElementById('savings-outlook-month-withdrawals').textContent = `-$${formatCurrency(monthWithdrawals)}`;

    if (savingsAccounts.length === 0) {
        savingsListEl.innerHTML = '<p style="text-align:center; padding: 2rem; color: var(--text-muted);">No savings accounts created</p>';
        return;
    }

    savingsAccounts.forEach((acc, index) => {
        const txs = savingsTransactions
            .filter(t => Number(t.accountId) === Number(acc.id))
            .sort((a, b) => parseDateLocal(b.date) - parseDateLocal(a.date) || b.id - a.id);
        const totalDeposit = txs.filter(t => t.type === 'deposit').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);
        const totalWithdraw = txs.filter(t => t.type === 'withdrawal').reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);
        const balance = totalDeposit - totalWithdraw;
        const monthDeposit = txs.filter(t => {
                const d = parseDateLocal(t.date);
            return t.type === 'deposit' && d.getMonth() === curMonth && d.getFullYear() === curYear;
        }).reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);
        const monthWithdraw = txs.filter(t => {
                const d = parseDateLocal(t.date);
            return t.type === 'withdrawal' && d.getMonth() === curMonth && d.getFullYear() === curYear;
        }).reduce((s, t) => s + (parseFloat(t.amount) || 0), 0);

        const perPage = 3;
        const totalPages = Math.ceil(txs.length / perPage) || 1;
        let page = savingsPage[acc.id] || 0;
        // ensure current page is within bounds
        if (page >= totalPages) page = totalPages - 1;
        if (page < 0) page = 0;
        savingsPage[acc.id] = page;
        const paged = txs.slice(page * perPage, page * perPage + perPage);
        const monthStats = new Map();
        const weekStats = new Map();
        txs.forEach(tx => {
            const date = parseDateLocal(tx.date);
            const monthKey = `${date.getFullYear()}-${date.getMonth()}`;
            const weekNumber = getWeekOfMonth(date);
            const weekKey = `${monthKey}-W${weekNumber}`;
            const amount = parseFloat(tx.amount) || 0;
            const monthValues = monthStats.get(monthKey) || { income: 0, spending: 0 };
            const weekValues = weekStats.get(weekKey) || { income: 0, spending: 0 };
            if (tx.type === 'deposit') {
                monthValues.income += amount;
                weekValues.income += amount;
            } else if (tx.type === 'withdrawal') {
                monthValues.spending += amount;
                weekValues.spending += amount;
            }
            monthStats.set(monthKey, monthValues);
            weekStats.set(weekKey, weekValues);
        });

        const currentMonthKey = curYear * 12 + curMonth;
        const latestTransactionDate = txs.length ? parseDateLocal(txs[0].date) : null;
        const latestTransactionMonthKey = latestTransactionDate
            ? latestTransactionDate.getFullYear() * 12 + latestTransactionDate.getMonth()
            : currentMonthKey;
        const emptyRangeStartMonthKey = latestTransactionMonthKey + 1;
        const lastCompletedMonthKey = currentMonthKey - 1;
        const emptyMonthRange = page === 0 && txs.length && emptyRangeStartMonthKey <= lastCompletedMonthKey
            ? {
                from: new Date(Math.floor(emptyRangeStartMonthKey / 12), emptyRangeStartMonthKey % 12, 1),
                to: new Date(Math.floor(lastCompletedMonthKey / 12), lastCompletedMonthKey % 12, 1)
            }
            : null;

        const monthCashflow = monthDeposit - monthWithdraw;
        const cashflowPositive = monthCashflow >= 0;
        const totalIncome = totalDeposit;

        const card = document.createElement('div');
        card.className = 'savings-card card';
        card.setAttribute('data-id', acc.id);
        card.innerHTML = `
            <div class="account-actions-reorder">
                <button class="reorder-btn move-up" onclick="moveSavingsAccount(${acc.id}, 'up')" ${index === 0 ? 'disabled' : ''} title="Move Up">
                    <i class="fas fa-chevron-up"></i>
                </button>
                <button class="reorder-btn move-down" onclick="moveSavingsAccount(${acc.id}, 'down')" ${index === savingsAccounts.length - 1 ? 'disabled' : ''} title="Move Down">
                    <i class="fas fa-chevron-down"></i>
                </button>
            </div>
            <div class="card-header">
                <h3></h3>
            </div>
            <!-- New Mini Dashboard Layout -->
            <div class="account-mini-dashboard">
                <div class="dashboard-row top-row">
                    <div class="mini-stat deposits">
                        <div class="mini-stat-label">Deposits</div>
                        <div class="mini-stat-value positive">+$${formatCurrency(monthDeposit)}</div>
                    </div>
                    <div class="main-balance">
                        <div class="balance-label">Total Balance</div>
                        <div class="balance-value">$${formatCurrency(balance)}</div>
                    </div>
                    <div class="mini-stat withdrawn">
                        <div class="mini-stat-label">Withdrawn</div>
                        <div class="mini-stat-value negative">-$${formatCurrency(monthWithdraw)}</div>
                    </div>
                </div>
                <div class="dashboard-row bottom-row">
                    <div class="cashflow-stat">
                        <span class="cashflow-label">Cashflow:</span>
                        <span class="cashflow-value ${cashflowPositive ? 'positive' : 'negative'}">
                            ${cashflowPositive ? '+' : '-'}$${formatCurrency(Math.abs(monthCashflow))}
                            <i class="fas fa-arrow-${cashflowPositive ? 'down' : 'up'}"></i>
                        </span>
                    </div>
                    <div class="cashflow-stat">
                        <span class="cashflow-label">Income:</span>
                        <span class="cashflow-value positive">+$${formatCurrency(totalIncome)}</span>
                    </div>
                </div>
            </div>
            <!-- Action Buttons -->
            <div class="account-actions-top">
                <button class="btn btn-secondary deposit-btn" data-acc-id="${acc.id}" title="Deposit"><i class="fas fa-plus"></i></button>
                <button class="btn btn-secondary withdraw-btn" data-acc-id="${acc.id}" title="Withdraw"><i class="fas fa-minus"></i></button>
                <button class="btn btn-outline edit-acc-btn" data-acc-id="${acc.id}" title="Edit Account"><i class="fas fa-edit"></i></button>
                <button class="btn btn-outline delete-acc-btn" data-acc-id="${acc.id}" title="Delete Account"><i class="fas fa-trash"></i></button>
            </div>
            <!-- Card-based Transactions List -->
            <div class="savings-transactions-list">
                ${emptyMonthRange ? `
                    <div class="savings-period-separator month-separator">
                        <span class="period-name">${emptyMonthRange.from.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}${emptyMonthRange.from.getTime() === emptyMonthRange.to.getTime() ? '' : ` → ${emptyMonthRange.to.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}`}</span>
                        <span class="period-stat spending"><i class="fas fa-arrow-down"></i> $0</span>
                        <span class="period-stat income"><i class="fas fa-arrow-up"></i> $0</span>
                    </div>
                ` : ''}
                ${paged.length === 0 ? `
                    <div class="empty-state" style="padding: 1rem;">
                        <i class="fas fa-receipt"></i>
                        <p>No transactions yet</p>
                        <span>Add a deposit or withdrawal to get started</span>
                    </div>
                ` : (() => {
                    let previousMonthKey = '';
                    let previousWeekKey = '';
                    return paged.map(t => {
                    const dateObj = parseDateLocal(t.date);
                    const monthKey = `${dateObj.getFullYear()}-${dateObj.getMonth()}`;
                    const weekNumber = getWeekOfMonth(dateObj);
                    const weekKey = `${monthKey}-W${weekNumber}`;
                    let separators = '';
                    if (monthKey !== previousMonthKey) {
                        const stats = monthStats.get(monthKey) || { income: 0, spending: 0 };
                        separators += `
                            <div class="savings-period-separator month-separator">
                                <span class="period-name">${dateObj.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span>
                                <span class="period-stat spending"><i class="fas fa-arrow-down"></i> -$${formatCurrency(stats.spending)}</span>
                                <span class="period-stat income"><i class="fas fa-arrow-up"></i> +$${formatCurrency(stats.income)}</span>
                            </div>
                        `;
                        previousMonthKey = monthKey;
                        previousWeekKey = '';
                    }
                    if (weekKey !== previousWeekKey) {
                        const stats = weekStats.get(weekKey) || { income: 0, spending: 0 };
                        separators += `
                            <div class="savings-period-separator week-separator">
                                <span class="period-name">Week ${weekNumber}</span>
                                <span class="period-stat spending"><i class="fas fa-arrow-down"></i> -$${formatCurrency(stats.spending)}</span>
                                <span class="period-stat income"><i class="fas fa-arrow-up"></i> +$${formatCurrency(stats.income)}</span>
                            </div>
                        `;
                        previousWeekKey = weekKey;
                    }
                    const dateStr = dateObj.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                    const isDeposit = t.type === 'deposit';
                    const typeClass = isDeposit ? 'income' : 'spending';
                    const amountClass = isDeposit ? 'income' : 'spending';
                    const amountPrefix = isDeposit ? '+' : '-';
                    const notes = t.notes || '-';
                    // Extract category from notes if available
                    const categoryMatch = notes.match(/^(Income|Spending):\s*([^-]+)/);
                    const category = getSavingsTransactionCategory(t) || (isDeposit ? 'Deposit' : 'Withdrawal');
                    const categoryObject = categories.find(item => item.name === category);
                    const categoryIcon = getCategoryIconValue(categoryObject);
                    const itemName = t.item || (categoryMatch && notes.includes('-') ? notes.split('-')[1].trim() : notes);
                    
                    return separators + `
                        <div class="transaction-card ${typeClass}" data-savings-tx-id="${t.id}" onclick="openSavingsTransactionDetails(${t.id}, ${acc.id})">
                            <div class="transaction-icon">
                                <i class="fas ${categoryIcon}"></i>
                            </div>
                            <div class="transaction-info">
                                <div class="transaction-name"><span>${itemName}</span></div>
                                <div class="transaction-category">
                                    <span class="category-badge badge-${typeClass}">${category}</span>
                                    ${t.person ? `<span><i class="fas fa-user"></i> ${t.person}</span>` : ''}
                                </div>
                            </div>
                            <div class="transaction-amount">
                                <div class="amount ${amountClass}"><span class="${amountPrefix === '+' ? 'dollar-positive' : 'dollar-negative'}">${amountPrefix}$</span><span class="amount-num">${formatCurrency(t.amount)}</span></div>
                                <div class="date">${dateStr}</div>
                            </div>
                            <div class="transaction-actions">
                                <button class="btn-icon edit-btn" onclick="event.stopPropagation(); editSavingsTransaction(${acc.id}, ${t.id})" title="Edit">
                                    <i class="fas fa-pen"></i>
                                </button>
                                <button class="btn-icon delete-btn" onclick="event.stopPropagation(); deleteSavingsTransaction(${acc.id}, ${t.id})" title="Delete">
                                    <i class="fas fa-trash"></i>
                                </button>
                            </div>
                        </div>
                    `;
                    }).join('');
                })()}
            </div>
            <div class="pagination" style="margin-top:6px; text-align:right;">
                <button class="btn btn-sm btn-outline prev-page" ${page <= 0 ? 'disabled' : ''}><i class="fas fa-chevron-left"></i></button>
                <span class="savings-pagination-page" aria-live="polite" aria-label="Page ${page + 1} of ${totalPages}">${page + 1} of ${totalPages}</span>
                <button class="btn btn-sm btn-outline next-page" ${page >= totalPages - 1 || txs.length <= perPage ? 'disabled' : ''}><i class="fas fa-chevron-right"></i></button>
            </div>
        `;
        const accountName = document.createElement('span');
        accountName.className = 'savings-account-name';
        const accountNameText = document.createElement('span');
        accountNameText.className = 'savings-account-name-copy';
        accountNameText.textContent = acc.name;
        accountName.appendChild(accountNameText);
        card.querySelector('.card-header h3').appendChild(accountName);
        savingsListEl.appendChild(card);
        if (currentTab === 'savings') {
            updateSavingsAccountNameMarquee(card);
        }

        // attach listeners directly to the new card's buttons for reliability
        const depBtn = card.querySelector('.deposit-btn');
        if (depBtn) {
            depBtn.addEventListener('click', (e) => { e.stopPropagation(); openTransactionModal(acc.id, 'deposit'); });
        }
        const witBtn = card.querySelector('.withdraw-btn');
        if (witBtn) {
            witBtn.addEventListener('click', (e) => { e.stopPropagation(); openTransactionModal(acc.id, 'withdrawal'); });
        }
        const editAcc = card.querySelector('.edit-acc-btn');
        if (editAcc) {
            editAcc.addEventListener('click', (e) => { e.stopPropagation(); openAccountModal(acc); });
        }
        const delAcc = card.querySelector('.delete-acc-btn');
        if (delAcc) {
            delAcc.addEventListener('click', async (e) => {
                e.stopPropagation();
                if (await showConfirm('Delete this account? All its transactions will be removed too.')) {
                    const txsToDelete = savingsTransactions.filter(t => t.accountId === acc.id);
                    Promise.all(txsToDelete.map(t => remove(STORE_SAVINGS_TRANSACTIONS, t.id)))
                        .then(() => remove(STORE_SAVINGS_ACCOUNTS, acc.id))
                        .then(() => refreshData());
                }
            });
        }
    });
}

async function moveSavingsAccount(id, direction) {
    const index = savingsAccounts.findIndex(acc => acc.id === id);
    if (index === -1) return;

    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= savingsAccounts.length) return;

    // Swap in array
    const temp = savingsAccounts[index];
    savingsAccounts[index] = savingsAccounts[newIndex];
    savingsAccounts[newIndex] = temp;

    // Update displayOrder for all accounts based on new array order
    for (let i = 0; i < savingsAccounts.length; i++) {
        const acc = savingsAccounts[i];
        acc.displayOrder = i;
        await updateRecord(STORE_SAVINGS_ACCOUNTS, acc);
    }

    // Explicitly re-sort and render
    savingsAccounts.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
    renderSavings();
    
    showToast(`Account moved ${direction}`, 'success');
}

// Helper function to edit savings transaction
function editSavingsTransaction(accId, txId) {
    const tx = savingsTransactions.find(t => t.id === txId);
    if (tx) openTransactionModal(accId, tx.type, tx);
}

// Helper function to delete savings transaction
async function deleteSavingsTransaction(accId, txId) {
    if (await showConfirm('Delete this transaction?')) {
        const tx = savingsTransactions.find(t => t.id === txId);
        if (tx && tx.linkedRecordId) {
            await remove(STORE_RECORDS, tx.linkedRecordId);
        }
        await remove(STORE_SAVINGS_TRANSACTIONS, txId);
        await refreshData();
    }
}

// Open savings transaction details modal
async function openSavingsTransactionDetails(txId, accId) {
    const tx = savingsTransactions.find(t => t.id === txId);
    const acc = savingsAccounts.find(a => a.id === accId);
    if (!tx || !acc) return;

    const modal = document.getElementById('savings-transaction-details-modal');
    const content = document.getElementById('savings-transaction-details-content');
    if (!modal || !content) return;

    const isDeposit = tx.type === 'deposit';
    const dateObj = new Date(tx.date);
    const dateStr = dateObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    const timeStr = tx.timestamp ? new Date(tx.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }) : '';

    // Parse notes to extract category and item
    const notes = tx.notes || '-';
    const categoryMatch = notes.match(/^(Income|Spending):\s*([^-]+)/);
    const category = getSavingsTransactionCategory(tx) || (isDeposit ? 'Deposit' : 'Withdrawal');
    const itemName = tx.item || (categoryMatch && notes.includes('-') ? notes.split('-')[1].trim() : notes);

    // Calculate balance before and after
    const allTxs = savingsTransactions
        .filter(t => Number(t.accountId) === Number(accId))
        .sort((a, b) => parseDateLocal(a.date) - parseDateLocal(b.date) || a.id - b.id);
    const txIndex = allTxs.findIndex(t => t.id === txId);
    if (txIndex === -1) return;
    let balanceBefore = 0;
    for (let i = 0; i < txIndex; i++) {
        if (allTxs[i].type === 'deposit') {
            balanceBefore += parseFloat(allTxs[i].amount) || 0;
        } else {
            balanceBefore -= parseFloat(allTxs[i].amount) || 0;
        }
    }
    const amount = parseFloat(tx.amount) || 0;
    const balanceAfter = isDeposit ? balanceBefore + amount : balanceBefore - amount;

    content.innerHTML = `
        <div class="detail-row">
            <span class="detail-label">Date & Time Recorded</span>
            <span class="detail-value">${dateStr}${timeStr ? ' at ' + timeStr : ''}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Item & Category</span>
            <span class="detail-value" style="color: ${isDeposit ? '#10b981' : '#ef4444'};">${itemName}<br><small style="color: var(--text-muted);">${category}</small></span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Amount</span>
            <span class="detail-value ${isDeposit ? 'income' : 'spending'}">${isDeposit ? '+' : '-'}$${formatCurrency(amount)}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Person</span>
            <span class="detail-value">${tx.person || '-'}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Transaction Type</span>
            <span class="detail-value" style="color: ${isDeposit ? '#10b981' : '#ef4444'};">${isDeposit ? 'Deposit' : 'Withdrawal'}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Account</span>
            <span class="detail-value">${acc.name}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Notes</span>
            <span class="detail-value notes">${tx.notes || '-'}</span>
        </div>
        <div class="detail-row" style="background: #f8fafc; border-radius: 8px; padding: 1rem; margin-top: 0.5rem;">
            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; width: 100%;">
                <div>
                    <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Opening Balance:</div>
                    <div style="font-weight: 600; color: var(--text-main);">$${formatCurrency(balanceBefore)}</div>
                </div>
                <div style="text-align: right;">
                    <div style="font-size: 0.75rem; color: var(--text-muted); margin-bottom: 0.25rem;">Closing Balance:</div>
                    <div style="font-weight: 600; color: var(--text-main);">$${formatCurrency(balanceAfter)}</div>
                </div>
            </div>
        </div>
    `;

    // Store current IDs for edit/delete buttons
    modal.dataset.txId = txId;
    modal.dataset.accId = accId;

    modal.classList.add('active');
}

// Modal Management
function setRecordEntryMode(mode, { preserveType = false } = {}) {
    if (!recordEntryModeInput || !['transaction', 'savings'].includes(mode)) return;
    const isSavingsMode = mode === 'savings';
    recordEntryModeInput.value = mode;
    document.querySelectorAll('[data-record-entry-mode]').forEach(button => {
        const isActive = button.dataset.recordEntryMode === mode;
        button.classList.toggle('active', isActive);
        button.setAttribute('aria-pressed', String(isActive));
    });

    const accountGroup = document.getElementById('record-savings-account-group');
    const formatTypeGroup = document.getElementById('record-format-type-group');
    const typeHint = document.getElementById('record-type-hint');
    if (accountGroup) accountGroup.style.display = isSavingsMode ? 'block' : 'none';
    if (formatTypeGroup) formatTypeGroup.style.display = isSavingsMode ? 'none' : 'block';
    if (typeHint) typeHint.hidden = !isSavingsMode;
    if (recordSavingsAccountSelect) {
        recordSavingsAccountSelect.required = isSavingsMode;
        recordSavingsAccountSelect.disabled = !isSavingsMode;
        if (!isSavingsMode) recordSavingsAccountSelect.value = '';
    }

    if (recordFormatTypeSelect) {
        recordFormatTypeSelect.disabled = isSavingsMode;
        if (isSavingsMode) recordFormatTypeSelect.value = 'single';
    }
    if (recordTypeSelect) {
        recordTypeSelect.querySelectorAll('option').forEach(option => {
            option.disabled = isSavingsMode && !['income', 'spending'].includes(option.value);
        });
        if (!preserveType) {
            recordTypeSelect.value = isSavingsMode ? 'income' : 'spending';
            if (recordSavingsSourceSelect) recordSavingsSourceSelect.value = 'current';
        }
    }

    updateSavingsAccountDropdown();
    toggleRecordFormat();
    updateCategoryDropdowns();
    toggleItemField();
    updateSavingsSourceField();
    updateSavingsBeneficiaryField();
}

function openModal(record = null) {
    const modalTitle = document.getElementById('modal-title');
    const recordId = document.getElementById('record-id');
    const recordDate = document.getElementById('record-date');
    const recordItem = document.getElementById('record-item');
    const recordCategory = document.getElementById('record-category');
    const recordAmount = document.getElementById('record-amount');
    const recordQuantity = document.getElementById('record-quantity');
    const recordNotes = document.getElementById('record-notes');
    const recordSavingsAccount = document.getElementById('record-savings-account');
    const linkedSavingsTransaction = record?.isSavingsTransfer
        ? savingsTransactions.find(transaction => Number(transaction.linkedRecordId) === Number(record.id))
        : null;

    // Reset combined transactions
    combinedTransactions = [];
    combinedTransactionIdCounter = 0;

    if (record) {
        modalTitle.textContent = 'Edit Transaction';
        recordId.value = record.id;
        recordFormatTypeSelect.value = record.formatType || 'single';
        recordTypeSelect.value = linkedSavingsTransaction
            ? (linkedSavingsTransaction.type === 'deposit' ? 'income' : 'spending')
            : record.type;
        recordDate.value = record.date;
        recordItem.value = record.item || '';
        recordAmount.value = record.amount;
        recordQuantity.value = record.quantity || '';
        recordNotes.value = record.notes || '';
        recordSavingsAccount.value = linkedSavingsTransaction?.accountId || record.savingsAccountId || '';

        // If it's a combined transaction, load the combined transactions
        if (record.formatType === 'combined' && record.combinedTransactions) {
            combinedTransactions = [...record.combinedTransactions];
            combinedTransactionIdCounter = Math.max(...combinedTransactions.map(t => t.id)) + 1;

            // Load combined transaction name and category
            const combinedNameField = document.getElementById('combined-transaction-name');
            const combinedCategoryField = document.getElementById('combined-transaction-category');
            if (combinedNameField) {
                combinedNameField.value = record.combinedTransactionName || '';
            }
            if (combinedCategoryField) {
                combinedCategoryField.value = record.category || '';
            }
        }
    } else {
        modalTitle.textContent = 'Add Transaction';
        recordForm.reset();
        recordId.value = '';
        recordDate.value = formatDateLocal(new Date());
        recordFormatTypeSelect.value = 'single';
    }

    const entryMode = record && (
        record.entryMode === 'savings' ||
        record.isSavingsTransfer ||
        (!!record.savingsAccountId && record.savingsTransactionType)
    ) ? 'savings' : 'transaction';
    recordEntryModeInput.value = entryMode;
    setRecordEntryMode(entryMode, { preserveType: true });
    if (record) {
        recordSavingsAccount.value = entryMode === 'savings'
            ? linkedSavingsTransaction?.accountId || record.savingsAccountId || ''
            : '';
        recordSavingsSourceSelect.value = entryMode === 'savings'
            ? record.savingsSource || 'current'
            : 'current';
        updateSavingsBeneficiaryField();
        updateSavingsSourceField();
        recordCategory.value = linkedSavingsTransaction?.category ||
            (record.isSavingsTransfer ? '' : record.category) || '';
        updatePersonDropdown();
        recordPersonSelect.value = linkedSavingsTransaction?.person || record.person || '';
    } else {
        recordSavingsAccount.value = '';
        recordSavingsSourceSelect.value = 'current';
    }

    toggleRecordFormat();
    toggleItemField();
    updateSavingsSourceField();

    // Render combined transactions if applicable
    if (recordFormatTypeSelect.value === 'combined') {
        renderCombinedTransactions();
    }

    recordModal.classList.add('active');
}

function closeModal() {
    recordModal.classList.remove('active');
}

async function handleRecordSubmit(e) {
    e.preventDefault();

    // Check if required elements exist
    if (!recordFormatTypeSelect) {
        console.error('recordFormatTypeSelect not found');
        showToast('Error: recordFormatTypeSelect not found', 'error');
        return;
    }

    const id = document.getElementById('record-id').value;
    const formatType = recordFormatTypeSelect.value;
    const entryMode = recordEntryModeInput?.value || 'transaction';
    const savingsAccountId = entryMode === 'savings'
        ? document.getElementById('record-savings-account')?.value || ''
        : '';
    const date = document.getElementById('record-date')?.value || '';
    const notes = document.getElementById('record-notes')?.value || '';

    if (entryMode === 'savings' && !savingsAccountId) {
        showToast('Choose a savings account.', 'warning');
        return;
    }
    if (entryMode === 'savings' && !['income', 'spending'].includes(recordTypeSelect.value)) {
        showToast('Choose Income or Spending for a savings transaction.', 'warning');
        return;
    }

    // Get savings account beneficiary (owner) if savings account is selected
    let savingsBeneficiary = '';
    if (savingsAccountId) {
        const account = savingsAccounts.find(acc => acc.id === parseInt(savingsAccountId));
        savingsBeneficiary = account?.person || '';
    }

    if (formatType === 'combined') {
        // Handle combined transactions
        if (combinedTransactions.length === 0) {
            showToast('Please add at least one transaction to the combined record.', 'warning');
            return;
        }

        // Validate all combined transactions - be more lenient
        let hasValidTransaction = false;
        for (const transaction of combinedTransactions) {
            if (transaction.category && transaction.amount && parseFloat(transaction.amount) > 0) {
                hasValidTransaction = true;
                break;
            }
        }

        if (!hasValidTransaction) {
            showToast('Please fill in category and a valid amount for at least one transaction.', 'warning');
            return;
        }

        // Filter out invalid transactions and apply item defaulting
        const validTransactions = combinedTransactions.filter(t =>
            t.category && t.amount && parseFloat(t.amount) > 0
        ).map(t => ({
            ...t,
            // Use item if provided, otherwise use category name for spending (income doesn't need item)
            item: t.type === 'income' ? '' : (t.item || t.category)
        }));

        // If a savings account is selected, only record in savings (don't affect main wallet)
        if (savingsAccountId) {
            let savingsIncomeAmount = 0;
            const savingsTransactionIds = [];
            // Only record to savings account, not to main records
            for (const transaction of validTransactions) {
                const transactionType = transaction.type === 'income' ? 'deposit' : 'withdrawal';
                const savingsTransaction = {
                    accountId: parseInt(savingsAccountId),
                    type: transactionType,
                    amount: parseFloat(transaction.amount) * (parseInt(transaction.quantity) || 1),
                    date: date,
                    item: transaction.item || transaction.category,
                    person: transaction.person || '',
                    notes: `${transaction.type === 'income' ? 'Income' : 'Spending'}: ${transaction.category}${transaction.item ? ' - ' + transaction.item : ''}`,
                    linkedRecordId: 0
                };
                try {
                    const stxId = await add(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
                    savingsTransactionIds.push(stxId);
                    if (transaction.type === 'income') savingsIncomeAmount += savingsTransaction.amount;
                } catch (err) {
                    console.error('Error saving combined savings transaction', err);
                }
            }
            if ((recordSavingsSourceSelect?.value || 'current') === 'current' && savingsIncomeAmount > 0) {
                const recordId = await add(STORE_RECORDS, {
                    formatType: 'single', type: 'spending', date, timestamp: Date.now(),
                    item: 'Savings Transfer', category: 'Savings Transfer', person: '',
                    amount: savingsIncomeAmount, quantity: '1', notes,
                    savingsAccountId, savingsBeneficiary, isSavingsTransfer: true,
                    savingsTransactionType: 'deposit'
                });
                const savedTxs = await getAll(STORE_SAVINGS_TRANSACTIONS);
                for (const saved of savedTxs.filter(t => savingsTransactionIds.includes(t.id))) {
                    saved.linkedRecordId = recordId;
                    await updateRecord(STORE_SAVINGS_TRANSACTIONS, saved);
                }
            }
        } else {
            // Create main record only if not a savings account transaction
            let totalIncome = 0;
            let totalSpending = 0;

            validTransactions.forEach(t => {
                const amount = parseFloat(t.amount) || 0;
                const quantity = parseInt(t.quantity) || 1;
                const totalAmount = amount * quantity;

                if (t.type === 'income') {
                    totalIncome += totalAmount;
                } else {
                    totalSpending += totalAmount;
                }
            });

            const netAmount = totalIncome - totalSpending;

            // Get combined transaction name and category
            const combinedTransactionName = document.getElementById('combined-transaction-name')?.value || '';
            const combinedTransactionCategory = 'Combined'; // Forced category for combined transactions

            // Get original record to preserve timestamp when editing
            const existingRecordCombined = id ? records.find(r => r.id === parseInt(id)) : null;
            const timestampCombined = existingRecordCombined?.timestamp || Date.now();

            const data = {
                formatType: 'combined',
                type: netAmount >= 0 ? 'income' : 'spending', // Determine net type
                date: date,
                timestamp: timestampCombined, // Preserve original timestamp when editing
                item: combinedTransactionName || `Combined Transaction (${validTransactions.length} items)`,
                category: combinedTransactionCategory,
                person: validTransactions[0].person || '',
                amount: Math.abs(netAmount),
                quantity: validTransactions.length,
                notes: notes,
                savingsAccountId: savingsAccountId,
                savingsBeneficiary: savingsBeneficiary,
                combinedTransactions: validTransactions,
                combinedTransactionName: combinedTransactionName,
                isSavingsTransfer: false,
                savingsTransactionType: null
            };

            try {
                let recordId;
                if (id) {
                    recordId = parseInt(id);
                    data.id = recordId;
                    await updateRecord(STORE_RECORDS, data);
                } else {
                    recordId = await add(STORE_RECORDS, data);
                }

                // Handle individual savings accounts for each transaction
                await updateSavingsAccountForCombinedTransactionsIndividual(validTransactions, date, recordId, !!id);
            } catch (error) {
                console.error('Error saving combined transaction:', error);
                showToast('Error saving combined transaction: ' + error.message, 'error');
                return;
            }
        }

    } else {
        // Handle single transaction
        const type = recordTypeSelect?.value || 'spending';
        const amount = parseFloat(document.getElementById('record-amount')?.value || 0);

        if (amount <= 0) {
            showToast('Please enter a valid amount.', 'warning');
            return;
        }

        const category = document.getElementById('record-category')?.value || '';
        const itemInput = document.getElementById('record-item')?.value || '';
        const item = entryMode === 'savings'
            ? (itemInput || category)
            : (type === 'income' ? '' : (itemInput || category));

        const savingsIncomeUsesCurrentBalance = savingsAccountId && type === 'income' &&
            (recordSavingsSourceSelect?.value || 'current') === 'current';
        const existingTransfer = id ? records.find(record => record.id === parseInt(id) && record.isSavingsTransfer) : null;

        // Savings spending and external income belong only to the savings store.
        if (savingsAccountId && (type === 'income' || type === 'spending')) {
            const transactionType = type === 'income' ? 'deposit' : 'withdrawal';
            const savingsTransaction = {
                accountId: parseInt(savingsAccountId),
                type: transactionType,
                amount: amount,
                date: date,
                item: item,
                category,
                person: document.getElementById('record-person')?.value || '',
                notes: `${type === 'income' ? 'Income' : 'Spending'}: ${category}${item && item !== category ? ' - ' + item : ''}`,
                entryMode: 'savings',
                savingsSource: recordSavingsSourceSelect?.value || 'current',
                linkedRecordId: 0
            };

            try {
                const linkedTransfer = existingTransfer
                    ? savingsTransactions.find(tx => Number(tx.linkedRecordId) === Number(existingTransfer.id))
                    : null;
                if (existingTransfer && !linkedTransfer) {
                    throw new Error('The linked savings transaction could not be found.');
                }
                if (existingTransfer && linkedTransfer) {
                    linkedTransfer.accountId = parseInt(savingsAccountId);
                    linkedTransfer.type = transactionType;
                    linkedTransfer.amount = amount;
                    linkedTransfer.date = date;
                    linkedTransfer.item = item;
                    linkedTransfer.category = category;
                    linkedTransfer.person = savingsTransaction.person;
                    linkedTransfer.notes = notes;
                    linkedTransfer.savingsSource = savingsTransaction.savingsSource;
                    linkedTransfer.linkedRecordId = savingsIncomeUsesCurrentBalance ? existingTransfer.id : 0;
                    await updateRecord(STORE_SAVINGS_TRANSACTIONS, linkedTransfer);

                    if (savingsIncomeUsesCurrentBalance) {
                        existingTransfer.item = item;
                        existingTransfer.amount = amount;
                        existingTransfer.date = date;
                        existingTransfer.person = savingsTransaction.person;
                        existingTransfer.savingsAccountId = parseInt(savingsAccountId);
                        existingTransfer.savingsBeneficiary = savingsBeneficiary;
                        existingTransfer.notes = notes;
                        await updateRecord(STORE_RECORDS, existingTransfer);
                    } else {
                        await remove(STORE_RECORDS, existingTransfer.id);
                    }
                } else {
                    const savingsTransactionId = await add(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);

                    // A current-balance income is a transfer out of the wallet, not KPI income.
                    if (savingsIncomeUsesCurrentBalance) {
                        const transferRecordId = await add(STORE_RECORDS, {
                            formatType: 'single',
                            type: 'spending',
                            date,
                            timestamp: Date.now(),
                            item,
                            category: 'Savings Transfer',
                            person: document.getElementById('record-person')?.value || '',
                            amount,
                            quantity: document.getElementById('record-quantity')?.value || '1',
                            notes,
                            savingsAccountId: parseInt(savingsAccountId),
                            savingsBeneficiary,
                            isSavingsTransfer: true,
                            savingsTransactionType: transactionType,
                            entryMode: 'savings'
                        });
                        savingsTransaction.linkedRecordId = transferRecordId;
                        savingsTransaction.id = savingsTransactionId;
                        await updateRecord(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
                    }
                }
            } catch (error) {
                console.error('Error saving savings transaction:', error);
                showToast('Error saving savings transaction: ' + error.message, 'error');
                return;
            }
        } else {
            // Create main record only if not a savings account transaction (or if special type like A/R, A/P, provisional)
            const finalCategory = savingsAccountId && !category ? 'Savings Transfer' : category;

            // Get original record to preserve timestamp when editing
            const existingRecord = id ? records.find(r => r.id === parseInt(id)) : null;
            const timestamp = existingRecord?.timestamp || Date.now();

            const data = {
                formatType: 'single',
                type: type,
                date: date,
                timestamp: timestamp, // Preserve original timestamp when editing
                item: item,
                category: finalCategory,
                person: document.getElementById('record-person')?.value || '',
                amount: amount,
                quantity: document.getElementById('record-quantity')?.value || '1',
                notes: notes,
                savingsAccountId: savingsAccountId,
                savingsBeneficiary: savingsBeneficiary,
                isSavingsTransfer: false,
                savingsTransactionType: null,
                entryMode: 'transaction'
            };

            if (type === 'account_payable') {
                if (existingRecord && existingRecord.type === 'account_payable') {
                    data.paid = !!existingRecord.paid;
                    data.paidAmount = parseFloat(existingRecord.paidAmount) || 0;
                    data.remainingAmount = Math.max(0, amount - data.paidAmount);
                    if (data.remainingAmount <= 0.0001) {
                        data.paid = true;
                        data.remainingAmount = 0;
                    }
                } else {
                    data.paid = false;
                    data.paidAmount = 0;
                    data.remainingAmount = amount;
                }
            }

            if (type === 'provisional') {
                if (existingRecord && existingRecord.type === 'provisional') {
                    data.resolutions = Array.isArray(existingRecord.resolutions) ? [...existingRecord.resolutions] : [];
                    const oldAmt = parseFloat(existingRecord.amount) || 0;
                    const delta = amount - oldAmt;
                    let held = parseFloat(existingRecord.heldAmount);
                    if (Number.isNaN(held)) {
                        refreshProvisionalDerivedFields(existingRecord);
                        held = parseFloat(existingRecord.heldAmount) || 0;
                    }
                    data.heldAmount = Math.max(0, held + delta);
                    data.amount = amount;
                    refreshProvisionalDerivedFields(data);
                } else {
                    data.resolutions = [];
                    data.heldAmount = amount;
                    data.status = 'open';
                    refreshProvisionalDerivedFields(data);
                }
            }

            try {
                let recordId;
                if (id) {
                    recordId = parseInt(id);
                    data.id = recordId;
                    await updateRecord(STORE_RECORDS, data);
                } else {
                    recordId = await add(STORE_RECORDS, data);
                }
            } catch (error) {
                console.error('Error saving single transaction:', error);
                showToast('Error saving transaction: ' + error.message, 'error');
                return;
            }
        }
    }

    closeModal();
    await refreshData();
}

async function updateSavingsAccountForSingleTransaction(record, accountId, linkedRecordId, isEdit = false) {
    const account = savingsAccounts.find(acc => acc.id === parseInt(accountId));
    if (!account) return;

    // If editing, remove existing linked savings transactions to avoid duplicates
    if (isEdit) {
        const existingTransactions = savingsTransactions.filter(t => t.linkedRecordId === parseInt(linkedRecordId));
        for (const tx of existingTransactions) {
            await remove(STORE_SAVINGS_TRANSACTIONS, tx.id);
        }
    }

    const transactionType = record.type === 'income' ? 'deposit' : 'withdrawal';
    const transaction = {
        accountId: parseInt(accountId),
        type: transactionType,
        amount: record.amount,
        date: record.date,
        notes: `${record.type === 'income' ? 'Income' : 'Spending'}: ${record.category}${record.item ? ' - ' + record.item : ''}`,
        linkedRecordId: linkedRecordId
    };

    await add(STORE_SAVINGS_TRANSACTIONS, transaction);

    // Note: The record is already marked as savings transfer in the main data object
    // So we don't need to update it again here
}

async function updateSavingsAccountForCombinedTransactions(transactions, date, accountId, linkedRecordId, isEdit = false) {
    // If editing, remove existing linked savings transactions to avoid duplicates
    if (isEdit) {
        const existingTransactions = savingsTransactions.filter(t => t.linkedRecordId === parseInt(linkedRecordId));
        for (const tx of existingTransactions) {
            await remove(STORE_SAVINGS_TRANSACTIONS, tx.id);
        }
    }

    for (const transaction of transactions) {
        const transactionType = transaction.type === 'income' ? 'deposit' : 'withdrawal';
        const savingsTransaction = {
            accountId: parseInt(accountId),
            type: transactionType,
            amount: parseFloat(transaction.amount),
            date: date,
            notes: `${transaction.type === 'income' ? 'Income' : 'Spending'}: ${transaction.category}${transaction.item ? ' - ' + transaction.item : ''}`,
            linkedRecordId: linkedRecordId
        };

        await add(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
    }

    // Note: The main record is already marked as savings transfer in the main data object
    // So we don't need to update it again here
}

async function updateSavingsAccountForCombinedTransactionsIndividual(transactions, date, linkedRecordId, isEdit = false) {
    // If editing, remove existing linked savings transactions to avoid duplicates
    if (isEdit) {
        const existingTransactions = savingsTransactions.filter(t => t.linkedRecordId === parseInt(linkedRecordId));
        for (const tx of existingTransactions) {
            await remove(STORE_SAVINGS_TRANSACTIONS, tx.id);
        }
    }

    for (const transaction of transactions) {
        if (transaction.savingsAccountId) {
            const transactionType = transaction.type === 'income' ? 'deposit' : 'withdrawal';
            const savingsTransaction = {
                accountId: parseInt(transaction.savingsAccountId),
                type: transactionType,
                amount: parseFloat(transaction.amount),
                date: date,
                notes: `${transaction.type === 'income' ? 'Income' : 'Spending'}: ${transaction.category}${transaction.item ? ' - ' + transaction.item : ''}`,
                linkedRecordId: linkedRecordId
            };

            await add(STORE_SAVINGS_TRANSACTIONS, savingsTransaction);
        }
    }
}

async function editRecord(id) {
    const record = records.find(r => r.id === id);
    if (record) openModal(record);
}

async function deleteRecord(id) {
    if (await showConfirm('Are you sure you want to delete this record?')) {
        const rec = records.find(r => r.id === parseInt(id, 10));
        
        // Handle recurring income deletion: don't show it in upcoming again
        if (rec && rec.fromRecurringTemplate) {
            const template = recurringIncomeTemplates.find(t => t.id === parseInt(rec.fromRecurringTemplate));
            if (template) {
                const date = new Date(rec.date);
                const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
                if (!template.ignoredOccurrences) template.ignoredOccurrences = [];
                if (!template.ignoredOccurrences.includes(monthKey)) {
                    template.ignoredOccurrences.push(monthKey);
                    await updateRecord(STORE_RECURRING_INCOME, template);
                }
            }
        }

        // Restore remaining held funds to wallet balance (not counted as income)
        if (rec && rec.type === 'provisional') {
            refreshProvisionalDerivedFields(rec);
            const held = getProvisionalHeld(rec);
            if (held > 0) {
                await add(STORE_RECORDS, {
                    formatType: 'single',
                    type: 'income',
                    date: formatDateLocal(new Date()),
                    timestamp: Date.now(),
                    item: 'Held funds restored (deleted provisional)',
                    category: 'Held Funds Restore',
                    person: rec.person || '',
                    amount: held,
                    quantity: '1',
                    notes: `Automatic balance restoration. Deleted provisional record #${rec.id}.`,
                    savingsAccountId: '',
                    excludeFromIncomeTotals: true,
                    isSavingsTransfer: false
                });
            }
        }

        // Find and delete linked savings transactions
        const linkedSavings = savingsTransactions.filter(t => t.linkedRecordId === parseInt(id));
        for (const tx of linkedSavings) {
            await remove(STORE_SAVINGS_TRANSACTIONS, tx.id);
        }

        await remove(STORE_RECORDS, id);
        await refreshData();
    }
}

// Record Details Modal Functions
async function openDetailsModal(record) {
    if (!recordDetailsModal || !recordDetailsContent) return;

    // If it's a sub-transaction component, show the parent record instead
    if (record.isCombinedComponent) {
        const parentRecord = records.find(r => r.id === record.originalId);
        if (parentRecord) {
            record = parentRecord;
        }
    }

    currentDetailRecordId = record.id;
    const isCombined = record.formatType === 'combined';

    // Calculate balance at the time of this transaction
    const balanceBefore = await calculateBalanceAtTransaction(record.date, record.id);
    const balanceAfter = balanceBefore + calculateRecordBalanceEffect(record);

    const typeDisplayName = record.isSavingsTransfer ? 'Transfer'
        : record.type === 'income' ? 'Income'
        : record.type === 'spending' ? 'Spending'
            : record.type === 'account_receivable' ? 'AR'
                : record.type === 'account_payable' ? 'Account Payable'
                    : record.type === 'provisional' ? 'Provisional (Held Funds)'
                        : record.type;

    const itemLabel = record.isSavingsTransfer ? 'Transfer' : (record.type === 'income' ? 'Source (Where money came from)' : 'Item (What was purchased)');
    const itemValue = record.type === 'income' ? record.category : (record.item || record.category);

    const timeRecorded = record.timestamp ? new Date(record.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    const itemName = (record.item || '').trim().toLowerCase();
    const categoryName = (record.category || '').trim().toLowerCase();
    const isSameName = itemName === categoryName;

    let detailsHTML = `
        <div class="detail-row">
            <span class="detail-label">Date & Time Recorded</span>
            <span class="detail-value">${record.date}${timeRecorded ? ' at ' + timeRecorded : ''}</span>
        </div>
        ${record.type === 'income' || !isSameName ? `
        <div class="detail-row">
            <span class="detail-label">${record.type === 'income' ? 'Source & Category' : 'Item & Category'}</span>
            <span class="detail-value">
                <div style="display: flex; flex-direction: column; gap: 0.25rem;">
                    <div style="color: ${record.type === 'income' ? '#059669' : '#dc2626'}; font-weight: 500;">
                        ${record.type === 'income' ? record.category : (record.item || record.category)}
                    </div>
                    ${!isSameName ? `
                    <div style="color: #6b7280; font-size: 0.85rem;">
                        ${record.category}
                    </div>
                    ` : ''}
                </div>
            </span>
        </div>
        ` : `
        <div class="detail-row">
            <span class="detail-label">Item</span>
            <span class="detail-value" style="color: #dc2626; font-weight: 500;">${record.item || record.category}</span>
        </div>
        `}
        <div class="detail-row">
            <span class="detail-label">Amount</span>
            <span class="detail-value ${record.type}">${record.type === 'income' ? '+' : (record.type === 'account_receivable' || record.type === 'account_payable' ? '' : '-')}$${formatCurrency(parseFloat(record.amount))}</span>
        </div>
        ${record.type === 'provisional' ? `
        <div class="detail-row">
            <span class="detail-label">Held (unresolved)</span>
            <span class="detail-value">$${formatCurrency(getProvisionalHeld(record))}</span>
        </div>
        <div class="detail-row">
            <span class="detail-label">Status</span>
            <span class="detail-value">${record.status === 'closed' ? 'Closed' : record.status === 'partially_resolved' ? 'Partial' : 'Open'}</span>
        </div>
        ` : ''}
        ${record.type === 'account_payable' ? `
        <div class="detail-row">
            <span class="detail-label">Paid / Remaining</span>
            <span class="detail-value">$${formatCurrency(parseFloat(record.paidAmount) || 0)} / $${formatCurrency(getAPOutstandingAmount(record))}</span>
        </div>
        ` : ''}
        <div class="detail-row">
            <span class="detail-label">Transaction Type</span>
            <span class="detail-value ${record.type}">${typeDisplayName}</span>
        </div>
        ${record.person ? `
        <div class="detail-row">
            <span class="detail-label">Person</span>
            <span class="detail-value">${record.person}</span>
        </div>
        ` : ''}
        <div class="detail-row">
            <span class="detail-label">Format</span>
            <span class="detail-value">${isCombined ? '📦 Combined Transactions' : 'Single Transaction'}</span>
        </div>
        ${isCombined && record.combinedTransactionName ? `
        <div class="detail-row">
            <span class="detail-label">Combined Name</span>
            <span class="detail-value">${record.combinedTransactionName}</span>
        </div>
        ` : ''}
        ${record.savingsAccountId ? `
        <div class="detail-row">
            <span class="detail-label">${record.isSavingsTransfer ? 'To' : 'Savings Account'}</span>
            <span class="detail-value">${savingsAccounts.find(acc => acc.id === parseInt(record.savingsAccountId))?.name || 'Unknown'}</span>
        </div>
        ` : ''}
        ${record.isSavingsTransfer ? `
        <div class="detail-row">
            <span class="detail-label">From</span>
            <span class="detail-value">Current Balance</span>
        </div>
        ` : ''}
        ${record.quantity ? `
        <div class="detail-row">
            <span class="detail-label">Quantity</span>
            <span class="detail-value">${record.quantity}</span>
        </div>
        ` : ''}
        <div style="font-size: 0.8rem; color: var(--text-muted); font-weight: 600; margin-top: 1rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">Amount Details & Impact</div>
        <div class="detail-row" style="background: #f8fafc; border: 1px solid #e2e8f0; padding: 1rem; border-radius: var(--radius-sm); margin: 0.5rem 0;">
            <div style="font-size: 0.875rem; line-height: 1.6;">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.5rem;">
                    <div><strong>Opening Balance:</strong></div>
                    <div style="text-align: right;">$${formatCurrency(balanceBefore)}</div>
                </div>
                
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; margin-bottom: 0.5rem; padding: 0.5rem; background: ${record.savingsAccountId ? '#fef2f2' : 'white'}; border-radius: 4px; ${record.savingsAccountId ? 'border: 1px solid #ef4444;' : ''}">
                    ${record.savingsAccountId ? '<div style="grid-column: 1/-1; font-size: 0.65rem; color: #b91c1c; font-weight: 600; text-transform: uppercase; margin-bottom: 2px;">Savings Transaction</div>' : ''}
                    <div><strong>Transaction:</strong></div>
                    <div style="text-align: right; font-weight: 600; color: ${record.type === 'income' ? '#059669' : '#dc2626'};">
                        ${record.type === 'income' ? '+' : '-'}$${formatCurrency(parseFloat(record.amount))}
                    </div>
                    ${isCombined && record.combinedTransactions ? `
                    <div style="grid-column: 1 / -1; margin-top: 0.5rem; padding-top: 0.5rem; border-top: 1px solid #e2e8f0;">
                        <div style="font-weight: 600; margin-bottom: 0.5rem; color: #6b7280; font-size: 0.85rem;">Breakdown:</div>
                        ${[...record.combinedTransactions]
                            // Sort savings transactions to the top
                            .sort((a, b) => {
                                const aSavings = !!(a.savingsAccountId || record.savingsAccountId);
                                const bSavings = !!(b.savingsAccountId || record.savingsAccountId);
                                if (aSavings && !bSavings) return -1;
                                if (!aSavings && bSavings) return 1;
                                return 0;
                            })
                            .map((transaction, index) => {
                                const amount = parseFloat(transaction.amount) || 0;
                                const quantity = parseInt(transaction.quantity) || 1;
                                const totalAmount = amount * quantity;
                                const isSavingsComponent = !!(transaction.savingsAccountId || record.savingsAccountId);
                                
                                return `
                            <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.25rem; font-size: 0.8rem; margin-bottom: 0.25rem; ${isSavingsComponent ? 'border: 1px solid #ef4444; border-radius: 4px; padding: 4px; background: #fef2f2; position: relative;' : ''}">
                                ${isSavingsComponent ? '<div style="grid-column: 1/-1; font-size: 0.65rem; color: #b91c1c; font-weight: 600; text-transform: uppercase; margin-bottom: 2px;">Savings Allocation</div>' : ''}
                                <div style="color: ${transaction.type === 'income' ? '#059669' : '#dc2626'};">
                                    ${transaction.item || transaction.category} ${transaction.quantity && transaction.quantity !== '1' ? `(${transaction.quantity})` : ''}:
                                </div>
                                <div style="text-align: right; font-weight: 500; color: ${transaction.type === 'income' ? '#059669' : '#dc2626'};">
                                    ${transaction.type === 'income' ? '+' : '-'}$${formatCurrency(totalAmount)}
                                </div>
                            </div>
                            `;
                            }).join('')}
                    </div>
                    ` : ''}
                </div>
                
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; padding-top: 0.5rem; border-top: 1px solid #e2e8f0;">
                    <div><strong style="color: #1e40af;">Closing Balance:</strong></div>
                    <div style="text-align: right; font-weight: 600; color: #1e40af;">$${formatCurrency(balanceAfter)}</div>
                </div>
                <div style="margin-top: 0.5rem; padding: 0.5rem; background: #eff6ff; border-radius: 4px; font-size: 0.8rem;">
                    <strong>Net Change:</strong> 
                    <span style="color: ${balanceAfter >= balanceBefore ? '#059669' : '#dc2626'};">
                        ${balanceAfter >= balanceBefore ? '+' : ''}$${formatCurrency(balanceAfter - balanceBefore)}
                    </span>
                    ${record.type === 'spending' ? `
                    <div style="margin-top: 0.25rem; color: #7c3aed; font-size: 0.75rem;">
                        💰 Funds allocated to: ${record.category}
                    </div>
                    ` : ''}
                </div>
            </div>
        </div>
        ${record.notes ? `
        <div class="detail-row">
            <span class="detail-label">Notes</span>
            <span class="detail-value notes">${record.notes.replace(/\[Return \$[\d.]+(\.\d+)?\]( .*)?/g, '').replace(/\[Held spend \$[\d.]+(\.\d+)? → .*?\]/g, '').split('\n').filter(line => line.trim()).join('\n').trim()}</span>
        </div>
        ` : ''}

        ${record.type === 'provisional' && record.resolutions && record.resolutions.length > 0 ? `
        <div style="font-size: 0.8rem; color: var(--text-muted); font-weight: 600; margin-top: 1.5rem; margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">Resolution History</div>
        <div class="resolution-history" style="background: #f1f5f9; border: 1px solid #e2e8f0; border-radius: var(--radius-sm); overflow: hidden;">
            ${record.resolutions.map((res, idx) => `
                <div class="resolution-item" style="padding: 0.75rem 1rem; border-bottom: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: space-between; ${res.undone ? 'opacity: 0.5; background: #f8fafc;' : ''}">
                    <div style="flex: 1;">
                        <div style="display: flex; align-items: center; gap: 0.5rem; margin-bottom: 0.25rem;">
                            <span class="badge-${res.action === 'return' ? 'income' : 'spending'}" style="font-size: 0.7rem; padding: 2px 6px; border-radius: 4px; text-transform: uppercase; font-weight: 700;">
                                ${res.action === 'return' ? 'Return' : 'Spend'}
                            </span>
                            <span style="font-weight: 600; color: var(--primary-color); font-size: 0.9rem;">$${formatCurrency(res.amount)}</span>
                            ${res.undone ? '<span style="font-size: 0.7rem; font-style: italic; color: #ef4444;">(Undone)</span>' : ''}
                        </div>
                        <div style="font-size: 0.8rem; color: #64748b;">
                            ${res.date} ${res.category ? `• ${res.category}` : ''}
                        </div>
                        ${res.notes ? `<div style="font-size: 0.8rem; margin-top: 0.25rem; font-style: italic; color: #475569;">"${res.notes}"</div>` : ''}
                    </div>
                    ${!res.undone ? `
                        <button class="btn-icon undo-btn" onclick="event.stopPropagation(); showUndoProvisionalResolutionDialog(${record.id})" title="Undo this resolution" style="background: #fbbf24; color: #92400e; border-radius: 6px; width: 32px; height: 32px;">
                            <i class="fas fa-undo"></i>
                        </button>
                    ` : ''}
                </div>
            `).join('')}
        </div>
        ` : ''}
    `;

    // Add combined transactions details if applicable
    if (isCombined && record.combinedTransactions) {
        detailsHTML += `
            <div style="margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid var(--border-color);">
                <h4 style="margin-bottom: 1rem; color: var(--primary-color);">📦 Combined Transactions Details</h4>
                ${record.combinedTransactions.map((transaction, index) => {
            const savingsAccount = transaction.savingsAccountId ?
                savingsAccounts.find(acc => acc.id === parseInt(transaction.savingsAccountId))?.name || 'Unknown' :
                'None';

            return `
                    <div style="background: #f8fafc; border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 1rem; margin-bottom: 0.75rem;">
                        <div style="font-weight: 600; margin-bottom: 0.5rem; color: var(--primary-color);">
                            Transaction #${index + 1}
                        </div>
                        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; font-size: 0.875rem;">
                            <div><strong>Type:</strong> <span class="${transaction.type}">${transaction.type === 'income' ? 'Income' : 'Spending'}</span></div>
                            <div><strong>Category:</strong> ${transaction.category}</div>
                            ${transaction.item ? `<div><strong>Item:</strong> ${transaction.item}</div>` : ''}
                            <div><strong>Amount:</strong> <span class="${transaction.type}">${transaction.type === 'income' ? '+' : '-'}$${formatCurrency(parseFloat(transaction.amount))}</span></div>
                            ${transaction.person ? `<div><strong>Person:</strong> ${transaction.person}</div>` : ''}
                            ${transaction.quantity && transaction.quantity !== '1' ? `<div><strong>Quantity:</strong> ${transaction.quantity}</div>` : ''}
                            <div><strong>Savings Account:</strong> ${savingsAccount}</div>
                        </div>
                    </div>
                `;
        }).join('')}
            </div>
        `;
    }

    recordDetailsContent.innerHTML = detailsHTML;
    recordDetailsModal.classList.add('active');
}

function closeDetailsModal() {
    if (recordDetailsModal) {
        recordDetailsModal.classList.remove('active');
        currentDetailRecordId = null;
    }
}

// Arabic-aware string comparison function
function compareStringsAlphabetically(a, b) {
    // Check if strings contain Arabic characters
    const isArabicA = /[\u0600-\u06FF]/.test(a);
    const isArabicB = /[\u0600-\u06FF]/.test(b);

    // If one is Arabic and one is not, prioritize non-Arabic first
    if (isArabicA && !isArabicB) return 1;
    if (!isArabicA && isArabicB) return -1;

    // If both are Arabic, use localeCompare with Arabic locale
    if (isArabicA && isArabicB) {
        return a.localeCompare(b, 'ar', { numeric: true, sensitivity: 'base' });
    }

    // If neither are Arabic, use standard comparison
    return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

// Category Edit Functions
function openCategoryEditModal(category) {
    if (!categoryEditModal || !editCategoryIdInput || !editCategoryNameInput || !editCategoryTypeSelect) return;

    const editTargetTypeInput = document.getElementById('edit-target-type');
    if (editTargetTypeInput) editTargetTypeInput.value = 'category';

    editCategoryIdInput.value = category.id;
    editCategoryNameInput.value = category.name;
    editCategoryTypeSelect.value = category.type;

    const editCategoryColorInput = document.getElementById('edit-category-color');
    if (editCategoryColorInput) {
        editCategoryColorInput.value = category.color || '#355872';
    }
    const iconGroup = document.getElementById('edit-category-icon-group');
    if (iconGroup) iconGroup.style.display = '';
    populateCategoryIconSelect('edit-category-icon', category.icon);
    updateCategoryIconPreview('edit-category-icon', 'edit-category-icon-preview');

    categoryEditModal.classList.add('active');
    editCategoryNameInput.focus();
}

function closeCategoryEditModal() {
    if (categoryEditModal) {
        categoryEditModal.classList.remove('active');

        // Reset person edit modal state
        const modalTitle = categoryEditModal.querySelector('h2');
        if (modalTitle) modalTitle.textContent = 'Edit Category';

        const nameLabel = editCategoryNameInput.parentElement.querySelector('label');
        if (nameLabel) nameLabel.textContent = 'Category Name';

        // Show type select and label again
        const typeContainer = editCategoryTypeSelect.parentElement;
        const typeLabel = typeContainer.querySelector('label');
        if (typeLabel) typeLabel.style.display = 'block';
        editCategoryTypeSelect.style.display = 'block';
        const iconGroup = document.getElementById('edit-category-icon-group');
        if (iconGroup) iconGroup.style.display = '';
    }
}

async function handleEditSubmit(e) {
    e.preventDefault();
    const targetType = document.getElementById('edit-target-type')?.value;
    if (targetType === 'person') {
        return handlePersonEdit(e);
    } else {
        return handleCategoryEdit(e);
    }
}

async function handleCategoryEdit(e) {
    e.preventDefault();

    const id = parseInt(editCategoryIdInput.value);
    const name = editCategoryNameInput.value.trim();
    const type = editCategoryTypeSelect.value;
    const color = document.getElementById('edit-category-color')?.value || '#355872';
    const icon = getCategoryIconValue(document.getElementById('edit-category-icon')?.value);

    if (!name) {
        showToast('Please enter a category name', 'warning');
        return;
    }

    try {
        // Get the old category before updating
        const oldCategory = categories.find(c => c.id === id);
        if (oldCategory?.name.toLowerCase() === 'debt repayment') {
            showToast('Debt Repayment is a required category and cannot be changed.', 'warning');
            return;
        }

        // Update the category
        await updateRecord(STORE_CATEGORIES, { ...(oldCategory || {}), id, name, type, color, icon });

        // Update all records that reference the old category name
        if (oldCategory && oldCategory.name !== name) {
            // Update regular records
            const recordsToUpdate = records.filter(r => r.category === oldCategory.name);
            for (const record of recordsToUpdate) {
                await updateRecord(STORE_RECORDS, {
                    ...record,
                    category: name
                });
            }

            // Update combined transactions
            const combinedRecordsToUpdate = records.filter(r =>
                r.formatType === 'combined' && r.combinedTransactions
            );

            for (const record of combinedRecordsToUpdate) {
                let updated = false;
                // Update combined transaction categories
                const updatedCombinedTransactions = record.combinedTransactions.map(ct => {
                    if (ct.category === oldCategory.name) {
                        updated = true;
                        return { ...ct, category: name };
                    }
                    return ct;
                });

                let parentUpdated = false;
                let updatedParentCategory = record.category;
                if (record.category === oldCategory.name) {
                    updatedParentCategory = name;
                    parentUpdated = true;
                }

                if (updated || parentUpdated) {
                    await updateRecord(STORE_RECORDS, {
                        ...record,
                        category: updatedParentCategory,
                        combinedTransactions: updatedCombinedTransactions
                    });
                }
            }

            const savingsTransactionsToUpdate = savingsTransactions.filter(
                transaction => getSavingsTransactionCategory(transaction) === oldCategory.name
            );
            for (const transaction of savingsTransactionsToUpdate) {
                await updateRecord(STORE_SAVINGS_TRANSACTIONS, { ...transaction, category: name });
            }
        }

        closeCategoryEditModal();
        await refreshData();
    } catch (error) {
        console.error('Error updating category:', error);
        showToast('Failed to update category. Please try again.', 'error');
    }
}

async function editCategory(id) {
    const category = categories.find(c => c.id === id);
    if (category) {
        openCategoryEditModal(category);
    }
}

// Person Edit Functions
function openPersonEditModal(person) {
    // Reuse the category edit modal for person editing
    if (!categoryEditModal || !editCategoryIdInput || !editCategoryNameInput) return;

    const editTargetTypeInput = document.getElementById('edit-target-type');
    if (editTargetTypeInput) editTargetTypeInput.value = 'person';

    editCategoryIdInput.value = person.id;
    editCategoryNameInput.value = person.name;

    const editCategoryColorInput = document.getElementById('edit-category-color');
    if (editCategoryColorInput) {
        editCategoryColorInput.value = person.color || '#355872';
    }

    // Hide type select for people (they don't have types)
    const typeContainer = editCategoryTypeSelect.parentElement;
    const typeLabel = typeContainer.querySelector('label');
    if (typeLabel) typeLabel.style.display = 'none';
    editCategoryTypeSelect.style.display = 'none';
    const iconGroup = document.getElementById('edit-category-icon-group');
    if (iconGroup) iconGroup.style.display = 'none';

    // Update modal title
    const modalTitle = categoryEditModal.querySelector('h2');
    if (modalTitle) modalTitle.textContent = 'Edit Person';

    const nameLabel = editCategoryNameInput.parentElement.querySelector('label');
    if (nameLabel) nameLabel.textContent = 'Person Name';

    categoryEditModal.classList.add('active');
    editCategoryNameInput.focus();
}

async function handlePersonEdit(e) {
    e.preventDefault();

    const id = parseInt(editCategoryIdInput.value);
    const name = editCategoryNameInput.value.trim();
    const color = document.getElementById('edit-category-color')?.value || '#355872';

    if (!name) {
        showToast('Please enter a person name', 'warning');
        return;
    }

    try {
        // Get the old person before updating
        const oldPerson = people.find(p => p.id === id);

        // Update the person
        await updateRecord(STORE_PEOPLE, { id, name, color });

        // Update all records that reference the old person name
        if (oldPerson && oldPerson.name !== name) {
            // Update regular records
            const recordsToUpdate = records.filter(r => r.person === oldPerson.name);
            for (const record of recordsToUpdate) {
                await updateRecord(STORE_RECORDS, {
                    ...record,
                    person: name
                });
            }

            // Update combined transactions
            const combinedRecordsToUpdate = records.filter(r =>
                r.formatType === 'combined' && r.combinedTransactions
            );

            for (const record of combinedRecordsToUpdate) {
                let updated = false;
                const updatedCombinedTransactions = record.combinedTransactions.map(ct => {
                    if (ct.person === oldPerson.name) {
                        updated = true;
                        return { ...ct, person: name };
                    }
                    return ct;
                });

                let parentUpdated = false;
                let updatedParentPerson = record.person;
                if (record.person === oldPerson.name) {
                    updatedParentPerson = name;
                    parentUpdated = true;
                }

                if (updated || parentUpdated) {
                    await updateRecord(STORE_RECORDS, {
                        ...record,
                        person: updatedParentPerson,
                        combinedTransactions: updatedCombinedTransactions
                    });
                }
            }
        }

        closeCategoryEditModal();
        await refreshData();
    } catch (error) {
        console.error('Error updating person:', error);
        showToast('Failed to update person. Please try again.', 'error');
    }
}

async function editPerson(id) {
    const person = people.find(p => p.id === id);
    if (person) {
        openPersonEditModal(person);
    }
}

// Settings Functions
function renderSettings() {
    if (!incomeCategoryList || !spendingCategoryList) return;
    incomeCategoryList.innerHTML = '';
    spendingCategoryList.innerHTML = '';

    const collapsedLimit = window.innerWidth > 768 ? 3 : 2;
    const { categoryUsage, personUsage } = getUsageMaps();
    const sortCategories = categorySet => [...categorySet].sort((a, b) => {
        const usageA = categoryUsage[a.name] || 0;
        const usageB = categoryUsage[b.name] || 0;
        if (usageB !== usageA) {
            return usageB - usageA;
        }
        return compareStringsAlphabetically(a.name, b.name);
    });
    const incomeCategories = sortCategories(categories.filter(category => category.type === 'income'));
    const spendingCategories = sortCategories(categories.filter(category => category.type === 'spending'));
    document.getElementById('income-category-count').textContent = String(incomeCategories.length);
    document.getElementById('spending-category-count').textContent = String(spendingCategories.length);
    document.getElementById('income-category-group-count').textContent = String(incomeCategories.length);
    document.getElementById('spending-category-group-count').textContent = String(spendingCategories.length);
    const visibleCategories = categorySet => {
        if (categoriesExpanded) return categorySet;
        const visible = categorySet.slice(0, collapsedLimit);
        const requiredDebtCategory = categorySet.find(category =>
            category.name.toLowerCase() === 'debt repayment'
        );
        if (requiredDebtCategory && !visible.includes(requiredDebtCategory)) visible.push(requiredDebtCategory);
        return visible;
    };

    const renderCategoryItems = (container, categorySet) => {
        const visible = visibleCategories(categorySet);
        if (visible.length === 0) {
            container.innerHTML = '<p style="grid-column: 1 / -1; text-align:center; padding: 1rem; color: var(--text-muted); width: 100%;">No categories defined</p>';
            return;
        }

        visible.forEach(cat => {
            const div = document.createElement('div');
            const catColor = cat.color || '#355872';
            const isIncome = cat.type === 'income';
            const isRequired = cat.name.toLowerCase() === 'debt repayment';

            div.className = 'category-item colored';
            div.style.backgroundColor = getLighterColor(catColor, 0.18);
            div.style.borderColor = isIncome ? '#10b981' : getLighterColor(catColor, 0.35);
            div.style.borderWidth = isIncome ? '2px' : '1px';
            div.style.borderStyle = 'solid';
            div.style.boxShadow = isIncome ? '0 4px 10px rgba(16, 185, 129, 0.06)' : 'none';

            const badgeBg = isIncome ? 'rgba(16, 185, 129, 0.12)' : getLighterColor(catColor, 0.25);
            const badgeColor = isIncome ? '#10b981' : catColor;
            const badgeBorder = isIncome ? '1px solid rgba(16, 185, 129, 0.3)' : `1px solid ${getLighterColor(catColor, 0.4)}`;
            const btnBg = 'rgba(0, 0, 0, 0.05)';
            const categoryIcon = getCategoryIconValue(cat);
            div.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 0.6rem; min-width: 0; flex: 1;">
                        <i class="fas ${categoryIcon} category-item-icon" style="color: ${catColor};" aria-hidden="true"></i>
                        <div style="min-width: 0; flex: 1;">
                        <strong style="color: #111827; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-bottom: 0.15rem; font-weight: 700;">${cat.name}</strong>
                        <span class="category-badge" style="background: ${badgeBg}; color: ${badgeColor}; border: ${badgeBorder}; padding: 0.15rem 0.5rem; font-size: 0.72rem; border-radius: var(--radius-sm); text-transform: capitalize; font-weight: 600;">${cat.type}</span>
                        ${isRequired ? '<span class="category-required-label">Required</span>' : ''}
                    </div>
                </div>
                <div style="display: flex; gap: 0.4rem; flex-shrink: 0;">
                    ${isRequired ? '' : `<button class="btn-icon edit-btn" onclick="editCategory(${cat.id})" title="Edit Category" style="background: ${btnBg}; color: var(--text-main); border: none; border-radius: var(--radius-sm); width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background-color 0.2s;">
                        <i class="fas fa-edit" style="font-size: 0.85rem;"></i>
                    </button>
                    <button class="btn-icon delete-btn" onclick="deleteCategory(${cat.id})" title="Delete Category" style="background: ${btnBg}; color: var(--text-main); border: none; border-radius: var(--radius-sm); width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background-color 0.2s;">
                        <i class="fas fa-trash" style="font-size: 0.85rem;"></i>
                    </button>`}
                </div>
            `;
            container.appendChild(div);
        });
    };

    renderCategoryItems(incomeCategoryList, incomeCategories);
    renderCategoryItems(spendingCategoryList, spendingCategories);

    // Update Show More button for categories
    if (showMoreCategoriesBtn) {
        const hiddenCategories = visibleCategories(incomeCategories).length < incomeCategories.length ||
            visibleCategories(spendingCategories).length < spendingCategories.length;
        if (hiddenCategories) {
            showMoreCategoriesBtn.style.display = 'block';
            showMoreCategoriesBtn.textContent = categoriesExpanded ? 'Show Less' : 'Show More';
        } else {
            showMoreCategoriesBtn.style.display = 'none';
        }
    }

    // Render People List
    if (personList) {
        personList.innerHTML = '';
        if (people.length === 0) {
            personList.innerHTML = '<p style="grid-column: 1 / -1; text-align:center; padding: 2rem; color: var(--text-muted); width: 100%;">No people defined</p>';
        } else {
            // Sort people by usage frequency (descending), then alphabetically
            const sortedPeople = [...people].sort((a, b) => {
                const usageA = personUsage[a.name] || 0;
                const usageB = personUsage[b.name] || 0;
                if (usageB !== usageA) {
                    return usageB - usageA;
                }
                return compareStringsAlphabetically(a.name, b.name);
            });

            const visibleLimit = peopleExpanded ? sortedPeople.length : collapsedLimit;
            const visiblePeople = sortedPeople.slice(0, visibleLimit);
            visiblePeople.forEach(person => {
                const div = document.createElement('div');
                const personColor = person.color || '#355872';
                
                div.className = 'category-item colored';
                div.style.backgroundColor = getLighterColor(personColor, 0.18);
                div.style.borderColor = getLighterColor(personColor, 0.35);

                const btnBg = 'rgba(0, 0, 0, 0.05)';

                div.innerHTML = `
                    <div style="display: flex; align-items: center; gap: 0.6rem; min-width: 0; flex: 1;">
                        <div style="min-width: 0; flex: 1;">
                            <strong style="color: ${personColor}; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-weight: 700;">${person.name}</strong>
                        </div>
                    </div>
                    <div style="display: flex; gap: 0.4rem; flex-shrink: 0;">
                        <button class="btn-icon edit-btn" onclick="editPerson(${person.id})" title="Edit Person" style="background: ${btnBg}; color: var(--text-main); border: none; border-radius: var(--radius-sm); width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background-color 0.2s;">
                            <i class="fas fa-edit" style="font-size: 0.85rem;"></i>
                        </button>
                        <button class="btn-icon delete-btn" onclick="deletePerson(${person.id})" title="Delete Person" style="background: ${btnBg}; color: var(--text-main); border: none; border-radius: var(--radius-sm); width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; transition: background-color 0.2s;">
                            <i class="fas fa-trash" style="font-size: 0.85rem;"></i>
                        </button>
                    </div>
                `;
                personList.appendChild(div);
            });
        }

        // Update Show More button for people
        if (showMorePeopleBtn) {
            if (people.length > collapsedLimit) {
                showMorePeopleBtn.style.display = 'block';
                showMorePeopleBtn.textContent = peopleExpanded ? 'Show Less' : 'Show More';
            } else {
                showMorePeopleBtn.style.display = 'none';
            }
        }
    }
}

function openAddCategoryModal() {
    if (!categoryAddModal) return;
    categoryAddModal.classList.add('active');
    categoryAddModal.setAttribute('aria-hidden', 'false');
    document.getElementById('new-category-name').focus();
}

function closeAddCategoryModal() {
    if (!categoryAddModal) return;
    categoryAddModal.classList.remove('active');
    categoryAddModal.setAttribute('aria-hidden', 'true');
    newCategoryBtn?.focus();
}

async function handleAddCategory(e) {
    e.preventDefault();
    const nameInput = document.getElementById('new-category-name');
    const typeSelect = document.getElementById('new-category-type');
    const colorInput = document.getElementById('new-category-color');
    const iconSelect = document.getElementById('new-category-icon');
    const name = nameInput.value.trim();
    const type = typeSelect.value;
    const color = colorInput ? colorInput.value : '#355872';
    const icon = getCategoryIconValue(iconSelect?.value);

    if (!name) {
        showToast('Please enter a category name.', 'warning');
        nameInput.focus();
        return;
    }

    try {
        await add(STORE_CATEGORIES, { name, type, color, icon });
        nameInput.value = '';
        typeSelect.value = 'spending';
        if (colorInput) colorInput.value = '#355872';
        if (iconSelect) iconSelect.value = 'fa-tag';
        updateCategoryIconPreview('new-category-icon', 'new-category-icon-preview');
        await refreshData();
        closeAddCategoryModal();
    } catch (error) {
        console.error('Error adding category:', error);
        showToast('Failed to add category. Please try again.', 'error');
    }
}

async function deleteCategory(id) {
    const category = categories.find(item => item.id === id);
    if (category?.name.toLowerCase() === 'debt repayment') {
        showToast('Debt Repayment is a required category and cannot be deleted.', 'warning');
        return;
    }
    if (await showConfirm('Delete this category? Records with this category will remain but the category option will be removed.')) {
        await remove(STORE_CATEGORIES, id);
        await refreshData();
    }
}

function updateCategoryDropdowns() {
    if (!recordTypeSelect || !recordCategorySelect) return;
    const type = recordTypeSelect.value;
    // For account_receivable, account_payable, and provisional, use spending categories
    const categoryType = (type === 'account_receivable' || type === 'account_payable' || type === 'provisional') ? 'spending' : type;
    const filtered = categories.filter(c => c.type === categoryType);
    
    // Sort by usage frequency
    const { categoryUsage } = getUsageMaps();
    filtered.sort((a, b) => {
        const usageA = categoryUsage[a.name] || 0;
        const usageB = categoryUsage[b.name] || 0;
        if (usageB !== usageA) {
            return usageB - usageA;
        }
        return compareStringsAlphabetically(a.name, b.name);
    });

    const currentValue = recordCategorySelect.value;
    recordCategorySelect.innerHTML = '<option value="">-- Select Category --</option>' +
        filtered.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
    recordCategorySelect.value = currentValue;
}

function updatePersonDropdown() {
    if (!recordPersonSelect) return;
    
    // Sort by usage frequency
    const { personUsage } = getUsageMaps();
    const sortedPeople = [...people].sort((a, b) => {
        const usageA = personUsage[a.name] || 0;
        const usageB = personUsage[b.name] || 0;
        if (usageB !== usageA) {
            return usageB - usageA;
        }
        return compareStringsAlphabetically(a.name, b.name);
    });

    const selectedValue = recordPersonSelect.value;
    recordPersonSelect.innerHTML = '<option value="">Select Person (Optional)</option>' +
        sortedPeople.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
    recordPersonSelect.value = selectedValue;
}

// Show More Toggle Functions
function toggleCategoriesVisibility() {
    categoriesExpanded = !categoriesExpanded;
    const collapsedLimit = window.innerWidth > 768 ? 3 : 2;
    categoriesVisible = categoriesExpanded ? categories.length : collapsedLimit;
    renderSettings();
}

function togglePeopleVisibility() {
    peopleExpanded = !peopleExpanded;
    const collapsedLimit = window.innerWidth > 768 ? 3 : 2;
    peopleVisible = peopleExpanded ? people.length : collapsedLimit;
    renderSettings();
}

function toggleChartCategoriesVisibility() {
    chartCategoriesExpanded = !chartCategoriesExpanded;

    // Update button text BEFORE re-rendering
    const btn = document.getElementById('show-more-chart-categories');
    if (btn) {
        btn.textContent = chartCategoriesExpanded ? 'Show Less' : 'Show More';
    }

    console.log('Toggle clicked, chartCategoriesExpanded:', chartCategoriesExpanded);

    // Re-render charts with all records (not filtered to current month)
    // The chart should show the same data as before, just with different category limit
    renderCharts(records);
}

// People Management Functions
async function handleAddPerson() {
    const nameInput = document.getElementById('new-person-name');
    const colorInput = document.getElementById('new-person-color');
    const name = nameInput.value.trim();
    const color = colorInput ? colorInput.value : '#355872';

    if (name) {
        await add(STORE_PEOPLE, { name, color });
        nameInput.value = '';
        if (colorInput) colorInput.value = '#355872';
        await refreshData();
    }
}

async function deletePerson(id) {
    if (await showConfirm('Delete this person? Records with this person will remain but the person option will be removed.')) {
        await remove(STORE_PEOPLE, id);
        await refreshData();
    }
}

// Data Operations
async function handleExport() {
    const exportedAt = new Date().toISOString();
    const data = {
        records: await getAll(STORE_RECORDS),
        categories: await getAll(STORE_CATEGORIES),
        people: await getAll(STORE_PEOPLE),
        savingsAccounts: await getAll(STORE_SAVINGS_ACCOUNTS),
        savingsTransactions: await getAll(STORE_SAVINGS_TRANSACTIONS),
        budgetLimits: await getAll(STORE_BUDGET_LIMITS),
        recurringIncome: await getAll(STORE_RECURRING_INCOME),
        plannedEvents: await getAll(STORE_PLANNED_EVENTS),
        trackedItems: await getAll(STORE_TRACKED_ITEMS),
        debts: await getAll(STORE_DEBTS),
        exportedAt
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');
    a.download = `Floosy_${dateStr}_${timeStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    try {
        localStorage.setItem('floosyLastExportedAt', exportedAt);
        try {
            await setMeta('lastExportedAt', exportedAt);
        } catch (e) {
            console.warn('Failed to persist export timestamp to DB', e);
        }
    } catch (error) {
        console.warn('Unable to save export timestamp', error);
    }
    updateExportStatusUI();
}

async function getLastExportedAt() {
    try {
        const storedValue = localStorage.getItem('floosyLastExportedAt');
        if (storedValue) return new Date(storedValue);
        // fallback to DB-stored meta
        try {
            const meta = await getMeta('lastExportedAt');
            return meta ? new Date(meta) : null;
        } catch (e) {
            return null;
        }
    } catch (error) {
        return null;
    }
}

async function updateExportStatusUI() {
    const label = document.getElementById('export-status');
    if (!label) return;

    const lastExportedAt = await getLastExportedAt();
    if (!lastExportedAt || Number.isNaN(lastExportedAt.getTime())) {
        label.textContent = 'Never';
        label.className = 'export-status danger';
        return;
    }

    const now = new Date();
    const diffMs = now.getTime() - lastExportedAt.getTime();
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
    if (diffDays === 0) {
        label.textContent = '0d';
    } else if (diffDays === 1) {
        label.textContent = '1d';
    } else {
        label.textContent = `${diffDays}d`;
    }

    if (diffDays <= 3) {
        label.className = 'export-status fresh';
    } else if (diffDays <= 7) {
        label.className = 'export-status warning';
    } else {
        label.className = 'export-status danger';
    }
}

async function handleImport(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (event) => {
        try {
            const data = JSON.parse(event.target.result);
            if (data.records && data.categories) {
                if (await showConfirm('Importing will overwrite your current data. Continue?')) {
                    await clearStore(STORE_RECORDS);
                    await clearStore(STORE_CATEGORIES);
                    await clearStore(STORE_PEOPLE);
                    await clearStore(STORE_RECURRING_INCOME);
                    await clearStore(STORE_PLANNED_EVENTS);
                    await clearStore(STORE_TRACKED_ITEMS);
                    for (const c of data.categories) {
                        delete c.id;
                        await add(STORE_CATEGORIES, c);
                    }
                    if (data.people) {
                        for (const p of data.people) {
                            delete p.id;
                            await add(STORE_PEOPLE, p);
                        }
                    }
                    // import savings
                    const savingsAccountIdMap = new Map();
                    if (data.savingsAccounts) {
                        await clearStore(STORE_SAVINGS_ACCOUNTS);
                        for (const a of data.savingsAccounts) {
                            const oldId = a.id;
                            delete a.id;
                            const newId = await add(STORE_SAVINGS_ACCOUNTS, a);
                            if (oldId !== undefined && oldId !== null) {
                                savingsAccountIdMap.set(String(oldId), newId);
                                savingsAccountIdMap.set(Number(oldId), newId);
                            }
                        }
                    }
                    const recurringIncomeIdMap = new Map();
                    if (data.recurringIncome) {
                        await clearStore(STORE_RECURRING_INCOME);
                        for (const template of data.recurringIncome) {
                            const oldId = template.id;
                            delete template.id;
                            const newId = await add(STORE_RECURRING_INCOME, template);
                            if (oldId !== undefined && oldId !== null) {
                                recurringIncomeIdMap.set(String(oldId), newId);
                            }
                        }
                    }
                    // import records AFTER savings accounts to remap savingsAccountId
                    const recordIdMap = new Map();
                    const importedRecords = [];
                    if (data.records) {
                        for (const r of data.records) {
                            const oldRecordId = r.id;
                            const oldSavingsAccountId = r.savingsAccountId;
                            if (oldSavingsAccountId !== undefined && oldSavingsAccountId !== null && String(oldSavingsAccountId).trim() !== '') {
                                const mapped = savingsAccountIdMap.get(oldSavingsAccountId) ?? savingsAccountIdMap.get(String(oldSavingsAccountId));
                                if (mapped) r.savingsAccountId = String(mapped);
                            }
                            if (r.fromRecurringTemplate !== undefined && r.fromRecurringTemplate !== null) {
                                const mappedTemplateId = recurringIncomeIdMap.get(String(r.fromRecurringTemplate));
                                if (mappedTemplateId !== undefined) {
                                    r.fromRecurringTemplate = mappedTemplateId;
                                }
                            }
                            delete r.id;
                            const newRecordId = await add(STORE_RECORDS, r);
                            if (oldRecordId !== undefined && oldRecordId !== null) {
                                recordIdMap.set(String(oldRecordId), newRecordId);
                            }
                            importedRecords.push({ record: r, id: newRecordId });
                        }

                        const debtIdMap = new Map();
                        const replacesDebts = Array.isArray(data.debts);
                        if (replacesDebts) {
                            await clearStore(STORE_DEBTS);
                            for (const debt of data.debts) {
                                const oldDebtId = debt.id;
                                if (debt.accountId !== undefined && debt.accountId !== null) {
                                    const mappedAccountId = savingsAccountIdMap.get(String(debt.accountId)) ??
                                        savingsAccountIdMap.get(debt.accountId);
                                    if (mappedAccountId !== undefined) debt.accountId = mappedAccountId;
                                }
                                if (Array.isArray(debt.payments)) {
                                    debt.payments = debt.payments.map(payment => {
                                        if (payment.loggedTransactionId === null ||
                                            payment.loggedTransactionId === undefined) return payment;
                                        return {
                                            ...payment,
                                            loggedTransactionId:
                                                recordIdMap.get(String(payment.loggedTransactionId)) ?? null
                                        };
                                    });
                                }
                                delete debt.id;
                                const newDebtId = await add(STORE_DEBTS, debt);
                                if (oldDebtId !== undefined && oldDebtId !== null) {
                                    debtIdMap.set(String(oldDebtId), newDebtId);
                                }
                            }
                        } else {
                            const preservedDebts = await getAll(STORE_DEBTS);
                            for (const debt of preservedDebts) {
                                if (!Array.isArray(debt.payments)) continue;
                                debt.payments = debt.payments.map(payment => ({
                                    ...payment,
                                    loggedTransactionId: null
                                }));
                                await updateRecord(STORE_DEBTS, debt);
                            }
                        }

                        for (const importedRecord of importedRecords) {
                            const { record, id } = importedRecord;
                            let referencesUpdated = false;
                            // ['debtId', 'carriedForwardFrom'].forEach(referenceField => {
                            (record.managedByDebt ? ['carriedForwardFrom'] : ['debtId', 'carriedForwardFrom'])
                                .forEach(referenceField => {
                                const oldReference = record[referenceField];
                                if (oldReference === undefined || oldReference === null) return;
                                const mappedReference = recordIdMap.get(String(oldReference));
                                if (mappedReference !== undefined && mappedReference !== oldReference) {
                                    record[referenceField] = mappedReference;
                                    referencesUpdated = true;
                                }
                            });

                            if (record.managedByDebt && record.debtId !== undefined &&
                                record.debtId !== null && replacesDebts) {
                                const mappedDebtId = debtIdMap.get(String(record.debtId)) ?? null;
                                if (mappedDebtId !== record.debtId) {
                                    record.debtId = mappedDebtId;
                                    referencesUpdated = true;
                                }
                            }

                            if (Array.isArray(record.originRecordIds)) {
                                const mappedOriginIds = record.originRecordIds.map(originId =>
                                    recordIdMap.get(String(originId)) ?? originId
                                );
                                if (mappedOriginIds.some((originId, index) => originId !== record.originRecordIds[index])) {
                                    record.originRecordIds = mappedOriginIds;
                                    referencesUpdated = true;
                                }
                            }

                            if (referencesUpdated) {
                                await updateRecord(STORE_RECORDS, { ...record, id });
                            }
                        }
                    }
                    if (data.savingsTransactions) {
                        await clearStore(STORE_SAVINGS_TRANSACTIONS);
                        for (const t of data.savingsTransactions) {
                            const oldAccId = t.accountId;
                            const mapped = savingsAccountIdMap.get(oldAccId) ?? savingsAccountIdMap.get(String(oldAccId));
                            if (mapped) t.accountId = mapped;
                            const mappedRecordId = recordIdMap.get(String(t.linkedRecordId));
                            if (mappedRecordId !== undefined) t.linkedRecordId = mappedRecordId;
                            delete t.id;
                            await add(STORE_SAVINGS_TRANSACTIONS, t);
                        }
                    }
                    // import budget limits
                    if (data.budgetLimits) {
                        await clearStore(STORE_BUDGET_LIMITS);
                        for (const l of data.budgetLimits) {
                            delete l.id;
                            await add(STORE_BUDGET_LIMITS, l);
                        }
                    }
                    if (data.plannedEvents) {
                        for (const plannedEvent of data.plannedEvents) {
                            delete plannedEvent.id;
                            await add(STORE_PLANNED_EVENTS, plannedEvent);
                        }
                    }
                    if (data.trackedItems) {
                        for (const trackedItem of data.trackedItems) {
                            delete trackedItem.id;
                            await add(STORE_TRACKED_ITEMS, trackedItem);
                        }
                    }
                    if (data.exportedAt && !Number.isNaN(new Date(data.exportedAt).getTime())) {
                        localStorage.setItem('floosyLastExportedAt', data.exportedAt);
                        await setMeta('lastExportedAt', data.exportedAt);
                    }
                    showToast('Import successful!', 'success');
                    await refreshData();
                    // Force AR carry-forward after import so KPIs reflect pending AR from previous months
                    localStorage.removeItem('lastARCarryForwardCheck');
                    await checkAndCarryForwardAR();
                }
            } else {
                showToast('Invalid file format.', 'warning');
            }
        } catch (err) {
            showToast('Error importing data: ' + err.message, 'error');
        }
        e.target.value = '';
    };
    reader.readAsText(file);
}

async function handleReset() {
    if (await showConfirm('Are you sure you want to reset the entire database? This will delete all user data and restore default categories.')) {
        await resetDB();
        await clearStore(STORE_DEBTS);
        await refreshData();
        combinedTransactions = [];
        combinedTransactionIdCounter = 0;
        savingsPage = {};
        updateExportStatusUI();
        showToast('Database reset complete.', 'success');
    }
}

function handleResetTypeChange() {
    const resetType = resetTypeSelect.value;
    if (periodOptionsDiv) {
        periodOptionsDiv.style.display = resetType === 'period' ? 'block' : 'none';
    }
}

function ensureDebtResetOption() {
    const recordsInput = document.getElementById('reset-records');
    if (!recordsInput || document.getElementById('reset-debts')) return;
    const reference = recordsInput.closest('label') || recordsInput.parentElement;
    if (!reference) return;
    const option = document.createElement('label');
    option.className = reference.className;
    option.htmlFor = 'reset-debts';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'reset-debts';
    option.append(checkbox, document.createTextNode(' Debts'));
    reference.insertAdjacentElement('afterend', option);
}

async function handleSelectiveReset() {
    const resetType = resetTypeSelect.value;
    const resetRecords = document.getElementById('reset-records')?.checked || false;
    const resetSavings = document.getElementById('reset-savings')?.checked || false;
    const resetPlanner = document.getElementById('reset-planner')?.checked || false;
    const resetCategories = document.getElementById('reset-categories')?.checked || false;
    const resetPeople = document.getElementById('reset-people')?.checked || false;
    const resetDebts = document.getElementById('reset-debts')?.checked || false;

    // Validate at least one option is selected
    if (!resetRecords && !resetSavings && !resetPlanner && !resetCategories && !resetPeople && !resetDebts) {
        showToast('Please select at least one type of data to reset.', 'warning');
        return;
    }

    // Validate period dates if period is selected
    let startDate = null;
    let endDate = null;
    if (resetType === 'period') {
        startDate = new Date(document.getElementById('period-start').value);
        endDate = new Date(document.getElementById('period-end').value);

        if (!startDate || !endDate || isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
            showToast('Please select valid start and end dates for the custom period.', 'warning');
            return;
        }

        if (startDate > endDate) {
            showToast('Start date must be before end date.');
            return;
        }
    }

    // Create confirmation message
    let confirmMessage = 'Are you sure you want to reset the following data:\n\n';
    if (resetRecords) {
        confirmMessage += `• Transaction Records (${resetType === 'all' ? 'all time' : resetType === 'month' ? 'current month' : 'selected period'})\n`;
    }
    if (resetSavings) {
        confirmMessage += `• Savings Data (${resetType === 'all' ? 'all time' : resetType === 'month' ? 'current month' : 'selected period'})\n`;
    }
    if (resetPlanner) {
        confirmMessage += '• Planner Data (all planned events and item price histories)\n';
    }
    if (resetCategories) {
        confirmMessage += '• Categories (will restore defaults)\n';
    }
    if (resetPeople) {
        confirmMessage += '• People\n';
    }
    if (resetDebts) {
        confirmMessage += '• Debts\n';
    }

    confirmMessage += '\nThis action cannot be undone.';

    if (!(await showConfirm(confirmMessage))) {
        return;
    }

    try {
        const result = await selectiveReset({
            resetType,
            startDate,
            endDate,
            resetRecords,
            resetSavings,
            resetPlanner,
            resetCategories,
            resetPeople,
            resetDebts
        });

        if (resetDebts) {
            await clearStore(STORE_DEBTS);
        } else if (resetRecords) {
            const debtsToUpdate = await getAll(STORE_DEBTS);
            for (const debt of debtsToUpdate) {
                if (!Array.isArray(debt.payments)) continue;
                debt.payments = debt.payments.map(payment => ({
                    ...payment,
                    loggedTransactionId: null
                }));
                await updateRecord(STORE_DEBTS, debt);
            }
        }

        await refreshData();

        // Create success message
        let successMessage = 'Data reset complete!\n\n';
        if (result.recordsDeleted > 0) {
            successMessage += `• ${result.recordsDeleted === -1 ? 'All' : result.recordsDeleted} transaction records deleted\n`;
        }
        if (result.savingsDeleted > 0) {
            successMessage += `• ${result.savingsDeleted === -1 ? 'All' : result.savingsDeleted} savings transactions deleted\n`;
        }
        if (resetPlanner) {
            successMessage += `• Planner data cleared (${result.plannerEventsDeleted} events, ${result.trackedItemsDeleted} tracked items)\n`;
        }
        if (resetCategories) {
            successMessage += '• Categories reset to defaults\n';
        }
        if (resetPeople) {
            successMessage += '• All people data cleared\n';
        }
        if (resetDebts) {
            successMessage += '• All debt data cleared\n';
        }

        showToast(successMessage, 'success');
    } catch (error) {
        console.error('Reset error:', error);
        showToast('An error occurred while resetting data. Please try again.', 'error');
    }
}

// Global functions
window.editRecord = editRecord;
window.deleteRecord = deleteRecord;
window.deleteCategory = deleteCategory;
window.deletePerson = deletePerson;
window.switchTab = switchTab;
window.removeCombinedTransaction = removeCombinedTransaction;
window.updateCombinedTransaction = updateCombinedTransaction;

// Accounts Receivable functions
function getARRootId(record) {
    if (!record) return null;
    let current = record;
    const seen = new Set();
    while (current && current.type === 'account_receivable' && current.carriedForwardFrom) {
        if (seen.has(current.id)) break;
        seen.add(current.id);
        const parent = records.find(r => r.id === current.carriedForwardFrom);
        if (!parent) return current.carriedForwardFrom;
        current = parent;
    }
    return current?.id ?? record.id;
}

function getARGroupRecords(rootId) {
    if (rootId == null) return [];
    return records.filter(r => r.type === 'account_receivable' && getARRootId(r) === rootId);
}

// Global variable to store current AR being collected
let currentARCollection = null;
let currentIncomeCollection = null;
let currentCarriedDebtRepayment = null;

// Initialize AR collection card event listeners

function showARCollectionCard(id) {
    const record = records.find(r => r.id === id);
    if (!record) return;

    const rootId = getARRootId(record);
    const group = getARGroupRecords(rootId);

    // Calculate total amount (use original amount if available, otherwise use current amount)
    const totalAmount = group.reduce((sum, r) => {
        const amt = parseFloat(r.originalAmount || r.amount) || 0;
        return sum + amt;
    }, 0);

    // Calculate already collected from all records in the group
    const alreadyCollected = group.length > 0
        ? Math.max(...group.map(r => parseFloat(r.collectedAmount) || 0))
        : 0;
    const remainingAmount = Math.max(0, totalAmount - alreadyCollected);

    // Check if already fully collected (has collected flag AND no remaining amount)
    if (record.collected === true && remainingAmount <= 0) {
        showToast('This AR has already been fully collected', 'info');
        return;
    }

    currentARCollection = {
        recordId: id,
        rootId: rootId,
        group: group,
        totalAmount: totalAmount,
        alreadyCollected: alreadyCollected,
        remainingAmount: remainingAmount
    };

    // Update UI
    document.getElementById('ar-total-amount').textContent = formatCurrency(totalAmount);
    document.getElementById('ar-remaining-amount').textContent = formatCurrency(remainingAmount);
    document.getElementById('ar-collected-amount').value = '';
    document.getElementById('ar-collected-amount').max = remainingAmount.toFixed(2);
    document.getElementById('ar-collected-amount').placeholder = `Enter amount (max $${remainingAmount.toFixed(2)})`;

    updateARProgress();

    // Show card and overlay
    const card = document.getElementById('ar-collection-card');
    const overlay = document.getElementById('ar-collection-overlay');
    card?.classList.add('active');
    overlay?.classList.add('active');

    // Focus input
    setTimeout(() => {
        document.getElementById('ar-collected-amount')?.focus();
    }, 100);
}

function hideARCollectionCard() {
    const card = document.getElementById('ar-collection-card');
    const overlay = document.getElementById('ar-collection-overlay');
    card?.classList.remove('active');
    overlay?.classList.remove('active');
    currentARCollection = null;
    
    // Reset write-off fields
    const writeoffBtn = document.getElementById('ar-writeoff-btn');
    const writeoffAmountInput = document.getElementById('ar-writeoff-amount');
    const writeoffCategorySelect = document.getElementById('ar-writeoff-category');
    const writeoffAmountGroup = document.getElementById('ar-writeoff-amount-group');
    const writeoffCategoryGroup = document.getElementById('ar-writeoff-category-group');
    
    if (writeoffBtn) {
        writeoffBtn.classList.remove('btn-primary');
        writeoffBtn.classList.add('btn-outline');
    }
    if (writeoffAmountInput) writeoffAmountInput.value = '';
    if (writeoffCategorySelect) writeoffCategorySelect.value = '';
    if (writeoffAmountGroup) writeoffAmountGroup.style.display = 'none';
    if (writeoffCategoryGroup) writeoffCategoryGroup.style.display = 'none';
}

function updateARProgress() {
    if (!currentARCollection) return;

    const amountInput = document.getElementById('ar-collected-amount');
    const collected = parseFloat(amountInput.value) || 0;
    const total = currentARCollection.totalAmount;
    const alreadyCollected = currentARCollection.alreadyCollected;

    const newTotalCollected = alreadyCollected + collected;
    const percentage = total > 0 ? (newTotalCollected / total) * 100 : 0;

    document.getElementById('ar-progress-fill').style.width = `${Math.min(percentage, 100)}%`;
    document.getElementById('ar-progress-text').textContent = `${percentage.toFixed(0)}% collected ($${newTotalCollected.toFixed(2)} of $${total.toFixed(2)})`;

    // Update remaining display (before confirmation)
    const remaining = total - newTotalCollected;
    document.getElementById('ar-remaining-amount').textContent = formatCurrency(Math.max(0, remaining));
}

async function processPartialARCollection() {
    if (!currentARCollection) return;

    const amountInput = document.getElementById('ar-collected-amount');
    const collectedAmount = parseFloat(amountInput.value);

    if (!collectedAmount || collectedAmount <= 0) {
        showToast('Please enter a valid amount', 'error');
        return;
    }

    if (collectedAmount > currentARCollection.remainingAmount) {
        showToast(`Cannot collect more than remaining amount ($${currentARCollection.remainingAmount.toFixed(2)})`, 'error');
        return;
    }

    // Check for write-off
    const writeoffBtn = document.getElementById('ar-writeoff-btn');
    const writeoffAmountInput = document.getElementById('ar-writeoff-amount');
    const writeoffCategorySelect = document.getElementById('ar-writeoff-category');
    
    let writeoffAmount = 0;
    let writeoffCategory = null;
    
    // Check if write-off is active (button is in primary state)
    const isWriteoffActive = writeoffBtn?.classList.contains('btn-primary');
    
    if (isWriteoffActive) {
        writeoffAmount = parseFloat(writeoffAmountInput?.value) || 0;
        writeoffCategory = writeoffCategorySelect?.value || null;
        
        if (!writeoffAmount || writeoffAmount <= 0) {
            showToast('Please enter a valid write-off amount', 'error');
            return;
        }
        
        if (!writeoffCategory) {
            showToast('Please select a category for the write-off', 'error');
            return;
        }
        
        const totalAfterCollectionAndWriteoff = collectedAmount + writeoffAmount;
        if (totalAfterCollectionAndWriteoff > currentARCollection.remainingAmount) {
            showToast(`Collected + Write-off cannot exceed remaining amount ($${currentARCollection.remainingAmount.toFixed(2)})`, 'error');
            return;
        }
    }

    const { recordId, rootId, group, totalAmount, alreadyCollected } = currentARCollection;
    const newTotalCollected = alreadyCollected + collectedAmount;
    const isFullyCollected = (newTotalCollected + writeoffAmount) >= totalAmount;
    const remainingAfterCollection = totalAmount - newTotalCollected - writeoffAmount;
    const collectedDate = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

    try {
        // Update the AR record(s)
        for (const r of group) {
            // Preserve original amount on first collection
            if (!r.originalAmount) {
                r.originalAmount = parseFloat(r.amount) || 0;
            }

            r.collectedAmount = newTotalCollected;
            r.writeoffAmount = (r.writeoffAmount || 0) + writeoffAmount;

            if (isFullyCollected) {
                r.collected = true;
                r.collectedDate = formatDateLocal(new Date());
            }

            // Add collection note
            const collectionNote = `[Collected $${collectedAmount.toFixed(2)} on ${collectedDate}]`;
            if (!r.notes || !r.notes.includes(collectionNote)) {
                r.notes = r.notes ? `${r.notes}\n${collectionNote}` : collectionNote;
            }
            
            // Add write-off note if applicable
            if (writeoffAmount > 0) {
                const writeoffNote = `[Written off $${writeoffAmount.toFixed(2)} on ${collectedDate} - Category: ${writeoffCategory}]`;
                if (!r.notes || !r.notes.includes(writeoffNote)) {
                    r.notes = r.notes ? `${r.notes}\n${writeoffNote}` : writeoffNote;
                }
            }

            await updateRecord(STORE_RECORDS, r);
        }
        
        // Create a write-off record that returns to balance without affecting income
        if (writeoffAmount > 0) {
            const writeoffRecord = {
                type: 'income',
                category: writeoffCategory,
                amount: writeoffAmount,
                date: formatDateLocal(new Date()),
                notes: `Write-off from AR - forgiven amount (not actual income)`,
                excludeFromIncomeTotals: true, // This ensures it doesn't affect income totals
                isWriteoff: true,
                relatedARId: rootId
            };
            await add(STORE_RECORDS, writeoffRecord);
        }

        await refreshData();


        if (isFullyCollected) {
            let message = `Collected $${collectedAmount.toFixed(2)}`;
            if (writeoffAmount > 0) {
                message += ` - Written off $${writeoffAmount.toFixed(2)} (${writeoffCategory})`;
            }
            message += ` - AR fully resolved!`;
            showToast(message, 'success');
        } else {
            let message = `Collected $${collectedAmount.toFixed(2)}`;
            if (writeoffAmount > 0) {
                message += ` - Written off $${writeoffAmount.toFixed(2)} (${writeoffCategory})`;
            }
            message += ` - $${remainingAfterCollection.toFixed(2)} remaining`;
            showToast(message, 'success');
        }

        hideARCollectionCard();
    } catch (error) {
        console.error('Error processing AR collection:', error);
        showToast('Error processing collection: ' + error.message, 'error');
    }
}

async function collectAR(id) {
    // Show the collection card instead of immediately collecting
    showARCollectionCard(id);
}

async function undoCollectAR(id) {
    const record = records.find(r => r.id === id);
    if (!record) return;

    const rootId = getARRootId(record);
    const group = getARGroupRecords(rootId);

    try {
        for (const r of group) {
            r.collected = false;
            r.collectedDate = null;
            r.collectedAmount = 0;
            r.originalAmount = null;

            // Remove all collection notes from notes (handles both old and new formats)
            if (r.notes) {
                // Remove new format: [Collected $X.XX on date]
                r.notes = r.notes.replace(/\n?\[Collected \$[\d.]+ on [^\]]+\]/g, '').trim();
                // Remove old format: [Collected on date]
                r.notes = r.notes.replace(/\n?\[Collected on [^\]]+\]/g, '').trim();
            }

            await updateRecord(STORE_RECORDS, r);
        }

        await refreshData();
        showToast('AR marked as pending', 'success');
    } catch (error) {
        console.error('Error undoing AR collection:', error);
        showToast('Error marking as pending: ' + error.message, 'error');
    }
}

// Make AR functions globally available
window.collectAR = collectAR;
window.undoCollectAR = undoCollectAR;
// Records tab uses uncollectAR; keep it as an alias to undo collection.
window.uncollectAR = undoCollectAR;
// Partial collection functions
window.showARCollectionCard = showARCollectionCard;
window.hideARCollectionCard = hideARCollectionCard;
window.processPartialARCollection = processPartialARCollection;

// --- Accounts Payable (mirror of A/R) ---
function getAPRootId(record) {
    if (!record) return null;
    let current = record;
    const seen = new Set();
    while (current && current.type === 'account_payable' && current.carriedForwardFrom) {
        if (seen.has(current.id)) break;
        seen.add(current.id);
        const parent = records.find(r => r.id === current.carriedForwardFrom);
        if (!parent) return current.carriedForwardFrom;
        current = parent;
    }
    return current?.id ?? record.id;
}

function getAPGroupRecords(rootId) {
    if (rootId == null) return [];
    return records.filter(r => r.type === 'account_payable' && getAPRootId(r) === rootId);
}

let currentAPCollection = null;

function showAPCollectionCard(id) {
    const record = records.find(r => r.id === id);
    if (!record) return;

    const rootId = getAPRootId(record);
    const group = getAPGroupRecords(rootId);

    const totalAmount = group.reduce((sum, r) => {
        const amt = parseFloat(r.originalAmount || r.amount) || 0;
        return sum + amt;
    }, 0);

    const alreadyPaid = group.length > 0
        ? Math.max(...group.map(r => parseFloat(r.paidAmount) || 0))
        : 0;
    const remainingAmount = Math.max(0, totalAmount - alreadyPaid);

    if (record.paid === true && remainingAmount <= 0) {
        showToast('This debt has already been fully paid', 'info');
        return;
    }

    currentAPCollection = {
        recordId: id,
        rootId,
        group,
        totalAmount,
        alreadyPaid,
        remainingAmount
    };

    document.getElementById('ap-total-amount').textContent = formatCurrency(totalAmount);
    document.getElementById('ap-remaining-amount').textContent = formatCurrency(remainingAmount);
    const amountInput = document.getElementById('ap-paid-amount');
    if (amountInput) {
        amountInput.value = '';
        amountInput.max = remainingAmount.toFixed(2);
        amountInput.placeholder = `Enter amount (max $${remainingAmount.toFixed(2)})`;
    }
    updateAPProgress();

    document.getElementById('ap-collection-card')?.classList.add('active');
    document.getElementById('ap-collection-overlay')?.classList.add('active');
    setTimeout(() => document.getElementById('ap-paid-amount')?.focus(), 100);
}

function hideAPCollectionCard() {
    document.getElementById('ap-collection-card')?.classList.remove('active');
    document.getElementById('ap-collection-overlay')?.classList.remove('active');
    currentAPCollection = null;
    
    // Reset write-off fields
    const writeoffBtn = document.getElementById('ap-writeoff-btn');
    const writeoffAmountInput = document.getElementById('ap-writeoff-amount');
    const writeoffAmountGroup = document.getElementById('ap-writeoff-amount-group');
    
    if (writeoffBtn) {
        writeoffBtn.classList.remove('btn-primary');
        writeoffBtn.classList.add('btn-outline');
    }
    if (writeoffAmountInput) writeoffAmountInput.value = '';
    if (writeoffAmountGroup) writeoffAmountGroup.style.display = 'none';
}

function updateAPProgress() {
    if (!currentAPCollection) return;
    const amountInput = document.getElementById('ap-paid-amount');
    const paid = parseFloat(amountInput?.value) || 0;
    const total = currentAPCollection.totalAmount;
    const alreadyPaid = currentAPCollection.alreadyPaid;
    const newTotalPaid = alreadyPaid + paid;
    const percentage = total > 0 ? (newTotalPaid / total) * 100 : 0;
    const fill = document.getElementById('ap-progress-fill');
    const txt = document.getElementById('ap-progress-text');
    if (fill) fill.style.width = `${Math.min(percentage, 100)}%`;
    if (txt) txt.textContent = `${percentage.toFixed(0)}% paid ($${newTotalPaid.toFixed(2)} of $${total.toFixed(2)})`;
    const remEl = document.getElementById('ap-remaining-amount');
    if (remEl) remEl.textContent = formatCurrency(Math.max(0, total - newTotalPaid));
}

async function processPartialAPPayment() {
    if (!currentAPCollection) return;
    const amountInput = document.getElementById('ap-paid-amount');
    const paidAmount = parseFloat(amountInput?.value);
    if (!paidAmount || paidAmount <= 0) {
        showToast('Please enter a valid amount', 'error');
        return;
    }
    if (paidAmount > currentAPCollection.remainingAmount) {
        showToast(`Cannot pay more than remaining amount ($${currentAPCollection.remainingAmount.toFixed(2)})`, 'error');
        return;
    }

    // Check for write-off
    const writeoffAmountInput = document.getElementById('ap-writeoff-amount');
    
    let writeoffAmount = 0;
    
    // Check if write-off is active (button is in primary state)
    const apWriteoffBtn = document.getElementById('ap-writeoff-btn');
    const isWriteoffActive = apWriteoffBtn?.classList.contains('btn-primary');
    
    if (isWriteoffActive) {
        writeoffAmount = parseFloat(writeoffAmountInput?.value) || 0;
        
        if (!writeoffAmount || writeoffAmount <= 0) {
            showToast('Please enter a valid write-off amount', 'error');
            return;
        }
        
        const totalAfterPaymentAndWriteoff = paidAmount + writeoffAmount;
        if (totalAfterPaymentAndWriteoff > currentAPCollection.remainingAmount) {
            showToast(`Paid + Write-off cannot exceed remaining amount ($${currentAPCollection.remainingAmount.toFixed(2)})`, 'error');
            return;
        }
    }

    const { group, totalAmount, alreadyPaid } = currentAPCollection;
    const newTotalPaid = alreadyPaid + paidAmount;
    const isFullyPaid = (newTotalPaid + writeoffAmount) >= totalAmount;
    const remainingAfter = totalAmount - newTotalPaid - writeoffAmount;
    const paidDateStr = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });

    try {
        for (const r of group) {
            if (!r.originalAmount) {
                r.originalAmount = parseFloat(r.amount) || 0;
            }
            r.paidAmount = newTotalPaid;
            r.writeoffAmount = (r.writeoffAmount || 0) + writeoffAmount;
            if (isFullyPaid) {
                r.paid = true;
                r.paidDate = formatDateLocal(new Date());
            }
            r.remainingAmount = Math.max(0, totalAmount - newTotalPaid - writeoffAmount);
            const payNote = `[Paid $${paidAmount.toFixed(2)} on ${paidDateStr}]`;
            if (!r.notes || !r.notes.includes(payNote)) {
                r.notes = r.notes ? `${r.notes}\n${payNote}` : payNote;
            }
            
            // Add write-off note if applicable
            if (writeoffAmount > 0) {
                const writeoffNote = `[Written off $${writeoffAmount.toFixed(2)} on ${paidDateStr}]`;
                if (!r.notes || !r.notes.includes(writeoffNote)) {
                    r.notes = r.notes ? `${r.notes}\n${writeoffNote}` : writeoffNote;
                }
            }
            
            await updateRecord(STORE_RECORDS, r);
        }
        
        // Create a write-off record for AP (this is a spending reduction, not income)
        // For AP, write-off means the debt is forgiven, so it's like getting a discount
        // We record it as a negative spending (reduction in liability) without affecting income
        if (writeoffAmount > 0) {
            const writeoffRecord = {
                type: 'spending',
                category: 'Write-off',
                amount: -writeoffAmount, // Negative spending to reduce the liability
                date: formatDateLocal(new Date()),
                notes: `Write-off from AP - debt forgiven (reduction in liability)`,
                excludeFromSpendingTotals: true, // This ensures it doesn't affect spending totals
                isWriteoff: true,
                relatedAPId: currentAPCollection.rootId
            };
            await add(STORE_RECORDS, writeoffRecord);
        }
        
        await refreshData();
        if (isFullyPaid) {
            let message = `Paid $${paidAmount.toFixed(2)}`;
            if (writeoffAmount > 0) {
                message += ` - Written off $${writeoffAmount.toFixed(2)}`;
            }
            message += ` — debt fully settled`;
            showToast(message, 'success');
        } else {
            let message = `Paid $${paidAmount.toFixed(2)}`;
            if (writeoffAmount > 0) {
                message += ` - Written off $${writeoffAmount.toFixed(2)}`;
            }
            message += ` — $${remainingAfter.toFixed(2)} remaining`;
            showToast(message, 'success');
        }
        hideAPCollectionCard();
    } catch (error) {
        console.error('Error processing AP payment:', error);
        showToast('Error processing payment: ' + error.message, 'error');
    }
}

function payDebtAP(id) {
    showAPCollectionCard(id);
}

async function undoPayAP(id) {
    const record = records.find(r => r.id === id);
    if (!record) return;
    const rootId = getAPRootId(record);
    const group = getAPGroupRecords(rootId);
    try {
        for (const r of group) {
            r.paid = false;
            r.paidDate = null;
            r.paidAmount = 0;
            r.remainingAmount = parseFloat(r.amount) || 0;
            r.originalAmount = null;
            if (r.notes) {
                r.notes = r.notes.replace(/\n?\[Paid \$[\d.]+ on [^\]]+\]/g, '').trim();
            }
            await updateRecord(STORE_RECORDS, r);
        }
        await refreshData();
        showToast('AP payment reset', 'success');
    } catch (error) {
        console.error('Error undoing AP payment:', error);
        showToast('Error undoing payment: ' + error.message, 'error');
    }
}

window.payDebtAP = payDebtAP;
window.undoPayAP = undoPayAP;
window.showAPCollectionCard = showAPCollectionCard;
window.hideAPCollectionCard = hideAPCollectionCard;
window.processPartialAPPayment = processPartialAPPayment;

// --- Provisional (held funds) ---
let currentProvisionalResolve = null;

function populateProvisionalSpendCategories() {
    const sel = document.getElementById('prov-spend-category');
    const mixSel = document.getElementById('prov-mix-category');
    if (!sel) return;
    const spendingCats = categories.filter(c => c.type === 'spending');
    const options = '<option value="">Select category</option>' +
        spendingCats.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
    sel.innerHTML = options;
    if (mixSel) mixSel.innerHTML = options;
}

function populateProvisionalSpendPeople() {
    const sel = document.getElementById('prov-spend-person');
    const mixSel = document.getElementById('prov-mix-person');
    if (!sel) return;
    const options = '<option value="">Select person</option>' +
        people.map(p => `<option value="${p.name}">${p.name}</option>`).join('');
    sel.innerHTML = options;
    if (mixSel) mixSel.innerHTML = options;
}

function showProvisionalResolveCard(id) {
    const record = records.find(r => r.id === id);
    if (!record || record.type !== 'provisional') return;
    refreshProvisionalDerivedFields(record);
    const held = getProvisionalHeld(record);
    if (held <= 0) {
        showToast('Nothing left to resolve on this provisional record', 'info');
        return;
    }
    currentProvisionalResolve = {
        recordId: id,
        heldRemaining: held,
        originalAmount: parseFloat(record.amount) || 0
    };
    document.getElementById('prov-original-amount').textContent = formatCurrency(currentProvisionalResolve.originalAmount);
    document.getElementById('prov-held-remaining').textContent = formatCurrency(held);
    const ra = document.getElementById('prov-return-amount');
    const sa = document.getElementById('prov-spend-amount');
    const notes = document.getElementById('prov-resolve-notes');
    const sp = document.getElementById('prov-spend-person');
    const msp = document.getElementById('prov-mix-spend-amount');
    const mr = document.getElementById('prov-mix-return-amount');
    const mcat = document.getElementById('prov-mix-category');
    const mp = document.getElementById('prov-mix-person');
    if (ra) ra.value = '';
    if (sa) sa.value = '';
    if (notes) notes.value = '';
    if (sp) sp.value = '';
    if (msp) msp.value = '';
    if (mr) mr.value = '';
    if (mcat) mcat.value = '';
    if (mp) mp.value = '';
    ra.max = held.toFixed(2);
    sa.max = held.toFixed(2);
    if (msp) msp.max = held.toFixed(2);
    if (mr) mr.max = held.toFixed(2);
    populateProvisionalSpendCategories();
    populateProvisionalSpendPeople();
    document.getElementById('provisional-resolve-card')?.classList.add('active');
    document.getElementById('provisional-resolve-overlay')?.classList.add('active');
}

function hideProvisionalResolveCard() {
    document.getElementById('provisional-resolve-card')?.classList.remove('active');
    document.getElementById('provisional-resolve-overlay')?.classList.remove('active');
    currentProvisionalResolve = null;
}

function resolveProvisional(id) {
    showProvisionalResolveCard(id);
}

async function processProvisionalReturn() {
    if (!currentProvisionalResolve) return;
    const record = records.find(r => r.id === currentProvisionalResolve.recordId);
    if (!record) return;
    refreshProvisionalDerivedFields(record);
    const held = getProvisionalHeld(record);
    const inp = document.getElementById('prov-return-amount');
    const amt = parseFloat(inp?.value);
    if (!amt || amt <= 0) {
        showToast('Enter a valid return amount', 'error');
        return;
    }
    if (amt > held + 0.0001) {
        showToast(`Return cannot exceed held amount ($${held.toFixed(2)})`, 'error');
        return;
    }
    const notesExtra = (document.getElementById('prov-resolve-notes')?.value || '').trim();
    if (!record.resolutions) record.resolutions = [];
    record.resolutions.push({
        date: formatDateLocal(new Date()),
        action: 'return',
        amount: amt,
        notes: notesExtra,
        timestamp: Date.now()
    });
    refreshProvisionalDerivedFields(record);
    
    try {
        await updateRecord(STORE_RECORDS, record);
        await refreshData();
        showToast(`Returned $${amt.toFixed(2)} to balance`, 'success');
        hideProvisionalResolveCard();
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function processProvisionalSpend() {
    if (!currentProvisionalResolve) return;
    const record = records.find(r => r.id === currentProvisionalResolve.recordId);
    if (!record) return;
    refreshProvisionalDerivedFields(record);
    const held = getProvisionalHeld(record);
    const cat = document.getElementById('prov-spend-category')?.value;
    const person = document.getElementById('prov-spend-person')?.value;
    const amt = parseFloat(document.getElementById('prov-spend-amount')?.value);
    if (!cat) {
        showToast('Select a spending category', 'error');
        return;
    }
    if (!amt || amt <= 0) {
        showToast('Enter a valid spend amount', 'error');
        return;
    }
    if (amt > held + 0.0001) {
        showToast(`Spend cannot exceed held amount ($${held.toFixed(2)})`, 'error');
        return;
    }
    const notesExtra = (document.getElementById('prov-resolve-notes')?.value || '').trim();
    
    try {
        // 1. Create a derived spending transaction
        const derivedSpending = {
            date: formatDateLocal(new Date()),
            type: 'spending',
            category: cat,
            person: person || '',
            amount: amt,
            item: `Spend from Provisional: ${record.item || record.category}`,
            notes: notesExtra || `Resolved from provisional record #${record.id}`,
            timestamp: Date.now(),
            provisionalRef: record.id
        };
        
        const newRecordId = await add(STORE_RECORDS, derivedSpending);
        
        // 2. Add to resolutions
        if (!record.resolutions) record.resolutions = [];
        record.resolutions.push({
            date: derivedSpending.date,
            action: 'spend',
            amount: amt,
            category: cat,
            person: person || '',
            notes: notesExtra,
            derivedRecordId: newRecordId,
            timestamp: derivedSpending.timestamp
        });
        
        refreshProvisionalDerivedFields(record);
        
        await updateRecord(STORE_RECORDS, record);
        await refreshData();
        showToast(`Recorded $${amt.toFixed(2)} spending in ${cat}`, 'success');
        hideProvisionalResolveCard();
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function processProvisionalMix() {
    if (!currentProvisionalResolve) return;
    const record = records.find(r => r.id === currentProvisionalResolve.recordId);
    if (!record) return;
    refreshProvisionalDerivedFields(record);
    const held = getProvisionalHeld(record);
    const cat = document.getElementById('prov-mix-category')?.value;
    const person = document.getElementById('prov-mix-person')?.value;
    const spendAmt = parseFloat(document.getElementById('prov-mix-spend-amount')?.value) || 0;
    const returnAmt = parseFloat(document.getElementById('prov-mix-return-amount')?.value) || 0;
    const total = spendAmt + returnAmt;
    
    if (!cat) {
        showToast('Select a spending category', 'error');
        return;
    }
    if (total <= 0) {
        showToast('Enter a valid spend or return amount', 'error');
        return;
    }
    if (total > held + 0.0001) {
        showToast(`Total cannot exceed held amount ($${held.toFixed(2)})`, 'error');
        return;
    }
    const notesExtra = (document.getElementById('prov-resolve-notes')?.value || '').trim();
    
    try {
        // Process spend portion if any
        if (spendAmt > 0) {
            const derivedSpending = {
                date: formatDateLocal(new Date()),
                type: 'spending',
                category: cat,
                person: person || '',
                amount: spendAmt,
                item: `Spend from Provisional: ${record.item || record.category}`,
                notes: notesExtra || `Resolved from provisional record #${record.id}`,
                timestamp: Date.now(),
                provisionalRef: record.id
            };
            
            const newRecordId = await add(STORE_RECORDS, derivedSpending);
            
            if (!record.resolutions) record.resolutions = [];
            record.resolutions.push({
                date: derivedSpending.date,
                action: 'spend',
                amount: spendAmt,
                category: cat,
                person: person || '',
                notes: notesExtra,
                derivedRecordId: newRecordId,
                timestamp: derivedSpending.timestamp
            });
        }
        
        // Process return portion if any
        if (returnAmt > 0) {
            if (!record.resolutions) record.resolutions = [];
            record.resolutions.push({
                date: formatDateLocal(new Date()),
                action: 'return',
                amount: returnAmt,
                notes: notesExtra,
                timestamp: Date.now()
            });
        }
        
        refreshProvisionalDerivedFields(record);
        
        await updateRecord(STORE_RECORDS, record);
        await refreshData();
        
        let message = '';
        if (spendAmt > 0 && returnAmt > 0) {
            message = `Spent $${spendAmt.toFixed(2)} and returned $${returnAmt.toFixed(2)}`;
        } else if (spendAmt > 0) {
            message = `Spent $${spendAmt.toFixed(2)}`;
        } else {
            message = `Returned $${returnAmt.toFixed(2)}`;
        }
        showToast(message, 'success');
        hideProvisionalResolveCard();
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

let currentProvisionalUndo = null;

function showProvisionalUndoCard(recordId) {
    const record = records.find(r => r.id === recordId);
    if (!record || !record.resolutions) return;

    const availableResolutions = record.resolutions
        .map((res, idx) => ({ ...res, originalIndex: idx }))
        .filter(res => !res.undone);

    if (availableResolutions.length === 0) {
        showToast('No resolutions to undo', 'info');
        return;
    }

    currentProvisionalUndo = {
        recordId: recordId,
        resolutions: availableResolutions
    };

    const optionsContainer = document.getElementById('provisional-undo-options');
    optionsContainer.innerHTML = availableResolutions.map((res, idx) => {
        const actionText = res.action === 'return' ? 'Return' : 'Spend';
        const categoryText = res.category ? ` (${res.category})` : '';
        const personText = res.person ? ` • ${res.person}` : '';
        return `
            <div class="provisional-undo-option" onclick="selectProvisionalUndo(${idx})" style="padding: 1rem; border: 1px solid #e2e8f0; border-radius: 8px; margin-bottom: 0.5rem; cursor: pointer; transition: all 0.2s; background: white;">
                <div style="display: flex; align-items: center; gap: 0.75rem;">
                    <span class="badge-${res.action === 'return' ? 'income' : 'spending'}" style="font-size: 0.7rem; padding: 4px 8px; border-radius: 4px; text-transform: uppercase; font-weight: 700;">
                        ${actionText}
                    </span>
                    <span style="font-weight: 600; color: var(--primary-color); font-size: 1rem;">$${formatCurrency(res.amount)}</span>
                </div>
                <div style="font-size: 0.85rem; color: #64748b; margin-top: 0.25rem;">
                    ${res.date}${categoryText}${personText}
                </div>
                ${res.notes ? `<div style="font-size: 0.8rem; margin-top: 0.25rem; font-style: italic; color: #475569;">"${res.notes}"</div>` : ''}
            </div>
        `;
    }).join('');

    document.getElementById('provisional-undo-card')?.classList.add('active');
    document.getElementById('provisional-undo-overlay')?.classList.add('active');
}

function hideProvisionalUndoCard() {
    document.getElementById('provisional-undo-card')?.classList.remove('active');
    document.getElementById('provisional-undo-overlay')?.classList.remove('active');
    currentProvisionalUndo = null;
}

async function selectProvisionalUndo(index) {
    if (!currentProvisionalUndo) return;
    const resolution = currentProvisionalUndo.resolutions[index];
    if (!resolution) return;

    hideProvisionalUndoCard();
    await undoProvisionalResolution(currentProvisionalUndo.recordId, resolution.originalIndex);
}

async function showUndoProvisionalResolutionDialog(recordId) {
    const record = records.find(r => r.id === recordId);
    if (!record || !record.resolutions) return;

    const availableResolutions = record.resolutions
        .map((res, idx) => ({ ...res, originalIndex: idx }))
        .filter(res => !res.undone);

    if (availableResolutions.length === 0) {
        showToast('No resolutions to undo', 'info');
        return;
    }

    if (availableResolutions.length === 1) {
        // Only one resolution, undo it directly
        await undoProvisionalResolution(recordId, availableResolutions[0].originalIndex);
        return;
    }

    // Multiple resolutions, show selection card
    showProvisionalUndoCard(recordId);
}

async function undoProvisionalResolution(recordId, resolutionIndex) {
    const record = records.find(r => r.id === recordId);
    if (!record || !record.resolutions || !record.resolutions[resolutionIndex]) return;

    const resolution = record.resolutions[resolutionIndex];
    if (resolution.undone) return;

    if (resolution.action === 'spend') {
        // Find and delete derived spending transaction
        const derivedId = resolution.derivedRecordId;
        const derivedRecord = records.find(r => r.id === derivedId);

        if (derivedRecord) {
            // Block undo if derived transaction was modified (how to detect? simple check for now)
            // If amount or category changed, it's modified.
            if (parseFloat(derivedRecord.amount) !== resolution.amount || derivedRecord.category !== resolution.category) {
                showToast('Cannot undo: the associated spending transaction has been modified.', 'warning');
                return;
            }

            if (await showConfirm('Undo this spend resolution? The associated spending transaction will be deleted.')) {
                try {
                    await deleteRecord(derivedId);
                } catch (e) {
                    showToast('Error deleting derived record: ' + e.message, 'error');
                    return;
                }
            } else {
                return;
            }
        } else {
            // Even if derived record is gone, we might want to allow undoing the resolution status
            // but the user said "find and delete". If already gone, just continue?
            // Let's warn.
            if (!await showConfirm('The associated spending record was not found. Undo resolution anyway?')) {
                return;
            }
        }
    } else {
        // For return action
        if (!await showConfirm('Undo this return resolution?')) {
            return;
        }
    }

    resolution.undone = true;
    resolution.undoneAt = Date.now();
    refreshProvisionalDerivedFields(record);

    try {
        await updateRecord(STORE_RECORDS, record);
        await refreshData();
        showToast('Resolution undone successfully', 'success');

        // Re-open details modal to show updated state
        if (currentDetailRecordId === recordId) {
            await openDetailsModal(record);
        }
    } catch (e) {
        showToast('Error: ' + e.message, 'error');
    }
}

async function undoLastProvisionalResolution(recordId) {
    const record = records.find(r => r.id === recordId);
    if (!record || !record.resolutions || record.resolutions.length === 0) return;
    
    // Find last resolution that isn't undone
    let lastIdx = -1;
    for (let i = record.resolutions.length - 1; i >= 0; i--) {
        if (!record.resolutions[i].undone) {
            lastIdx = i;
            break;
        }
    }
    
    if (lastIdx !== -1) {
        await undoProvisionalResolution(recordId, lastIdx);
    }
}

window.undoLastProvisionalResolution = undoLastProvisionalResolution;
window.undoProvisionalResolution = undoProvisionalResolution;
window.showUndoProvisionalResolutionDialog = showUndoProvisionalResolutionDialog;
window.showProvisionalUndoCard = showProvisionalUndoCard;
window.hideProvisionalUndoCard = hideProvisionalUndoCard;
window.selectProvisionalUndo = selectProvisionalUndo;

window.resolveProvisional = resolveProvisional;
window.showProvisionalResolveCard = showProvisionalResolveCard;
window.hideProvisionalResolveCard = hideProvisionalResolveCard;
window.processProvisionalReturn = processProvisionalReturn;
window.processProvisionalSpend = processProvisionalSpend;
window.processProvisionalMix = processProvisionalMix;

// Make upcoming income functions globally available
window.editUpcomingIncome = editUpcomingIncome;
window.deleteUpcomingIncome = deleteUpcomingIncome;
window.showUpcomingIncomeDetails = showUpcomingIncomeDetails;
window.collectIncome = collectIncome;
window.undoRecurringIncome = undoRecurringIncome;
window.moveSavingsAccount = moveSavingsAccount;

// Function to generate unique ID
function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

// Legacy: month-to-month A/R duplication was removed. Keep a no-op to avoid runtime errors
// if older code paths call it.
async function checkAndCarryForwardAR() { /* no-op */ }

// Privacy Mode Functions
function togglePrivacyMode() {
    const wasPrivacyMode = isPrivacyMode;
    isManualPrivacyMode = isContentBlurred ? false : !isManualPrivacyMode;
    isContentBlurred = false;
    isPrivacyMode = isManualPrivacyMode;
    areDashboardKpisRevealed = false;
    if (wasPrivacyMode && !isPrivacyMode) areDashboardKpisBlurred = false;
    document.body.classList.toggle('privacy-mode', isPrivacyMode);
    document.body.classList.remove('auto-blurred');
    updateDashboardKpiPrivacy();
    localStorage.setItem('floosy_privacy_mode', isPrivacyMode);
    localStorage.setItem('floosy_manual_privacy_mode', isManualPrivacyMode);
    updatePrivacyIcon();
    updatePrivacyCountdown();
    if (!isPrivacyMode) {
        isContentBlurred = false;
        document.body.classList.remove('auto-blurred');
        resetInactivityTimer();
    }
}

function setupDashboardKpiPrivacy() {
    document.querySelectorAll('[data-privacy-kpi="income"], [data-privacy-kpi="spending"]').forEach(kpi => {
        const label = kpi.dataset.privacyKpi === 'income' ? 'income' : 'spending';
        kpi.setAttribute('role', 'button');
        kpi.setAttribute('tabindex', '0');
        kpi.setAttribute('aria-label', `Toggle privacy for ${label} total`);

        kpi.addEventListener('click', event => {
            if (event.detail > 1) return;
            toggleDashboardKpiPrivacy();
        });
        kpi.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            toggleDashboardKpiPrivacy();
        });
    });
    updateDashboardKpiPrivacy();
}

function markDashboardKpiValuesPrivate() {
    document.querySelectorAll('[data-privacy-kpi]').forEach(kpi => {
        kpi.querySelectorAll('.amount-num, .currency-sign, .dollar-icon, .dollar-positive, .dollar-negative, .ap-kpi-amount, .held-kpi-amount')
            .forEach(value => value.setAttribute('data-privacy-value', ''));
    });
}

function toggleDashboardKpiPrivacy() {
    if (isPrivacyMode) {
        areDashboardKpisRevealed = !areDashboardKpisRevealed;
    } else {
        areDashboardKpisBlurred = !areDashboardKpisBlurred;
    }
    updateDashboardKpiPrivacy();
}

function updateDashboardKpiPrivacy() {
    document.body.classList.toggle('kpi-privacy-mode', areDashboardKpisBlurred && !isPrivacyMode);
    document.body.classList.toggle('kpi-privacy-revealed', areDashboardKpisRevealed && isPrivacyMode);
    document.querySelectorAll('[data-privacy-kpi="income"], [data-privacy-kpi="spending"]').forEach(kpi => {
        const isBlurred = isPrivacyMode ? !areDashboardKpisRevealed : areDashboardKpisBlurred;
        kpi.setAttribute('aria-pressed', String(isBlurred));
    });
}

function updateSavingsAccountNameMarquees() {
    if (currentTab !== 'savings' || !savingsListEl) return;
    savingsListEl.querySelectorAll('.savings-card').forEach(updateSavingsAccountNameMarquee);
}

function updateSavingsAccountNameMarquee(card) {
    const heading = card.querySelector('.card-header h3');
    const name = card.querySelector('.savings-account-name');
    const text = name?.querySelector('.savings-account-name-copy');
    if (!heading || !name || !text || !heading.clientWidth) return;

    const overflows = text.scrollWidth > heading.clientWidth;
    name.classList.toggle('is-overflowing', overflows);

    const duplicate = name.querySelector('[aria-hidden="true"]');
    if (overflows && !duplicate) {
        const copy = text.cloneNode(true);
        copy.setAttribute('aria-hidden', 'true');
        name.appendChild(copy);
    } else if (!overflows && duplicate) {
        duplicate.remove();
    }

    if (overflows) {
        name.style.setProperty('--marquee-duration', `${Math.max(12, (text.scrollWidth + 32) / 20)}s`);
    } else {
        name.style.removeProperty('--marquee-duration');
    }
}

function updatePrivacyIcon() {
    if (!privacyToggle) return;
    const icon = privacyToggle.querySelector('i');
    if (icon) {
        icon.className = isPrivacyMode ? 'fas fa-eye-slash' : 'fas fa-eye';
    }

    // Update hero/dashboard privacy icon too
    const heroPrivacyToggle = document.getElementById('hero-privacy-toggle');
    if (heroPrivacyToggle) {
        const heroIcon = heroPrivacyToggle.querySelector('i');
        if (heroIcon) {
            heroIcon.className = isPrivacyMode ? 'fas fa-eye-slash' : 'fas fa-eye';
        }
    }
}

// ========================================
// BUDGET FUNCTIONS
// ========================================

function renderBudgetDebtDueLine(year, month) {
    // getAll(STORE_DEBTS).then(debts => {
    getAll(STORE_DEBTS).then(rawDebts => {
        const debts = rawDebts.map(debtNormalize);
        if (typeof plannerGetDebtMonthOccurrences !== 'function') {
            throw new Error('Debt schedule projections are unavailable.');
        }
        const occurrences = plannerGetDebtMonthOccurrences(debts, year, month);
        const dueCents = occurrences.reduce((total, occurrence) =>
            occurrence.event.isDebtPaid
                ? total
                : total + Math.round((Number(occurrence.event.amount) || 0) * 100), 0);
        const total = document.getElementById('budget-debt-payments-due');
        if (!total) throw new Error('The budget debt-payment total is unavailable.');
        total.textContent = `$${formatCurrency(dueCents / 100)}`;
    }).catch(error => {
        console.error('Could not calculate planned debt payments for the budget:', error);
        showToast(`Could not calculate debt payments due: ${error.message}`, 'error');
    });
}

function renderBudget() {
    const container = document.getElementById('budget-limits-list');
    const activeBudgetsEl = document.getElementById('active-budgets-count');
    const nearLimitEl = document.getElementById('near-limit-count');
    const cappedEl = document.getElementById('capped-count');

    if (!container) return;

    // Calculate spending for each budget limit
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    renderBudgetDebtDueLine(currentYear, currentMonth + 1);

    // Get spending records for current month (after last reset)
    const monthlySpending = {};
    records.forEach(r => {
        if (r.type === 'spending' || r.type === 'provisional') {
            const recordDate = new Date(r.date);
            if (recordDate.getMonth() === currentMonth && recordDate.getFullYear() === currentYear) {
                // Find the budget limit for this category to check last reset date
                const limit = budgetLimits.find(l => l.category === r.category);
                const lastReset = limit?.lastResetDate ? new Date(limit.lastResetDate) : null;
                
                // Only count spending after last reset
                if (!lastReset || recordDate >= lastReset) {
                    // Handle combined transactions
                    if (r.formatType === 'combined' && r.combinedTransactions) {
                        r.combinedTransactions.forEach(ct => {
                            if (ct.type === 'spending') {
                                const amount = (parseFloat(ct.amount) || 0) * (parseInt(ct.quantity) || 1);
                                monthlySpending[ct.category] = (monthlySpending[ct.category] || 0) + amount;
                            }
                        });
                    } else {
                        const amount = r.type === 'provisional' ? getProvisionalHeld(r) : (parseFloat(r.amount) || 0);
                        if (amount > 0) {
                            monthlySpending[r.category] = (monthlySpending[r.category] || 0) + amount;
                        }
                    }
                }
            }
        }

    });
    // Update budget limits with current spending
    budgetLimits.forEach(limit => {
        limit.spent = monthlySpending[limit.category] || 0;
        limit.percentage = (limit.spent / limit.limit) * 100;
    });

    // Update KPI counts
    let nearCount = 0;
    let cappedCount = 0;

    budgetLimits.forEach(limit => {
        const threshold = limit.alertThreshold || 80;
        if (limit.percentage >= 100) {
            cappedCount++;
        } else if (limit.percentage >= threshold) {
            nearCount++;
        }
    });

    if (activeBudgetsEl) activeBudgetsEl.textContent = budgetLimits.length;
    if (nearLimitEl) nearLimitEl.textContent = nearCount;
    if (cappedEl) cappedEl.textContent = cappedCount;

    const budgetOutlookTotal = document.getElementById('budget-outlook-total');
    const budgetOutlookSpent = document.getElementById('budget-outlook-spent');
    if (budgetOutlookTotal) {
        const totalLimit = budgetLimits.reduce((total, limit) => total + (parseFloat(limit.limit) || 0), 0);
        budgetOutlookTotal.textContent = `$${formatCurrency(totalLimit)}`;
    }
    if (budgetOutlookSpent) {
        const totalSpent = budgetLimits.reduce((total, limit) => total + (parseFloat(limit.spent) || 0), 0);
        budgetOutlookSpent.textContent = `$${formatCurrency(totalSpent)}`;
    }

    // Render upcoming income section
    renderUpcomingIncome();

    // Render budget limits
    if (budgetLimits.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fas fa-bullseye"></i>
                <p>No budget limits set</p>
                <span>Add limits to track spending by category</span>
            </div>
        `;
        return;
    }

    container.innerHTML = '';

    // Sort by percentage (highest first)
    const sortedLimits = [...budgetLimits].sort((a, b) => b.percentage - a.percentage);

    // Show max 3 budget limits with "Show More" functionality
    const maxBudgetItems = 3;
    const budgetItemsToShow = sortedLimits.slice(0, maxBudgetItems);
    
    budgetItemsToShow.forEach(limit => {
        const threshold = limit.alertThreshold || 80;
        let status = 'safe';
        let statusClass = 'safe';
        let statusText = 'Safe';
        let statusIcon = 'fa-check-circle';

        if (limit.percentage >= 100) {
            status = 'capped';
            statusClass = 'capped';
            statusText = 'Capped';
            statusIcon = 'fa-ban';
        } else if (limit.percentage >= threshold) {
            status = 'near';
            statusClass = 'near';
            statusText = 'Near Limit';
            statusIcon = 'fa-exclamation-circle';
        }

        const item = document.createElement('div');
        item.className = `budget-limit-item ${status === 'near' ? 'near-limit' : ''} ${status === 'capped' ? 'capped' : ''}`;
        item.innerHTML = `
            <div class="budget-limit-header">
                <div class="budget-limit-info">
                    <span class="budget-limit-category">${limit.category}</span>
                    <span class="budget-status-badge ${statusClass}">
                        <i class="fas ${statusIcon}"></i> ${statusText}
                    </span>
                </div>
                <div class="budget-limit-actions">
                    <button class="btn-icon reset-budget-btn" data-id="${limit.id}" title="Reset Spent">
                        <i class="fas fa-redo"></i>
                    </button>
                    <button class="btn-icon edit-budget-btn" data-id="${limit.id}" title="Edit">
                        <i class="fas fa-pen"></i>
                    </button>
                    <button class="btn-icon delete-budget-btn" data-id="${limit.id}" title="Delete">
                        <i class="fas fa-trash"></i>
                    </button>
                </div>
            </div>
            <div class="budget-amount-display">
                <span class="spent ${statusClass}">$${formatCurrency(limit.spent)} spent</span>
                <span class="limit">of $${formatCurrency(limit.limit)}</span>
                <span class="budget-percentage ${statusClass}">${Math.round(limit.percentage)}%</span>
            </div>
            <div class="budget-progress-container">
                <div class="budget-progress-bar ${statusClass}" style="width: ${Math.min(limit.percentage, 100)}%"></div>
            </div>
        `;
        container.appendChild(item);
    });

    // Add "Show More" button if there are more budget limits
    if (sortedLimits.length > maxBudgetItems) {
        const showMoreBtn = document.createElement('button');
        showMoreBtn.className = 'btn btn-outline show-more-btn';
        showMoreBtn.textContent = `Show More (${sortedLimits.length - maxBudgetItems} more)`;
        showMoreBtn.style.width = '100%';
        showMoreBtn.style.marginTop = '0.75rem';
        
        // Store reference to dynamically added items
        const addedItems = [];
        
        showMoreBtn.onclick = () => {
            // Show all budget limits
            const remainingItems = sortedLimits.slice(maxBudgetItems);
            remainingItems.forEach(limit => {
                const threshold = limit.alertThreshold || 80;
                let status = 'safe';
                let statusClass = 'safe';
                let statusText = 'Safe';
                let statusIcon = 'fa-check-circle';

                if (limit.percentage >= 100) {
                    status = 'capped';
                    statusClass = 'capped';
                    statusText = 'Capped';
                    statusIcon = 'fa-ban';
                } else if (limit.percentage >= threshold) {
                    status = 'near';
                    statusClass = 'near';
                    statusText = 'Near Limit';
                    statusIcon = 'fa-exclamation-circle';
                }

                const item = document.createElement('div');
                item.className = `budget-limit-item ${status === 'near' ? 'near-limit' : ''} ${status === 'capped' ? 'capped' : ''}`;
                item.innerHTML = `
                    <div class="budget-limit-header">
                        <div class="budget-limit-info">
                            <span class="budget-limit-category">${limit.category}</span>
                            <span class="budget-status-badge ${statusClass}">
                                <i class="fas ${statusIcon}"></i> ${statusText}
                            </span>
                        </div>
                        <div class="budget-limit-actions">
                            <button class="btn-icon reset-budget-btn" data-id="${limit.id}" title="Reset Spent">
                                <i class="fas fa-redo"></i>
                            </button>
                            <button class="btn-icon edit-budget-btn" data-id="${limit.id}" title="Edit">
                                <i class="fas fa-pen"></i>
                            </button>
                            <button class="btn-icon delete-budget-btn" data-id="${limit.id}" title="Delete">
                                <i class="fas fa-trash"></i>
                            </button>
                        </div>
                    </div>
                    <div class="budget-amount-display">
                        <span class="spent ${statusClass}">$${formatCurrency(limit.spent)} spent</span>
                        <span class="limit">of $${formatCurrency(limit.limit)}</span>
                        <span class="budget-percentage ${statusClass}">${Math.round(limit.percentage)}%</span>
                    </div>
                    <div class="budget-progress-container">
                        <div class="budget-progress-bar ${statusClass}" style="width: ${Math.min(limit.percentage, 100)}%"></div>
                    </div>
                `;
                container.insertBefore(item, showMoreBtn);
                addedItems.push(item);
            });
            showMoreBtn.textContent = 'Show Less';
            showMoreBtn.onclick = () => {
                // Hide back to max items
                addedItems.forEach(item => {
                    container.removeChild(item);
                });
                addedItems.length = 0; // Clear the array
                showMoreBtn.textContent = `Show More (${sortedLimits.length - maxBudgetItems} more)`;
                showMoreBtn.onclick = arguments.callee;
            };
        };
        container.appendChild(showMoreBtn);
    }
}

function openBudgetLimitModal(limit = null) {
    const modalTitle = document.getElementById('budget-limit-modal-title');
    const categorySelect = document.getElementById('budget-limit-category');
    const amountInput = document.getElementById('budget-limit-amount');
    const thresholdInput = document.getElementById('budget-limit-threshold');
    const idInput = document.getElementById('budget-limit-id');

    // Populate categories (only spending categories) sorted by usage frequency
    const { categoryUsage } = getUsageMaps();
    const spendingCategories = categories.filter(c => c.type === 'spending').sort((a, b) => {
        const usageA = categoryUsage[a.name] || 0;
        const usageB = categoryUsage[b.name] || 0;
        if (usageB !== usageA) {
            return usageB - usageA;
        }
        return compareStringsAlphabetically(a.name, b.name);
    });
    categorySelect.innerHTML = '<option value="">Select a category</option>' +
        spendingCategories.map(c => {
            const isUsed = budgetLimits.some(l => l.category === c.name && (!limit || l.id !== limit.id));
            return `<option value="${c.name}" ${isUsed ? 'disabled' : ''}>${c.name}${isUsed ? ' (already has limit)' : ''}</option>`;
        }).join('');

    if (limit) {
        modalTitle.textContent = 'Edit Budget Limit';
        idInput.value = limit.id;
        categorySelect.value = limit.category;
        amountInput.value = limit.limit;
        thresholdInput.value = limit.alertThreshold || 80;
        categorySelect.disabled = true;
    } else {
        modalTitle.textContent = 'Add Budget Limit';
        idInput.value = '';
        categorySelect.value = '';
        amountInput.value = '';
        thresholdInput.value = 80;
        categorySelect.disabled = false;
    }

    budgetLimitModal.classList.add('active');
}

function closeBudgetLimitModal() {
    budgetLimitModal.classList.remove('active');
    budgetLimitForm.reset();
}

async function handleBudgetLimitSubmit(e) {
    e.preventDefault();

    const id = document.getElementById('budget-limit-id').value;
    const category = document.getElementById('budget-limit-category').value;
    const limit = parseFloat(document.getElementById('budget-limit-amount').value);
    const threshold = parseInt(document.getElementById('budget-limit-threshold').value);

    if (!category || !limit || limit <= 0) {
        showToast('Please fill in all fields with valid values', 'error');
        return;
    }

    const limitData = {
        category,
        limit,
        alertThreshold: threshold,
        spent: 0,
        createdAt: new Date().toISOString()
    };

    try {
        if (id) {
            // Edit existing
            limitData.id = parseInt(id);
            const existing = budgetLimits.find(l => l.id === parseInt(id));
            if (existing) {
                limitData.spent = existing.spent;
            }
            await updateRecord(STORE_BUDGET_LIMITS, limitData);
            showToast('Budget limit updated', 'success');
        } else {
            // Add new
            await add(STORE_BUDGET_LIMITS, limitData);
            showToast('Budget limit added', 'success');
        }

        closeBudgetLimitModal();
        await refreshData();
        renderBudget();
    } catch (error) {
        showToast('Error saving budget limit: ' + error.message, 'error');
    }
}

async function handleResetAllBudgets() {
    if (budgetLimits.length === 0) {
        showToast('No budget limits found to reset', 'warning');
        return;
    }
    if (await showConfirm('Reset spending for all budget limits? This will mark current spending as tracked from now.')) {
        const now = new Date().toISOString();
        for (const limit of budgetLimits) {
            limit.lastResetDate = now;
            await updateRecord(STORE_BUDGET_LIMITS, limit);
        }
        renderBudget();
        showToast('All spending amounts reset - tracking from now', 'success');
    }
}

// ========================================
// PLANNED WIDGET FUNCTIONS
// ========================================

async function renderUpcomingWidget() {
    const container = document.getElementById('upcoming-widget');
    if (!container) return;

    const listContainer = container.querySelector('.upcoming-list');
    if (!listContainer) return;

    let plannedEvents = [];
    try {
        [plannedEvents, plannerDebts, plannerRecords, plannerRecurringIncomeTemplates] = await Promise.all([
            getAll(STORE_PLANNED_EVENTS),
            getAll(STORE_DEBTS),
            getAll(STORE_RECORDS),
            getAll(STORE_RECURRING_INCOME)
        ]);
    } catch (error) {
        console.error('Failed to load planned events for widget:', error);
        listContainer.innerHTML = '<div class="upcoming-empty">Planned events could not be loaded</div>';
        return;
    }

    const { start: today, end: horizon } = plannerGetUpcomingWidgetRange();
    const upcoming = (typeof plannerGetUpcomingOccurrences === 'function'
        ? plannerGetUpcomingOccurrences(plannedEvents, today, horizon, true)
        : [])
        .sort((left, right) => left.date.localeCompare(right.date));
    plannerUpcomingOccurrences = upcoming;

    if (upcoming.length === 0) {
        listContainer.innerHTML = '<div class="upcoming-empty">No planned events</div>';
        return;
    }

    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);
    listContainer.innerHTML = '';
    const groups = new Map();
    upcoming.forEach((occurrence, index) => {
        if (!groups.has(occurrence.date)) groups.set(occurrence.date, []);
        groups.get(occurrence.date).push({ occurrence, index });
    });
    const getFlowType = event => plannerGetMainBalanceType(event) ||
        (event.type === 'income' || event.type === 'savings' ? 'income' : 'expense');

    const renderDayGroup = (date, items) => {
        const dateObj = parseDateLocal(date);
        const isToday = dateObj.toDateString() === today.toDateString();
        const isTomorrow = dateObj.toDateString() === tomorrow.toDateString();
        let dateLabel;
        if (isToday) {
            dateLabel = 'Today';
        } else if (isTomorrow) {
            dateLabel = '1 day left';
        } else {
            const daysLeft = Math.round((dateObj - today) / (1000 * 60 * 60 * 24));
            dateLabel = `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
        }

        const pending = items.filter(({ occurrence }) =>
            !plannerGetCompletion(occurrence.event, date) && !occurrence.isSkipped);
        const done = items.filter(({ occurrence }) =>
            Boolean(plannerGetCompletion(occurrence.event, date) || occurrence.isSkipped));
        const incomeTotal = items.reduce((total, { occurrence }) => {
            return getFlowType(occurrence.event) === 'income'
                ? total + (Number(occurrence.event.amount) || 0)
                : total;
        }, 0);
        const expenseTotal = items.reduce((total, { occurrence }) => {
            return getFlowType(occurrence.event) === 'expense'
                ? total + (Number(occurrence.event.amount) || 0)
                : total;
        }, 0);
        const totalsLabel = [
            incomeTotal
                ? `<span class="currency-sign positive" data-privacy-value>+$${formatCurrency(incomeTotal)}</span>`
                : '',
            expenseTotal
                ? `<span class="currency-sign negative" data-privacy-value>−$${formatCurrency(expenseTotal)}</span>`
                : ''
        ].filter(Boolean).join('');
        const group = document.createElement('section');
        group.className = `upcoming-day-group${pending.length ? '' : ' upcoming-day-group-done'}`;
        group.innerHTML = `
          <header class="upcoming-day-header">
            <div class="upcoming-day-heading">
              <strong>${dateLabel}</strong>
              <span>${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}</span>
              <small>${items.length} ${items.length === 1 ? 'transaction' : 'transactions'}</small>
            </div>
            <div class="upcoming-day-totals">${totalsLabel}</div>
          </header>
          <div class="upcoming-day-events"></div>
        `;
        const eventList = group.querySelector('.upcoming-day-events');
        const appendOccurrence = ({ occurrence, index }) => {
            const { event } = occurrence;
            const isCompleted = Boolean(plannerGetCompletion(event, date));
            const isSkipped = Boolean(occurrence.isSkipped);
            const isDone = isCompleted || isSkipped;
            const isExpectedIncome = Boolean(event.isExpectedIncomeProjection);
            const isIncome = getFlowType(event) === 'income';
            const amountLabel = `<span class="currency-sign ${isIncome ? 'positive' : 'negative'}" data-privacy-value>${isIncome ? '+' : '−'}$${formatCurrency(Number(event.amount) || 0)}</span>`;
            const itemLabel = event.title || event.category ||
                (event.type === 'income' ? 'Income' : 'Spending');
            const item = document.createElement('div');
            item.className = `upcoming-item${isDone ? ' upcoming-item-done' : ''}`;
            item.innerHTML = `
              <div class="upcoming-item-content">
                <span class="upcoming-title"></span>
                <span class="upcoming-amount">${amountLabel}</span>
              </div>
              <span class="upcoming-actions">
                ${isExpectedIncome
                    ? '<span class="upcoming-status">Expected</span>'
                    : isDone
                    ? `<span class="upcoming-status">${isSkipped ? 'Skipped' : 'Confirmed'}</span>
                       <button type="button" class="btn btn-outline upcoming-action-undo" data-planned-action="undo" data-occurrence-index="${index}" data-date="${date}" aria-label="Undo ${plannerEscape(itemLabel)}">
                         <i class="fas fa-undo" aria-hidden="true"></i><span class="upcoming-action-label">Undo</span>
                       </button>`
                    : `<button type="button" class="btn btn-primary upcoming-action-mark" data-planned-action="confirm" data-date="${date}" aria-label="Review planned transactions for ${date}">
                         <i class="fas fa-check" aria-hidden="true"></i><span class="upcoming-action-label">Review</span>
                       </button>
                       <button type="button" class="btn btn-outline upcoming-action-skip" data-planned-action="skip" data-occurrence-index="${index}" data-date="${date}" aria-label="Skip ${plannerEscape(itemLabel)}">
                         <i class="fas fa-forward" aria-hidden="true"></i><span class="upcoming-action-label">Skip</span>
                       </button>`}
              </span>
            `;
            const title = item.querySelector('.upcoming-title');
            title.textContent = itemLabel;
            title.title = itemLabel;
            eventList.appendChild(item);
        };
        pending.forEach(appendOccurrence);
        if (pending.length && done.length) {
            const divider = document.createElement('div');
            divider.className = 'upcoming-group-done-divider';
            divider.innerHTML = '<span>Done</span>';
            eventList.appendChild(divider);
        }
        done.forEach(appendOccurrence);
        return group;
    };

    const upcomingGroups = [];
    const doneGroups = [];
    groups.forEach((items, date) => {
        if (items.some(({ occurrence }) =>
            !plannerGetCompletion(occurrence.event, date) && !occurrence.isSkipped)) {
            upcomingGroups.push([date, items]);
        } else {
            doneGroups.push([date, items]);
        }
    });
    upcomingGroups.forEach(([date, items]) => listContainer.appendChild(renderDayGroup(date, items)));
    if (doneGroups.length) {
        const divider = document.createElement('div');
        divider.className = 'upcoming-completed-divider';
        divider.setAttribute('aria-label', 'Completed and skipped transactions');
        divider.innerHTML = '<span>Done</span>';
        listContainer.appendChild(divider);
        doneGroups.forEach(([date, items]) => listContainer.appendChild(renderDayGroup(date, items)));
    }
}

function renderMonthCountdown() {
    const now = new Date();
    const firstOfNextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const daysUntilFirstOfMonth = Math.round((firstOfNextMonth - today) / (1000 * 60 * 60 * 24));

    // Update DOM element
    const firstOfMonthElement = document.getElementById('first-of-month-countdown');

    if (firstOfMonthElement) {
        firstOfMonthElement.textContent = `${daysUntilFirstOfMonth} ${daysUntilFirstOfMonth === 1 ? 'day' : 'days'}`;
    }
}

function getBudgetCalendarMonthParts() {
    if (!budgetCalendarSelectedMonth) {
        const today = new Date();
        budgetCalendarSelectedMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
    }
    const [year, month] = budgetCalendarSelectedMonth.split('-').map(Number);
    return { year, month };
}

function budgetCalendarDateKey(value, record) {
    if (typeof value !== 'string') {
        console.warn('Budget calendar skipped an item with a missing or invalid date:', record);
        return null;
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) {
        console.warn('Budget calendar skipped an item with a missing or invalid date:', record);
        return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
        console.warn('Budget calendar skipped an item with a missing or invalid date:', record);
        return null;
    }
    return value;
}

function budgetCalendarDateIsInMonth(dateKey, year, month) {
    if (!dateKey) return false;
    const [dateYear, dateMonth] = dateKey.split('-').map(Number);
    return dateYear === year && dateMonth === month;
}

function buildBudgetCalendarItems(year, month) {
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const lastDay = new Date(year, month, 0).getDate();
    const receivedOccurrences = new Map();
    const items = [];

    records.forEach(record => {
        if (record.type !== 'income' || record.isProjected || !record.fromRecurringTemplate) return;
        const dateKey = budgetCalendarDateKey(record.expectedDate || record.date, record);
        if (!budgetCalendarDateIsInMonth(dateKey, year, month)) return;
        const templateId = parseInt(record.fromRecurringTemplate, 10);
        if (Number.isNaN(templateId)) return;
        receivedOccurrences.set(`${templateId}:${dateKey}`, record);
    });

    recurringIncomeTemplates.forEach(template => {
        const dayOfMonth = Number(template.dayOfMonth);
        if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
            console.warn('Budget calendar skipped a recurring income with an invalid day:', template);
            return;
        }
        if (Array.isArray(template.ignoredOccurrences) && template.ignoredOccurrences.includes(monthKey)) return;

        const date = new Date(year, month - 1, Math.min(dayOfMonth, lastDay));
        const dateKey = formatDateLocal(date);
        const receivedRecord = receivedOccurrences.get(`${parseInt(template.id, 10)}:${dateKey}`);
        items.push({
            id: template.id,
            date: dateKey,
            name: template.source || template.category || 'Recurring income',
            source: template.source || '',
            category: template.category || '',
            person: template.person || '',
            amount: parseFloat(template.amount) || 0,
            receivedAmount: receivedRecord ? parseFloat(receivedRecord.amount) || 0 : null,
            type: 'income',
            frequency: 'monthly',
            recurrence: 'Monthly',
            status: receivedRecord ? 'received' : 'pending',
            isRecurring: true,
            isProjected: true,
            canReceive: !receivedRecord,
            receivedRecordId: receivedRecord ? receivedRecord.id : null
        });
    });

    const todayKey = formatDateLocal(new Date());
    records.forEach(record => {
        if (record.skipped) return;
        if (record.type === 'account_receivable') {
            const dateKey = budgetCalendarDateKey(record.date, record);
            if (!budgetCalendarDateIsInMonth(dateKey, year, month)) return;
            items.push({
                id: record.id,
                date: dateKey,
                name: record.item || record.person || record.category || 'Receivable',
                source: record.person || record.item || '',
                category: record.category || '',
                amount: parseFloat(record.amount) || 0,
                type: 'account_receivable',
                frequency: 'once',
                recurrence: 'One time',
                status: record.collected ? 'received' : 'pending',
                isRecurring: false,
                canReceive: !record.collected,
                receivedRecordId: null
            });
            return;
        }
        if (record.type !== 'income' || record.fromRecurringTemplate) return;

        if (record.isProjected) {
            const dateKey = budgetCalendarDateKey(record.date, record);
            if (!budgetCalendarDateIsInMonth(dateKey, year, month)) return;
            items.push({
                id: record.id,
                date: dateKey,
                name: record.projectedSource || record.item || record.category || 'Expected income',
                source: record.projectedSource || record.item || '',
                category: record.category || '',
                person: record.person || '',
                amount: parseFloat(record.amount) || 0,
                type: 'income',
                frequency: 'once',
                recurrence: 'One time',
                status: 'pending',
                isRecurring: false,
                isProjected: true,
                canReceive: true,
                receivedRecordId: null
            });
            return;
        }

        if (record.expectedDate) {
            const dateKey = budgetCalendarDateKey(record.expectedDate, record);
            if (!budgetCalendarDateIsInMonth(dateKey, year, month)) return;
            items.push({
                id: record.id,
                date: dateKey,
                name: record.projectedSource || record.item || record.category || 'Expected income',
                source: record.projectedSource || record.item || '',
                category: record.category || '',
                person: record.person || '',
                amount: parseFloat(record.amount) || 0,
                receivedAmount: parseFloat(record.amount) || 0,
                type: 'income',
                frequency: 'once',
                recurrence: 'One time',
                status: 'received',
                isRecurring: false,
                isProjected: false,
                canReceive: false,
                receivedRecordId: record.id
            });
            return;
        }

        const dateKey = budgetCalendarDateKey(record.date, record);
        if (!dateKey || dateKey <= todayKey || !budgetCalendarDateIsInMonth(dateKey, year, month)) return;
        items.push({
            id: record.id,
            date: dateKey,
            name: record.projectedSource || record.item || record.category || 'Expected income',
            source: record.projectedSource || record.item || '',
            category: record.category || '',
            amount: parseFloat(record.amount) || 0,
            type: 'income',
            frequency: 'once',
            recurrence: 'One time',
            status: 'pending',
            isRecurring: false,
            isProjected: false,
            canReceive: false,
            receivedRecordId: null
        });
    });

    return items;
}

function buildBudgetCalendarOptions(year, month) {
    const items = buildBudgetCalendarItems(year, month);
    const expectedTotal = items
        .filter(item => item.type !== 'account_receivable')
        .reduce((total, item) => total + (parseFloat(item.amount) || 0), 0);
    const receivedTotal = items
        .filter(item => item.type !== 'account_receivable' && item.status === 'received')
        .reduce((total, item) => total + (parseFloat(item.receivedAmount ?? item.amount) || 0), 0);
    const remaining = expectedTotal - receivedTotal;
    const actions = [
        {
            id: 'receive',
            label: 'Received',
            icon: 'fa-check',
            tone: 'success',
            closeCardBeforeSelect: true,
            isVisible: item => item.status === 'pending' && item.canReceive,
            onSelect: item => item.type === 'account_receivable'
                ? collectAR(item.id)
                : collectIncome(item.id, item.isRecurring, item.date)
        },
        {
            id: 'edit',
            label: 'Edit',
            icon: 'fa-pen',
            tone: 'primary',
            closeCardBeforeSelect: true,
            isVisible: item => item.status === 'pending' && item.type !== 'account_receivable',
            onSelect: item => editUpcomingIncome(item.id, item.isRecurring)
        },
        {
            id: 'delete',
            label: 'Delete',
            icon: 'fa-trash',
            tone: 'danger',
            closeCardBeforeSelect: true,
            isVisible: item => item.status === 'pending',
            onSelect: item => deleteUpcomingIncome(item.id, item.isRecurring)
        },
        {
            id: 'undo',
            label: 'Undo',
            icon: 'fa-undo',
            tone: 'warning',
            closeCardBeforeSelect: true,
            isVisible: item => item.status === 'received' && item.receivedRecordId != null,
            onSelect: item => undoRecurringIncome(item.receivedRecordId)
        }
    ];

    return {
        year,
        month,
        items,
        todayBorderProgress: true,
        colorRules: { income: 'budget', account_receivable: 'budget', default: 'budget' },
        actions,
        formatCurrency,
        summary: [
            { label: 'Total expected', value: `$${formatCurrency(expectedTotal)}`, amount: true },
            { label: 'Received', value: `$${formatCurrency(receivedTotal)}`, amount: true },
            { label: 'Remaining', value: `${remaining < 0 ? '−' : ''}$${formatCurrency(Math.abs(remaining))}`, amount: true }
        ],
        legend: [
            { tone: 'budget', label: 'Expected income / receivable' },
            { tone: 'budget', icon: 'fa-check', label: 'Received' },
            { tone: 'budget', icon: 'fa-triangle-exclamation', label: 'Overdue' }
        ],
        emptyMessage: 'No expected income or receivables this month.',
        onMonthChange: ({ year: nextYear, month: nextMonth }) => {
            budgetCalendarSelectedMonth = `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
            return buildBudgetCalendarOptions(nextYear, nextMonth);
        },
        afterAction: () => buildBudgetCalendarOptions(year, month),
        onError: error => showToast(`Could not update the calendar: ${error.message}`, 'error')
    };
}

function renderUpcomingIncome() {
    const container = document.getElementById('upcoming-income-list');
    if (!container) return;
    if (!window.MonthlyCalendar) throw new Error('The shared monthly calendar module is unavailable.');

    const { year, month } = getBudgetCalendarMonthParts();
    window.MonthlyCalendar.render(container, buildBudgetCalendarOptions(year, month));
}

// ========================================
// UPCOMING INCOME MODAL FUNCTIONS
// ========================================

function openUpcomingIncomeModal() {
    if (!upcomingIncomeModal) return;

    // Reset form
    upcomingIncomeForm.reset();

    // Remove any edit ID fields
    const regularEditIdField = document.getElementById('upcoming-income-edit-id');
    if (regularEditIdField) regularEditIdField.remove();
    const recurringEditIdField = document.getElementById('upcoming-income-recurring-edit-id');
    if (recurringEditIdField) recurringEditIdField.remove();

    // Reset modal title
    upcomingIncomeModal.querySelector('h2').textContent = 'Add Expected Income';

    // Set default day of month (e.g., today's day + 1, or 1 if end of month)
    const today = new Date();
    const defaultDay = Math.min(today.getDate() + 1, 28);
    upcomingIncomeDateInput.value = defaultDay;

    // Auto-check recurring since all expected incomes are day-of-month based
    if (upcomingIncomeRecurringCheckbox) {
        upcomingIncomeRecurringCheckbox.checked = true;
        const wrapper = upcomingIncomeRecurringCheckbox.closest('.recurring-checkbox-wrapper');
        if (wrapper) wrapper.classList.add('active');
    }

    // Populate category dropdown with income categories
    const incomeCategories = categories.filter(c => c.type === 'income');
    upcomingIncomeCategorySelect.innerHTML = '<option value="">Select Category</option>' +
        incomeCategories.map(c => `<option value="${c.name}">${c.name}</option>`).join('');
    populateUpcomingIncomePeople();

    upcomingIncomeModal.classList.add('active');
}

function populateUpcomingIncomePeople(selectedPerson = '') {
    if (!upcomingIncomePersonSelect) return;
    upcomingIncomePersonSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select Person (Optional)';
    upcomingIncomePersonSelect.appendChild(placeholder);
    (Array.isArray(people) ? people : [])
        .slice()
        .sort((left, right) => compareStringsAlphabetically(left.name, right.name))
        .forEach(person => {
            const option = document.createElement('option');
            option.value = person.name;
            option.textContent = person.name;
            upcomingIncomePersonSelect.appendChild(option);
        });
    upcomingIncomePersonSelect.value = selectedPerson;
}

function closeUpcomingIncomeModal() {
    if (upcomingIncomeModal) upcomingIncomeModal.classList.remove('active');
}

async function handleUpcomingIncomeSubmit(e) {
    e.preventDefault();

    let source = upcomingIncomeSourceInput.value.trim();
    const dayOfMonth = parseInt(upcomingIncomeDateInput.value);
    const amount = parseFloat(upcomingIncomeAmountInput.value);
    const category = upcomingIncomeCategorySelect.value;
    const person = upcomingIncomePersonSelect?.value || '';
    const notes = upcomingIncomeNotesInput.value.trim();
    const isRecurring = upcomingIncomeRecurringCheckbox?.checked || false;
    const id = document.getElementById('upcoming-income-edit-id')?.value;
    const isRecurringEditId = document.getElementById('upcoming-income-recurring-edit-id')?.value;

    // Use category as source if source is empty
    if (!source && category) {
        source = category;
    }

    if (!dayOfMonth || dayOfMonth < 1 || dayOfMonth > 31) {
        showToast('Please enter a valid day of month (1-31)', 'error');
        return;
    }

    if (isNaN(amount) || amount <= 0) {
        showToast('Please enter a valid amount greater than 0', 'error');
        return;
    }

    if (!category || category === "") {
        showToast('Please select a category', 'error');
        return;
    }

    try {
        if (isRecurring) {
            // Save as recurring income template
            const existingTemplate = isRecurringEditId
                ? recurringIncomeTemplates.find(template => String(template.id) === String(parseInt(isRecurringEditId)))
                : null;
            const templateData = {
                ...(existingTemplate || {}),
                source: source,
                dayOfMonth: dayOfMonth,
                amount: amount,
                category: category,
                person: person,
                notes: notes,
                createdAt: new Date().toISOString()
            };

            if (isRecurringEditId) {
                templateData.id = parseInt(isRecurringEditId);
                await updateRecord(STORE_RECURRING_INCOME, templateData);
                showToast('Recurring income updated successfully', 'success');
            } else {
                await add(STORE_RECURRING_INCOME, templateData);
                showToast('Recurring income added - will appear every month on day ' + dayOfMonth, 'success');
            }
        } else {
            // Save as one-time expected income record with a future date based on dayOfMonth
            const now = new Date();
            const buildTargetDate = (year, month) =>
                new Date(year, month, Math.min(dayOfMonth, new Date(year, month + 1, 0).getDate()));
            let targetDate = buildTargetDate(now.getFullYear(), now.getMonth());
            // If that day has already passed this month, schedule for next month
            if (targetDate <= now) {
                targetDate = buildTargetDate(now.getFullYear(), now.getMonth() + 1);
            }
            const dateStr = formatDateLocal(targetDate);

            const data = {
                formatType: 'single',
                type: 'income',
                date: dateStr,
                timestamp: Date.now(),
                item: source,
                category: category,
                person: person,
                amount: amount,
                quantity: '1',
                notes: notes ? `Expected Income: ${source}. ${notes}` : `Expected Income: ${source}`,
                isProjected: true,
                projectedSource: source
            };

            if (id) {
                data.id = parseInt(id);
                await updateRecord(STORE_RECORDS, data);
                showToast('Expected income updated successfully', 'success');
            } else {
                await add(STORE_RECORDS, data);
                showToast('Expected income added successfully', 'success');
            }
        }
        closeUpcomingIncomeModal();
        await refreshData();
        renderBudget();
        if (typeof renderPlanner === 'function') await renderPlanner();
    } catch (error) {
        console.error('Error saving upcoming income:', error);
        showToast('Error saving expected income: ' + error.message, 'error');
    }
}

function editUpcomingIncome(id, isRecurring = false) {
    if (isRecurring) {
        // Edit recurring template - extract numeric ID from possible "1_next" format
        const numericId = parseInt(id);
        const template = recurringIncomeTemplates.find(t => t.id === numericId);
        if (!template) return;

        // Populate form with template data
        upcomingIncomeSourceInput.value = template.source || '';
        // Set day of month directly
        upcomingIncomeDateInput.value = template.dayOfMonth;
        upcomingIncomeAmountInput.value = template.amount;
        upcomingIncomeNotesInput.value = template.notes || '';
        populateUpcomingIncomePeople(template.person || '');

        // Check the recurring checkbox
        if (upcomingIncomeRecurringCheckbox) {
            upcomingIncomeRecurringCheckbox.checked = true;
        }

        // Populate category dropdown
        const incomeCategories = categories.filter(c => c.type === 'income');
        upcomingIncomeCategorySelect.innerHTML = '<option value="">Select Category</option>' +
            incomeCategories.map(c => `<option value="${c.name}" ${c.name === template.category ? 'selected' : ''}>${c.name}</option>`).join('');

        // Add hidden field for recurring edit mode
        let recurringEditIdField = document.getElementById('upcoming-income-recurring-edit-id');
        if (!recurringEditIdField) {
            recurringEditIdField = document.createElement('input');
            recurringEditIdField.type = 'hidden';
            recurringEditIdField.id = 'upcoming-income-recurring-edit-id';
            upcomingIncomeForm.appendChild(recurringEditIdField);
        }
        recurringEditIdField.value = id;

        // Remove regular edit id field if exists
        const regularEditIdField = document.getElementById('upcoming-income-edit-id');
        if (regularEditIdField) regularEditIdField.remove();

        // Update modal title
        upcomingIncomeModal.querySelector('h2').textContent = 'Edit Recurring Income';
        upcomingIncomeModal.classList.add('active');
    } else {
        // Edit regular expected income record
        const record = records.find(r => r.id === id);
        if (!record) return;

        // Populate form with existing data
        upcomingIncomeSourceInput.value = record.projectedSource || '';
        // Extract day of month from the date string
        const recordDate = new Date(record.date);
        upcomingIncomeDateInput.value = recordDate.getDate();
        upcomingIncomeAmountInput.value = record.amount;
        upcomingIncomeNotesInput.value = record.notes?.replace(`Expected Income: ${record.projectedSource}. `, '')?.replace(`Expected Income: ${record.projectedSource}`, '') || '';
        populateUpcomingIncomePeople(record.person || '');

        // Uncheck the recurring checkbox
        if (upcomingIncomeRecurringCheckbox) {
            upcomingIncomeRecurringCheckbox.checked = false;
        }

        // Populate category dropdown
        const incomeCategories = categories.filter(c => c.type === 'income');
        upcomingIncomeCategorySelect.innerHTML = '<option value="">Select Category</option>' +
            incomeCategories.map(c => `<option value="${c.name}" ${c.name === record.category ? 'selected' : ''}>${c.name}</option>`).join('');

        // Add hidden field for edit mode
        let editIdField = document.getElementById('upcoming-income-edit-id');
        if (!editIdField) {
            editIdField = document.createElement('input');
            editIdField.type = 'hidden';
            editIdField.id = 'upcoming-income-edit-id';
            upcomingIncomeForm.appendChild(editIdField);
        }
        editIdField.value = id;

        // Remove recurring edit id field if exists
        const recurringEditIdField = document.getElementById('upcoming-income-recurring-edit-id');
        if (recurringEditIdField) recurringEditIdField.remove();

        // Update modal title
        upcomingIncomeModal.querySelector('h2').textContent = 'Edit Expected Income';
        upcomingIncomeModal.classList.add('active');
    }
}

async function deleteUpcomingIncome(id, isRecurring = false) {
    const confirmMessage = isRecurring
        ? 'Delete this recurring income? It will no longer appear in future months.'
        : 'Delete this expected income?';

    if (await showConfirm(confirmMessage)) {
        try {
            if (isRecurring) {
                // Extract numeric ID from possible "1_next" format
                const numericId = parseInt(id);
                await remove(STORE_RECURRING_INCOME, numericId);
                showToast('Recurring income deleted', 'success');
            } else {
                await remove(STORE_RECORDS, id);
                showToast('Expected income deleted', 'success');
            }
            await refreshData();
            renderBudget();
            if (typeof renderPlanner === 'function') await renderPlanner();
        } catch (error) {
            console.error('Error deleting upcoming income:', error);
            showToast('Error deleting expected income: ' + error.message, 'error');
        }
    }
}

function showUpcomingIncomeDetails(id, isRecurring = false) {
    let record, template, dateObj, dateStr, source, category, amount, notes;

    if (isRecurring) {
        // Find the recurring template
        template = recurringIncomeTemplates.find(t => t.id === id);
        if (!template) return;
        source = template.source;
        category = template.category;
        amount = template.amount;
        notes = template.notes;
        // Use current month occurrence date for display
        const now = new Date();
        dateObj = new Date(now.getFullYear(), now.getMonth(), template.dayOfMonth);
        dateStr = `Day ${template.dayOfMonth} of every month`;
    } else {
        record = records.find(r => r.id === id);
        if (!record) return;
        source = record.projectedSource;
        category = record.category;
        amount = record.amount;
        notes = record.notes;
        dateObj = new Date(record.date);
        dateStr = dateObj.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
    }

    const isAR = !isRecurring && record?.type === 'account_receivable';
    const isProjected = !isRecurring && record?.isProjected;
    const hasSeparateExpectedDate = !isRecurring && record?.type === 'income' &&
        record.expectedDate && record.expectedDate !== record.date;

    // Create floating popup
    let popup = document.getElementById('upcoming-income-details-popup');
    if (popup) popup.remove();

    const title = isAR ? 'AR' : (isRecurring ? 'Recurring Income' : (isProjected ? 'Expected Income' : (hasSeparateExpectedDate ? 'Income Received Early' : 'Upcoming Income')));
    const recurringInfo = isRecurring ? `
                <div class="detail-row">
                    <span class="detail-label">Recurring</span>
                    <span class="detail-value">Monthly on day ${template.dayOfMonth}</span>
                </div>
                ` : '';

    popup = document.createElement('div');
    popup.id = 'upcoming-income-details-popup';
    popup.className = 'upcoming-income-popup';
    popup.innerHTML = `
        <div class="popup-content">
            <div class="popup-header">
                <h3>${title}</h3>
                <button class="btn-icon close-popup" onclick="document.getElementById('upcoming-income-details-popup').remove()">
                    <i class="fas fa-times"></i>
                </button>
            </div>
            <div class="popup-body">
                <div class="detail-row">
                    <span class="detail-label">Source</span>
                    <span class="detail-value">${source || category}</span>
                </div>
                ${hasSeparateExpectedDate ? `
                    <div class="detail-row">
                        <span class="detail-label">Received</span>
                        <span class="detail-value">${dateStr}</span>
                    </div>
                    <div class="detail-row">
                        <span class="detail-label">Expected for</span>
                        <span class="detail-value">${parseDateLocal(record.expectedDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
                    </div>
                ` : `
                    <div class="detail-row">
                        <span class="detail-label">Date</span>
                        <span class="detail-value">${dateStr}</span>
                    </div>
                `}
                <div class="detail-row">
                    <span class="detail-label">Amount</span>
                    <span class="detail-value income-amount">+$${formatCurrency(parseFloat(amount) || 0)}</span>
                </div>
                ${category ? `
                <div class="detail-row">
                    <span class="detail-label">Category</span>
                    <span class="detail-value">${category}</span>
                </div>
                ` : ''}
                ${notes ? `
                <div class="detail-row">
                    <span class="detail-label">Notes</span>
                    <span class="detail-value notes-text">${notes}</span>
                </div>
                ` : ''}
                ${isAR ? `
                <div class="detail-row">
                    <span class="detail-label">Status</span>
                    <span class="detail-value ${record.collected ? 'collected' : 'pending'}">${record.collected ? 'Collected' : 'Pending'}</span>
                </div>
                ` : ''}
                ${recurringInfo}
            </div>
        </div>
    `;

    document.body.appendChild(popup);

    // Close on click outside
    setTimeout(() => {
        document.addEventListener('click', function closePopup(e) {
            if (!popup.contains(e.target)) {
                popup.remove();
                document.removeEventListener('click', closePopup);
            }
        });
    }, 100);
}

// Function to collect/mark income as received (creates actual income record)
async function collectIncome(id, isRecurring = false, occurrenceDate) {
    let source, amount, category, person, notes, templateId;

    if (isRecurring) {
        // Extract numeric ID from possible "1_next" format
        const numericId = parseInt(id);
        const template = recurringIncomeTemplates.find(t => t.id === numericId);
        if (!template) return;
        source = template.source;
        amount = parseFloat(template.amount) || 0;
        category = template.category;
        person = template.person || '';
        notes = template.notes;
        templateId = numericId;
    } else {
        const record = records.find(r => r.id === id || r.id === parseInt(id));
        if (!record) return;
        source = record.projectedSource || record.item || record.category;
        amount = parseFloat(record.amount) || 0;
        category = record.category;
        person = record.person || '';
        notes = record.notes;
        templateId = null;
    }

    showIncomeCollectionCard({
        id,
        isRecurring,
        source,
        amount,
        category,
        person,
        notes,
        templateId,
        occurrenceDate
    });
}

function showIncomeCollectionCard(data) {
    currentIncomeCollection = data;

    // Update UI
    document.getElementById('income-expected-amount').textContent = `+$${formatCurrency(data.amount)}`;
    document.getElementById('income-collection-source').textContent = data.source;
    
    const receivedInput = document.getElementById('income-received-amount');
    receivedInput.value = '';
    receivedInput.placeholder = `Enter amount (expected $${data.amount.toFixed(2)})`;
    
    const sameAmountBtn = document.getElementById('income-receive-same-btn');
    if (sameAmountBtn) {
        sameAmountBtn.innerHTML = `<i class="fas fa-check"></i> Same Amount ($${formatCurrency(data.amount)})`;
    }

    // Show card and overlay
    const card = document.getElementById('income-collection-card');
    const overlay = document.getElementById('income-collection-overlay');
    card?.classList.add('active');
    overlay?.classList.add('active');

    // Focus input
    setTimeout(() => {
        receivedInput?.focus();
    }, 100);
}

function hideIncomeCollectionCard() {
    const card = document.getElementById('income-collection-card');
    const overlay = document.getElementById('income-collection-overlay');
    card?.classList.remove('active');
    overlay?.classList.remove('active');
    currentIncomeCollection = null;
}

async function processIncomeCollection() {
    if (!currentIncomeCollection) return;

    const receivedInput = document.getElementById('income-received-amount');
    const receivedAmount = parseFloat(receivedInput.value);

    if (isNaN(receivedAmount) || receivedAmount <= 0) {
        showToast('Please enter a valid amount', 'error');
        return;
    }

    const { id, isRecurring, source, amount, category, person, notes, templateId, occurrenceDate } = currentIncomeCollection;
    const todayDate = formatDateLocal(new Date());
    const expectedDate = occurrenceDate || todayDate;

    try {
        if (isRecurring) {
            // Create an actual income record from template
            const incomeRecord = {
                formatType: 'single',
                type: 'income',
                date: todayDate,
                expectedDate,
                timestamp: Date.now(),
                item: '',
                category: category,
                person,
                amount: receivedAmount,
                quantity: '1',
                notes: notes ? `Received recurring income: ${source}. ${notes}` : `Received recurring income: ${source}`,
                isProjected: false,
                projectedSource: source,
                fromRecurringTemplate: templateId
            };

            await add(STORE_RECORDS, incomeRecord);
            
            // If amount changed, add a note about it
            if (Math.abs(receivedAmount - amount) > 0.01) {
                showToast(`Income recorded: $${receivedAmount.toFixed(2)} (Expected $${amount.toFixed(2)})`, 'success');
            } else {
                showToast('Income recorded successfully', 'success');
            }
        } else {
            // Convert regular projected record to actual
            const record = records.find(r => r.id === id);
            if (record) {
                const originalAmount = parseFloat(record.amount) || 0;
                const scheduledDate = occurrenceDate || record.expectedDate || record.date;
                record.amount = receivedAmount;
                record.isProjected = false;
                record.date = todayDate;
                record.expectedDate = scheduledDate;
                record.timestamp = Date.now();
                
                // Add note if amount changed
                if (Math.abs(receivedAmount - originalAmount) > 0.01) {
                    const changeNote = `[Actual amount received: $${receivedAmount.toFixed(2)}, Expected: $${originalAmount.toFixed(2)}]`;
                    record.notes = record.notes ? `${record.notes}\n${changeNote}` : changeNote;
                }

                await updateRecord(STORE_RECORDS, record);
                showToast('Income recorded successfully', 'success');
            }
        }

        hideIncomeCollectionCard();
        await refreshData();
        renderBudget();
    } catch (error) {
        console.error('Error processing income collection:', error);
        showToast('Error recording income: ' + error.message, 'error');
    }
}

async function skipUpcomingIncome(id, isRecurring = false, occurrenceDate) {
    try {
        if (isRecurring) {
            const numericId = parseInt(id);
            const template = recurringIncomeTemplates.find(t => t.id === numericId);
            if (!template) return;
            const date = occurrenceDate ? new Date(occurrenceDate) : new Date();
            const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
            if (!template.ignoredOccurrences) template.ignoredOccurrences = [];
            if (!template.ignoredOccurrences.includes(monthKey)) {
                template.ignoredOccurrences.push(monthKey);
                await updateRecord(STORE_RECURRING_INCOME, template);
            }
        } else {
            const record = records.find(r => r.id === id || r.id === parseInt(id));
            if (!record) return;
            record.skipped = true;
            await updateRecord(STORE_RECORDS, record);
        }

        showToast('Upcoming income skipped', 'success');
        await refreshData();
        renderBudget();
    } catch (error) {
        console.error('Error skipping upcoming income:', error);
        showToast('Error skipping upcoming income: ' + error.message, 'error');
    }
}

// Function to undo a received recurring income (deletes the recorded income record)
async function undoRecurringIncome(recordId) {
    if (await showConfirm('Undo this received income? The recorded income transaction will be deleted.')) {
        try {
            await remove(STORE_RECORDS, recordId);
            showToast('Income record removed', 'success');
            await refreshData();
            renderBudget();
            // Also re-render dashboard if visible
            if (document.getElementById('dashboard')?.classList.contains('active')) {
                renderDashboard();
            }
        } catch (error) {
            console.error('Error undoing recurring income:', error);
            showToast('Error undoing income: ' + error.message, 'error');
        }
    }
}
