pixelResizeButton.onclick = function() {
    let canvas_width = document.getElementById("game").width;
    let canvas_height = document.getElementById("game").height;

    promptInput("How big should pixels be?", (pixelSizeNeeded) => {
        if (!pixelSizeNeeded || isNaN(pixelSizeNeeded) || pixelSizeNeeded <= 0) {
            promptText("Number is invalid!");
            return;
        }

        let canvas = document.getElementById("game");
        let ctx = canvas.getContext("2d");

        ctx.imageSmoothingEnabled = false;

        resizeCanvas(canvas_height, canvas_width, parseFloat(pixelSizeNeeded), true);

        ctx.imageSmoothingEnabled = false;
    }, "Pixel Size");
};
