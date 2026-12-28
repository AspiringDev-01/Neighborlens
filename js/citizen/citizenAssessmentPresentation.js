(function (root, factory) {
    const commonJS = typeof module === 'object' && module.exports;
    const api = commonJS
        ? factory(require('./damagePairAssessment'), require('../../../shared/reportVocabulary'), require('./citizenSeverityPresentation'))
        : factory(root.DamagePairAssessment, root.ReportVocabulary, root.CitizenSeverityPresentation);
    if (commonJS) module.exports = api;
    else root.CitizenAssessmentPresentation = api;
})(typeof self !== 'undefined' ? self : this, function (assessment, vocabulary) {
    'use strict';

    function damageLabel(canonicalClass) {
        const labels = {
            broken_streetlight: 'Broken Streetlight',
            clogged_drainage: 'Clogged Drainage',
            pothole: 'Pothole',
            road_crack: 'Road Crack'
        };
        return vocabulary.isCanonicalDamageCategory(canonicalClass) ? labels[canonicalClass] : '';
    }

    function assessmentSummary(result) {
        if (!result.submittable) return result.summary;
        if (result.state === 'AI_SERVICE_ERROR') return 'AI assessment is currently unavailable.';
        if (result.photos.some(photo => photo.faceOverlap)) return 'No conclusive damage detection.';

        const [first, second] = result.photos.map(photo => {
            const canonicalClass = photo.suggestedClass || photo.canonicalClass;
            return {
                canonicalClass,
                label: damageLabel(canonicalClass),
                eligible: photo.suggestedClass ? photo.suggestedEligible || photo.singlePhotoPreview : photo.accepted,
                number: photo.index + 1
            };
        });
        if (first.label && second.label && first.canonicalClass !== second.canonicalClass) {
            return 'The photos suggest different damage types.';
        }
        if (first.label && second.label && first.eligible && second.eligible) {
            return `${first.label} detected in both photos.`;
        }
        const eligible = [first, second].find(photo => photo.label && photo.eligible);
        if (eligible) return `AI suggests ${eligible.label} in Photo ${eligible.number}.`;
        if (first.label && second.label) return `AI suggests ${first.label} in both photos.`;
        return 'No conclusive damage detection.';
    }

    function describePhoto(photo, hideCandidate = false) {
        const state = assessment.STATE_LABELS[photo.state] || photo.state;
        if (hideCandidate || ['AUTH_ERROR', 'AI_SERVICE_ERROR', 'VALIDATION_ERROR'].includes(photo.state)) {
            return state;
        }
        if (!photo.canonicalClass) {
            const predictions = (photo.rawResult?.detections || []).map(item => item.damage_type || item.class || 'Unknown class').join(', ');
            return predictions ? `${state}: ${predictions}` : state;
        }
        return `${state}: ${photo.displayName || damageLabel(photo.canonicalClass)}`;
    }

    function describeAssessmentPhoto(result, photo) {
        if (photo.accepted || result.suggestion || photo.singlePhotoPreview) {
            const score = photo.suggestedConfidence ?? photo.confidence;
            const name = photo.displayName || result.suggestion?.displayName || damageLabel(photo.canonicalClass || photo.suggestedClass);
            return name;
        }
        return describePhoto(photo, result.weakDisagreement);
    }

    const ASSESSMENT_THEMES = {
        DETECTED: 'success',
        LOW_CONFIDENCE: 'warning',
        PAIR_MISMATCH: 'warning',
        UNSUPPORTED: 'warning',
        NO_DETECTION: 'info',
        AUTH_ERROR: 'danger',
        AI_SERVICE_ERROR: 'danger',
        VALIDATION_ERROR: 'danger',
        INVALID_EVIDENCE: 'danger',
        DUPLICATE_EVIDENCE: 'danger',
        EVIDENCE_REVIEW_REQUIRED: 'warning'
    };

    const ASSESSMENT_FOOTERS = {
        AUTH_ERROR: ' Your NeighborLens API session is missing or expired. Log out and sign in again to run the AI assessment and submit reports.',
        AI_SERVICE_ERROR: 'You can retry later or submit for manual barangay review.',
        VALIDATION_ERROR: 'Replace the invalid photo before submitting. No damage assessment was confirmed.'
    };

    function renderAssessment(result, { escapeHtml, priorityBadge }) {
        const summary = assessmentSummary(result);
        const needsReview = result.state === 'EVIDENCE_REVIEW_REQUIRED';
        const suggestion = result.suggestion;
        const hasPreview = Boolean(suggestion || result.photos.some(photo => photo.singlePhotoPreview));
        const confidenceLevel = result.confidenceLevel;
        const tone = ASSESSMENT_THEMES[result.state] || ASSESSMENT_THEMES.AI_SERVICE_ERROR;
        const cardAttributes = `class="citizen-assessment" data-assessment-state="${escapeHtml(result.state)}"
            data-assessment-tone="${tone}"`;
        const reasons = result.reviewReasons.map(({ code, message }) =>
            `<p class="citizen-assessment-note" data-review-reason="${escapeHtml(code)}">${escapeHtml(message)}</p>`
        ).join('');
        const evidenceVerified = !needsReview && result.photos.every(photo => photo.evidenceRelevance === 'VERIFIED');
        const similarViews = result.reviewReasons.some(({ code }) => code === 'SIMILAR_VIEWS');
        const evidenceLabel = evidenceVerified ? 'Verified' : similarViews ? 'Needs review' : needsReview ? 'Pending' : 'Unverified';
        const showEvidenceInDetails = needsReview && hasPreview && !similarViews;
        const evidenceStatus = `<p class="citizen-assessment-note"><span>Evidence verification:</span> <strong>${evidenceLabel}</strong></p>`;
        if (result.evidenceFlagged && !hasPreview) {
            return `<div ${cardAttributes} role="status">
                <strong class="citizen-assessment-title">${escapeHtml(needsReview ? 'AI Damage Assessment' : result.stateLabel)}</strong>
                <p class="citizen-assessment-summary">${escapeHtml(summary)}</p>
                ${needsReview ? evidenceStatus : ''}
                ${reasons}
            </div>`;
        }
        const isError = !result.submittable || result.state === 'AI_SERVICE_ERROR';
        const canonicalClass = suggestion?.canonicalClass || result.canonicalClass;
        const category = suggestion?.category || result.category;
        const damageAgreement = result.provisionalAgreement ? 'Yes (provisional)' : result.agreement ? 'Yes' : 'No';
        const detectionTotals = new Map();
        result.photos.forEach(photo => (photo.detectionSummary || []).forEach(item => {
            detectionTotals.set(item.category, (detectionTotals.get(item.category) || 0) + item.count);
        }));
        const detectionSummary = [...detectionTotals.entries()]
            .map(([category, count]) => ({ category, count }))
            .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
        const totalDetectedObjects = detectionSummary.reduce((total, item) => total + item.count, 0);
        const detectionMarkup = result.detected && detectionSummary.length
            ? `<p class="citizen-assessment-note"><span>Detected damage:</span> <strong>${detectionSummary.map(item => `${escapeHtml(item.category)} (${item.count})`).join(', ')}</strong></p>
               <p class="citizen-assessment-note"><span>Total detected objects:</span> <strong>${totalDetectedObjects}</strong></p>`
            : '';

        const row = (label, value) => `<div><span style="color:var(--text-dim);">${label}:</span> <strong>${escapeHtml(value)}</strong></div>`;
        const title = result.detected ? 'AI evidence consistent'
            : hasPreview || ['NO_DETECTION', 'AI_SERVICE_ERROR'].includes(result.state) ? ''
                : result.weakDisagreement ? 'Damage unverified' : result.stateLabel;

        return `
            <div ${cardAttributes}>
                <div class="citizen-assessment-heading">
                    <strong class="citizen-assessment-title">AI Damage Assessment</strong>
                    ${title ? `<span class="citizen-assessment-tone">${escapeHtml(title)}</span>` : ''}
                </div>
                <p class="citizen-assessment-summary">${escapeHtml(summary)}</p>
                ${detectionMarkup}
                ${showEvidenceInDetails ? '' : evidenceStatus}
                ${needsReview ? '' : reasons}
                <details class="citizen-assessment-details">
                  <summary>Detection details</summary>
                  ${showEvidenceInDetails ? evidenceStatus : ''}
                  ${needsReview ? reasons : ''}
                  <div class="citizen-assessment-grid">
                    ${!needsReview && !result.detected ? row('Detection status', result.state === 'AI_SERVICE_ERROR' ? 'AI_UNAVAILABLE' : result.state) : ''}
                    ${row(result.detected ? 'Damage type' : 'Candidate damage type', category || suggestion?.displayName || result.displayName || damageLabel(canonicalClass) || 'Not confirmed')}
                  </div>
                  <div class="citizen-assessment-photos">
                    ${result.photos.map(photo => `<div><span style="color:var(--text-dim);">Photo ${photo.index + 1}:</span> ${escapeHtml(describeAssessmentPhoto(result, photo))}</div>`).join('')}
                    <div><span style="color:var(--text-dim);">Damage Agreement:</span> ${isError ? '' : damageAgreement}</div>
                  </div>
                </details>
                ${ASSESSMENT_FOOTERS[result.state] ? `<div class="citizen-assessment-footer citizen-assessment-tone">
                    ${ASSESSMENT_FOOTERS[result.state]}
                    ${result.state === 'AUTH_ERROR' ? `<div style="margin-top:8px;"><button type="button" class="btn-logout" onclick="logout()">Log out and sign in again</button></div>` : ''}
                </div>` : ''}
            </div>`;
    }

    return { assessmentSummary, describeAssessmentPhoto, renderAssessment };
});
