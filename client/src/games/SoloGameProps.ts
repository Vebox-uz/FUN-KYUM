import type { ArcadeItem } from '../data/arcadeContent';

export interface SoloGameProps {
  items: readonly ArcadeItem[];
  partySize?: number;
  onExit: () => void;
  onReplay: () => void;
}
