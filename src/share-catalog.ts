import { demos, type DemoMetadata } from './demos/registry';
import { dragonDocumentTitle, dragonRevolver } from './dragon-revolver/exhibit';
import { lensDocumentTitle, lensStudio } from './eos-m6-lens-studio/exhibit';
import { pixiDemos, pixiDocumentTitle } from './pixi/registry';
import { serpentDocumentTitle, serpentKatana } from './serpent-katana/exhibit';

type ShareSource = Pick<DemoMetadata, 'id' | 'title' | 'blurb' | 'shareDescription' | 'updatedAt'>
  & { status: DemoMetadata['status'] | 'working'; author?: string };

export type ShareEntry = ShareSource & {
  catalog: 'three' | 'pixi' | 'lens' | 'dragon' | 'serpent';
  documentTitle?: string;
};

function entry(source: ShareSource, catalog: ShareEntry['catalog'], documentTitle?: string): ShareEntry {
  const { id, title, blurb, shareDescription, status, updatedAt, author } = source;
  return { id, title, blurb, shareDescription, status, updatedAt, author, catalog, documentTitle };
}

export const shareCatalog: ShareEntry[] = [
  ...demos.map((demo) => entry(demo, 'three')),
  ...pixiDemos.map((demo) => entry(demo, 'pixi', pixiDocumentTitle(demo))),
  entry(lensStudio, 'lens', lensDocumentTitle),
  entry(dragonRevolver, 'dragon', dragonDocumentTitle),
  entry(serpentKatana, 'serpent', serpentDocumentTitle),
];

const ids = new Set(shareCatalog.map(({ id }) => id));

export function hasDemo(id: string): boolean {
  return ids.has(id);
}
