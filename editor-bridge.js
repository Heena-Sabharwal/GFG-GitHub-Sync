document.addEventListener("gfg-sync:request-editor", (event) => {

    const requestId = event.detail;
    let result = null;

    const editors = [...document.querySelectorAll(".ace_editor")]
        .filter(element => element.getClientRects().length > 0)
        .map(element => element.env?.editor)
        .filter(editor => typeof editor?.getValue === "function");

    if (editors.length === 1) {
        result = {
            code: editors[0].getValue(),
            source: "ACE Editor API"
        };
    }

    document.dispatchEvent(
        new CustomEvent("gfg-sync:editor-response", {
            detail: JSON.stringify({
                requestId,
                result
            })
        })
    );
});