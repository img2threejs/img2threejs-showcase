/*!
The MIT License

Copyright © 2010-2024 three.js authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
*/
import * as THREE from 'three';

// Only contours whose authoring depended on points r188 now merges need this full constructor.
export { ExtrudeGeometry as UnmergedExtrudeGeometry } from './unmerged-extrude-r169';

/**
 * `THREE.ExtrudeGeometry` with the bevels the demos were modelled with.
 *
 * Newer versions fill a cap from the outline after the bevel has moved it. Where a narrow part makes that
 * outline cross itself the fill gives up and leaves a hole. r169 filled the drawn outline and moved the
 * finished triangles, which always covers the cap. Newer versions also turn a hole that was drawn in the
 * same direction as its shape, which moves the bevel of that hole to the other side.
 */
export class ExtrudeGeometry extends THREE.ExtrudeGeometry {
  constructor(shapes?: THREE.Shape | THREE.Shape[], options?: THREE.ExtrudeGeometryOptions) {
    const { ShapeUtils, Shape } = THREE;
    const { extractPoints } = Shape.prototype;
    const { isClockWise, triangulateShape } = ShapeUtils;
    let outline: ReturnType<typeof extractPoints>;
    let keepHoles = false;
    Shape.prototype.extractPoints = function (divisions: number) {
      outline = extractPoints.call(this, divisions);
      keepHoles = isClockWise(outline.shape);
      return outline;
    };
    ShapeUtils.isClockWise = (points) => (points === outline.shape || !keepHoles) && isClockWise(points);
    ShapeUtils.triangulateShape = () => triangulateShape(outline.shape, outline.holes);
    try {
      super(shapes, options);
    } finally {
      Shape.prototype.extractPoints = extractPoints;
      Object.assign(ShapeUtils, { isClockWise, triangulateShape });
    }
  }
}
