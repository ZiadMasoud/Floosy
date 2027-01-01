(function () {
    const FIRST_WEEKDAY = 6;
    const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
    const instances = new WeakMap();
    let activeCardState = null;

    function buildMonthGrid(year, month, firstWeekday = FIRST_WEEKDAY) {
        if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
            throw new RangeError('A valid year and one-based month are required.');
        }
        if (!Number.isInteger(firstWeekday) || firstWeekday < 0 || firstWeekday > 6) {
            throw new RangeError('firstWeekday must be an integer from 0 (Sunday) to 6 (Saturday).');
        }

        const firstDate = new Date(year, month - 1, 1);
        const dayCount = new Date(year, month, 0).getDate();
        const leadingCells = (firstDate.getDay() - firstWeekday + 7) % 7;
        const cells = Array.from({ length: leadingCells }, () => ({
            day: null,
            date: null,
            weekday: null,
            isEmpty: true
        }));

        for (let day = 1; day <= dayCount; day++) {
            const date = new Date(year, month - 1, day);
            cells.push({
                day,
                date,
                weekday: date.getDay(),
                isEmpty: false
            });
        }
        return cells;
    }

    function localDateKey(date) {
        return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }

    function parseDateKey(value) {
        if (value instanceof Date) {
            return Number.isNaN(value.getTime()) ? null : localDateKey(value);
        }
        if (typeof value !== 'string') return null;

        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
        if (!match) return null;
        const year = Number(match[1]);
        const month = Number(match[2]);
        const day = Number(match[3]);
        const date = new Date(year, month - 1, day);
        if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
            return null;
        }
        return value;
    }

    function dateFromKey(key) {
        const [year, month, day] = key.split('-').map(Number);
        return new Date(year, month - 1, day);
    }

    function makeElement(tag, className, text) {
        const element = document.createElement(tag);
        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;
        return element;
    }

    function getToneClass(tone) {
        return ['budget', 'income', 'expense', 'split'].includes(tone) ? `monthly-calendar__day--${tone}` : '';
    }

    function getItemTones(items, colorRules, date) {
        const tones = typeof colorRules === 'function'
            ? colorRules(items, date)
            : items.map(item => colorRules?.[item.type] || colorRules?.default).filter(Boolean);
        return [...new Set((Array.isArray(tones) ? tones : [tones]).filter(Boolean))];
    }

    function getItemStatus(item, date, statusesEnabled) {
        // if (!statusesEnabled) return '';
        if (!statusesEnabled && !item.isDebtProjection) return '';
        const status = ['pending', 'received', 'overdue'].includes(item.status) ? item.status : 'pending';
        if (status === 'pending') {
            const today = new Date();
            today.setHours(0, 0, 0, 0);
            const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
            if (itemDate < today) return 'overdue';
        }
        return status;
    }

    function getUrgentStatus(items, date, statusesEnabled) {
        if (!statusesEnabled) return '';
        const rank = { received: 1, pending: 2, overdue: 3 };
        return items.map(item => getItemStatus(item, date, statusesEnabled))
            .sort((left, right) => (rank[right] || 0) - (rank[left] || 0))[0] || '';
    }

    function hasPendingItems(items, date, statusesEnabled) {
        return statusesEnabled && items.some(item => getItemStatus(item, date, statusesEnabled) === 'pending');
    }

    function getTodayBorderColor(now) {
        const minutesElapsed = now.getHours() * 60 + now.getMinutes();
        const hue = 140 * (1 - minutesElapsed / 1440);
        return `hsl(${hue} 100% 26%)`;
    }

    function updateTodayBorder(state, button, now) {
        const dateKey = button.dataset.calendarDay;
        const date = dateFromKey(dateKey);
        const isToday = dateKey === localDateKey(now);
        const dayItems = state.lookup.get(dateKey) || [];
        if (state.options.todayBorderProgress && isToday &&
            hasPendingItems(dayItems, date, state.options.statuses !== false)) {
            button.style.setProperty('--today-outline-color', getTodayBorderColor(now));
        } else {
            button.style.removeProperty('--today-outline-color');
        }
    }

    function updateDayStatus(state, button, now) {
        const dateKey = button.dataset.calendarDay;
        const date = dateFromKey(dateKey);
        const dayItems = state.lookup.get(dateKey) || [];
        const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const isToday = dateKey === localDateKey(today);
        const isPast = date < today;

        button.classList.toggle('monthly-calendar__day--today', isToday);
        button.classList.toggle('monthly-calendar__day--past', isPast);
        updateTodayBorder(state, button, now);
        ['pending', 'received', 'overdue'].forEach(status => {
            button.classList.remove(`monthly-calendar__day--${status}`);
        });

        const status = getUrgentStatus(dayItems, date, state.options.statuses !== false);
        if (status) button.classList.add(`monthly-calendar__day--${status}`);

        const markers = button.querySelector('.monthly-calendar__markers');
        const statusIcon = markers?.querySelector('.monthly-calendar__status-icon');
        const iconClass = makeStatusIcon(status);
        if (statusIcon && !iconClass) {
            statusIcon.remove();
        } else if (markers && iconClass && !statusIcon) {
            const icon = makeElement('i', `fas ${iconClass} monthly-calendar__status-icon`);
            icon.setAttribute('aria-hidden', 'true');
            markers.appendChild(icon);
        } else if (statusIcon && iconClass) {
            statusIcon.className = `fas ${iconClass} monthly-calendar__status-icon`;
        }

        const counts = {};
        dayItems.forEach(item => {
            const itemStatus = getItemStatus(item, date, state.options.statuses !== false);
            if (itemStatus) counts[itemStatus] = (counts[itemStatus] || 0) + 1;
        });
        const stateLabel = ['overdue', 'pending', 'received']
            .filter(itemStatus => counts[itemStatus])
            .map(itemStatus => `${counts[itemStatus]} ${itemStatus}`)
            .join(', ');
        const label = date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
        const dueTodayLabel = isToday && hasPendingItems(dayItems, date, state.options.statuses !== false)
            ? ', items due today'
            : '';
        button.setAttribute('aria-label',
            `${label}${dayItems.length ? `, ${dayItems.length} ${dayItems.length === 1 ? 'item' : 'items'}${stateLabel ? `, ${stateLabel}` : ''}` : ''}${dueTodayLabel}`);
    }

    function updateCalendarClock(state, now = new Date()) {
        if (state.disposed) return;
        const todayKey = localDateKey(now);
        if (todayKey !== state.todayDateKey) {
            state.dayGrid.querySelectorAll('[data-calendar-day]').forEach(button => {
                updateDayStatus(state, button, now);
            });
            state.todayDateKey = todayKey;
            return;
        }

        const todayButton = state.dayGrid.querySelector(`[data-calendar-day="${todayKey}"]`);
        if (todayButton) updateTodayBorder(state, todayButton, now);
    }

    function getItemTypeIcon(type) {
        if (type === 'income') return 'fa-arrow-down';
        if (type === 'expense') return 'fa-arrow-up';
        return 'fa-calendar-check';
    }

    function addListener(state, target, type, listener, options) {
        target.addEventListener(type, listener, options);
        state.listeners.push(() => target.removeEventListener(type, listener, options));
    }

    function buildDayLookup(items, year, month) {
        const lookup = new Map();
        items.forEach(item => {
            const dateKey = parseDateKey(item?.date);
            if (!dateKey) {
                console.warn('Monthly calendar skipped an item with a missing or invalid date:', item);
                return;
            }
            const date = dateFromKey(dateKey);
            if (date.getFullYear() !== year || date.getMonth() !== month - 1) return;
            if (!lookup.has(dateKey)) lookup.set(dateKey, []);
            lookup.get(dateKey).push(item);
        });
        return lookup;
    }

    function renderSummary(root, summary) {
        if (!summary || (Array.isArray(summary) && summary.length === 0)) return;
        const line = makeElement('div', 'monthly-calendar__summary');
        if (typeof summary === 'string') {
            line.textContent = summary;
        } else {
            summary.forEach(entry => {
                const part = makeElement('span', 'monthly-calendar__summary-part');
                const label = makeElement('span', 'monthly-calendar__summary-label', entry.label);
                const value = makeElement(
                    'strong',
                    `monthly-calendar__summary-value${entry.amount ? ' monthly-calendar__privacy-amount' : ''}`,
                    entry.value
                );
                part.append(label, value);
                line.appendChild(part);
            });
        }
        root.appendChild(line);
    }

    function makeCardItem(item, itemIndex, options, date, state) {
        const details = makeElement('article', 'monthly-calendar__card-item');
        const heading = makeElement('div', 'monthly-calendar__card-item-heading');
        const amountTone = item.type === 'expense' ? 'expense' : 'income';
        heading.append(
            makeElement('strong', 'monthly-calendar__item-name', item.name || item.title || item.source || 'Untitled'),
            makeElement(
                'strong',
                `monthly-calendar__item-amount monthly-calendar__item-amount--${amountTone} monthly-calendar__privacy-amount`,
                `${item.type === 'expense' ? '−' : '+'}$${(options.formatCurrency || window.formatCurrency || (amount => Number(amount).toFixed(2)))(Number(item.amount) || 0)}`
            )
        );
        details.appendChild(heading);

        const fields = [
            options.showTypeDetails && item.type
                ? ['Type', item.type === 'expense' ? 'Expense' : item.type === 'income' ? 'Income' : item.type]
                : null,
            item.category ? ['Category', item.category] : null,
            item.person ? ['Person', item.person] : null,
            item.source && item.source !== item.category ? ['Source', item.source] : null,
            ['Recurrence', item.recurrence || item.frequency || 'One time'],
            // options.showStatus === false
            options.showStatus === false && !item.isDebtProjection
                ? null
                // : ['Status', getItemStatus(item, date, options.statuses !== false) || 'Planned']
                : ['Status', item.isDebtPaid
                    ? 'Paid'
                    : getItemStatus(item, date, options.statuses !== false) || 'Planned']
        ].filter(Boolean);
        fields.forEach(([label, value]) => {
            const row = makeElement('div', 'monthly-calendar__card-detail');
            row.append(makeElement('span', 'monthly-calendar__card-label', label));
            row.append(makeElement('span', 'monthly-calendar__card-value', value));
            details.appendChild(row);
        });

        const visibleActions = (options.actions || []).filter(action =>
            !action.isVisible || action.isVisible(item, { date, dateKey: localDateKey(date) })
        );
        if (visibleActions.length) {
            const actions = makeElement('div', 'monthly-calendar__card-actions');
            visibleActions.forEach(action => {
                const actionTone = ['primary', 'success', 'danger', 'warning'].includes(action.tone)
                    ? ` monthly-calendar__action--${action.tone}`
                    : '';
                const button = makeElement('button', `monthly-calendar__action${actionTone}`);
                button.type = 'button';
                button.dataset.actionId = action.id;
                button.dataset.itemIndex = String(itemIndex);
                button.setAttribute('aria-label', `${action.label} ${item.name || item.title || item.source || 'item'}`);
                if (action.icon) {
                    const icon = makeElement('i', `fas ${action.icon}`);
                    icon.setAttribute('aria-hidden', 'true');
                    button.appendChild(icon);
                }
                button.appendChild(document.createTextNode(action.label));
                actions.appendChild(button);
            });
            details.appendChild(actions);
        }
        state.cardItems.push(item);
        return details;
    }

    function positionCard(state) {
        if (!state.card || !state.anchor || !state.card.isConnected) return;
        if (window.innerWidth <= 520) {
            state.card.classList.add('monthly-calendar__card--sheet');
            state.card.style.left = '';
            state.card.style.top = '';
            state.card.style.visibility = 'visible';
            return;
        }

        state.card.classList.remove('monthly-calendar__card--sheet');
        state.card.style.visibility = 'hidden';
        const anchor = state.anchor.getBoundingClientRect();
        const card = state.card.getBoundingClientRect();
        const margin = 12;
        const gap = 8;
        const left = Math.min(
            Math.max(margin, anchor.left + (anchor.width - card.width) / 2),
            Math.max(margin, window.innerWidth - card.width - margin)
        );
        const fixedHeader = document.querySelector('.user-info');
        const headerBounds = fixedHeader && window.getComputedStyle(fixedHeader).position === 'fixed'
            ? fixedHeader.getBoundingClientRect()
            : null;
        const topBoundary = headerBounds && left < headerBounds.right && left + card.width > headerBounds.left
            ? Math.max(margin, headerBounds.bottom + gap)
            : margin;
        const belowTop = Math.max(topBoundary, anchor.bottom + gap);
        const belowSpace = window.innerHeight - belowTop - margin;
        const aboveSpace = anchor.top - gap - topBoundary;
        const top = belowSpace >= card.height || belowSpace >= aboveSpace
            ? belowTop
            : anchor.top - card.height - gap;
        state.card.style.left = `${left}px`;
        state.card.style.top = `${Math.min(Math.max(topBoundary, top), Math.max(topBoundary, window.innerHeight - card.height - margin))}px`;
        state.card.style.visibility = 'visible';
    }

    function closeCard(state, restoreFocus = true) {
        if (!state || !state.card) return;
        state.cardListeners.forEach(removeListener => removeListener());
        state.cardListeners = [];
        state.card.remove();
        state.card = null;
        state.openDate = null;
        if (activeCardState === state) activeCardState = null;
        if (restoreFocus && state.anchor?.isConnected) state.anchor.focus();
        state.anchor = null;
    }

    function openCard(state, dateKey, anchor) {
        if (!state.lookup.get(dateKey)?.length) return;
        if (activeCardState && activeCardState !== state) closeCard(activeCardState, false);
        closeCard(state, false);

        const date = dateFromKey(dateKey);
        const items = state.lookup.get(dateKey);
        const card = makeElement('section', 'monthly-calendar__card');
        card.setAttribute('role', 'dialog');
        card.setAttribute('aria-modal', 'false');
        card.setAttribute('aria-label', date.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        }));

        const header = makeElement('header', 'monthly-calendar__card-header');
        header.appendChild(makeElement('h3', '', date.toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        })));
        const closeButton = makeElement('button', 'monthly-calendar__close');
        closeButton.type = 'button';
        closeButton.setAttribute('aria-label', 'Close calendar details');
        closeButton.innerHTML = '<i class="fas fa-times" aria-hidden="true"></i>';
        header.appendChild(closeButton);
        card.appendChild(header);

        const list = makeElement('div', 'monthly-calendar__card-list');
        const cardState = { ...state, card, anchor, openDate: dateKey, cardItems: [] };
        items.forEach((item, index) => list.appendChild(makeCardItem(item, index, state.options, date, cardState)));
        card.appendChild(list);
        document.body.appendChild(card);

        state.card = card;
        state.anchor = anchor;
        state.openDate = dateKey;
        state.cardItems = cardState.cardItems;
        activeCardState = state;
        positionCard(state);

        const outsideClick = event => {
            if (state.card && !state.card.contains(event.target) && !state.anchor?.contains(event.target)) {
                closeCard(state);
            }
        };
        const escapeKey = event => {
            if (event.key === 'Escape' && state.card) {
                event.preventDefault();
                closeCard(state);
            }
        };
        const reposition = () => positionCard(state);
        const addCardListener = (target, type, listener, listenerOptions) => {
            target.addEventListener(type, listener, listenerOptions);
            state.cardListeners.push(() => target.removeEventListener(type, listener, listenerOptions));
        };
        state.cardListeners = [];
        addCardListener(document, 'click', outsideClick);
        addCardListener(document, 'keydown', escapeKey);
        addCardListener(window, 'resize', reposition);
        addCardListener(window, 'scroll', reposition, true);

        const close = () => closeCard(state);
        addCardListener(closeButton, 'click', close);
        addCardListener(card, 'click', async event => {
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest('[data-action-id]');
            if (!button || !card.contains(button)) return;
            const action = state.options.actions?.find(candidate => candidate.id === button.dataset.actionId);
            const item = state.cardItems[Number(button.dataset.itemIndex)];
            if (!action || !item || typeof action.onSelect !== 'function') return;

            if (action.closeCardBeforeSelect) closeCard(state);
            button.disabled = true;
            try {
                await action.onSelect(item, { date, dateKey, calendar: state.api });
                if (state.disposed) return;
                const updatedOptions = state.options.afterAction
                    ? await state.options.afterAction(action, item, { date, dateKey })
                    : null;
                if (state.disposed) return;
                if (updatedOptions && typeof updatedOptions === 'object') {
                    render(state.container, {
                        ...state.options,
                        ...updatedOptions,
                        preserveOpenDate: action.closeCardBeforeSelect ? null : dateKey
                    });
                } else {
                    button.disabled = false;
                }
            } catch (error) {
                console.error('Monthly calendar action failed:', error);
                if (state.options.onError) state.options.onError(error);
                button.disabled = false;
            }
        });
        closeButton.focus();
    }

    function makeStatusIcon(status) {
        if (status === 'received') return 'fa-check';
        if (status === 'overdue') return 'fa-triangle-exclamation';
        return '';
    }

    function render(container, options) {
        if (!(container instanceof Element)) throw new TypeError('A calendar container element is required.');
        if (!options || !Number.isInteger(options.year) || !Number.isInteger(options.month)) {
            throw new TypeError('Calendar options must include an integer year and one-based month.');
        }

        const previous = instances.get(container);
        const inheritedOpenDate = previous?.openDate || null;
        const preserveOpenDate = options.preserveOpenDate === undefined
            ? inheritedOpenDate
            : options.preserveOpenDate;
        if (previous) previous.destroy();

        const firstWeekday = FIRST_WEEKDAY;
        const gridData = buildMonthGrid(options.year, options.month, firstWeekday);
        const items = Array.isArray(options.items) ? options.items : [];
        const lookup = buildDayLookup(items, options.year, options.month);
        const root = makeElement('div', 'monthly-calendar');
        root.dataset.calendarYear = String(options.year);
        root.dataset.calendarMonth = String(options.month);

        const state = {
            container,
            root,
            dayGrid: null,
            options,
            lookup,
            listeners: [],
            cardListeners: [],
            card: null,
            cardItems: [],
            anchor: null,
            openDate: null,
            todayDateKey: localDateKey(new Date()),
            clockTimer: null,
            disposed: false,
            api: null,
            destroy() {
                this.disposed = true;
                if (this.clockTimer !== null) {
                    window.clearInterval(this.clockTimer);
                    this.clockTimer = null;
                }
                this.listeners.forEach(removeListener => removeListener());
                this.listeners = [];
                this.cardListeners.forEach(removeListener => removeListener());
                this.cardListeners = [];
                if (this.card) this.card.remove();
                if (activeCardState === this) activeCardState = null;
                this.card = null;
            }
        };
        state.api = {
            close: () => closeCard(state),
            getOpenDate: () => state.openDate
        };
        instances.set(container, state);

        const toolbar = makeElement('div', 'monthly-calendar__toolbar');
        const monthControls = makeElement('div', 'monthly-calendar__month-controls');
        const previousButton = makeElement('button', 'monthly-calendar__month-button');
        previousButton.type = 'button';
        previousButton.setAttribute('aria-label', 'Previous month');
        previousButton.innerHTML = '<i class="fas fa-chevron-left" aria-hidden="true"></i>';
        const monthTitle = makeElement('h3', 'monthly-calendar__month-title',
            new Date(options.year, options.month - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }));
        const nextButton = makeElement('button', 'monthly-calendar__month-button');
        nextButton.type = 'button';
        nextButton.setAttribute('aria-label', 'Next month');
        nextButton.innerHTML = '<i class="fas fa-chevron-right" aria-hidden="true"></i>';
        const todayButton = makeElement('button', 'monthly-calendar__today', 'Today');
        todayButton.type = 'button';
        monthControls.append(previousButton, monthTitle, nextButton);
        toolbar.appendChild(monthControls);
        root.appendChild(toolbar);

        const weekdayRow = makeElement('div', 'monthly-calendar__weekdays');
        weekdayRow.setAttribute('role', 'row');
        for (let index = 0; index < 7; index++) {
            const label = WEEKDAY_LABELS[(firstWeekday + index) % 7];
            const header = makeElement('span', 'monthly-calendar__weekday', label);
            header.setAttribute('role', 'columnheader');
            weekdayRow.appendChild(header);
        }
        root.appendChild(weekdayRow);

        const dayGrid = makeElement('div', 'monthly-calendar__grid');
        state.dayGrid = dayGrid;
        dayGrid.setAttribute('role', 'grid');
        dayGrid.setAttribute('aria-label', monthTitle.textContent);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        gridData.forEach(cellData => {
            if (cellData.isEmpty) {
                const filler = makeElement('span', 'monthly-calendar__filler');
                filler.setAttribute('aria-hidden', 'true');
                dayGrid.appendChild(filler);
                return;
            }

            const dateKey = localDateKey(cellData.date);
            const dayItems = lookup.get(dateKey) || [];
            const dayButton = makeElement('button', 'monthly-calendar__day', String(cellData.day));
            dayButton.type = 'button';
            dayButton.dataset.calendarDay = dateKey;
            dayButton.setAttribute('role', 'gridcell');
            const isToday = cellData.date.getTime() === today.getTime();
            const isPast = cellData.date < today;
            if (isToday) dayButton.classList.add('monthly-calendar__day--today');
            if (isPast) dayButton.classList.add('monthly-calendar__day--past');

            const tones = getItemTones(dayItems, options.colorRules, cellData.date)
                .map(getToneClass).filter(Boolean);
            const isPastNeutral = options.neutralizePast && isPast;
            if (tones.length && !isPastNeutral) {
                tones.forEach(tone => dayButton.classList.add(tone));
                if (tones.length > 1) dayButton.classList.add('monthly-calendar__day--split');
            }

            if (dayItems.length) {
                const status = getUrgentStatus(dayItems, cellData.date, options.statuses !== false);
                if (status) dayButton.classList.add(`monthly-calendar__day--${status}`);
                const markers = makeElement('span', 'monthly-calendar__markers');
                const itemTypes = [...new Set(dayItems.map(item => item.type))];
                itemTypes.forEach(type => {
                    const icon = makeElement('i', `fas ${getItemTypeIcon(type)} monthly-calendar__type-icon`);
                    icon.setAttribute('aria-hidden', 'true');
                    markers.appendChild(icon);
                });
                const statusIcon = makeStatusIcon(status);
                if (statusIcon) {
                    const icon = makeElement('i', `fas ${statusIcon} monthly-calendar__status-icon`);
                    icon.setAttribute('aria-hidden', 'true');
                    markers.appendChild(icon);
                }
                dayButton.appendChild(markers);
                if (dayItems.length > 1) {
                    const badge = makeElement('span', 'monthly-calendar__count', String(dayItems.length));
                    badge.setAttribute('aria-hidden', 'true');
                    dayButton.appendChild(badge);
                }
            }

            const label = cellData.date.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
            const statusCounts = {};
            dayItems.forEach(item => {
                const status = getItemStatus(item, cellData.date, options.statuses !== false);
                if (status) statusCounts[status] = (statusCounts[status] || 0) + 1;
            });
            const stateLabel = ['overdue', 'pending', 'received']
                .filter(status => statusCounts[status])
                .map(status => `${statusCounts[status]} ${status}`)
                .join(', ');
            const dueTodayLabel = isToday && hasPendingItems(dayItems, cellData.date, options.statuses !== false)
                ? ', items due today'
                : '';
            dayButton.setAttribute('aria-label',
                `${label}${dayItems.length ? `, ${dayItems.length} ${dayItems.length === 1 ? 'item' : 'items'}${stateLabel ? `, ${stateLabel}` : ''}` : ''}${dueTodayLabel}`);
            updateTodayBorder(state, dayButton, new Date());
            dayGrid.appendChild(dayButton);
        });
        root.appendChild(dayGrid);

        if (lookup.size === 0) {
            root.appendChild(makeElement('p', 'monthly-calendar__empty', options.emptyMessage || 'Nothing planned this month.'));
        }
        renderSummary(root, options.summary);

        const legendRow = makeElement('div', 'monthly-calendar__legend-row');
        const legend = makeElement('div', 'monthly-calendar__legend');
        if (Array.isArray(options.legend) && options.legend.length) {
            options.legend.forEach(entry => {
                const item = makeElement('span', 'monthly-calendar__legend-item');
                const swatch = makeElement('span', `monthly-calendar__legend-swatch ${getToneClass(entry.tone)}`);
                swatch.setAttribute('aria-hidden', 'true');
                item.append(swatch, document.createTextNode(entry.label));
                if (entry.icon) {
                    const icon = makeElement('i', `fas ${entry.icon}`);
                    icon.setAttribute('aria-hidden', 'true');
                    item.prepend(icon);
                }
                legend.appendChild(item);
            });
        }
        legendRow.append(legend, todayButton);
        root.appendChild(legendRow);
        container.replaceChildren(root);

        if (options.todayBorderProgress) {
            state.clockTimer = window.setInterval(() => updateCalendarClock(state), 60000);
            addListener(state, document, 'visibilitychange', () => {
                if (document.visibilityState === 'visible') updateCalendarClock(state);
            });
        }

        function navigateTo(year, month, focusDate) {
            const changed = options.onMonthChange?.({ year, month, focusDate });
            if (changed && typeof changed.then === 'function') {
                changed.then(updatedOptions => {
                    if (state.disposed) return;
                    render(container, {
                        ...options,
                        ...(updatedOptions && typeof updatedOptions === 'object' ? updatedOptions : {}),
                        year,
                        month,
                        preserveOpenDate: null
                    });
                }).catch(error => {
                    console.error('Monthly calendar month change failed:', error);
                    if (options.onError) options.onError(error);
                });
                return;
            }
            render(container, {
                ...options,
                ...(changed && typeof changed === 'object' ? changed : {}),
                year,
                month,
                preserveOpenDate: null
            });
        }

        addListener(state, previousButton, 'click', () => {
            const date = new Date(options.year, options.month - 2, 1);
            navigateTo(date.getFullYear(), date.getMonth() + 1);
        });
        addListener(state, nextButton, 'click', () => {
            const date = new Date(options.year, options.month, 1);
            navigateTo(date.getFullYear(), date.getMonth() + 1);
        });
        addListener(state, todayButton, 'click', () => {
            const today = new Date();
            navigateTo(today.getFullYear(), today.getMonth() + 1, localDateKey(today));
        });

        addListener(state, dayGrid, 'click', event => {
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest('[data-calendar-day]');
            if (!button || !dayGrid.contains(button)) return;
            openCard(state, button.dataset.calendarDay, button);
        });
        addListener(state, dayGrid, 'keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
            if (!(event.target instanceof Element)) return;
            const button = event.target.closest('[data-calendar-day]');
            if (!button) return;
            event.preventDefault();
            const date = dateFromKey(button.dataset.calendarDay);
            const offset = event.key === 'ArrowLeft' ? -1
                : event.key === 'ArrowRight' ? 1
                    : event.key === 'ArrowUp' ? -7 : 7;
            date.setDate(date.getDate() + offset);
            if (date.getFullYear() !== options.year || date.getMonth() !== options.month - 1) return;
            dayGrid.querySelector(`[data-calendar-day="${localDateKey(date)}"]`)?.focus();
        });

        if (preserveOpenDate && lookup.has(preserveOpenDate)) {
            const cell = dayGrid.querySelector(`[data-calendar-day="${preserveOpenDate}"]`);
            if (cell) openCard(state, preserveOpenDate, cell);
        } else if (preserveOpenDate) {
            dayGrid.querySelector(`[data-calendar-day="${preserveOpenDate}"]`)?.focus();
        }
        return state.api;
    }

    const api = { FIRST_WEEKDAY, WEEKDAY_LABELS: WEEKDAY_LABELS.slice(), buildMonthGrid, render };
    if (typeof window !== 'undefined') window.MonthlyCalendar = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
