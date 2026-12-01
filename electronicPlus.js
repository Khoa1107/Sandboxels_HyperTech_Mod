elements.super_battery = {
    color: ["#22d3ee", "#16a6c5", "#0b7895"],
    behavior: behaviors.WALL,

    tick: function(pixel) {
        // Find all 8 adjacent pixels
        for (var i = 0; i < adjacentCoords.length; i++) {
            var coords = adjacentCoords[i];
            var x = pixel.x + coords[0];
            var y = pixel.y + coords[1];

            if (isEmpty(x, y, true)) continue;

            var target = pixelMap[x][y];
            var targetInfo = elements[target.element];

            // Only charge conductive elements
            if (targetInfo.conduct > 0) {
                // Reset the cooldown before charging
                delete target.chargeCD;

                // Continuously supply maximum charge
                chargePixel(target, 1);
            }
        }

        doDefaults(pixel);
    },

    category: "machines",
    state: "solid",
    density: 4449.5,
    hardness: 0.8,

    tempHigh: 1455.5,
    stateHigh: ["molten_steel", "explosion", "acid_gas"],
    breakInto: ["metal_scrap", "acid"],

    desc: "Continuously supplies electricity to adjacent conductive elements."
};
