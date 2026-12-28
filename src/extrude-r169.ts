import * as THREE from 'three';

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
