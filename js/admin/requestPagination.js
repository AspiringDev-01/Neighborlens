(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.AdminRequestPagination = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function select(data, requestedPage, requestedSize) {
        const rows = Array.isArray(data?.requests) ? data.requests : [];
        const pageSize = [5, 10, 20, 50].includes(Number(requestedSize)) ? Number(requestedSize) : 10;
        const suppliedTotal = Number(data?.pagination?.total);
        const total = Number.isSafeInteger(suppliedTotal) && suppliedTotal >= 0 ? suppliedTotal : rows.length;
        const pages = Math.max(1, Math.ceil(total / pageSize));
        const pageValue = Number(requestedPage);
        const page = Number.isSafeInteger(pageValue) && pageValue > 0
            ? Math.min(pageValue, pages)
            : 1;
        const items = rows.length > pageSize
            ? rows.slice((page - 1) * pageSize, page * pageSize)
            : rows;
        return {
            items,
            page,
            pages,
            pageSize,
            total,
            from: total ? (page - 1) * pageSize + 1 : 0,
            to: Math.min(page * pageSize, total)
        };
    }

    return { select };
});
