(function (root) {
    'use strict';
    function create({ document, vocabulary, components, apiBase, onOpen }) {
        const list = document.getElementById('reportsBody');
        const notice = document.getElementById('reportLoadFeedback');
        let lastQuery = '';
        let majorReportsLoadedFor = '';
        const table = root.ReportManagement.createTable({ section: document.querySelector('.barangay-reports'), list,
            columns: root.ReportManagement.portalColumns.barangay, views: document.getElementById('barangayViewToggle'),
            storageKey: 'neighborlens_report_layout', apiBase, printPreview: '/api/reports/print-preview', onOpen });
        async function renderMajorReports() {
            const key = JSON.stringify(root.getSession?.() || {});
            if (key === majorReportsLoadedFor) return;
            majorReportsLoadedFor = key;
            const host = document.querySelector('[data-major-reports]');
            if (!host) return;
            try {
                const data = await root.apiRequest('/api/reports/major-reports', { cache: 'no-store' });
                const rows = Array.isArray(data?.majorReports) ? data.majorReports : [];
                host.hidden = !rows.length;
                if (rows.length) {
                    const cards = rows.map(row => {
                        const category = root.ReportPresentation.escape(row.damageCategory || 'Infrastructure');
                        const barangay = root.ReportPresentation.escape(row.barangay || 'Barangay not recorded');
                        const status = root.ReportPresentation.escape(String(row.status || 'reported').replace(/_/g, ' ').toUpperCase());
                        return `<article class="major-report-card"><strong>MAJOR REPORT #${row.id}</strong>
                            <span class="rm-label rm-major-label">HIGH PRIORITY</span>
                            <dl><dt>Damage category</dt><dd>${category}</dd>
                            <dt>Matching reports</dt><dd>${row.memberCount}</dd>
                            <dt>Location</dt><dd>${barangay}</dd>
                            <dt>Status</dt><dd>${status}</dd></dl></article>`;
                    }).join('');
                    host.innerHTML = `<h2>MAJOR REPORTS - PRIORITY ACTION REQUIRED</h2>${cards}`;
                } else {
                    host.replaceChildren();
                }
            } catch (error) {
                host.hidden = true;
            }
        }
        function render(state) {
            const { data, query, status } = state;
            if (status === 'ready') renderMajorReports();
            list.setAttribute('aria-busy', String(status === 'loading'));
            notice.hidden = status !== 'error';
            notice.querySelector('span').textContent = status === 'error' ? `${state.error}${data ? ' Showing the last successful data.' : ''}` : '';
            for (const [name, id] of Object.entries({ total: 'statTotal', pending: 'statPending', ongoing: 'statOngoing', resolved: 'statResolved', major: 'statMajor', minor: 'statMinor' })) {
                document.getElementById(id).textContent = data ? (data.filteredStats || data.stats)[name] : status === 'error' ? 'Unavailable' : '...';
            }
            const queryKey = JSON.stringify(query);
            if (queryKey !== lastQuery) {
                document.querySelectorAll('[data-query]').forEach(control => { control.value = String(query[control.dataset.query] ?? ''); });
                lastQuery = queryKey;
            }
            document.querySelectorAll('[data-status-filter]').forEach(button => {
                const key = button.dataset.statusFilter;
                const label = key === 'all' ? 'All' : vocabulary.statuses[key];
                button.setAttribute('aria-pressed', String(key === query.status));
                button.textContent = data ? `${label} (${data.stats[key === 'all' ? 'total' : key]})` : label;
            });
            const count = document.getElementById('filterCount');
            count.textContent = status === 'loading' ? 'Updating reports...' : data ? `${data.pagination.total} reports` : status === 'error' ? 'Reports unavailable' : '';
            table.render({ reports: data?.reports || [], status, query });
            const categorySections = document.querySelector('[data-local-category-sections]');
            const layout = table.mode();
            if (categorySections && data?.reports && ['grid', 'text'].includes(layout)) {
                const labels = {
                    pothole: 'Potholes',
                    road_crack: 'Road Cracks',
                    broken_streetlight: 'Broken Street Light',
                    clogged_drainage: 'Clogged Drainage'
                };
                const groups = new Map();
                for (const report of data.reports) {
                    const candidates = [
                        report.originalAi?.canonical_class,
                        report.submission_assessment?.original_ai?.canonical_class,
                        report.citizenCategory,
                        report.aiCategory,
                        report.ai_category
                    ].filter(Boolean);
                    let key = 'no_damage';
                    for (const candidate of candidates) {
                        const normalized = String(candidate).trim().toLowerCase().replace(/[\s-]+/g, '_');
                        if (normalized === 'damaged_street_light' || normalized === 'broken_streetlight' || normalized.includes('street_light')) key = 'broken_streetlight';
                        else if (normalized.includes('drain') || normalized.includes('flood')) key = 'clogged_drainage';
                        else if (normalized.includes('pothole')) key = 'pothole';
                        else if (normalized.includes('road_crack') || normalized.includes('crack')) key = 'road_crack';
                        else if (normalized === 'road_damage' || normalized === 'damaged_road' || normalized === 'road') key = 'road_crack';
                        else if (normalized === 'street_light_damage' || normalized === 'streetlight') key = 'broken_streetlight';
                        else if (Object.prototype.hasOwnProperty.call(labels, normalized)) key = normalized;
                        if (key !== 'no_damage') break;
                    }
                    if (!groups.has(key)) groups.set(key, []);
                    groups.get(key).push(report);
                }
                categorySections.replaceChildren();
                for (const key of [...Object.keys(labels), 'no_damage']) {
                    const reports = groups.get(key) || [];
                    if (!reports.length) continue;
                    const section = document.createElement('details');
                    section.className = 'local-report-category';
                    section.open = true;
                    section.dataset.category = key;
                    section.innerHTML = `<summary><span class="local-report-category-title">${key === 'no_damage' ? 'No Recognized Damage' : labels[key]}</span><span class="local-report-category-count">${reports.length}</span></summary>`;
                    const body = document.createElement('div');
                    body.className = 'local-report-category-body';
                    section.append(body);
                    categorySections.append(section);
                    for (const report of reports) {
                        const id = String(report.backendId ?? report.id);
                        const node = [...list.children].find(child => child.dataset.reportId === id);
                        if (node) body.append(node);
                    }
                }
            } else if (categorySections) {
                categorySections.replaceChildren();
            }
            const pagination = data?.pagination || { page: 1, pages: 1, total: 0, pageSize: query.pageSize };
            components.pagination(document, 'reports', pagination, pagination.pageSize, 'reports');
            const clearBtn = document.getElementById('clearFilters');
            if (clearBtn && query) {
                const hasActiveFilters = query.status !== 'all' ||
                    Boolean(query.search?.trim()) ||
                    query.category !== 'all' ||
                    query.classification !== 'all' ||
                    query.priority !== 'all' ||
                    Boolean(query.dateFrom) ||
                    Boolean(query.dateTo) ||
                    query.sort !== 'newest';
                clearBtn.disabled = !hasActiveFilters;
            }
            const moreBadge = document.getElementById('moreFiltersCount');
            if (moreBadge && query) {
                const extraCount = ['classification', 'priority', 'category', 'dateFrom', 'dateTo'].filter(k => query[k] && query[k] !== 'all').length;
                moreBadge.hidden = extraCount === 0;
                moreBadge.textContent = String(extraCount);
            }
        }
        return { render, clear() { table.destroy(); },
            feedback(message) { const element = document.getElementById('statusFeedback'); element.hidden = !message; element.textContent = message || ''; } };
    }
    root.BarangayReportListView = { create };
})(window);
