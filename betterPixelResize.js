
// betterPixelResize.js

var pixelResizeButton = document.createElement("button");

pixelResizeButton.textContent = "Resize";

pixelResizeButton.onclick = function() {
    let canvas = document.getElementById("game");

    let canvas_width = canvas.width;
    let canvas_height = canvas.height;

    promptInput("How big should pixels be?", (pixelSizeNeeded) => {
        let size = Number(pixelSizeNeeded);

        if (!Number.isFinite(size) || size <= 0) {
            promptText("Number is invalid!");
            return;
        }

        resizeCanvas(
            canvas_height,
            canvas_width,
            size,
            true
        );
        canvas.style.imageRendering = "pixelated";
        canvas.style.imageRendering = "crisp-edges";

        // Disable smoothing after resizing
        let ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = false;

    }, "Pixel Size");
};

window.addEventListener("load", function() {
    let controls = document.getElementById("toolControls");

    if (controls) {
        controls.appendChild(pixelResizeButton);
    }
});
