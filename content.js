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

function getAcceptedResult() {
    const heading = document.querySelector(
        '[class*="problems_problem_solved_successfully__"] h3'
    );

    if (
        heading &&
        heading.textContent.trim() === "Problem Solved Successfully" &&
        heading.getClientRects().length > 0
    ) {
        return heading;
    }

    return null;
}

let submissionPending = false;
let previousResult = null;
let submissionTimeout = null;
let pendingSubmission = null;
// Detect when the user clicks Submit
document.addEventListener("click", (event) => {
    const button = event.target.closest(
        "button, [role='button']"
    );

    if (!button) return;

    const buttonText = button.textContent.trim().toLowerCase();

    if (buttonText !== "submit" && buttonText !== "submit solution") {
        return;
    }

    previousResult = getAcceptedResult();

    pendingSubmission = captureSubmission();
    submissionPending = Boolean(pendingSubmission);

    if (!submissionPending) return;

    console.log("[GFG Sync] Submission snapshot captured");

    console.log("[GFG Sync] Submission detected");

    clearTimeout(submissionTimeout);

    // submissionTimeout = setTimeout(() => {
    //     submissionPending = false;
    // }, 120000);

}, true);

// Monitor changes in the submission result
const submissionObserver = new MutationObserver(() => {

    if (!submissionPending) return;

    const currentResult = getAcceptedResult();

    if (!currentResult) {
        previousResult = null;
        return;
    }

    if (currentResult === previousResult) return;

    submissionPending = false;
    previousResult = currentResult;

    clearTimeout(submissionTimeout);

    console.log("[GFG Sync] Accepted submission detected!");
    console.log(
        "[GFG Sync] Accepted solution:",
        pendingSubmission
    );

    // Send accepted solution to the background worker
    chrome.runtime.sendMessage({
        action: "acceptedSubmission",
        submission: pendingSubmission
    })
    .then(response => {
        console.log("[GFG Sync] Background response:", response);
    })
    .catch(error => {
        console.error("[GFG Sync] Background communication failed:", error);
    });

    pendingSubmission = null;
    });

submissionObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true
});