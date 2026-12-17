/**
 * Typed contract of the light workspace (scripts/light). The Node tooling produces these
 * descriptors from scripts/light/eligibility.json and the pinned catalog; the browser entry only
 * needs the selected id, which the generated index.html carries as `data-light-id`.
 */
export type LightAdapterKind =
  | 'three:ordinary' | 'three:shared' | 'three:generated' | 'three:robot'
  | 'pixi' | 'lens-studio' | 'standalone' | 'workspace';

export interface LightEligible {
  status: 'eligible';
  kind: LightAdapterKind;
  id: string;
  canonicalRoute: string;
  entry: string;
  editableInputs: string[];
  runtimeFiles: string[];
  typeRoots: string[];
  runtimeAssets: string[];
  sharedEdges: string[];
  packageImports: string[];
  exportStrategy: 'portable-three-source';
  offlinePrerequisites: string[];
}

export interface LightIneligible {
  status: 'ineligible';
  kind: LightAdapterKind | 'unknown';
  id: string;
  reasonCode: string;
  diagnostic: string;
  supportedActions: string[];
}

export type LightDescriptor = LightEligible | LightIneligible;

const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The one selected id of this light page; throws instead of guessing another exhibit. */
export function selectedLightId(doc: Document): string {
  const id = doc.documentElement.dataset.lightId ?? '';
  if (!idPattern.test(id)) throw new Error('Light workspace page has no valid selected showcase id.');
  return id;
}
