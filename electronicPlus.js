// Super Battery mod for Sandboxels
// Continuously recharges every adjacent conductive pixel.

elements.super_battery = {
    name: "Super Battery",
    color: ["#22d3ee", "#16a6c5", "#0b7895"],

    tick: function(pixel) {
        doDefaults(pixel);

        // Re-energize all conductive neighbors every tick.
        for (var i = 0; i < adjacentCoords.length; i++) {
            var coords = adjacentCoords[i];
            var x = pixel.x + coords[0];
            var y = pixel.y + coords[1];

            if (isEmpty(x, y, true)) continue;

            var target = pixelMap[x][y];
            var targetInfo = elements[target.element];

            // Only affect conductive elements.
            if (targetInfo.conduct === undefined || targetInfo.conduct <= 0) continue;

            // Continuously supply electricity.
            target.charge = 1;
            delete target.chargeCD;

            // Update powered visual state.
            if (targetInfo.colorOn) {
                target.color = pixelColorPick(target);
            }
        }
    },

    category: "machines",
    state: "solid",
    movable: false,
    density: 4449.5,
    hardness: 0.8,
    tempHigh: 1455.5,
    stateHigh: ["molten_steel", "explosion", "acid_gas"],
    breakInto: ["metal_scrap", "acid"],
    desc: "Continuously recharges adjacent conductive pixels."
};
