(function (root) {
    'use strict';
    function initialize() {
        if (root.NEIGHBORLENS_ACCESS_GRANTED === false || root.getSession()?.role !== 'barangay') return;
        const document = root.document;
        const form = document.getElementById('citizenAddForm');
        const page = { number: 1, totalPages: 1, controller: null, timer: null, listeners: [], destroyed: false, registrationInProgress: false };
        const detailMedia = { revision: 0, urls: [], map: null };
        const listen = (target, event, handler) => {
            if (!target) return;
            target.addEventListener(event, handler);
            page.listeners.push(() => target.removeEventListener(event, handler));
        };
        const text = value => value === null || value === undefined || value === '' ? '—' : String(value);
        const date = value => {
            if (!value) return '—';
            const parsed = new Date(value);
            return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleDateString();
        };
        const dateTime = value => {
            if (!value) return '—';
            const parsed = new Date(String(value).replace(' ', 'T'));
            return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toLocaleString();
        };
        const percent = value => {
            const number = Number(value);
            return value === null || value === undefined || value === '' || !Number.isFinite(number)
                ? '—' : `${Math.round(number <= 1 ? number * 100 : number)}%`;
        };
        const cell = (row, value) => {
            const element = document.createElement('td');
            element.textContent = text(value);
            row.append(element);
        };
        function state(message, error = false) {
            const element = document.getElementById('citizenAccountsState');
            element.textContent = message;
            element.dataset.state = error ? 'error' : 'info';
        }
        function updateStatistics(value = {}) {
            for (const [key, id] of Object.entries({
                total: 'citizenTotal', active: 'citizenActive', deactivated: 'citizenDeactivated',
                verified: 'citizenVerified', pending: 'citizenPending'
            })) document.getElementById(id).textContent = String(Number(value[key] || 0));
        }
        function addActions(row, citizen) {
            const actions = document.createElement('td');
            actions.className = 'citizen-account-actions';
            const button = (label, action, className = '') => {
                const control = document.createElement('button');
                control.type = 'button';
                control.textContent = label;
                control.dataset.action = action;
                control.dataset.id = String(citizen.id);
                if (className) control.className = className;
                actions.append(control);
            };
            button('View details', 'details');
            if (citizen.verification_status === 'pending') button('Verify', 'verify');
            button(citizen.status === 'active' ? 'Deactivate' : 'Activate', 'status');
            button('Delete', 'delete', 'citizen-delete-action');
            row.append(actions);
        }
        function renderRows(citizens) {
            const body = document.getElementById('citizenAccountsRows');
            body.replaceChildren();
            if (!citizens.length) {
                const row = document.createElement('tr');
                const empty = document.createElement('td');
                empty.colSpan = 8;
                empty.className = 'citizen-table-empty';
                empty.textContent = 'No citizen accounts match these filters.';
                row.append(empty);
                body.append(row);
                return;
            }
            for (const citizen of citizens) {
                const row = document.createElement('tr');
                cell(row, citizen.full_name);
                cell(row, citizen.username);
                cell(row, citizen.email);
                cell(row, citizen.contact_number);
                cell(row, citizen.status);
                cell(row, citizen.verification_status);
                cell(row, date(citizen.created_at));
                addActions(row, citizen);
                body.append(row);
            }
        }
        async function load() {
            page.controller?.abort();
            const controller = new AbortController();
            page.controller = controller;
            state('Loading citizens…');
            const query = new URLSearchParams({
                page: String(page.number),
                pageSize: document.getElementById('citizenPageSize').value,
                search: document.getElementById('citizenSearch').value.trim(),
                status: document.getElementById('citizenStatusFilter').value,
                verificationStatus: document.getElementById('citizenVerificationFilter').value,
                sort: document.getElementById('citizenSort').value
            });
            try {
                const data = await root.apiRequest(`/api/barangays/citizens?${query}`, {
                    signal: controller.signal,
                    cache: 'no-store'
                });
                if (page.destroyed || controller.signal.aborted || page.controller !== controller) return;
                renderRows(data.citizens);
                updateStatistics(data.statistics);
                page.number = data.pagination.page;
                page.totalPages = data.pagination.pages;
                document.getElementById('citizenPageInfo').textContent =
                    `${data.pagination.total} citizens · ${data.pagination.pageSize} per page`;
                document.getElementById('citizenPageNumber').textContent =
                    `Page ${page.number} of ${page.totalPages}`;
                document.getElementById('citizenPrev').disabled = page.number <= 1;
                document.getElementById('citizenNext').disabled = page.number >= page.totalPages;
                state(data.pagination.total ? `Showing ${data.citizens.length} citizens in your assigned Barangay.` : 'No citizen accounts found.');
            } catch (error) {
                if (!page.destroyed && !controller.signal.aborted && page.controller === controller) {
                    renderRows([]);
                    state(error.message || 'Could not load citizen accounts.', true);
                }
            }
        }
        function detailsField(container, label, value) {
            const row = document.createElement('div');
            row.className = 'citizen-detail-field';
            const heading = document.createElement('strong');
            heading.textContent = label;
            const content = document.createElement('span');
            content.textContent = text(value);
            row.append(heading, content);
            container.append(row);
        }
        function clearDetailMedia() {
            detailMedia.revision++;
            for (const url of detailMedia.urls) root.URL.revokeObjectURL(url);
            detailMedia.urls = [];
            detailMedia.map?.remove();
            detailMedia.map = null;
        }
        function addEvidencePreview(profile, label, available, kind, citizenId, revision) {
            const field = document.createElement('div');
            field.className = 'citizen-detail-field citizen-detail-media';
            const heading = document.createElement('strong');
            heading.textContent = label;
            const status = document.createElement('span');
            status.setAttribute('role', 'status');
            field.append(heading);
            if (!available) {
                status.textContent = 'Not recorded.';
                field.append(status);
                profile.append(field);
                return;
            }
            const image = document.createElement('img');
            image.className = 'citizen-evidence-image';
            image.alt = label;
            image.hidden = true;
            status.textContent = 'Loading protected image…';
            field.append(image, status);
            profile.append(field);
            root.apiRequest(`/api/barangays/citizens/${encodeURIComponent(citizenId)}/evidence/${kind}`, {
                responseType: 'blob',
                cache: 'no-store'
            }).then(result => {
                if (revision !== detailMedia.revision) return;
                const url = root.URL.createObjectURL(result.blob);
                detailMedia.urls.push(url);
                image.src = url;
                image.hidden = false;
                status.textContent = '';
            }).catch(error => {
                if (revision === detailMedia.revision) status.textContent = error.message || 'The protected image could not be loaded.';
            });
        }
        function citizenLocationPopup(citizen, latitude, longitude) {
            const popup = document.createElement('div');
            popup.className = 'citizen-map-popup';
            const fields = [
                ['Barangay', citizen.barangay_name],
                ['Address', citizen.address],
                ['Latitude', latitude.toFixed(6)],
                ['Longitude', longitude.toFixed(6)]
            ];
            for (const [label, value] of fields) {
                const row = document.createElement('p');
                const heading = document.createElement('strong');
                const content = document.createElement('span');
                heading.textContent = `${label}: `;
                content.textContent = text(value);
                row.append(heading, content);
                popup.append(row);
            }
            return popup;
        }
        function addLocationMap(profile, citizen, revision) {
            const field = document.createElement('div');
            field.className = 'citizen-detail-field citizen-detail-media';
            const heading = document.createElement('strong');
            heading.textContent = 'Map pinpoint';
            const mapElement = document.createElement('div');
            mapElement.className = 'citizen-location-map';
            mapElement.setAttribute('aria-label', 'Saved citizen registration location');
            const status = document.createElement('span');
            status.className = 'citizen-location-status';
            status.setAttribute('role', 'status');
            field.append(heading, mapElement, status);
            profile.append(field);

            const latitude = Number(citizen.latitude);
            const longitude = Number(citizen.longitude);
            if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
                latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
                mapElement.hidden = true;
                status.textContent = 'No valid registration location was recorded.';
                return;
            }
            if (!root.L?.LeafletMap) {
                mapElement.hidden = true;
                status.textContent = 'The map preview is unavailable.';
                return;
            }

            // City-level zoom keeps OSM tile requests coarse while centering the saved pin.
            const map = new root.L.LeafletMap(mapElement, {
                zoomControl: true,
                attributionControl: true,
                minZoom: 9,
                maxZoom: 11,
                dragging: true,
                scrollWheelZoom: true,
                doubleClickZoom: true,
                touchZoom: true,
                boxZoom: true,
                keyboard: true
            }).setView([latitude, longitude], 10, { animate: false });
            detailMedia.map = map;
            const tiles = root.BacolodMap.addBaseTiles(map);
            tiles.on('tileerror', () => {
                if (revision === detailMedia.revision) status.textContent = 'Street map tiles are unavailable; the saved pin remains visible.';
            });
            new root.L.Marker([latitude, longitude], { title: 'Saved citizen registration location' })
                .addTo(map)
                .bindPopup(citizenLocationPopup(citizen, latitude, longitude));

            const assignedId = Number(citizen.barangay_id);
            const boundaryId = Number(citizen.assigned_barangay_id);
            const boundary = citizen.assigned_barangay_boundary;
            const boundaryMatchesAccount = Number.isSafeInteger(assignedId) && assignedId > 0 &&
                assignedId === boundaryId && boundary?.type === 'Feature' &&
                citizen.assigned_boundary_source === 'PSA/NAMRIA' &&
                typeof citizen.assigned_boundary_version === 'string' &&
                boundary.properties?.name === citizen.barangay_name &&
                Boolean(root.GeoContainment?.inspect(0, 0, boundary));
            if (!boundaryMatchesAccount) {
                status.setAttribute('role', 'alert');
                status.dataset.state = 'warning';
                status.textContent = `The official boundary for assigned Barangay ${text(citizen.barangay_name)} is unavailable or does not match the account. No other Barangay boundary was drawn; verify the saved pin before accepting its location.`;
                root.requestAnimationFrame(() => {
                    if (revision === detailMedia.revision) map.invalidateSize();
                });
                return;
            }

            const boundaryLayer = root.BacolodMap.addBarangayOutline(map, boundary);
            const bounds = boundaryLayer.getBounds();
            bounds.extend([latitude, longitude]);
            root.requestAnimationFrame(() => {
                if (revision !== detailMedia.revision) return;
                map.invalidateSize();
                map.fitBounds(bounds, { padding: [18, 18], maxZoom: 11, animate: false });
            });

            const pointCheck = root.GeoContainment?.inspect(latitude, longitude, boundary);
            const outside = citizen.location_boundary_status === 'outside' || pointCheck?.inside === false;
            status.setAttribute(outside || !pointCheck ? 'role' : 'status', outside || !pointCheck ? 'alert' : 'status');
            if (outside) {
                status.dataset.state = 'warning';
                status.textContent = `Location mismatch: the saved pin is outside the official boundary of assigned Barangay ${citizen.barangay_name}. Do not accept this location until an authorized administrator verifies it.`;
            } else if (!pointCheck || citizen.location_boundary_status !== 'inside') {
                status.dataset.state = 'warning';
                status.textContent = `The pin and assigned Barangay ${citizen.barangay_name} boundary are shown, but the location could not be verified.`;
            } else {
                status.textContent = `Showing only the official boundary of assigned Barangay ${citizen.barangay_name} and the saved location pin.`;
            }
        }
        async function viewDetails(id) {
            const dialog = document.getElementById('citizenDetailsDialog');
            const body = document.getElementById('citizenDetailsBody');
            clearDetailMedia();
            const revision = detailMedia.revision;
            body.textContent = 'Loading citizen profile…';
            dialog.showModal();
            try {
                const result = await root.apiRequest(`/api/barangays/citizens/${encodeURIComponent(id)}`, { cache: 'no-store' });
                if (revision !== detailMedia.revision) return;
                const citizen = result.citizen;
                const profile = document.createElement('div');
                profile.className = 'citizen-detail-grid';
                detailsField(profile, 'Full name', citizen.full_name);
                detailsField(profile, 'Name on government ID', citizen.document_full_name);
                detailsField(profile, 'Username', citizen.username);
                detailsField(profile, 'Email', citizen.email);
                detailsField(profile, 'Contact number', citizen.contact_number);
                detailsField(profile, 'Assigned Barangay', citizen.barangay_name);
                detailsField(profile, 'Address', citizen.address);
                detailsField(profile, 'Birthdate', date(citizen.birth_date));
                detailsField(profile, 'Government ID type', citizen.document_type);
                detailsField(profile, 'ID number', citizen.id_number);
                detailsField(profile, 'ID expiry date', date(citizen.expiry_date));
                detailsField(profile, 'ID expired', citizen.is_expired === null || citizen.is_expired === undefined
                    ? '—' : Number(citizen.is_expired) ? 'Yes' : 'No');
                detailsField(profile, 'ID format check', citizen.format_check_status);
                detailsField(profile, 'ID verification result', citizen.document_validation_status);
                detailsField(profile, 'ID scan confidence', percent(citizen.ocr_confidence));
                addEvidencePreview(profile, 'Government ID picture', citizen.hasGovernmentIdPicture, 'id', id, revision);
                addEvidencePreview(profile, 'Selfie with ID', citizen.hasSelfieWithId, 'selfie', id, revision);
                detailsField(profile, 'Latitude and longitude',
                    citizen.latitude !== null && citizen.longitude !== null ? `${citizen.latitude}, ${citizen.longitude}` : 'Not recorded');
                detailsField(profile, 'Location verification', citizen.location_match_status);
                addLocationMap(profile, citizen, revision);
                detailsField(profile, 'Account status', citizen.status);
                detailsField(profile, 'Verification status', citizen.verification_status);
                detailsField(profile, 'Deactivation reason', citizen.deactivation_reason);
                detailsField(profile, 'Registration date', dateTime(citizen.created_at));
                detailsField(profile, 'Profile last updated', dateTime(citizen.updated_at));
                body.replaceChildren(profile);
                root.requestAnimationFrame(() => {
                    if (revision === detailMedia.revision) detailMedia.map?.invalidateSize({ pan: false });
                });
            } catch (error) {
                if (revision === detailMedia.revision) body.textContent = error.message || 'Could not load this citizen profile.';
            }
        }
        async function mutate(action, id, trigger) {
            let result;
            if (action === 'status') {
                const activating = trigger.textContent === 'Activate';
                const reason = activating ? '' : root.prompt('Reason for deactivating this account:')?.trim();
                if (!activating && !reason) return;
                result = await root.apiRequest(`/api/barangays/citizens/${encodeURIComponent(id)}/status`, {
                    method: 'PATCH',
                    body: { status: activating ? 'active' : 'deactivated', ...(reason ? { reason } : {}) }
                });
            } else if (action === 'verify') {
                if (!root.confirm('Verify this citizen account?')) return;
                result = await root.apiRequest(`/api/barangays/citizens/${encodeURIComponent(id)}/verify`, {
                    method: 'PATCH',
                    body: { status: 'verified' }
                });
            } else if (action === 'delete') {
                if (!root.confirm('Permanently delete this citizen account? This cannot be undone.')) return;
                result = await root.apiRequest(`/api/barangays/citizens/${encodeURIComponent(id)}`, {
                    method: 'DELETE',
                    body: { confirm: true }
                });
            } else return;
            if (action === 'delete' && result?.ok !== true) throw new Error('The account deletion was not confirmed.');
            state('Citizen account updated.');
            await load();
        }
        function getFreshPosition() {
            return new Promise((resolve, reject) => {
                if (!root.navigator.geolocation) return reject(new Error('Location access is required for citizen registration.'));
                root.navigator.geolocation.getCurrentPosition(position => resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                    accuracy: position.coords.accuracy,
                    timestamp: position.timestamp
                }), () => reject(new Error('A fresh, accurate GPS location is required to register this citizen.')), {
                    enableHighAccuracy: true, timeout: 20000, maximumAge: 0
                });
            });
        }
        function setRegistrationState(message, error = false) {
            const output = document.getElementById('citizenAddState');
            output.textContent = message;
            output.dataset.state = error ? 'error' : 'info';
        }
        async function addCitizen(event) {
            event.preventDefault();
            const submit = form.querySelector('[type="submit"]');
            const values = Object.fromEntries(new FormData(form));
            const image = values.idPhoto;
            const selfie = values.selfieWithId;
            const isImage = file => file instanceof File && file.size > 0 &&
                file.size <= 2 * 1024 * 1024 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type);
            if (!isImage(image) || !isImage(selfie)) {
                setRegistrationState('Choose a JPEG, PNG, or WebP ID photo and a selfie holding that ID, each no larger than 2 MB.', true);
                return;
            }
            page.registrationInProgress = true;
            submit.disabled = true;
            try {
                setRegistrationState('Checking your location…');
                const challenge = await root.AuthClient.startEnrollment(await getFreshPosition());
                setRegistrationState('Verifying the government ID…');
                const capture = await root.AuthClient.submitEnrollmentCapture(
                    challenge.token, await getFreshPosition(), image
                );
                if (!['VERIFIED', 'BASIC_REGISTRATION_ELIGIBLE'].includes(capture.decision)) {
                    throw new Error('The ID requires additional review or could not be verified. No account was created.');
                }
                const facts = capture.facts || {};
                const identity = {
                    documentType: facts.documentType || values.documentType,
                    fullName: facts.fullName || values.fullName,
                    birthDate: facts.birthDate || values.birthDate,
                    address: facts.address || values.address,
                    idNumber: facts.idNumber || values.idNumber,
                    expiryDate: facts.expiryDate || values.expiryDate || null
                };
                if (facts.fullName) form.elements.fullName.value = facts.fullName;
                if (facts.birthDate) form.elements.birthDate.value = facts.birthDate;
                if (facts.address) form.elements.address.value = facts.address;
                if (facts.documentType) form.elements.documentType.value = facts.documentType;
                if (facts.idNumber) form.elements.idNumber.value = facts.idNumber;
                if (facts.expiryDate) form.elements.expiryDate.value = facts.expiryDate;
                setRegistrationState('Creating the account after ID and barangay verification…');
                const registration = new FormData();
                for (const field of ['username', 'password', 'email', 'contactNumber']) {
                    registration.set(field, values[field]);
                }
                registration.set('barangay', root.getSession()?.barangay || '');
                registration.set('token', challenge.token);
                registration.set('position', JSON.stringify(await getFreshPosition()));
                registration.set('identity', JSON.stringify(identity));
                registration.append('idImage', image, 'government-id.jpg');
                registration.append('selfieWithId', selfie, 'selfie-with-id.jpg');
                await root.apiRequest('/api/barangays/citizens', {
                    method: 'POST',
                    body: registration
                });
                form.reset();
                document.getElementById('citizenAddDialog').close();
                setRegistrationState('');
                page.number = 1;
                await load();
            } catch (error) {
                setRegistrationState(error.message || 'Citizen registration failed. No account was created.', true);
            } finally {
                page.registrationInProgress = false;
                submit.disabled = false;
            }
        }
        listen(document.getElementById('addCitizenAccount'), 'click', () => {
            setRegistrationState('');
            document.getElementById('citizenAddDialog').showModal();
        });
        listen(document.getElementById('citizenAccountsRows'), 'click', async event => {
            const button = event.target.closest('button[data-action]');
            if (!button) return;
            try {
                if (button.dataset.action === 'details') await viewDetails(button.dataset.id);
                else await mutate(button.dataset.action, button.dataset.id, button);
            } catch (error) {
                state(error.message || 'The account change failed.', true);
            }
        });
        listen(form, 'submit', addCitizen);
        listen(form.elements.documentType, 'change', () => {
            form.elements.expiryDate.required = form.elements.documentType.value === 'DRIVERS_LICENSE';
        });
        listen(document.getElementById('citizenSearch'), 'input', () => {
            clearTimeout(page.timer);
            page.timer = setTimeout(() => { page.number = 1; load(); }, 250);
        });
        for (const id of ['citizenStatusFilter', 'citizenVerificationFilter', 'citizenSort', 'citizenPageSize']) {
            listen(document.getElementById(id), 'change', () => { page.number = 1; load(); });
        }
        listen(document.getElementById('citizenPrev'), 'click', () => {
            if (page.number > 1) { page.number--; load(); }
        });
        listen(document.getElementById('citizenNext'), 'click', () => {
            if (page.number < page.totalPages) { page.number++; load(); }
        });
        for (const button of document.querySelectorAll('[data-citizen-dialog-close]')) {
            listen(button, 'click', () => {
                const dialog = document.getElementById(button.dataset.citizenDialogClose);
                dialog.close();
                if (dialog.id === 'citizenDetailsDialog') clearDetailMedia();
            });
        }
        listen(document.getElementById('citizenDetailsDialog'), 'close', clearDetailMedia);
        listen(root, 'barangay:section-changed', event => {
            if (event.detail.section === 'citizens') load();
        });
        listen(root, 'barangay:citizens-changed', () => {
            if (!page.registrationInProgress && root.location.hash === '#citizens') {
                page.number = 1;
                load();
            }
        });
        listen(root, 'pagehide', () => {
            page.destroyed = true;
            clearTimeout(page.timer);
            page.controller?.abort();
            clearDetailMedia();
            document.getElementById('citizenAccountsRows').replaceChildren();
        });
        listen(root, 'session:changed', () => {
            page.destroyed = true;
            page.controller?.abort();
            clearDetailMedia();
            document.getElementById('citizenAccountsRows').replaceChildren();
        });
        listen(root, 'pageshow', event => {
            if (!event.persisted) return;
            page.destroyed = false;
            if (root.location.hash === '#citizens') load();
        });
        document.getElementById('citizenBarangayName').textContent =
            root.getSession()?.barangay || 'Assigned Barangay';
        if (root.location.hash === '#citizens') load();
    }
    root.addEventListener('DOMContentLoaded', initialize);
})(window);
