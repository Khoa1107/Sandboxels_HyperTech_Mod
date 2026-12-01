// SUPER BATTERY MOD

var superBatteryDefinition = {
    name: "Super Battery",
    color: ["#22d3ee", "#16a6c5", "#0b7895"],

    tick: function(pixel) {
        doDefaults(pixel);

        // Continuously charge adjacent conductive pixels
        for (var i = 0; i < adjacentCoords.length; i++) {
            var coords = adjacentCoords[i];
            var x = pixel.x + coords[0];
            var y = pixel.y + coords[1];

            if (isEmpty(x, y, true)) continue;

            var target = pixelMap[x][y];
            var info = elements[target.element];

            if (info.conduct === undefined || info.conduct <= 0) {
                continue;
            }

            // Force continuous charge
            target.charge = 1;
            delete target.chargeCD;

            if (info.colorOn) {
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

    desc: "Continuously charges adjacent conductive elements."
};

// Register the element
elements.super_battery = superBatteryDefinition;

// Ensure its button exists, even if the mod loads late
function registerSuperBatteryButton() {
    if (!document.getElementById("elementButton-super_battery")) {
        addElement("super_battery", superBatteryDefinition);
    }
}

if (document.readyState === "complete") {
    setTimeout(registerSuperBatteryButton, 0);
}
else if (typeof runAfterLoad === "function") {
    runAfterLoad(function() {
        setTimeout(registerSuperBatteryButton, 0);
    });
}
else {
    window.addEventListener("load", function() {
        setTimeout(registerSuperBatteryButton, 0);
    }, { once: true });
}
