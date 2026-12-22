importScripts("sync-utils.js");
console.log("[GFG Sync] Background service worker loaded");

chrome.runtime.onMessage.addListener(
    (message, sender, sendResponse) => {

        if (message.action !== "acceptedSubmission") {
            return;
        }

        // Validate the sender
        if (
            sender.id !== chrome.runtime.id ||
            !sender.url ||
            !/^https:\/\/(www\.)?geeksforgeeks\.org\/problems\//i.test(sender.url)
        ) {
            sendResponse({
                success: false,
                message: "Invalid submission source"
            });
            return;
        }

        const submission = message.submission;

        if (!submission?.code?.trim() || !submission?.title) {
            sendResponse({
                success: false,
                message: "Invalid submission data"
            });
            return;
        }

        console.log(
            "[GFG Sync] Background received accepted solution:",
            submission
        );

        chrome.storage.local.get(["repoSettings"])
            .then(data => {

                const settings = GfgSync.resolveSettings(
                    data.repoSettings
                );

                const destinations = GfgSync.buildDestinations(
                    submission,
                    settings
                );

                console.log(
                    "[GFG Sync] Auto Sync destinations:",
                    destinations
                );

                sendResponse({
                    success: true,
                    message: "Sync destinations generated",
                    destinations: destinations
                });
            })
            .catch(error => {
                sendResponse({
                    success: false,
                    message: error.message
                });
            });

        return true;
    }
);