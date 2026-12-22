importScripts("sync-utils.js");

console.log("[GFG Sync] Background service worker loaded");

let autoSyncQueue = Promise.resolve();

async function autoSyncSubmission(submission) {

    const storage = await chrome.storage.local.get([
        "autoSyncEnabled",
        "autoSyncOverwrite",
        "githubToken",
        "repoSettings"
    ]);

    if (storage.autoSyncEnabled !== true) {
        return {
            success: true,
            skipped: true,
            message: "Auto Sync is disabled."
        };
    }
    const allowOverwrite = storage.autoSyncOverwrite === true;
    const token = storage.githubToken;

    if (!token) {
        throw new Error("GitHub token is not configured.");
    }

    const settings = GfgSync.resolveSettings(
        storage.repoSettings
    );

    const destinations = GfgSync.buildDestinations(
        submission,
        settings
    );

    await GfgSync.checkRepositoryAccess(token, settings);

    const results = [];

    for (const destination of destinations) {

        try {const existingFile = await GfgSync.getExistingFile(
            destination.fileUrl,
            token,
            settings.repoBranch
        );

        if (existingFile) {

            const oldCode = GfgSync.normalizeCode(
                existingFile.content
            );

            const newCode = GfgSync.normalizeCode(
                submission.code
            );

            // Skip identical solutions
            if (oldCode === newCode) {

                results.push({
                    filePath: destination.filePath,
                    status: "unchanged"
                });

                continue;
            }

            // Preserve existing files if updates are disabled
            if (!allowOverwrite) {

                results.push({
                    filePath: destination.filePath,
                    status: "existing-file-preserved"
                });

                continue;
            }
        }

        // Recheck preferences immediately before writing
        const preferences = await chrome.storage.local.get([
            "autoSyncEnabled",
            "autoSyncOverwrite"
        ]);

        if (preferences.autoSyncEnabled !== true) {

            return {
                success: false,
                message: "Auto Sync was disabled.",
                results
            };
        }

        if (
            existingFile &&
            preferences.autoSyncOverwrite !== true
        ) {

            results.push({
                filePath: destination.filePath,
                status: "existing-file-preserved"
            });

            continue;
        }

        const attempt = {
            problem: submission,
            filePath: destination.filePath,
            fileUrl: destination.fileUrl,
            token,
            settings
        };

        // Create or update the solution
        const data = await GfgSync.putSolution(
            attempt,
            existingFile
        );

        const status = existingFile ? "updated" : "created";

        results.push({
            filePath: destination.filePath,
            status: status,
            url: data.content?.html_url || existingFile?.url || ""
        });

        console.log(
            "[GFG Sync]",
            status,
            destination.filePath
        );

        } catch (error) {

            results.push({
                filePath: destination.filePath,
                status: "failed",
                message: error.message
            });
        }
    }

    return {
        success: !results.some(item => item.status === "failed"),
        message: "Auto Sync finished.",
        results
    };
}

chrome.runtime.onMessage.addListener(
    (message, sender, sendResponse) => {

        if (message.action !== "acceptedSubmission") {
            return;
        }

        if (
            sender.id !== chrome.runtime.id ||
            sender.frameId !== 0 ||
            !sender.url ||
            !/^https:\/\/(www\.)?geeksforgeeks\.org\/problems\//i.test(sender.url)
        ) {
            sendResponse({
                success: false,
                message: "Invalid submission source."
            });

            return;
        }

        const submission = message.submission;

        if (
            typeof submission?.code !== "string" ||
            !submission.code.trim() ||
            typeof submission.title !== "string" ||
            !submission.title.trim() ||
            !Array.isArray(submission.topicTags) ||
            !submission.topicTags.every(tag => typeof tag === "string") ||
            submission.source !== "ACE Editor API"
        ) {
            sendResponse({
                success: false,
                message: "Invalid submission data."
            });

            return;
        }

        try {
            const pageUrl = new URL(sender.url);
            const solutionUrl = new URL(submission.url);

            if (
                pageUrl.origin !== solutionUrl.origin ||
                pageUrl.pathname !== solutionUrl.pathname
            ) {
                throw new Error("Submission URL mismatch.");
            }

        } catch (error) {
            sendResponse({
                success: false,
                message: error.message
            });

            return;
        }

        // Process automatic sync requests sequentially.
        const task = autoSyncQueue.then(() =>
            autoSyncSubmission(submission)
        );

        autoSyncQueue = task.catch(() => {});

        task.then(
            result => sendResponse(result),
            error => sendResponse({
                success: false,
                message: error.message
            })
        );

        return true;
    }
);