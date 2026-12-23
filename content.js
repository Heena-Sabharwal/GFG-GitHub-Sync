console.log("GFG GitHub Sync: content script loaded");

function getProblemTitle() {
    const titleElement = document.querySelector("h1");

    if (titleElement) {
        return titleElement.innerText.trim();
    }

    return "Problem title not found";
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.action === "getProblem") {
        const title = getProblemTitle();

        sendResponse({
            title: title
        });
    }
});

function detectLanguage() {
    const selectedOption = document.querySelector(
        '[class*="problems_language_dropdown__"] ' +
        '[role="option"][aria-checked="true"]'
    );

    const languageText = selectedOption?.innerText
        ?.trim()
        .toLowerCase();

    if (!languageText) return "unknown";

    if (languageText.includes("c++")) return "cpp";
    if (languageText.includes("python")) return "python";
    if (languageText.includes("javascript")) return "javascript";
    if (languageText.includes("typescript")) return "typescript";
    if (languageText.includes("java")) return "java";
    if (/^c(?:\s|$)/.test(languageText)) return "c";

    return "unknown";
}
function extractTopicTags() {
    const sections = [
        ...document.querySelectorAll(
            '[class*="problems_accordion_tags__"]'
        )
    ];

    const topicSection = sections.find(section =>
        section.querySelector("strong")
            ?.textContent.trim() === "Topic Tags"
    );

    if (!topicSection) return [];

    const tags = [...topicSection.querySelectorAll("a")]
        .map(link => link.textContent.trim())
        .filter(Boolean);

    return [...new Set(tags)];
}
function captureSubmission() {
    const editor = extractEditorCode();

    if (!editor?.code?.trim()) {
        console.warn("[GFG Sync] Could not extract editor code");
        return null;
    }

    const title = document.title
        .replace(/\s*[| -]\s*GeeksforGeeks\s*$/i, "")
        .trim();

    return {
        title: title,
        code: editor.code,
        source: editor.source,
        language: detectLanguage(),
        topicTags: extractTopicTags(),
        url: window.location.href,
        submittedAt: new Date().toISOString()
    };
}
function extractEditorCode() {
    const requestId = crypto.randomUUID();
    let result = null;

    function receiveResponse(event) {
        const data = JSON.parse(event.detail);

        if (data.requestId === requestId) {
            result = data.result;
        }
    }

    document.addEventListener(
        "gfg-sync:editor-response",
        receiveResponse
    );

    try {
        document.dispatchEvent(
            new CustomEvent("gfg-sync:request-editor", {
                detail: requestId
            })
        );
    } finally {
        document.removeEventListener(
            "gfg-sync:editor-response",
            receiveResponse
        );
    }

    return result;
}
// -------------------------
// Detect accepted submissions
// -------------------------
function getSubmissionResult() {

    const accepted = document.querySelector(
        '[class*="problems_problem_solved_successfully__"] h3'
    );

    if (
        accepted &&
        accepted.textContent.trim() === "Problem Solved Successfully" &&
        accepted.getClientRects().length > 0
    ) {
        return {
            type: "accepted",
            element: accepted
        };
    }

    const rejected = [...document.querySelectorAll(
        "h1, h2, h3, h4, h5, h6, [role='heading']"
    )].find(element =>
        element.getClientRects().length > 0 &&
        /^(wrong answer|compilation error|runtime error|time limit exceeded|memory limit exceeded)/i
            .test(element.textContent.trim())
    );

    if (rejected) {
        return {
            type: "rejected",
            element: rejected
        };
    }

    return null;
}

let pendingSubmission = null;
let previousResult = null;
let submissionTimeout = null;
let detectionBlocked = false;

function clearPendingSubmission() {
    pendingSubmission = null;
    previousResult = null;
    clearTimeout(submissionTimeout);
}

function blockDetection(reason) {
    clearPendingSubmission();
    detectionBlocked = true;

    console.warn(
        "[GFG Sync]",
        reason,
        "Refresh the page before another automatic sync."
    );
}

document.addEventListener("click", event => {

    if (!event.isTrusted || detectionBlocked) return;
    if (!(event.target instanceof Element)) return;
    if (!location.pathname.startsWith("/problems/")) return;

    const button = event.target.closest(
        "button, [role='button']"
    );

    if (!button) return;

    const buttonText = button.textContent
        .trim()
        .replace(/\s+/g, " ")
        .toLowerCase();

    if (
        buttonText === "compile & run" ||
        buttonText === "run code"
    ) {
        if (pendingSubmission) {
            blockDetection("Run Code clicked during a pending submission.");
        }

        return;
    }

    if (
        buttonText !== "submit" &&
        buttonText !== "submit solution"
    ) {
        return;
    }

    if (pendingSubmission) {
        blockDetection("Overlapping submissions detected.");
        return;
    }

    previousResult = getSubmissionResult();
    pendingSubmission = captureSubmission();

    if (!pendingSubmission) return;

    console.log("[GFG Sync] Submission snapshot captured");

    submissionTimeout = setTimeout(() => {
        blockDetection("Submission result timed out.");
    }, 120000);

}, true);

function showAutoSyncFeedback(response) {

    if (!response || response.skipped) return;

    const results = response.results || [];

    const counts = {
        created: 0,
        updated: 0,
        unchanged: 0,
        "existing-file-preserved": 0,
        failed: 0
    };

    for (const result of results) {
        if (Object.hasOwn(counts, result.status)) {
            counts[result.status]++;
        }
    }

    const messages = [];

    if (counts.created) {
        messages.push(`${counts.created} uploaded`);
    }

    if (counts.updated) {
        messages.push(`${counts.updated} updated`);
    }

    if (counts.unchanged) {
        messages.push(`${counts.unchanged} unchanged`);
    }

    if (counts["existing-file-preserved"]) {
        messages.push(
            `${counts["existing-file-preserved"]} existing files preserved`
        );
    }

    if (counts.failed) {
        messages.push(`${counts.failed} failed`);

        const failedResult = results.find(
            result => result.status === "failed"
        );

        if (failedResult?.message) {
            messages.push(failedResult.message);
        }
    }

    if (!response.success && !counts.failed) {
        messages.push(response.message || "Auto Sync failed.");
    }

    if (response.historySaved === false) {
        messages.push("History could not be saved.");
    }

    document.getElementById("gfg-sync-toast")?.remove();

    const toast = document.createElement("div");
    toast.id = "gfg-sync-toast";

    const color = response.success ? "#48e0a0" : "#ff8b91";

    toast.style.cssText = `
        position: fixed;
        bottom: 75px;
        right: 24px;
        z-index: 2147483647;
        max-width: min(320px, calc(100vw - 48px));
        padding: 15px 18px;
        border: 1px solid ${color};
        border-radius: 12px;
        background: #0d1d19;
        color: #e8f5ee;
        box-shadow: 0 6px 24px rgba(0,0,0,0.25);
        font-family: Arial, sans-serif;
        font-size: 13px;
        line-height: 1.5;
        overflow-wrap: anywhere;
        pointer-events: none;
    `;

    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");

    const title = document.createElement("strong");
    title.textContent = "GFG GitHub Sync";
    title.style.color = color;

    const description = document.createElement("div");

    description.textContent = messages.length
        ? messages.join(" · ")
        : response.message || "Auto Sync completed.";

    description.style.marginTop = "5px";

    toast.append(title, description);

    document.body.appendChild(toast);

    setTimeout(() => {
        toast.remove();
    }, 5000);
}

const submissionObserver = new MutationObserver(() => {

    if (!pendingSubmission || detectionBlocked) return;

    if (
        new URL(pendingSubmission.url).pathname !==
        location.pathname
    ) {
        blockDetection("Problem page changed.");
        return;
    }

    const result = getSubmissionResult();

    if (!result) {
        previousResult = null;
        return;
    }

    if (
        previousResult?.element === result.element &&
        previousResult?.type === result.type
    ) {
        return;
    }

    if (result.type === "rejected") {
        console.log("[GFG Sync] Submission rejected. Sync skipped.");
        clearPendingSubmission();
        return;
    }

    const acceptedSubmission = pendingSubmission;

    clearPendingSubmission();

    console.log("[GFG Sync] Accepted submission detected!");

    chrome.runtime.sendMessage({
        action: "acceptedSubmission",
        submission: acceptedSubmission
    })
    .then(response => {
        console.log("[GFG Sync] Background response:", response);

        showAutoSyncFeedback(response || {
            success: false,
            message: "No response from background worker."
        });
    })
    .catch(error => {
        console.error("[GFG Sync] Auto Sync failed:", error);

        showAutoSyncFeedback({
            success: false,
            message: error.message
        });
    });

});

submissionObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true
});
// function getAcceptedResult() {
//     const heading = document.querySelector(
//         '[class*="problems_problem_solved_successfully__"] h3'
//     );

//     if (
//         heading &&
//         heading.textContent.trim() === "Problem Solved Successfully" &&
//         heading.getClientRects().length > 0
//     ) {
//         return heading;
//     }

//     return null;
// }

// let submissionPending = false;
// let previousResult = null;
// let submissionTimeout = null;
// let pendingSubmission = null;
// // Detect when the user clicks Submit
// document.addEventListener("click", (event) => {
//     const button = event.target.closest(
//         "button, [role='button']"
//     );

//     if (!button) return;

//     const buttonText = button.textContent.trim().toLowerCase();

//     if (buttonText !== "submit" && buttonText !== "submit solution") {
//         return;
//     }

//     previousResult = getAcceptedResult();

//     pendingSubmission = captureSubmission();
//     submissionPending = Boolean(pendingSubmission);

//     if (!submissionPending) return;

//     console.log("[GFG Sync] Submission snapshot captured");

//     console.log("[GFG Sync] Submission detected");

//     clearTimeout(submissionTimeout);

//     // submissionTimeout = setTimeout(() => {
//     //     submissionPending = false;
//     // }, 120000);

// }, true);

// // Monitor changes in the submission result
// const submissionObserver = new MutationObserver(() => {

//     if (!submissionPending) return;

//     const currentResult = getAcceptedResult();

//     if (!currentResult) {
//         previousResult = null;
//         return;
//     }

//     if (currentResult === previousResult) return;

//     submissionPending = false;
//     previousResult = currentResult;

//     clearTimeout(submissionTimeout);

//     console.log("[GFG Sync] Accepted submission detected!");
//     console.log(
//         "[GFG Sync] Accepted solution:",
//         pendingSubmission
//     );

//     // Send accepted solution to the background worker
//     chrome.runtime.sendMessage({
//         action: "acceptedSubmission",
//         submission: pendingSubmission
//     })
//     .then(response => {
//         console.log("[GFG Sync] Background response:", response);
//     })
//     .catch(error => {
//         console.error("[GFG Sync] Background communication failed:", error);
//     });

//     pendingSubmission = null;
//     });

// submissionObserver.observe(document.body, {
//     childList: true,
//     subtree: true,
//     characterData: true,
//     attributes: true
// });