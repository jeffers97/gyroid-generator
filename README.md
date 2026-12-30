# Gyroid Generator

Design a gyroid or another repeating lattice, set its wall thickness in millimetres, and download an STL you can 3D print. It runs in the browser.

**[Open the generator](https://jeffers97.github.io/gyroid-generator/)**

## Why

A gyroid is a surface that divides space into two winding channels that never meet. Packing a lot of surface into a small volume is useful for electrodes, filters, heat exchangers and light, stiff parts. The bare surface has no thickness, though, so it can't be printed as it is. My first version exported exactly that. This one makes a solid.

## What you can change

- **Surface:** Gyroid, Schwarz P, Schwarz D, Neovius, Lidinoid, or your own equation in x, y and z
- **Solid part:** a thin wall along the surface, or struts that fill one side of it to a chosen percentage
- **Wall thickness:** different at the bottom and top if you like
- **Change of pattern:** one surface can turn into another from bottom to top
- **Outside shape:** box, sphere, cylinder or octahedron, sized in millimetres

It shows the solid fraction, material volume and surface area as you go.

## How it works

1. The surface is where an equation such as `sin(x)cos(y) + sin(y)cos(z) + sin(z)cos(x)` equals zero.
2. For each point on a fine grid, the program measures the distance to that surface. Points within half a wall thickness are solid.
3. The grid is cut into tetrahedra, and the boundary between solid and empty becomes triangles. Neighbouring tetrahedra always agree on the face they share, so the result has no holes.
4. Loose crumbs cut off at the edges are removed.

Your own equations are read by a small parser. They are never run as code.

## Checks

`npm test` covers all 40 combinations of surface, shape and style, and confirms each is closed: every edge joins exactly two triangles, facing the same way.

Gyroid and Schwarz P walls are also compared with the amount of material expected from the published surface areas. For walls from 5% to 16% of the repeat they agree within 3%.

I also opened exported files in PrusaSlicer, which reported them as closed, single parts of the right size.

## Limits

- Edges where a wall meets the outside shape are rounded by up to one grid step.
- These equations are the usual approximations of the true minimal surfaces, so shapes differ slightly from the mathematical ideal.
- Large parts with small repeats get coarser files. The page says when that happens.

## Run it

```bash
npm install
npm run dev
npm test
```
