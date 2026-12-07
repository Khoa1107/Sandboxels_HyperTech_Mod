# HyperTech

![Thumbnail](images/image.png)

A rework and extension of Sandboxels' vanilla electricity system, designed to make building electrical circuits easier and more accessible.

## Overview

HyperTech.js is a Sandboxels mod inspired by [LogicGates.js](https://sandboxels.r74n.com/), but takes a different approach to implementing electricity.

Rather than introducing an entirely separate logic system, this mod builds directly on top of Sandboxels' **vanilla electricity mechanics**. It reworks the existing system to allow wires to **simulate real time electricity**, allowing players to build more complex circuits while maintaining compatibility with the vanilla wire everyone is familiar of.

While logic gates are 100% possible in vanilla sandboxels, the mod introduces basic logic gates and additional wire variants to eliminate timing issues that comes from inconsistant vanilla charge, improve the overall building experience.

## Features

- **SuperCharged Network** - Remove inconsistancy in charge timing, better simulate electricity:

   ![Remove inconsistancy in charge timing, better simulate electricity](images/image1.png)
  
- **Logic Gates** – Adds basic logic gates, allowing players to construct digital logic circuits directly in Sandboxels.
- **Wire Variants** – Introduces different wire types to make connecting components and organizing circuits easier.
- **Circuit Building** – Makes constructing and experimenting with electrical circuits more convenient.
- **Vanilla Integration** – Designed around the existing electricity mechanics, keeping the mod closely integrated with the base game.

## Logic Gates

This mod supports logic gates with built-in **3 inputs** and **1 output**. Each gate outputs a super-charged signal to the pixel adjacent to the gate in the direction specified in the editor:

![Image of rotating logic gates](images/image2.png)
![Image of how logic gates work](images/image3.png)

## Wire Variants

Additional wire variants provide more flexibility when building circuits, making it easier to **connect crossed wire paths** that usually requires transcievers in LogicGates.js.

![Image of some types of wire connection](images/image4.png)

## Compatibility

This mod is designed as an extension of Sandboxels' vanilla electricity system. Which means, it directly uses the "wire" element to transmit signal and is fully compatible with the elements in vanilla "Machines" category elements

## Credits

- **Sandboxels** – Original game and vanilla electricity system.
- **LogicGates.js** – Inspiration for introducing logic gates into Sandboxels.

---
