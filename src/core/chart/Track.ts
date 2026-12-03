import { ChartSchemaV1, type ChartData, type TileData } from '@schema/chart.schema';

/** Build once on load. Every beat has one explicit tile, including gaps. */
export class Track {
  public readonly tiles: readonly Readonly<TileData>[];
  public readonly lastBeat: number;

  private constructor(public readonly data: ChartData) {
    const tiles = new Array<TileData>(data.tiles.length);
    for (const tile of data.tiles) {
      tiles[tile.beat] = tile;
    }
    this.tiles = tiles;
    this.lastBeat = tiles.length - 1;
  }

  public static parse(raw: unknown): Track {
    return new Track(ChartSchemaV1.parse(raw));
  }

  public tileAt(beat: number): Readonly<TileData> | undefined {
    return this.tiles[Math.floor(beat)];
  }
}
