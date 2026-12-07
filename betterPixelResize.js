
var expandCanvasButton = document.createElement("button");

expandCanvasButton.textContent = "ResizeCanvas";

expandCanvasButton.onclick = function() {
    promptInput("New world width (cells):", (newWidth) => {
        newWidth = Number(newWidth);

        if (!Number.isInteger(newWidth) || newWidth <= 0) {
            promptText("Invalid width!");
            return;
        }

        promptInput("New world height (cells):", (newHeight) => {
            newHeight = Number(newHeight);

            if (!Number.isInteger(newHeight) || newHeight <= 0) {
                promptText("Invalid height!");
                return;
            }

            // Keep the current pixel size
            let currentPixelSize = pixelSize;

            // Convert simulation dimensions into canvas dimensions.
            resizeCanvas(
                (newHeight + 1) * currentPixelSize,
                (newWidth + 1) * currentPixelSize,
                currentPixelSize,
                true
            );

        }, "ResizeCanvas");
    }, "ResizeCanvas");
};

window.addEventListener("load", function() {
    document.getElementById("toolControls")
        .appendChild(expandCanvasButton);
});
