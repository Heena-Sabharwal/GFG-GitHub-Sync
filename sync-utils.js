(() => {

    const DEFAULT_SETTINGS = {
        repoOwner: "Heena-Sabharwal",
        repoName: "GeekforGeeks-Solutions",
        repoBranch: "main",
        repoFolder: "GFG"
    };

    const LANGUAGE_CONFIG = {
        cpp: { folder: "CPP", extension: ".cpp" },
        python: { folder: "Python", extension: ".py" },
        java: { folder: "Java", extension: ".java" },
        javascript: { folder: "JavaScript", extension: ".js" },
        typescript: { folder: "TypeScript", extension: ".ts" },
        c: { folder: "C", extension: ".c" }
    };

    function resolveSettings(savedSettings) {
        const settings = {
            ...DEFAULT_SETTINGS,
            ...(savedSettings || {})
        };

        settings.repoOwner = settings.repoOwner.trim();
        settings.repoName = settings.repoName.trim();
        settings.repoBranch = settings.repoBranch.trim();

        settings.repoFolder = (settings.repoFolder || "")
            .trim()
            .replace(/^\/+|\/+$/g, "");

        if (
            !settings.repoOwner ||
            !settings.repoName ||
            !settings.repoBranch
        ) {
            throw new Error("Invalid repository settings.");
        }

        if (
            settings.repoFolder &&
            settings.repoFolder.split("/").some(
                part => !part || part === "." || part === ".."
            )
        ) {
            throw new Error("Invalid destination folder.");
        }

        return settings;
    }

    function normalizeTopicTag(tag) {
        return tag.trim()
            .replace(/[^a-zA-Z0-9]+/g, "-")
            .replace(/^-|-$/g, "");
    }

    function normalizeCode(code) {
        return code.replace(/\r\n/g, "\n")
            .replace(/\n+$/, "");
    }

    function encodeBase64(text) {
        const bytes = new TextEncoder().encode(text);
        let binary = "";

        for (const byte of bytes) {
            binary += String.fromCharCode(byte);
        }

        return btoa(binary);
    }

    function decodeBase64(base64) {
        const binary = atob(base64.replace(/\s/g, ""));

        const bytes = Uint8Array.from(
            binary,
            character => character.charCodeAt(0)
        );

        return new TextDecoder().decode(bytes);
    }

    function getGitHubFileUrl(filePath, settings) {
        const encodedPath = filePath
            .split("/")
            .map(encodeURIComponent)
            .join("/");

        const owner = encodeURIComponent(settings.repoOwner);
        const repo = encodeURIComponent(settings.repoName);

        return `https://api.github.com/repos/${owner}/${repo}/contents/${encodedPath}`;
    }

    function buildDestinations(problem, settings) {
        if (!Object.hasOwn(LANGUAGE_CONFIG, problem.language)) {
            throw new Error(
                `Unsupported language: ${problem.language}`
            );
        }

        const config = LANGUAGE_CONFIG[problem.language];

        const baseName = problem.title
            .replace(/[^a-zA-Z0-9]+/g, "-")
            .replace(/^-|-$/g, "");

        if (!baseName) {
            throw new Error("Invalid problem title.");
        }

        const fileName = baseName + config.extension;

        const topicTags = [...new Set(
            (problem.topicTags || [])
                .map(normalizeTopicTag)
                .filter(Boolean)
        )];

        const topics = topicTags.length
            ? topicTags
            : ["Other"];

        return topics.map(topic => {
            const filePath = [
                settings.repoFolder,
                topic,
                config.folder,
                fileName
            ].filter(Boolean).join("/");

            return {
                filePath,
                fileUrl: getGitHubFileUrl(filePath, settings)
            };
        });
    }

    async function readResponse(response) {
        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(
                data.message || `GitHub API error: ${response.status}`
            );
        }

        return data;
    }

    async function checkRepositoryAccess(token, settings) {
        const owner = encodeURIComponent(settings.repoOwner);
        const repo = encodeURIComponent(settings.repoName);

        const response = await fetch(
            `https://api.github.com/repos/${owner}/${repo}`,
            {
                headers: {
                    Authorization: `Bearer ${token}`,
                    Accept: "application/vnd.github+json"
                }
            }
        );

        await readResponse(response);
    }

    async function getExistingFile(fileUrl, token, branch) {
        const url = new URL(fileUrl);

        url.searchParams.set("ref", branch);

        const response = await fetch(url.toString(), {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github+json"
            }
        });

        if (response.status === 404) {
            return null;
        }

        const file = await readResponse(response);

        if (typeof file.content !== "string" || !file.sha) {
            throw new Error("Could not retrieve existing file content and SHA.");
        }

        return {
            sha: file.sha,
            content: decodeBase64(file.content),
            url: file.html_url
        };
    }

    async function putSolution(attempt, existingFile) {
        const { problem, fileUrl, token, settings } = attempt;

        const uploadData = {
            message: existingFile
                ? `Update solution: ${problem.title}`
                : `Add solution: ${problem.title}`,
            content: encodeBase64(problem.code),
            branch: settings.repoBranch
        };

        if (existingFile) {
            if (!existingFile.sha) {
                throw new Error("Existing file SHA is missing.");
            }

            uploadData.sha = existingFile.sha;
        }

        const response = await fetch(fileUrl, {
            method: "PUT",
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: "application/vnd.github+json",
                "Content-Type": "application/json"
            },
            body: JSON.stringify(uploadData)
        });

        return await readResponse(response);
    }

    globalThis.GfgSync = {
        DEFAULT_SETTINGS,
        resolveSettings,
        normalizeTopicTag,
        normalizeCode,
        buildDestinations,
        checkRepositoryAccess,
        getExistingFile,
        putSolution
    };

})();