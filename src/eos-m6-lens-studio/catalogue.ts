import { type Look } from './composition';
import { type Part, type Lens, optics, FLANGE, clamp, mix } from './parts';
import { type Pose } from './rig';

export function atFocal(lens: Lens, focal: number) {
  if (lens !== 'kit') return { mm: optics[lens].focal, wide: optics[lens].aperture };
  const max = [3.5, 4, 4.5, 5, 5.6, 6.3];
  const t = (focal - 15) / 30;
  return { mm: Math.round(focal), wide: max[Math.min(5, Math.round(5 * t))] };
}
export type Detail = { look: Look; crop: Look; span: number; facts: [string, string][] };
export function detail(part: Part, lens: Lens, p: Pose): Detail {
  const s = optics[lens];
  const { mm, wide } = atFocal(lens, p.focal);
  const angle = (yaw: number, pitch: number, roll = 0): Look => ({ yaw, pitch, roll });
  const entry = (
    look: Look,
    crop: Look,
    span: number,
    measure: string,
    value: string,
    second: string,
    note: string,
  ): Detail => ({
    look,
    crop,
    span,
    facts: [
      [measure, value],
      [second, note],
    ],
  });
  const large = lens === 'macro';
  const side = angle(-71, 22);
  switch (part) {
    case 'base':
      return entry(angle(173, -72), angle(181, -87), 66, 'Tripod', '¼″', 'Base screws', '6');
    case 'battery':
      return entry(
        angle(169, -63),
        angle(179, p.door > 0.4 ? -58 : -78),
        p.cell || p.card ? 66 : 40,
        'Battery',
        'LP-E17',
        'Storage',
        'SD card',
      );
    case 'microphone':
      return entry(angle(73, 4), angle(84, 0), 38, 'Microphone', '3.5 mm', 'Digital', 'USB');
    case 'terminals':
      return entry(angle(-87, 6), angle(-85, 3), 38, 'Output', 'HDMI', 'Control', 'Remote');
    case 'power':
      return entry(
        angle(-167, 48),
        angle(-174, 69),
        30,
        'Switch',
        p.power > 0.5 ? 'On' : 'Off',
        'Button',
        'M-Fn',
      );
    case 'flash':
      return entry(angle(53, 32), angle(35, p.flash > 0.4 ? 16 : 54), 43, 'Flash', 'Built-in', 'Mechanism', 'Pop-up');
    case 'release':
      return entry(angle(57, 12), angle(34, 8), 27, 'Release', 'Push', 'Mount', 'EF-M');
    case 'electronics':
      return entry(angle(204, 14), angle(174, 8), 56, 'Internal', 'Illustrative', 'Circuit', 'Main board');
    case 'switches':
      return entry(
        angle(64, 23),
        angle(88, 22),
        42,
        'Focus',
        p.af > 0.5 ? 'AF' : 'MF',
        'Limiter',
        p.limiter > 0.5 ? '1.5 m – ∞' : 'Full',
      );
    case 'body':
      return entry(angle(-44, 22), angle(-38, 17), 104, 'Body', 'EOS M6', 'Finish', 'Silver');
    case 'finder':
      return entry(angle(-51, 24), angle(-43, 16), 43, 'Accessory', 'EVF-DC2', 'Mount', 'Hot shoe');
    case 'shoe':
      return entry(angle(-19, 59), angle(-10, 64), 31, 'Interface', 'Hot shoe', 'Accessory', 'EVF-DC2');
    case 'dial':
      return entry(angle(-42, 48), angle(-7, 76), 23, 'Control', 'Mode', 'Position', modeLabel(p.mode));
    case 'exposure':
      return entry(angle(-71, 49), angle(-5, 61), 27, 'Control', 'Compensation', 'Setting', evLabel(p.ev));
    case 'shutter':
      return entry(angle(-42, 49), angle(-26, 48), 21, 'Operation', 'Two-stage', 'Drive', 'Single shot');
    case 'lcd':
      return entry(
        angle(-208, 18),
        angle(-197, 15 + clamp(p.tilt * 0.77, 0, 56)),
        68,
        'Display',
        '3.0″ LCD',
        'Format',
        '3∶2',
      );
    case 'grip':
      return entry(angle(-64, 9), angle(-51, 11), 54, 'Surface', 'Textured', 'Side', 'Shutter');
    case 'controls':
      return entry(angle(-174, 9), angle(-180, 0), 55, 'Control', 'Rear wheel', 'Centre', 'Q / SET');
    case 'mount':
      return entry(angle(-43, 11), angle(-10, 5), 68, 'Interface', 'EF-M', 'Registration', FLANGE + ' mm');
    case 'sensor':
      return entry(angle(-34, 10), angle(-6, 4), 25, 'Format', 'APS-C', 'Area', '22.3 × 14.9 mm');
    case 'adapter':
      return entry(angle(-86, 17), angle(-61, 20), 76, 'Converter', 'EF–EOS M', 'Extension', '26 mm');
    case 'barrel':
      return entry(
        side,
        large ? angle(-66, 16) : angle(-73, 17),
        large ? 105 : 78,
        'Length',
        s.length + ' mm' + (lens === 'kit' ? ' stored' : ''),
        'Diameter',
        2 * s.radius + ' mm',
      );
    case 'focus':
      return entry(
        angle(-69, 19),
        angle(-67, 16),
        large ? 90 : 67,
        'Focus',
        'Manual',
        'Near limit',
        s.minFocus + ' m',
      );
    case 'zoom':
      return entry(side, angle(-73, 23), 72, 'Focal length', mm + ' mm', 'Maximum', 'f/' + wide);
    case 'front':
      return entry(
        angle(-25, 12),
        angle(-8, 6),
        s.radius * (large ? 1.91 : 1.58),
        'Filter',
        'Ø ' + s.filter + ' mm',
        'Maximum',
        'f/' + wide,
      );
    case 'hood':
      return entry(
        angle(-54, 19),
        angle(-43, 16),
        s.hoodRadius * 2.24,
        'Profile',
        large ? 'Deep' : lens === 'kit' ? 'Petal' : 'Short',
        'Lens',
        s.label,
      );
    case 'scale':
      return entry(angle(-53, 39), angle(-30, 72, -13), 39, 'Distance', 'm / ft', 'Macro', '1∶1');
  }
}
export const modeLabel = (deg: number) =>
  ['M', 'Av', 'Tv', 'P', 'A+', 'SCN', 'C2', 'C1', 'Movie'][((Math.round(deg / 40) % 9) + 9) % 9];
export const evLabel = (deg: number) => {
  const t = ((((Math.round((deg * 21) / 360) + 10) % 21) + 21) % 21) - 10;
  return (t > 0 ? '+' : '') + (t / 3).toFixed(1) + ' EV';
};
export const distanceLabel = (lens: Lens, focus: number) => {
  const v = optics[lens].minFocus / (1 - focus);
  return v >= 15 ? '∞' : v.toFixed(v < 1 ? 2 : 1) + ' m';
};
export const visibleSpan = (part: Part, lens: Lens, p: Pose, zoom: number) => {
  const s = detail(part, lens, p);
  return { ...s, span: mix(s.span, 0.25 * s.span, (zoom - 1) / 3) };
};
