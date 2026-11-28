import { decodeAppearanceCode, encodeAppearanceCode } from '../../../../packages/engine/src/appearance-code';
import { castMember, likenessOfAppearance, setResidentLikeness } from '../../../../packages/engine/src/character-cast';
import { characterPreset, refreshShades } from '../../../../packages/engine/src/character-preset';
import type { Point } from '../../../../packages/engine/src/geometry';
import type { Likeness } from '../../../../packages/engine/src/likeness';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { Calling, Person, Race, Role } from '../../../../packages/engine/src/person';
import { appearanceOf } from '../../../../packages/engine/src/person-look';
import type { Town } from '../../../../packages/engine/src/town';
import { humanNames } from '../../../../packages/engine/src/town-residents';
import { TextInput } from '../../../../packages/native-ui/src';

/** A creation preview draws its names and whole cast members from its own deterministic sequence. */
export class ResidentDraft {
  readonly person: Person;
  readonly name: TextInput;
  private readonly seed: number;
  private readonly names: readonly string[];
  private lookIndex = 0;
  private nameIndex = 0;

  constructor(town: Town, at: Point) {
    this.seed = Math.floor(hash01(town.world.seed(), town.nextPerson, town.controlFaction, 821) * 0x100000000);
    const used = new Set(town.people().map((resident) => resident.name));
    const available = humanNames.filter((name) => !used.has(name));
    this.names = available.length ? available : humanNames;
    this.name = new TextInput('');
    this.person = new Person(town.nextPerson, '', Role.Resident, Calling.Settler, Race.Human, this.seed, { ...at });
    this.randomName();
    this.randomLook();
  }
  randomName(): void {
    const first = Math.floor(hash01(this.seed, 0, 0, 823) * this.names.length);
    this.name.value = this.names[(first + this.nameIndex++) % this.names.length];
    this.name.cursor = this.name.byteLength();
  }
  randomLook(): void {
    const p = this.person;
    p.look = Math.floor(hash01(this.seed, this.lookIndex++, 0, 827) * 0x100000000);
    p.customLook = null;
    p.customLook = appearanceOf(p);
    const cast = castMember(p.look);
    setResidentLikeness(p.customLook, cast);
    ++p.lookRevision;
  }
  appearanceCode(): string {
    return encodeAppearanceCode(this.person.customLook!);
  }
  applyAppearanceCode(code: string): boolean {
    const look = decodeAppearanceCode(code);
    if (!look) return false;
    this.person.customLook = look;
    ++this.person.lookRevision;
    return true;
  }
  /** The look as the kit reads it. */
  look(): Likeness {
    return likenessOfAppearance(this.person.customLook!);
  }
  /** Writes a chosen look into the record saves and codes already carry. */
  setLook(look: Likeness): void {
    const a = this.person.customLook!;
    setResidentLikeness(a, look);
    a.hairEnd = { ...a.hair };
    refreshShades(a);
    ++this.person.lookRevision;
  }
  identity() {
    return { ...characterPreset(this.person), name: this.name.value.trim() };
  }
}
