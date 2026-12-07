
var expandCanvasButton = document.createElement("button");

expandCanvasButton.textContent = "Expand Canvas";

expandCanvasButton.onclick = function() {
    promptInput("Canvas expansion scale:", (scale) => {
        scale = Number(scale);

        if (!Number.isFinite(scale) || scale <= 1) {
            promptText("Scale must be greater than 1!");
            return;
        }

        let canvas = document.getElementById("game");

        let newWidth = Math.round(canvas.width * scale);
        let newHeight = Math.round(canvas.height * scale);

        // Keep the existing pixel size
        resizeCanvas(
            newHeight,
            newWidth,
            pixelSize,
            true
        );

    }, "Expand Canvas");
};

window.addEventListener("load", function() {
    document.getElementById("toolControls")
        .appendChild(expandCanvasButton);
});
