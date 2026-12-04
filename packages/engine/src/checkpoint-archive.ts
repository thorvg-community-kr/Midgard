// Named actor fields are JSON. The remaining simulation state uses the same codecs as the save reader.
import { Building } from './town-models';
import { Monster, Person } from './person';
import { SaveArchive, type Schema } from './save-archive';

type Row = Record<string, unknown>;
export interface CheckpointEntities {
  buildings: Row[];
  units: Row[];
  creatures: Row[];
}

const nonFinite = new Set(['Infinity', '-Infinity', 'NaN']);

export class CheckpointArchive extends SaveArchive {
  private indices = { buildings: 0, units: 0, creatures: 0 };
  private active = new WeakMap<object, Row>();

  constructor(readonly entities: CheckpointEntities, reading = false, bytes?: Uint8Array) {
    super(reading, bytes);
    this.formatVersion = 34;
  }

  override fields(target: object, schema: Schema): void {
    const list = target instanceof Person ? 'units' : target instanceof Monster ? 'creatures' :
      target instanceof Building && 'id' in schema ? 'buildings' : undefined;
    if (!list) return super.fields(target, schema);

    let row = this.active.get(target);
    if ('id' in schema) {
      if (this.reading) {
        row = this.entities[list][this.indices[list]++];
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('Missing checkpoint entity');
      } else {
        row = {};
        this.entities[list].push(row);
      }
      this.active.set(target, row);
    }
    if (!row) return super.fields(target, schema);
    if (this.reading) {
      // Read through the field codecs to restore typed objects, numeric precision and their usual validation.
      const values = new SaveArchive();
      values.formatVersion = this.formatVersion;
      for (const [name, codec] of Object.entries(schema)) {
        let value = row[name];
        if (typeof Reflect.get(target, name) === 'bigint') {
          if (typeof value !== 'string' || !/^\d{1,20}$/.test(value)) throw new Error('Invalid checkpoint counter');
          value = BigInt(value);
        } else if (typeof Reflect.get(target, name) === 'number') {
          // Checkpoints written before non-finite numbers were named hold null for an idle hold's Infinity.
          if (value === null) value = Infinity;
          else if (nonFinite.has(value as string)) value = Number(value);
        }
        codec.write(values, value);
      }
      const reader = new SaveArchive(true, values.buffer());
      reader.formatVersion = this.formatVersion;
      reader.fields(target, schema);
    } else {
      for (const name of Object.keys(schema)) {
        const value = Reflect.get(target, name);
        // JSON has no Infinity or NaN (an idle hold waits until Infinity), so they are written as their names.
        row[name] = typeof value === 'bigint' || (typeof value === 'number' && !Number.isFinite(value)) ? String(value) : value;
      }
    }
  }

  checkEnd(): void {
    for (const key of ['buildings', 'units', 'creatures'] as const)
      if (this.indices[key] !== this.entities[key].length) throw new Error('Unexpected checkpoint entities');
    if (this.remaining()) throw new Error('Unexpected checkpoint data');
  }
}
